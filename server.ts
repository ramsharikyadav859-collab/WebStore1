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
const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024; // 10 MB decoded binary limit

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

interface ExtractDocumentBody {
  mode?: string;
  mimeType?: string;
  base64Data?: string;
  catalogItems?: CatalogHint[];
  suppliers?: SupplierHint[];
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

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  // Allow 25mb JSON envelope so up to 10MB binary files (base64 +33% + catalog hints) fit cleanly
  app.use(express.json({ limit: '25mb' }));

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      return res.status(413).json({
        error: 'Uploaded document payload is too large. Keep PDFs under 10 MB or use a clearer cropped image.',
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
      const rawMime = typeof body.mimeType === 'string' ? body.mimeType : '';
      const mimeType = normalizeMimeType(rawMime);
      const base64Data = typeof body.base64Data === 'string' ? body.base64Data.replace(/\s+/g, '') : '';

      if (!ALLOWED_MODES.has(mode)) {
        return res.status(400).json({ error: 'Invalid extraction mode.' });
      }
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        return res.status(400).json({ error: 'Unsupported file type. Upload a JPG, PNG, WEBP, HEIC image or PDF.' });
      }
      if (!base64Data) {
        return res.status(400).json({ error: 'Empty document payload.' });
      }

      const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
      if (estimatedBytes > MAX_PAYLOAD_BYTES) {
        return res.status(413).json({ error: 'File exceeds the 10 MB server limit. Please upload a smaller image or PDF.' });
      }

      // 3. Build sanitized catalog & supplier hints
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

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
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
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              supplierName: { type: Type.STRING },
              invoiceNumber: { type: Type.STRING },
              documentDate: { type: Type.STRING },
              department: { type: Type.STRING },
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
