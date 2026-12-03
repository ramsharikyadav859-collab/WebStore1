import firebaseConfig from './firebase-applet-config.json';

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

interface WorkerEnv {
  ASSETS: AssetsFetcher;
  GEMINI_API_KEY?: string;
}

interface CatalogHint {
  itemId: string;
  itemCode: string;
  name: string;
  nameHi?: string;
  unit: string;
  lastPurchaseRate?: number;
}

interface SupplierHint {
  supplierId: string;
  name: string;
}

interface DocumentPartInput {
  mimeType?: string;
  base64Data?: string;
}

interface ExtractDocumentBody {
  mode?: string;
  speedProfile?: string;
  mimeType?: string;
  base64Data?: string;
  documents?: DocumentPartInput[];
  catalogItems?: CatalogHint[];
  suppliers?: SupplierHint[];
}

interface JwkEntry extends JsonWebKey {
  kid?: string;
}

const GOOGLE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const ALLOWED_MODES = new Set(['bill', 'challan', 'requirement_list']);
const MAX_PAYLOAD_BYTES = 15 * 1024 * 1024;
const MAX_DOCUMENTS_PER_REQUEST = 6;

let cachedJwks: { keys: JwkEntry[]; expiresAt: number } | null = null;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function normalizeMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0].toLowerCase().trim();
  if (base === 'image/jpg' || base === 'image/pjpeg') return 'image/jpeg';
  if (base === 'image/x-png') return 'image/png';
  return base;
}

function parseGeminiJsonResponse(rawText: string): Record<string, unknown> {
  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const sliced = cleaned.slice(firstBrace, lastBrace + 1);
      const parsed = JSON.parse(sliced);
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, unknown>;
      }
    }
  }
  throw new Error('Could not parse structured items from document response. Please try a clearer image or PDF.');
}

function decodeBase64UrlToBytes(segment: string): Uint8Array {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseJwtSegment<T>(segment: string): T {
  const bytes = decodeBase64UrlToBytes(segment);
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

async function getFirebasePublicKeys(): Promise<JwkEntry[]> {
  const now = Date.now();
  if (cachedJwks && now < cachedJwks.expiresAt) {
    return cachedJwks.keys;
  }

  const res = await fetch(GOOGLE_JWK_URL);
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase verification keys.');
  }
  const data = (await res.json()) as { keys?: JwkEntry[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedJwks = { keys, expiresAt: now + 3600 * 1000 };
  return keys;
}

async function verifyFirebaseIdToken(token: string, projectId: string): Promise<void> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }

  const header = parseJwtSegment<{ alg?: string; kid?: string }>(parts[0]);
  const payload = parseJwtSegment<{
    exp?: number;
    iat?: number;
    aud?: string;
    iss?: string;
    sub?: string;
  }>(parts[1]);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token header');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Expired token');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Invalid issued-at claim');
  }
  if (payload.aud !== projectId) {
    throw new Error('Invalid audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid issuer');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing subject');
  }

  const keys = await getFirebasePublicKeys();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Verification key not found');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: { name: 'SHA-256' } },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = decodeBase64UrlToBytes(parts[2]);
  const signatureBuffer = new Uint8Array(signature).buffer;
  const signingBuffer = new Uint8Array(signingInput).buffer;

  const valid = await crypto.subtle.verify(
    { name: 'RSASSA-PKCS1-v1_5' },
    cryptoKey,
    signatureBuffer,
    signingBuffer
  );

  if (!valid) {
    throw new Error('Invalid token signature');
  }
}

function getSystemInstruction(mode: string): string {
  const base = `You are a fast, high-accuracy hotel kitchen procurement & inventory OCR engine reading Indian wholesale grocery documents (printed GST invoices, thermal receipts, supplier bills, delivery challans, multi-page PDFs, and handwritten English/Hindi/Hinglish requirement lists).
RULES:
- Match each line item to the closest catalog itemId in matchedItemId if confident, else "".
- Match supplierName to the exact existing supplier name if clearly the same vendor.
- VALID UNITS ONLY: kg, g, L, ml, pcs, pack, box, dozen, tin, bag. Normalize synonyms (kgs/kilo->kg, gm->g, ltr/litre->L, nos/pc->pcs, pkt->pack, carton->box, bori/sack->bag).
- Convert dates to YYYY-MM-DD (or "" if not visible).
- All numeric fields (quantity, rate, lineTotal, discountPct, gstPct, grandTotal) must be numeric >= 0.
- Always return items array in reading order across all provided pages/images without duplicates.`;

  if (mode === 'requirement_list') {
    return `${base}
MODE: Kitchen REQUIREMENT LIST. Translate/transliterate Hindi/Hinglish item names cleanly (e.g., Pyaz -> Onion, Tamatar -> Tomato, Chawal -> Rice, Tel -> Oil) in rawName, extract quantity & unit, set rate to 0 if unpriced, and extract kitchen/department into department.`;
  }
  if (mode === 'challan') {
    return `${base}
MODE: Delivery CHALLAN / Stock In receipt. Extract supplierName, challan/bill number into invoiceNumber, delivery date into documentDate, vehicle/delivery notes into remarks, and every received row with quantity, unit, unit rate (compute lineTotal/quantity if only total is printed), and lineTotal.`;
  }
  return `${base}
MODE: Supplier PURCHASE INVOICE / BILL. Extract supplierName, invoiceNumber, invoice date into documentDate, grandTotal, payment/delivery notes into remarks, and every billed row with quantity, unit, unit rate before tax (or compute lineTotal/quantity when only total is printed), lineTotal, discountPct (0 if none), and gstPct (0 if none).`;
}

