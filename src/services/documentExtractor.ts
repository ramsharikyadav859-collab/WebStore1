import { auth } from '../firebase';
import { ITEM_UNITS, type GroceryItem, type ItemUnit, type Supplier } from '../types/models';

export type DocumentExtractionMode = 'bill' | 'challan' | 'requirement_list';

export interface ExtractedDocumentLine {
  rawName: string;
  matchedItemId: string;
  quantity: number;
  unit: ItemUnit;
  rate: number;
  discountPct: number;
  gstPct: number;
  remarks: string;
}

export interface ExtractedDocumentResult {
  supplierId: string;
  supplierName: string;
  invoiceNumber: string;
  documentDate: string;
  department: string;
  remarks: string;
  items: ExtractedDocumentLine[];
}

export function normalizeUnit(raw: string | undefined, fallback: ItemUnit = 'kg'): ItemUnit {
  if (!raw) return fallback;
  const s = raw.trim().toLowerCase();
  if (s === 'kg' || s === 'kgs' || s === 'kilogram' || s === 'kilograms' || s === 'kilo') return 'kg';
  if (s === 'g' || s === 'gm' || s === 'gms' || s === 'gram' || s === 'grams') return 'g';
  if (s === 'l' || s === 'ltr' || s === 'ltrs' || s === 'liter' || s === 'liters' || s === 'litre' || s === 'litres') return 'L';
  if (s === 'ml' || s === 'milliliter' || s === 'millilitre') return 'ml';
  if (s === 'pcs' || s === 'pc' || s === 'piece' || s === 'pieces' || s === 'nos' || s === 'no' || s === 'unit') return 'pcs';
  if (s === 'pack' || s === 'packs' || s === 'pkt' || s === 'packet' || s === 'packets') return 'pack';
  if (s === 'box' || s === 'boxes' || s === 'bx' || s === 'carton' || s === 'case') return 'box';
  if (s === 'dozen' || s === 'doz' || s === 'dz') return 'dozen';
  if (s === 'tin' || s === 'tins' || s === 'can') return 'tin';
  if (s === 'bag' || s === 'bags' || s === 'sack' || s === 'bori') return 'bag';
  const exact = ITEM_UNITS.find((u) => u.toLowerCase() === s);
  return exact || fallback;
}

export function matchCatalogItem(rawName: string, hintItemId: string | undefined, items: GroceryItem[]): GroceryItem | undefined {
  if (hintItemId) {
    const byId = items.find((i) => i.itemId === hintItemId);
    if (byId) return byId;
  }
  const q = rawName.trim().toLowerCase();
  if (!q) return undefined;

  const exact = items.find(
    (i) =>
      i.name.toLowerCase() === q ||
      (i.nameHi || '').toLowerCase() === q ||
      i.itemCode.toLowerCase() === q
  );
  if (exact) return exact;

  const words = q.split(/\s+/).filter((w) => w.length >= 3);
  if (words.length === 0) return undefined;

  let best: { item: GroceryItem; score: number } | null = null;
  for (const item of items) {
    const haystack = `${item.name} ${item.nameHi || ''} ${item.itemCode}`.toLowerCase();
    if (haystack.includes(q) || q.includes(item.name.toLowerCase())) {
      return item;
    }
    let hits = 0;
    for (const w of words) {
      if (haystack.includes(w)) hits += 1;
    }
    const score = hits / words.length;
    if (hits > 0 && (!best || score > best.score)) {
      best = { item, score };
    }
  }
  return best && best.score >= 0.5 ? best.item : undefined;
}

export function matchSupplier(supplierName: string, suppliers: Supplier[]): Supplier | undefined {
  const q = supplierName.trim().toLowerCase();
  if (!q) return undefined;
  const exact = suppliers.find((s) => s.name.toLowerCase() === q);
  if (exact) return exact;
  return suppliers.find(
    (s) => s.name.toLowerCase().includes(q) || q.includes(s.name.toLowerCase())
  );
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 2048;
const SUPPORTED_MIME_SET = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

export function resolveSupportedMimeType(file: File): string {
  const rawType = (file.type || '').split(';')[0].toLowerCase().trim();
  const normalizedType =
    rawType === 'image/jpg' || rawType === 'image/pjpeg'
      ? 'image/jpeg'
      : rawType === 'image/x-png'
      ? 'image/png'
      : rawType;

  if (SUPPORTED_MIME_SET.has(normalizedType)) {
    return normalizedType;
  }

  const lowerName = (file.name || '').toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.heic')) return 'image/heic';
  if (lowerName.endsWith('.heif')) return 'image/heif';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';

  throw new Error(
    `Unsupported file format (${file.name || rawType || 'unknown'}). Upload a JPG, PNG, WEBP, HEIC image or PDF.`
  );
}

async function loadImageDimensions(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      cleanup: () => bitmap.close(),
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function optimizeDocumentBlob(
  file: File,
  mimeType: string
): Promise<{ blob: Blob; mimeType: string }> {
  // Never alter PDFs or HEIC/HEIF containers client-side
  if (mimeType === 'application/pdf' || mimeType === 'image/heic' || mimeType === 'image/heif') {
    return { blob: file, mimeType };
  }

  try {
    const decoded = await loadImageDimensions(file);
    try {
      const maxEdge = Math.max(decoded.width, decoded.height);
      const needsResize = maxEdge > MAX_IMAGE_DIMENSION;
      const needsCompress = file.size > 750 * 1024;

      if (!needsResize && !needsCompress) {
        return { blob: file, mimeType };
      }

      const scale = needsResize ? MAX_IMAGE_DIMENSION / maxEdge : 1;
      const targetW = Math.max(1, Math.round(decoded.width * scale));
      const targetH = Math.max(1, Math.round(decoded.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { blob: file, mimeType };
      }

      // Solid white background preserves legibility for transparent PNG invoices when saved as JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      decoded.draw(ctx, targetW, targetH);

      const compressedBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.86)
      );

      if (compressedBlob && (needsResize || compressedBlob.size < file.size)) {
        return { blob: compressedBlob, mimeType: 'image/jpeg' };
      }
      return { blob: file, mimeType };
    } finally {
      decoded.cleanup();
    }
  } catch {
    return { blob: file, mimeType };
  }
}

async function fileToBase64Payload(file: File): Promise<{ mimeType: string; base64Data: string }> {
  const detectedMime = resolveSupportedMimeType(file);
  const { blob, mimeType } = await optimizeDocumentBlob(file, detectedMime);

  if (blob.size > MAX_UPLOAD_BYTES) {
    const sizeMb = (blob.size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `File is ${sizeMb} MB, which exceeds the 10 MB upload limit. Please compress the PDF or crop the image.`
    );
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(blob);
  });

  const commaIdx = dataUrl.indexOf(',');
  const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return { mimeType, base64Data };
}

