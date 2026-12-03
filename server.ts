import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = fs.existsSync(configPath)
  ? (JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig)
  : { projectId: '' };

const adminApp = firebaseConfig.projectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseConfig.projectId })
  : null;

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const ALLOWED_MODES = new Set(['bill', 'challan', 'requirement_list']);
const MAX_PAYLOAD_BYTES = 15 * 1024 * 1024; // 15 MB decoded binary limit across pages
const MAX_DOCUMENTS_PER_REQUEST = 6;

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

function resolveModelConfig(speedProfile: string): {
  model: string;
  thinkingLevel: ThinkingLevel;
} {
  if (speedProfile === 'fast') {
    return {
      model: 'gemini-3.1-flash-lite',
      thinkingLevel: ThinkingLevel.MINIMAL,
    };
  }
  if (speedProfile === 'deep') {
    return {
      model: 'gemini-4-hydrogen',
      thinkingLevel: ThinkingLevel.MEDIUM,
    };
  }
  return {
    model: 'gemini-4-hydrogen',
    thinkingLevel: ThinkingLevel.LOW,
  };
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|INTERNAL|DEADLINE_EXCEEDED)\b/i.test(msg);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  // Allow 30mb JSON envelope so multi-page PDF/images fit cleanly
  app.use(express.json({ limit: '30mb' }));

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      return res.status(413).json({
        error: 'Uploaded document payload is too large. Keep PDFs under 15 MB or reduce page count.',
      });
    }
    if (err instanceof SyntaxError) {
      return res.status(400).json({ error: 'Malformed JSON request payload.' });
    }
    return next(err);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/extract-document', async (req, res) => {
    try {
      // 1. Verify Firebase Auth ID token
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token) {
        return res.status(401).json({ error: 'Authentication required. Please sign in again.' });
      }
      if (!adminApp) {
        return res.status(500).json({ error: 'Firebase project configuration is missing on the server.' });
      }
      try {
        await getAuth(adminApp).verifyIdToken(token);
      } catch (authErr) {
        console.warn('ID token verification failed:', authErr instanceof Error ? authErr.message : authErr);
        return res.status(401).json({ error: 'Invalid or expired session token. Please sign in again.' });
      }

      // 2. Validate API key & payload
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server environment.',
        });
      }

      const body = (req.body || {}) as ExtractDocumentBody;
      const mode = typeof body.mode === 'string' ? body.mode.trim() : '';
      const speedProfile = typeof body.speedProfile === 'string' ? body.speedProfile.trim().toLowerCase() : 'balanced';

      if (!ALLOWED_MODES.has(mode)) {
        return res.status(400).json({ error: 'Invalid extraction mode.' });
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
          return res.status(400).json({ error: 'Unsupported file type. Upload a JPG, PNG, WEBP, HEIC image or PDF.' });
        }
        if (!base64Data) {
          return res.status(400).json({ error: 'Empty document payload.' });
        }

        totalEstimatedBytes += Math.floor((base64Data.length * 3) / 4);
        normalizedDocs.push({ mimeType, data: base64Data });
      }

      if (normalizedDocs.length === 0) {
        return res.status(400).json({ error: 'No document pages provided.' });
      }
      if (totalEstimatedBytes > MAX_PAYLOAD_BYTES) {
        return res.status(413).json({ error: 'Documents exceed the 15 MB limit. Please upload smaller files or fewer pages.' });
      }

      // 3. Build compact catalog & supplier hints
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

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const { model, thinkingLevel } = resolveModelConfig(speedProfile);
      const inlineParts = normalizedDocs.map((d) => ({
        inlineData: {
          mimeType: d.mimeType,
          data: d.data,
        },
      }));

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          response = await ai.models.generateContent({
            model,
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
            config: {
              systemInstruction: getSystemInstruction(mode),
              thinkingConfig: {
                thinkingLevel,
              },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  supplierName: { type: Type.STRING },
                  invoiceNumber: { type: Type.STRING },
                  documentDate: { type: Type.STRING },
                  department: { type: Type.STRING },
                  grandTotal: { type: Type.NUMBER },
                  remarks: { type: Type.STRING },
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        rawName: { type: Type.STRING },
                        matchedItemId: { type: Type.STRING },
                        quantity: { type: Type.NUMBER },
                        unit: { type: Type.STRING },
                        rate: { type: Type.NUMBER },
                        lineTotal: { type: Type.NUMBER },
                        discountPct: { type: Type.NUMBER },
                        gstPct: { type: Type.NUMBER },
                        remarks: { type: Type.STRING },
                      },
                      required: ['rawName', 'quantity', 'unit', 'rate'],
                    },
                  },
                },
                required: ['items'],
              },
            },
          });
          break;
        } catch (err) {
          lastErr = err;
          if (attempt < 2 && isTransientError(err)) {
            await sleep(400 * (attempt + 1));
            continue;
          }
          throw err;
        }
      }

      if (!response) {
        throw lastErr instanceof Error ? lastErr : new Error('Failed to extract document.');
      }

      const candidate = response.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const nonThoughtText = parts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text || '')
        .join('')
        .trim();
      const rawJson = nonThoughtText || (response.text || '').trim();

      if (!rawJson) {
        const reason = candidate?.finishReason ? ` (reason: ${candidate.finishReason})` : '';
        return res.status(422).json({
          error: `No readable text returned from document${reason}. Please upload a clearer photo or PDF.`,
        });
      }

      const parsed = parseGeminiJsonResponse(rawJson);
      return res.json({
        supplierName: typeof parsed.supplierName === 'string' ? parsed.supplierName : '',
        invoiceNumber: typeof parsed.invoiceNumber === 'string' ? parsed.invoiceNumber : '',
        documentDate: typeof parsed.documentDate === 'string' ? parsed.documentDate : '',
        department: typeof parsed.department === 'string' ? parsed.department : '',
        grandTotal: Number(parsed.grandTotal) || 0,
        remarks: typeof parsed.remarks === 'string' ? parsed.remarks : '',
        items: Array.isArray(parsed.items) ? parsed.items : [],
      });
    } catch (err) {
      console.error('Document extraction error:', err);
      const message = err instanceof Error ? err.message : 'Failed to extract document details.';
      return res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
