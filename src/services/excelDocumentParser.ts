import * as XLSX from 'xlsx';
import {
  convertToCatalogUnit,
  matchCatalogItem,
  matchSupplier,
  normalizeUnit,
  type DocumentExtractionMode,
  type ExtractedDocumentLine,
  type ExtractedDocumentResult,
} from './documentExtractor';
import type { GroceryItem, Supplier } from '../types/models';

const EXCEL_MIME_SET = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'application/csv',
]);

export function isExcelSpreadsheetFile(file: File): boolean {
  const mime = (file.type || '').split(';')[0].toLowerCase().trim();
  if (EXCEL_MIME_SET.has(mime)) return true;
  const name = (file.name || '').toLowerCase();
  return name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv');
}

function normalizeHeaderKey(val: unknown): string {
  return String(val ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseNumericCell(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '')
    .replace(/[₹$,%\s]/g, '')
    .replace(/^(rs\.?|inr)\s*/i, '')
    .trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function parseExcelDateCell(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';

  if (typeof val === 'number' && val > 20000 && val < 90000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const mm = String(parsed.m).padStart(2, '0');
      const dd = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${mm}-${dd}`;
    }
  }

  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const yearRaw = Number(dmy[3]);
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsedTs = Date.parse(s);
  if (!Number.isNaN(parsedTs)) {
    const dt = new Date(parsedTs);
    if (dt.getFullYear() >= 2000 && dt.getFullYear() <= 2100) {
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const dd = String(dt.getDate()).padStart(2, '0');
      return `${dt.getFullYear()}-${mm}-${dd}`;
    }
  }

  return '';
}

const HEADER_ALIASES = {
  itemCode: ['itemcode', 'code', 'sku', 'itemid', 'hsn', 'hsncode'],
  itemName: [
    'itemname',
    'item',
    'name',
    'particulars',
    'description',
    'itemdescription',
    'product',
    'productname',
    'groceryitem',
    'material',
    'materialname',
  ],
  quantity: ['qty', 'quantity', 'receivedqty', 'recqty', 'orderqty', 'reqqty', 'count', 'weight', 'wt'],
  unit: ['unit', 'uom', 'measure', 'packunit', 'packing'],
  rate: ['rate', 'unitrate', 'price', 'unitprice', 'purchaserate', 'basicrate', 'cost', 'mrp'],
  lineTotal: ['total', 'amount', 'linetotal', 'netamount', 'taxablevalue', 'value', 'gross', 'amt'],
  discountPct: ['discount', 'disc', 'discountpct', 'discpct', 'discpercent'],
  gstPct: ['gst', 'gstpct', 'tax', 'taxpct', 'gstpercent'],
  remarks: ['remarks', 'remark', 'note', 'notes'],
  supplier: ['supplier', 'suppliername', 'vendor', 'vendorname', 'party', 'partyname'],
  invoiceNumber: ['invoiceno', 'invoicenumber', 'billno', 'billnumber', 'challanno', 'challannumber', 'refno', 'voucherno'],
  documentDate: ['date', 'invoicedate', 'billdate', 'challandate', 'deliverydate', 'purchasedate'],
  department: ['department', 'dept', 'kitchen', 'section'],
};

interface DetectedColumns {
  headerRowIdx: number;
  cols: Partial<Record<keyof typeof HEADER_ALIASES, number>>;
}

function detectHeaderRow(rows: unknown[][]): DetectedColumns | null {
  const limit = Math.min(rows.length, 30);
  let best: DetectedColumns | null = null;
  let bestScore = 0;

  for (let r = 0; r < limit; r += 1) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    const cols: Partial<Record<keyof typeof HEADER_ALIASES, number>> = {};
    for (let c = 0; c < row.length; c += 1) {
      const key = normalizeHeaderKey(row[c]);
      if (!key) continue;

      for (const [field, aliases] of Object.entries(HEADER_ALIASES) as Array<
        [keyof typeof HEADER_ALIASES, string[]]
      >) {
        if (cols[field] === undefined && aliases.includes(key)) {
          cols[field] = c;
          break;
        }
      }
    }

    const hasName = cols.itemName !== undefined || cols.itemCode !== undefined;
    const score = Object.keys(cols).length + (cols.itemName !== undefined ? 2 : 0) + (cols.quantity !== undefined ? 1 : 0);

    if (hasName && Object.keys(cols).length >= 2 && score > bestScore) {
      best = { headerRowIdx: r, cols };
      bestScore = score;
    }
  }

  return best;
}

function extractTopBlockMetadata(rows: unknown[][], headerRowIdx: number): {
  supplierName: string;
  invoiceNumber: string;
  documentDate: string;
  department: string;
  remarks: string;
} {
  let supplierName = '';
  let invoiceNumber = '';
  let documentDate = '';
  let department = '';
  let remarks = '';

  for (let r = 0; r < headerRowIdx; r += 1) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    for (let c = 0; c < row.length; c += 1) {
      const rawCell = String(row[c] ?? '').trim();
      if (!rawCell) continue;

      // Support single cell "Label: Value" as well as [Label, Value] across adjacent cells
      let labelPart = rawCell;
      let inlineVal = '';
      const colonIdx = rawCell.indexOf(':');
      if (colonIdx > 0 && colonIdx < rawCell.length - 1) {
        labelPart = rawCell.slice(0, colonIdx).trim();
        inlineVal = rawCell.slice(colonIdx + 1).trim();
      }

      const normLabel = normalizeHeaderKey(labelPart);
      if (!normLabel) continue;

      let nextCellVal: unknown = inlineVal;
      if (!inlineVal) {
        for (let k = c + 1; k < Math.min(row.length, c + 4); k += 1) {
          const candidate = row[k];
          if (candidate !== null && candidate !== undefined && String(candidate).trim() !== '') {
            nextCellVal = candidate;
            break;
          }
        }
      }

      const nextStr = String(nextCellVal ?? '').trim();
      if (!nextStr) continue;

      if (!supplierName && ['supplier', 'suppliername', 'vendor', 'vendorname', 'party', 'partyname', 'ms', 'from'].includes(normLabel)) {
        supplierName = nextStr;
      } else if (
        !invoiceNumber &&
        ['invoiceno', 'invoicenumber', 'billno', 'billnumber', 'challanno', 'challannumber', 'refno', 'voucherno', 'documentno'].includes(normLabel)
      ) {
        invoiceNumber = nextStr;
      } else if (
        !documentDate &&
        ['date', 'invoicedate', 'billdate', 'challandate', 'deliverydate', 'purchasedate'].includes(normLabel)
      ) {
        documentDate = parseExcelDateCell(nextCellVal);
      } else if (!department && ['department', 'dept', 'kitchen', 'section'].includes(normLabel)) {
        department = nextStr;
      } else if (!remarks && ['remarks', 'remark', 'notes', 'note'].includes(normLabel)) {
        remarks = nextStr;
      }
    }
  }

  return { supplierName, invoiceNumber, documentDate, department, remarks };
}

function isSummaryOrFooterLabel(text: string): boolean {
  const norm = text.trim().toLowerCase();
  return /^(sub\s*total|subtotal|grand\s*total|total\s*(amount|value|qty)?|net\s*amount|round\s*off|cgst|sgst|igst|gst\s*total|tax\s*amount|thank\s*you|authorized\s*signatory)/i.test(
    norm
  );
}

export async function parseExcelDocument(params: {
  file: File;
  mode: DocumentExtractionMode;
  items: GroceryItem[];
  suppliers: Supplier[];
}): Promise<ExtractedDocumentResult> {
  const buffer = await params.file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });

  if (workbook.SheetNames.length === 0) {
    throw new Error('The uploaded Excel file has no sheets.');
  }

  const activeItems = params.items.filter((i) => i.isActive);
  const activeSuppliers = params.suppliers.filter((s) => s.isActive);

  let bestMeta = {
    supplierName: '',
    invoiceNumber: '',
    documentDate: '',
    department: '',
    remarks: '',
  };
  let grandTotal = 0;
  const parsedLines: ExtractedDocumentLine[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: true,
    });

    if (rows.length === 0) continue;

    const detected = detectHeaderRow(rows);
    if (!detected) continue;

    const topMeta = extractTopBlockMetadata(rows, detected.headerRowIdx);
    if (topMeta.supplierName && !bestMeta.supplierName) bestMeta.supplierName = topMeta.supplierName;
    if (topMeta.invoiceNumber && !bestMeta.invoiceNumber) bestMeta.invoiceNumber = topMeta.invoiceNumber;
    if (topMeta.documentDate && !bestMeta.documentDate) bestMeta.documentDate = topMeta.documentDate;
    if (topMeta.department && !bestMeta.department) bestMeta.department = topMeta.department;
    if (topMeta.remarks && !bestMeta.remarks) bestMeta.remarks = topMeta.remarks;

    const { cols } = detected;

    for (let r = detected.headerRowIdx + 1; r < rows.length; r += 1) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;

      const rawName = cols.itemName !== undefined ? String(row[cols.itemName] ?? '').trim() : '';
      const rawCode = cols.itemCode !== undefined ? String(row[cols.itemCode] ?? '').trim() : '';

      // Detect summary / grand total rows cleanly
      const firstNonEmpty = row.map((c) => String(c ?? '').trim()).find(Boolean) || '';
      if (isSummaryOrFooterLabel(rawName) || isSummaryOrFooterLabel(firstNonEmpty)) {
        if (cols.lineTotal !== undefined && /grand\s*total|net\s*amount|^total/i.test(rawName || firstNonEmpty)) {
          const gt = parseNumericCell(row[cols.lineTotal]);
          if (gt > 0) grandTotal = gt;
        }
        continue;
      }

      if (!rawName && !rawCode) continue;

      // Capture row-level header metadata if top block was omitted
      if (!bestMeta.supplierName && cols.supplier !== undefined) {
        const sVal = String(row[cols.supplier] ?? '').trim();
        if (sVal) bestMeta.supplierName = sVal;
      }
      if (!bestMeta.invoiceNumber && cols.invoiceNumber !== undefined) {
        const invVal = String(row[cols.invoiceNumber] ?? '').trim();
        if (invVal) bestMeta.invoiceNumber = invVal;
      }
      if (!bestMeta.documentDate && cols.documentDate !== undefined) {
        const dVal = parseExcelDateCell(row[cols.documentDate]);
        if (dVal) bestMeta.documentDate = dVal;
      }
      if (!bestMeta.department && cols.department !== undefined) {
        const deptVal = String(row[cols.department] ?? '').trim();
        if (deptVal) bestMeta.department = deptVal;
      }

      const rawQty = cols.quantity !== undefined ? parseNumericCell(row[cols.quantity]) : 1;
      const safeQty = rawQty > 0 ? rawQty : 1;
      const rawRate = cols.rate !== undefined ? parseNumericCell(row[cols.rate]) : 0;
      const rawLineTotal = cols.lineTotal !== undefined ? parseNumericCell(row[cols.lineTotal]) : 0;
      const discountPct =
        cols.discountPct !== undefined ? Math.max(0, Math.min(100, parseNumericCell(row[cols.discountPct]))) : 0;
      const gstPct = cols.gstPct !== undefined ? Math.max(0, Math.min(100, parseNumericCell(row[cols.gstPct]))) : 0;
      const rowRemarks = cols.remarks !== undefined ? String(row[cols.remarks] ?? '').trim() : '';

      // Match catalog item via itemCode first, then name
      const byCode = rawCode
        ? activeItems.find((it) => it.itemCode.toLowerCase() === rawCode.toLowerCase())
        : undefined;
      const matched = byCode || matchCatalogItem(rawName || rawCode, undefined, activeItems);

      const rawUnitStr = cols.unit !== undefined ? String(row[cols.unit] ?? '').trim() : '';
      const extractedUnit = normalizeUnit(rawUnitStr, matched?.unit || 'kg');
      const targetUnit = matched?.unit || extractedUnit;

      const { quantity, rate } = convertToCatalogUnit({
        rawQty: safeQty,
        extractedUnit,
        targetUnit,
        extractedRate: rawRate,
        lineTotal: rawLineTotal,
      });

      const fallbackRate =
        params.mode === 'requirement_list' && !matched
          ? 0
          : matched
          ? matched.lastPurchaseRate || matched.currentMarketRate || 0
          : 0;

      parsedLines.push({
        rawName: rawName || matched?.name || rawCode,
        matchedItemId: matched?.itemId || '',
        quantity,
        unit: targetUnit,
        rate: rate > 0 ? rate : fallbackRate,
        lineTotal: rawLineTotal,
        discountPct,
        gstPct,
        remarks: rowRemarks,
      });
    }

    if (parsedLines.length > 0) {
      break;
    }
  }

  if (parsedLines.length === 0) {
    throw new Error(
      'No line items detected in the spreadsheet. Include columns like "Item Name", "Qty", "Unit", and "Rate" (or download the sample template).'
    );
  }

  const matchedSup = matchSupplier(bestMeta.supplierName, activeSuppliers);

  return {
    supplierId: matchedSup?.supplierId || '',
    supplierName: matchedSup?.name || bestMeta.supplierName,
    invoiceNumber: bestMeta.invoiceNumber,
    documentDate: bestMeta.documentDate,
    department: bestMeta.department,
    grandTotal,
    remarks: bestMeta.remarks,
    items: parsedLines,
  };
}

export function downloadBillChallanExcelTemplate(mode: DocumentExtractionMode): void {
  const today = new Date().toISOString().slice(0, 10);
  const docLabel = mode === 'challan' ? 'Challan No' : mode === 'requirement_list' ? 'Req No' : 'Invoice No';

  const sheetRows: Array<Array<string | number>> = [
    ['Supplier', 'Royal Spice Traders', docLabel, mode === 'challan' ? 'CH-2026-101' : 'INV-2026-101'],
    ['Date', today, 'Department', mode === 'requirement_list' ? 'Main Kitchen' : 'Central Store'],
    [],
    ['Item Code', 'Item Name', 'Qty', 'Unit', 'Rate', 'Discount %', 'GST %', 'Total', 'Remarks'],
    ['', 'Basmati Rice', 25, 'kg', 95, 0, 5, 2493.75, 'Grade A aged'],
    ['', 'Red Onion', 40, 'kg', 32, 0, 0, 1280, 'Fresh medium size'],
    ['', 'Refined Sunflower Oil', 2, 'tin', 2150, 2, 5, 4424.7, '15L sealed tins'],
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  ws['!cols'] = [
    { wch: 12 },
    { wch: 24 },
    { wch: 10 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 14 },
    { wch: 22 },
  ];

  const wb = XLSX.utils.book_new();
  const sheetTitle = mode === 'challan' ? 'Delivery Challan' : mode === 'requirement_list' ? 'Requirement List' : 'Supplier Bill';
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  const fileName =
    mode === 'challan'
      ? 'delivery_challan_template.xlsx'
      : mode === 'requirement_list'
      ? 'requirement_list_template.xlsx'
      : 'supplier_bill_template.xlsx';
  XLSX.writeFile(wb, fileName);
}
