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

interface ExtractDocumentBody {
  mode?: string;
  mimeType?: string;
  base64Data?: string;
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
const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024;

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

function getPromptForMode(mode: string, catalogText: string, supplierText: string): string {
  const sharedContext = `
You are an expert hotel kitchen procurement & inventory clerk reading Indian wholesale grocery documents (printed GST invoices, supplier bills, delivery challans, and handwritten/printed kitchen requirement lists in English or Hindi/Hinglish).

EXISTING HOTEL GROCERY CATALOG (match extracted lines to the closest itemId when confident, otherwise leave matchedItemId empty ""):
${catalogText || '(No catalog items yet)'}

EXISTING SUPPLIERS (match supplierName to exact existing name if clearly the same vendor):
${supplierText || '(No suppliers yet)'}

VALID UNITS: kg, g, L, ml, pcs, pack, box, dozen, tin, bag.
Normalize extracted unit strings to one of those exact values when possible (e.g., kgs/kilogram -> kg, ltr/liters -> L, nos/pieces -> pcs, pkt -> pack).
If a date appears, convert it to YYYY-MM-DD format. If no year/date is visible, return "".
Ensure all numbers (quantity, rate, discountPct, gstPct) are numeric >= 0.
Always return an items array (even if empty when unreadable).
`;

  if (mode === 'requirement_list') {
    return `${sharedContext}
TASK: Extract every requested grocery item and quantity from this kitchen REQUIREMENT LIST image/document so a Purchase Entry can be pre-filled.
- For handwritten Hindi/English/Hinglish lists (e.g., "Pyaz 20 kg", "Basmati chawal 2 bag", "Ghee 15L"), extract clean English item name in rawName, match matchedItemId from the catalog if possible, and extract quantity & unit.
- If a rate/price is not shown on a requirement list, set rate to 0 (the app will fill catalog default rate).
- Extract department/kitchen name (e.g. Main Kitchen, Banquet Kitchen) into department if mentioned.`;
  }

  if (mode === 'challan') {
    return `${sharedContext}
TASK: Extract incoming delivery details from this BILL / DELIVERY CHALLAN image/PDF so Stock In entries can be recorded.
- Extract supplierName, challan/bill number into invoiceNumber, delivery date into documentDate (YYYY-MM-DD), and any challan/vehicle/delivery notes into remarks.
- Extract every received item row: rawName, matchedItemId, quantity, unit, unit rate (in INR; if only line total and quantity are given, compute unit rate = lineTotal / quantity), and line remarks.`;
  }

  return `${sharedContext}
TASK: Extract structured purchase invoice / bill details from this SUPPLIER BILL image/PDF so a Purchase Entry can be auto-filled.
- Extract supplierName, invoiceNumber, invoice date into documentDate (YYYY-MM-DD), and any payment/delivery notes into remarks.
- Extract every billed line item: rawName, matchedItemId, quantity, unit, rate (unit price in INR before GST if itemized, or compute unit rate = amount / quantity when only amount is shown), discountPct (0 if none), gstPct (0 if none or tax-exempt), and remarks.`;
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
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType : '';
    const mimeType = normalizeMimeType(rawMime);
    const base64Data = typeof body.base64Data === 'string' ? body.base64Data.replace(/\s+/g, '') : '';

    if (!ALLOWED_MODES.has(mode)) {
      return jsonResponse({ error: 'Invalid extraction mode.' }, 400);
    }
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return jsonResponse(
        { error: 'Unsupported file type. Upload a JPG, PNG, WEBP, HEIC image or PDF.' },
        400
      );
    }
    if (!base64Data) {
      return jsonResponse({ error: 'Empty document payload.' }, 400);
    }

    const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
    if (estimatedBytes > MAX_PAYLOAD_BYTES) {
      return jsonResponse(
        { error: 'File exceeds the 10 MB limit. Please upload a smaller image or PDF.' },
        413
      );
    }

    const catalogHints = Array.isArray(body.catalogItems) ? body.catalogItems.slice(0, 250) : [];
    const supplierHints = Array.isArray(body.suppliers) ? body.suppliers.slice(0, 100) : [];

    const catalogText = catalogHints
      .map(
        (it) =>
          `${String(it.itemId).slice(0, 80)} | ${String(it.itemCode || '').slice(0, 40)} | ${String(it.name || '').slice(0, 120)}${
            it.nameHi ? ` (${String(it.nameHi).slice(0, 80)})` : ''
          } | unit:${String(it.unit || 'kg').slice(0, 16)} | lastRate:${Number(it.lastPurchaseRate) || 0}`
      )
      .join('\n');

    const supplierText = supplierHints
      .map((s) => `${String(s.supplierId).slice(0, 80)} | ${String(s.name || '').slice(0, 120)}`)
      .join('\n');

    const geminiRes = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
          'User-Agent': 'aistudio-build',
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: base64Data,
                  },
                },
                {
                  text: getPromptForMode(mode, catalogText, supplierText),
                },
              ],
            },
          ],
          generationConfig: {
            thinkingConfig: {
              thinkingLevel: 'LOW',
            },
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                supplierName: { type: 'STRING' },
                invoiceNumber: { type: 'STRING' },
                documentDate: { type: 'STRING' },
                department: { type: 'STRING' },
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
        }),
      }
    );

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
