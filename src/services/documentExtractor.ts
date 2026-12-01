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

async function fileToBase64Payload(file: File): Promise<{ mimeType: string; base64Data: string }> {
  const rawType = (file.type || '').toLowerCase();
  const mimeType =
    rawType ||
    (file.name.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : file.name.toLowerCase().endsWith('.png')
      ? 'image/png'
      : file.name.toLowerCase().endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg');

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });

  const commaIdx = dataUrl.indexOf(',');
  const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return { mimeType, base64Data };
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

  const token = await user.getIdToken();
  const { mimeType, base64Data } = await fileToBase64Payload(params.file);

  const response = await fetch('/api/extract-document', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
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
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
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
  };

  if (!response.ok) {
    throw new Error(payload.error || `Document extraction failed (${response.status})`);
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