async function postExtractRequest(token: string, bodyJson: string): Promise<Response> {
  return fetch('/api/extract-document', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: bodyJson,
  });
}

function parseErrorResponseText(rawText: string, status: number): string {
  try {
    const parsed = JSON.parse(rawText) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    // non-JSON response (e.g. Cloudflare/Nginx/Express HTML page)
  }

  if (status === 413) {
    return 'File is too large for upload (413). Keep PDFs under 10 MB or crop the photo.';
  }
  if (status === 401) {
    return 'Session expired or unauthorized (401). Please sign in again.';
  }
  if (status === 502 || status === 504) {
    return `Document extraction timed out or gateway error (${status}). Please try a smaller or clearer image/PDF.`;
  }

  const stripped = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return stripped ? `Document extraction failed (${status}): ${stripped.slice(0, 140)}` : `Document extraction failed (${status})`;
}

export async function extractDocumentDetails(params: {
  file: File;
  mode: DocumentExtractionMode;
  items: GroceryItem[];
  suppliers: Supplier[];
}): Promise<ExtractedDocumentResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to extract document details.');
  }

  const { mimeType, base64Data } = await fileToBase64Payload(params.file);
  const bodyJson = JSON.stringify({
    mode: params.mode,
    mimeType,
    base64Data,
    catalogItems: params.items
      .filter((i) => i.isActive)
      .map((i) => ({
        itemId: i.itemId,
        itemCode: i.itemCode,
        name: i.name,
        nameHi: i.nameHi || '',
        unit: i.unit,
        lastPurchaseRate: i.lastPurchaseRate || i.currentMarketRate || 0,
      })),
    suppliers: params.suppliers
      .filter((s) => s.isActive)
      .map((s) => ({
        supplierId: s.supplierId,
        name: s.name,
      })),
  });

  let token = await user.getIdToken();
  let response = await postExtractRequest(token, bodyJson);
  if (response.status === 401) {
    token = await user.getIdToken(true);
    response = await postExtractRequest(token, bodyJson);
  }

  const rawText = await response.text();
  if (!response.ok) {
    throw new Error(parseErrorResponseText(rawText, response.status));
  }

  let payload: {
    error?: string;
    supplierName?: string;
    invoiceNumber?: string;
    documentDate?: string;
    department?: string;
    remarks?: string;
    items?: Array<{
      rawName?: string;
      matchedItemId?: string;
      quantity?: number;
      unit?: string;
      rate?: number;
      discountPct?: number;
      gstPct?: number;
      remarks?: string;
    }>;
  } = {};

  try {
    payload = JSON.parse(rawText) as typeof payload;
  } catch {
    throw new Error('Received an invalid response from document extractor. Please try again.');
  }

  const activeItems = params.items.filter((i) => i.isActive);
  const activeSuppliers = params.suppliers.filter((s) => s.isActive);
  const matchedSup = matchSupplier(payload.supplierName || '', activeSuppliers);

  const normalizedItems: ExtractedDocumentLine[] = (Array.isArray(payload.items) ? payload.items : []).map((row) => {
    const rawName = String(row.rawName || '').trim();
    const matched = matchCatalogItem(rawName, row.matchedItemId, activeItems);
    const extractedRate = Number(row.rate) || 0;
    const fallbackRate = matched ? matched.lastPurchaseRate || matched.currentMarketRate || 0 : 0;

    return {
      rawName,
      matchedItemId: matched?.itemId || '',
      quantity: Math.max(0.01, Number(row.quantity) || 1),
      unit: matched?.unit || normalizeUnit(row.unit, 'kg'),
      rate: extractedRate > 0 ? extractedRate : fallbackRate,
      discountPct: Math.max(0, Math.min(100, Number(row.discountPct) || 0)),
      gstPct: Math.max(0, Math.min(100, Number(row.gstPct) || 0)),
      remarks: String(row.remarks || '').trim(),
    };
  });

  const dateVal =
    payload.documentDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.documentDate.trim())
      ? payload.documentDate.trim()
      : '';

  return {
    supplierId: matchedSup?.supplierId || '',
    supplierName: matchedSup?.name || String(payload.supplierName || '').trim(),
    invoiceNumber: String(payload.invoiceNumber || '').trim(),
    documentDate: dateVal,
    department: String(payload.department || '').trim(),
    remarks: String(payload.remarks || '').trim(),
    items: normalizedItems,
  };
}
