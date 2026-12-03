import { auth } from '../firebase';
import { ITEM_UNITS, type GroceryItem, type ItemUnit, type Supplier } from '../types/models';

export type DocumentExtractionMode = 'bill' | 'challan' | 'requirement_list';
export type ExtractionSpeedProfile = 'fast' | 'balanced' | 'deep';

export interface DocumentPageInput {
  file: File;
  rotationDeg?: 0 | 90 | 180 | 270;
  scanEnhance?: boolean;
}

export interface ExtractedDocumentLine {
  rawName: string;
  matchedItemId: string;
  quantity: number;
  unit: ItemUnit;
  rate: number;
  lineTotal?: number;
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
  grandTotal?: number;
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
  const cleaned = rawName
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const q = rawName.trim().toLowerCase();
  if (!q) return undefined;

  const exact = items.find(
    (i) =>
      i.name.toLowerCase() === q ||
      i.name.toLowerCase() === cleaned ||
      (i.nameHi || '').toLowerCase() === q ||
      i.itemCode.toLowerCase() === q
  );
  if (exact) return exact;

  const words = (cleaned || q).split(/\s+/).filter((w) => w.length >= 3);
  if (words.length === 0) return undefined;

  let best: { item: GroceryItem; score: number } | null = null;
  for (const item of items) {
    const haystack = `${item.name} ${item.nameHi || ''} ${item.itemCode}`.toLowerCase();
    if (haystack.includes(cleaned || q) || (cleaned || q).includes(item.name.toLowerCase())) {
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

const MAX_TOTAL_UPLOAD_BYTES = 15 * 1024 * 1024;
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

function applyScanContrastPass(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const contrast = 1.38;
  const brightnessOffset = 10;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    // Blend gently toward high-contrast luminance so faded thermal ink pops cleanly while keeping color cues
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const mixedR = r * 0.35 + lum * 0.65;
    const mixedG = g * 0.35 + lum * 0.65;
    const mixedB = b * 0.35 + lum * 0.65;

    data[i] = Math.min(255, Math.max(0, (mixedR - 128) * contrast + 128 + brightnessOffset));
    data[i + 1] = Math.min(255, Math.max(0, (mixedG - 128) * contrast + 128 + brightnessOffset));
    data[i + 2] = Math.min(255, Math.max(0, (mixedB - 128) * contrast + 128 + brightnessOffset));
  }

  ctx.putImageData(imageData, 0, 0);
}

export async function renderTransformedImageBlob(
  file: File,
  options: {
    rotationDeg?: 0 | 90 | 180 | 270;
    scanEnhance?: boolean;
    maxDimension?: number;
    quality?: number;
  } = {}
): Promise<{ blob: Blob; mimeType: string; transformed: boolean }> {
  const detectedMime = resolveSupportedMimeType(file);
  if (detectedMime === 'application/pdf' || detectedMime === 'image/heic' || detectedMime === 'image/heif') {
    return { blob: file, mimeType: detectedMime, transformed: false };
  }

  const rotation = options.rotationDeg || 0;
  const scanEnhance = Boolean(options.scanEnhance);
  const maxDimension = options.maxDimension || 1600;
  const quality = options.quality || 0.84;

  try {
    const decoded = await loadImageDimensions(file);
    try {
      const maxEdge = Math.max(decoded.width, decoded.height);
      const needsResize = maxEdge > maxDimension;
      const needsCompress = file.size > 480 * 1024;
      const needsCanvas = rotation !== 0 || scanEnhance || needsResize || needsCompress;

      if (!needsCanvas) {
        return { blob: file, mimeType: detectedMime, transformed: false };
      }

      const scale = needsResize ? maxDimension / maxEdge : 1;
      const drawW = Math.max(1, Math.round(decoded.width * scale));
      const drawH = Math.max(1, Math.round(decoded.height * scale));
      const rotatedSideways = rotation === 90 || rotation === 270;

      const canvas = document.createElement('canvas');
      canvas.width = rotatedSideways ? drawH : drawW;
      canvas.height = rotatedSideways ? drawW : drawH;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { blob: file, mimeType: detectedMime, transformed: false };
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      if (rotation !== 0) {
        ctx.rotate((rotation * Math.PI) / 180);
      }
      ctx.translate(-drawW / 2, -drawH / 2);
      decoded.draw(ctx, drawW, drawH);
      ctx.restore();

      if (scanEnhance) {
        applyScanContrastPass(ctx, canvas.width, canvas.height);
      }

      const compressedBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
      );

      if (compressedBlob && (rotation !== 0 || scanEnhance || needsResize || compressedBlob.size < file.size)) {
        return { blob: compressedBlob, mimeType: 'image/jpeg', transformed: true };
      }
      return { blob: file, mimeType: detectedMime, transformed: false };
    } finally {
      decoded.cleanup();
    }
  } catch {
    return { blob: file, mimeType: detectedMime, transformed: false };
  }
}

async function pageToBase64Payload(
  page: DocumentPageInput,
  speedProfile: ExtractionSpeedProfile
): Promise<{ mimeType: string; base64Data: string; byteSize: number }> {
  const maxDimension = speedProfile === 'deep' ? 2048 : 1600;
  const quality = speedProfile === 'deep' ? 0.88 : 0.84;

  const { blob, mimeType } = await renderTransformedImageBlob(page.file, {
    rotationDeg: page.rotationDeg,
    scanEnhance: page.scanEnhance,
    maxDimension,
    quality,
  });

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read file "${page.file.name}".`));
    reader.readAsDataURL(blob);
  });

  const commaIdx = dataUrl.indexOf(',');
  const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return { mimeType, base64Data, byteSize: blob.size };
}

export function convertToCatalogUnit(params: {
  rawQty: number;
  extractedUnit: ItemUnit;
  targetUnit: ItemUnit;
  extractedRate: number;
  lineTotal: number;
}): { quantity: number; rate: number } {
  const { rawQty, extractedUnit, targetUnit, extractedRate, lineTotal } = params;
  let qty = rawQty;

  if (extractedUnit === 'g' && targetUnit === 'kg') {
    qty = rawQty / 1000;
  } else if (extractedUnit === 'kg' && targetUnit === 'g') {
    qty = rawQty * 1000;
  } else if (extractedUnit === 'ml' && targetUnit === 'L') {
    qty = rawQty / 1000;
  } else if (extractedUnit === 'L' && targetUnit === 'ml') {
    qty = rawQty * 1000;
  } else if (extractedUnit === 'dozen' && targetUnit === 'pcs') {
    qty = rawQty * 12;
  } else if (extractedUnit === 'pcs' && targetUnit === 'dozen') {
    qty = rawQty / 12;
  }

  qty = Math.max(0.01, Math.round(qty * 1000) / 1000);

  // Compute exact rate per targetUnit using lineTotal whenever available
  let rate = extractedRate;
  if (lineTotal > 0 && qty > 0) {
    rate = Math.round((lineTotal / qty) * 100) / 100;
  } else if (rate <= 0 && lineTotal > 0 && rawQty > 0) {
    rate = Math.round((lineTotal / rawQty) * 100) / 100;
  }

  return { quantity: qty, rate };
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
    return 'File is too large for upload (413). Keep PDFs under 15 MB or reduce page count.';
  }
  if (status === 401) {
    return 'Session expired or unauthorized (401). Please sign in again.';
  }
  if (status === 502 || status === 504) {
    return `Document extraction timed out or gateway error (${status}). Try "Turbo" mode or fewer pages.`;
  }

  const stripped = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return stripped ? `Document extraction failed (${status}): ${stripped.slice(0, 140)}` : `Document extraction failed (${status})`;
}

export async function extractDocumentDetails(params: {
  file?: File;
  pages?: DocumentPageInput[];
  mode: DocumentExtractionMode;
  speedProfile?: ExtractionSpeedProfile;
  items: GroceryItem[];
  suppliers: Supplier[];
}): Promise<ExtractedDocumentResult> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to extract document details.');
  }

  const speedProfile: ExtractionSpeedProfile = params.speedProfile || 'balanced';
  const pages: DocumentPageInput[] =
    params.pages && params.pages.length > 0
      ? params.pages.slice(0, 6)
      : params.file
      ? [{ file: params.file }]
      : [];

  if (pages.length === 0) {
    throw new Error('Select or capture at least one document image or PDF.');
  }

  const encodedPages = await Promise.all(pages.map((p) => pageToBase64Payload(p, speedProfile)));
  const totalBytes = encodedPages.reduce((sum, p) => sum + p.byteSize, 0);
  if (totalBytes > MAX_TOTAL_UPLOAD_BYTES) {
    const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
    throw new Error(
      `Combined upload size is ${totalMb} MB, exceeding the 15 MB limit. Remove extra pages or upload a compressed PDF.`
    );
  }

  const bodyJson = JSON.stringify({
    mode: params.mode,
    speedProfile,
    documents: encodedPages.map(({ mimeType, base64Data }) => ({ mimeType, base64Data })),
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
    grandTotal?: number;
    remarks?: string;
    items?: Array<{
      rawName?: string;
      matchedItemId?: string;
      quantity?: number;
      unit?: string;
      rate?: number;
      lineTotal?: number;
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
    const extractedUnit = normalizeUnit(row.unit, matched?.unit || 'kg');
    const targetUnit = matched?.unit || extractedUnit;
    const rawQty = Math.max(0.01, Number(row.quantity) || 1);
    const extractedRate = Number(row.rate) || 0;
    const lineTotal = Math.max(0, Number(row.lineTotal) || 0);

    const { quantity, rate } = convertToCatalogUnit({
      rawQty,
      extractedUnit,
      targetUnit,
      extractedRate,
      lineTotal,
    });

    const fallbackRate = matched ? matched.lastPurchaseRate || matched.currentMarketRate || 0 : 0;

    return {
      rawName,
      matchedItemId: matched?.itemId || '',
      quantity,
      unit: targetUnit,
      rate: rate > 0 ? rate : fallbackRate,
      lineTotal,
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
    grandTotal: Number(payload.grandTotal) || 0,
    remarks: String(payload.remarks || '').trim(),
    items: normalizedItems,
  };
}