function buildContextPrompt(catalogText: string, supplierText: string, pageCount: number): string {
  return `Extract all data from the attached ${pageCount} document page(s).
CATALOG (id|code|name|hi|unit|rate):
${catalogText || '(empty)'}

SUPPLIERS:
${supplierText || '(empty)'}`;
}

function resolveModelConfig(speedProfile: string): { model: string; thinkingLevel: 'MINIMAL' | 'LOW' | 'MEDIUM' } {
  if (speedProfile === 'fast') {
    return { model: 'gemini-3.1-flash-lite', thinkingLevel: 'MINIMAL' };
  }
  if (speedProfile === 'deep') {
    return { model: 'gemini-4-hydrogen', thinkingLevel: 'MEDIUM' };
  }
  return { model: 'gemini-4-hydrogen', thinkingLevel: 'LOW' };
}

async function handleExtractDocument(request: Request, env: WorkerEnv): Promise<Response> {
  try {
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return jsonResponse({ error: 'Authentication required. Please sign in again.' }, 401);
    }

    const projectId = firebaseConfig.projectId;
    if (!projectId) {
      return jsonResponse({ error: 'Firebase project configuration is missing.' }, 500);
    }

    try {
      await verifyFirebaseIdToken(token, projectId);
    } catch {
      return jsonResponse({ error: 'Invalid or expired session token. Please sign in again.' }, 401);
    }

    const apiKey = (env.GEMINI_API_KEY || '').trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return jsonResponse(
        {
          error:
            'GEMINI_API_KEY secret is not configured in Cloudflare Workers runtime. Add GEMINI_API_KEY under Worker Settings -> Variables and Secrets (not Build variables) and redeploy.',
        },
        500
      );
    }

    let body: ExtractDocumentBody;
    try {
      body = (await request.json()) as ExtractDocumentBody;
    } catch {
      return jsonResponse({ error: 'Malformed or truncated document upload payload.' }, 400);
    }

    const mode = typeof body.mode === 'string' ? body.mode.trim() : '';
    const speedProfile = typeof body.speedProfile === 'string' ? body.speedProfile.trim().toLowerCase() : 'balanced';

    if (!ALLOWED_MODES.has(mode)) {
      return jsonResponse({ error: 'Invalid extraction mode.' }, 400);
    }

    const rawDocs: DocumentPartInput[] =
      Array.isArray(body.documents) && body.documents.length > 0
        ? body.documents.slice(0, MAX_DOCUMENTS_PER_REQUEST)
        : [{ mimeType: body.mimeType, base64Data: body.base64Data }];

    const normalizedDocs: Array<{ mimeType: string; data: string }> = [];
    let totalEstimatedBytes = 0;

    for (const doc of rawDocs) {
      const mimeType = normalizeMimeType(typeof doc.mimeType === 'string' ? doc.mimeType : '');
      const base64Data = typeof doc.base64Data === 'string' ? doc.base64Data.replace(/\s+/g, '') : '';

      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        return jsonResponse(
          { error: 'Unsupported file type. Upload a JPG, PNG, WEBP, HEIC image or PDF.' },
          400
        );
      }
      if (!base64Data) {
        return jsonResponse({ error: 'Empty document payload.' }, 400);
      }

      totalEstimatedBytes += Math.floor((base64Data.length * 3) / 4);
      normalizedDocs.push({ mimeType, data: base64Data });
    }

    if (normalizedDocs.length === 0) {
      return jsonResponse({ error: 'No document pages provided.' }, 400);
    }
    if (totalEstimatedBytes > MAX_PAYLOAD_BYTES) {
      return jsonResponse(
        { error: 'Documents exceed the 15 MB limit. Please upload smaller files or fewer pages.' },
        413
      );
    }

    const catalogHints = Array.isArray(body.catalogItems) ? body.catalogItems.slice(0, 250) : [];
    const supplierHints = Array.isArray(body.suppliers) ? body.suppliers.slice(0, 100) : [];

    const catalogText = catalogHints
      .map(
        (it) =>
          `${String(it.itemId).slice(0, 60)}|${String(it.itemCode || '').slice(0, 24)}|${String(it.name || '').slice(0, 80)}|${String(it.nameHi || '').slice(0, 40)}|${String(it.unit || 'kg').slice(0, 10)}|${Number(it.lastPurchaseRate) || 0}`
      )
      .join('\n');

    const supplierText = supplierHints
      .map((s) => String(s.name || '').slice(0, 100))
      .filter(Boolean)
      .join(', ');

    const { model, thinkingLevel } = resolveModelConfig(speedProfile);
    const inlineParts = normalizedDocs.map((d) => ({
      inlineData: {
        mimeType: d.mimeType,
        data: d.data,
      },
    }));

    const payloadJson = JSON.stringify({
      systemInstruction: {
        parts: [{ text: getSystemInstruction(mode) }],
      },
      contents: [
        {
          role: 'user',
          parts: [
            ...inlineParts,
            {
              text: buildContextPrompt(catalogText, supplierText, normalizedDocs.length),
            },
          ],
        },
      ],
      generationConfig: {
        thinkingConfig: {
          thinkingLevel,
        },
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            supplierName: { type: 'STRING' },
            invoiceNumber: { type: 'STRING' },
            documentDate: { type: 'STRING' },
            department: { type: 'STRING' },
            grandTotal: { type: 'NUMBER' },
            remarks: { type: 'STRING' },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  rawName: { type: 'STRING' },
                  matchedItemId: { type: 'STRING' },
                  quantity: { type: 'NUMBER' },
                  unit: { type: 'STRING' },
                  rate: { type: 'NUMBER' },
                  lineTotal: { type: 'NUMBER' },
                  discountPct: { type: 'NUMBER' },
                  gstPct: { type: 'NUMBER' },
                  remarks: { type: 'STRING' },
                },
                required: ['rawName', 'quantity', 'unit', 'rate'],
              },
            },
          },
          required: ['items'],
        },
      },
    });

    let geminiRes: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
            'User-Agent': 'aistudio-build',
          },
          body: payloadJson,
        }
      );
      if (geminiRes.ok || attempt === 2 || ![429, 500, 502, 503, 504].includes(geminiRes.status)) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }

    if (!geminiRes) {
      return jsonResponse({ error: 'Gemini API request could not be completed.' }, 502);
    }

    const rawBody = await geminiRes.text();
    let geminiData: {
      error?: { message?: string };
      promptFeedback?: { blockReason?: string };
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    } = {};

    try {
      geminiData = JSON.parse(rawBody) as typeof geminiData;
    } catch {
      if (!geminiRes.ok) {
        return jsonResponse(
          { error: `Gemini API request failed (${geminiRes.status}): ${rawBody.slice(0, 180)}` },
          geminiRes.status
        );
      }
    }

    if (!geminiRes.ok) {
      return jsonResponse(
        { error: geminiData.error?.message || `Gemini API request failed (${geminiRes.status})` },
        geminiRes.status
      );
    }

    const candidate = geminiData.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const nonThoughtText = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text || '')
      .join('')
      .trim();

    if (!nonThoughtText) {
      const reason =
        geminiData.promptFeedback?.blockReason ||
        candidate?.finishReason ||
        'empty response';
      return jsonResponse(
        {
          error: `No readable items returned from document (${reason}). Please upload a clearer photo or PDF.`,
        },
        422
      );
    }

    const parsed = parseGeminiJsonResponse(nonThoughtText);
    return jsonResponse(
      {
        supplierName: typeof parsed.supplierName === 'string' ? parsed.supplierName : '',
        invoiceNumber: typeof parsed.invoiceNumber === 'string' ? parsed.invoiceNumber : '',
        documentDate: typeof parsed.documentDate === 'string' ? parsed.documentDate : '',
        department: typeof parsed.department === 'string' ? parsed.department : '',
        grandTotal: Number(parsed.grandTotal) || 0,
        remarks: typeof parsed.remarks === 'string' ? parsed.remarks : '',
        items: Array.isArray(parsed.items) ? parsed.items : [],
      },
      200
    );
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to extract document details.' },
      500
    );
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({ status: 'ok' });
    }

    if (url.pathname === '/api/extract-document' && request.method === 'POST') {
      return handleExtractDocument(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};
