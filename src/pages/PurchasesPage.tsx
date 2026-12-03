import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Camera, CheckCircle2, ExternalLink, FileUp, PackageX, Plus, ReceiptText, Trash2, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { DataTableShell } from '../components/DataTableShell';
import { DocumentCaptureModal } from '../components/DocumentCaptureModal';
import type { DocumentExtractionMode, ExtractedDocumentResult } from '../services/documentExtractor';
import {
  confirmDraftPurchase,
  createPurchaseWithItems,
  updateOrderListStatus,
  updatePurchasePayment,
  uploadPurchaseInvoiceFile,
  type PurchaseLineInput,
} from '../services/firestoreService';
import type { PaymentStatus, Purchase } from '../types/models';
import { formatIndianDate, formatINR, getTodayISO, round2 } from '../utils/formatters';

interface DraftLine {
  itemId: string;
  detectedName?: string;
  quantity: string;
  rate: string;
  discountPct: string;
  gstPct: string;
  remarks: string;
}

export function PurchasesPage() {
  const {
    userProfile,
    hotel,
    suppliers,
    items,
    purchases,
    purchaseItems,
    orderLists,
    dataLoading,
    canConfirmPurchase,
    t,
    pushToast,
  } = useApp();

  const location = useLocation();
  const navigate = useNavigate();

  const [modalOpen, setModalOpen] = useState(false);
  const [captureMode, setCaptureMode] = useState<DocumentExtractionMode | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'confirmed'>('all');
  const [page, setPage] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [linkedOrderListId, setLinkedOrderListId] = useState<string>('');

  // Purchase form
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(getTodayISO());
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('pending');
  const [remarks, setRemarks] = useState('');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([
    { itemId: '', quantity: '1', rate: '0', discountPct: '0', gstPct: '5', remarks: '' },
  ]);

  const activeSuppliers = useMemo(() => suppliers.filter((s) => s.isActive), [suppliers]);
  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const outOfStockItems = useMemo(() => activeItems.filter((i) => i.currentStock <= 0), [activeItems]);

  useEffect(() => {
    const state = location.state as {
      orderListId?: string;
      supplierId?: string;
      remarks?: string;
      prefillLines?: Array<{ itemId: string; quantity: number; rate?: number; remarks?: string }>;
    } | null;

    if (state && state.prefillLines && state.prefillLines.length > 0 && canConfirmPurchase) {
      setModalOpen(true);
      if (state.orderListId) setLinkedOrderListId(state.orderListId);
      if (state.supplierId) setSupplierId(state.supplierId);
      if (state.remarks) setRemarks(state.remarks.slice(0, 480));
      if (!invoiceNumber.trim()) {
        setInvoiceNumber(`PO-${getTodayISO().replace(/-/g, '')}`);
      }
      setLines(
        state.prefillLines.map((pl) => {
          const matched = activeItems.find((i) => i.itemId === pl.itemId);
          return {
            itemId: pl.itemId,
            quantity: String(Math.max(0.01, round2(pl.quantity))),
            rate: String(round2(pl.rate ?? (matched?.lastPurchaseRate || matched?.currentMarketRate || 0))),
            discountPct: '0',
            gstPct: '5',
            remarks: pl.remarks || '',
          };
        })
      );
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate, canConfirmPurchase, activeItems, invoiceNumber]);

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchases.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (q && !p.invoiceNumber.toLowerCase().includes(q) && !p.supplierName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [purchases, search, statusFilter]);

  const pagedPurchases = useMemo(() => {
    const start = (page - 1) * 10;
    return filteredPurchases.slice(start, start + 10);
  }, [filteredPurchases, page]);

  const totals = useMemo(() => {
    let subtotal = 0;
    let discount = 0;
    let gst = 0;
    lines.forEach((l) => {
      const qty = Math.max(0, Number(l.quantity) || 0);
      const rate = Math.max(0, Number(l.rate) || 0);
      const gross = qty * rate;
      const d = (gross * Math.max(0, Math.min(100, Number(l.discountPct) || 0))) / 100;
      const taxable = gross - d;
      const g = (taxable * Math.max(0, Math.min(100, Number(l.gstPct) || 0))) / 100;
      subtotal += gross;
      discount += d;
      gst += g;
    });
    return {
      subtotal: round2(subtotal),
      discount: round2(discount),
      gst: round2(gst),
      total: round2(subtotal - discount + gst),
    };
  }, [lines]);

  const addLine = () => {
    setLines((prev) => [...prev, { itemId: '', quantity: '1', rate: '0', discountPct: '0', gstPct: '5', remarks: '' }]);
  };

  const removeLine = (idx: number) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const updateLine = (idx: number, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const handleDocumentExtracted = (result: ExtractedDocumentResult, file: File) => {
    const mode = captureMode;
    setModalOpen(true);

    if (result.supplierId) {
      setSupplierId(result.supplierId);
    }
    if (result.invoiceNumber) {
      setInvoiceNumber(result.invoiceNumber);
    } else if (mode === 'requirement_list' && !invoiceNumber.trim()) {
      setInvoiceNumber(`REQ-${getTodayISO().replace(/-/g, '')}`);
    }
    if (result.documentDate) {
      setPurchaseDate(result.documentDate);
    }

    const noteParts: string[] = [];
    if (!result.supplierId && result.supplierName) {
      noteParts.push(`Vendor: ${result.supplierName}`);
    }
    if (result.department) {
      noteParts.push(`Dept: ${result.department}`);
    }
    if (result.remarks) {
      noteParts.push(result.remarks);
    }
    if (noteParts.length > 0) {
      setRemarks(noteParts.join(' · ').slice(0, 480));
    }

    if (mode === 'bill') {
      setInvoiceFile(file);
    }

    if (result.items.length > 0) {
      setLines(
        result.items.map((it) => ({
          itemId: it.matchedItemId,
          detectedName: it.rawName,
          quantity: String(it.quantity),
          rate: String(round2(it.rate)),
          discountPct: String(it.discountPct),
          gstPct: String(it.gstPct || (mode === 'requirement_list' ? 5 : 0)),
          remarks: it.remarks,
        }))
      );
    }

    if (!result.supplierId && result.supplierName) {
      pushToast({
        title: 'Select supplier to complete entry',
        description: `Detected "${result.supplierName}" on the document — choose the matching supplier from the dropdown.`,
        variant: 'info',
      });
    }
  };

  const handleCreatePurchase = async (confirmImmediately: boolean) => {
    if (!userProfile) return;
    const supplier = activeSuppliers.find((s) => s.supplierId === supplierId);
    if (!supplier) {
      pushToast({ title: 'Select a supplier', variant: 'warning' });
      return;
    }
    if (!invoiceNumber.trim()) {
      pushToast({ title: 'Enter invoice number', variant: 'warning' });
      return;
    }

    const validLines: PurchaseLineInput[] = [];
    for (const l of lines) {
      const item = activeItems.find((i) => i.itemId === l.itemId);
      const qty = Number(l.quantity) || 0;
      if (!item || qty <= 0) continue;
      validLines.push({
        item,
        quantity: qty,
        rate: Number(l.rate) || 0,
        discountPct: Number(l.discountPct) || 0,
        gstPct: Number(l.gstPct) || 0,
        remarks: l.remarks,
      });
    }

    if (validLines.length === 0) {
      pushToast({ title: 'Add at least one valid item line', variant: 'warning' });
      return;
    }

    setSubmitting(true);
    try {
      let invoiceUrl = '';
      let invoiceFileName = '';
      if (invoiceFile) {
        const uploaded = await uploadPurchaseInvoiceFile(`inv_${Date.now()}`, invoiceFile);
        invoiceUrl = uploaded.url;
        invoiceFileName = uploaded.fileName;
        if (uploaded.storageWarning) {
          pushToast({ title: 'Invoice upload note', description: uploaded.storageWarning, variant: 'warning' });
        }
      }

      await createPurchaseWithItems(userProfile, {
        supplier,
        invoiceNumber: invoiceNumber.trim(),
        purchaseDate,
        paymentStatus,
        confirmImmediately,
        invoiceUrl,
        invoiceFileName,
        remarks,
        lines: validLines,
        priceHikeThresholdPct: hotel?.priceHikeThresholdPct ?? 5,
      });

      if (confirmImmediately && linkedOrderListId) {
        const linked = orderLists.find((o) => o.orderListId === linkedOrderListId);
        if (linked && (linked.status === 'pending_manager' || linked.status === 'ordered')) {
          await updateOrderListStatus(userProfile, linked, 'purchased', { targetSupplier: supplier });
        }
      }

      pushToast({
        title: confirmImmediately ? 'Purchase confirmed & stock updated' : 'Purchase saved as draft',
        description: `Invoice ${invoiceNumber} (${formatINR(totals.total)})`,
        variant: 'success',
      });
      setModalOpen(false);
      setLinkedOrderListId('');
      setInvoiceNumber('');
      setRemarks('');
      setInvoiceFile(null);
      setLines([{ itemId: '', quantity: '1', rate: '0', discountPct: '0', gstPct: '5', remarks: '' }]);
    } catch (err) {
      pushToast({
        title: 'Purchase failed',
        description: err instanceof Error ? err.message : 'Unable to create purchase',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDraft = async (purchase: Purchase) => {
    if (!userProfile) return;
    const pLines = purchaseItems.filter((pi) => pi.purchaseId === purchase.purchaseId);
    try {
      await confirmDraftPurchase(userProfile, purchase, pLines, hotel?.priceHikeThresholdPct ?? 5);
      pushToast({ title: `Purchase ${purchase.invoiceNumber} confirmed`, variant: 'success' });
    } catch (err) {
      pushToast({ title: 'Confirmation failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{t.purchases.title}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Inventory updates atomically only upon confirmed purchase transactions.
          </p>
        </div>
        {canConfirmPurchase && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCaptureMode('bill')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ReceiptText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              Upload / Scan Bill (Excel / PDF)
            </button>
            <button
              type="button"
              onClick={() => setCaptureMode('requirement_list')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Camera className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Requirement List (Photo / Excel)
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {t.purchases.newPurchase}
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search by invoice number or supplier..."
          className="flex-1 min-w-[200px] px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
        />
        <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['all', 'confirmed', 'draft'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`px-3 py-1 text-xs font-medium rounded-md capitalize ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <DataTableShell
        loading={dataLoading}
        isEmpty={filteredPurchases.length === 0}
        emptyTitle="No purchases recorded yet"
        emptyDescription="Create a supplier purchase invoice to track GST, discounts, and stock replenishment."
        page={page}
        pageSize={10}
        totalItems={filteredPurchases.length}
        onPageChange={setPage}
      >
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-4 py-3 font-semibold">Date</th>
              <th className="px-4 py-3 font-semibold">Invoice #</th>
              <th className="px-4 py-3 font-semibold">Supplier</th>
              <th className="px-4 py-3 font-semibold text-right">Items</th>
              <th className="px-4 py-3 font-semibold text-right">GST</th>
              <th className="px-4 py-3 font-semibold text-right">Net Total</th>
              <th className="px-4 py-3 font-semibold">Payment</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {pagedPurchases.map((p) => (
              <tr key={p.purchaseId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">
                  {formatIndianDate(p.purchaseDate)}
                </td>
                <td className="px-4 py-2.5 font-mono font-medium">
                  {p.invoiceNumber}
                  {p.invoiceUrl && (
                    <a
                      href={p.invoiceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 ml-2 text-amber-700 dark:text-amber-400 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {!p.invoiceUrl && p.invoiceFileName && (
                    <span className="block text-[10px] text-slate-400">{p.invoiceFileName}</span>
                  )}
                </td>
                <td className="px-4 py-2.5">{p.supplierName}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">{p.itemCount}</td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                  {formatINR(p.gstAmount)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                  {formatINR(p.totalAmount)}
                </td>
                <td className="px-4 py-2.5">
                  {canConfirmPurchase ? (
                    <select
                      value={p.paymentStatus}
                      onChange={(e) =>
                        void updatePurchasePayment(
                          userProfile!,
                          p.purchaseId,
                          e.target.value as PaymentStatus,
                          p.remarks
                        )
                      }
                      className="px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[11px] capitalize"
                    >
                      <option value="pending">Pending</option>
                      <option value="partial">Partial</option>
                      <option value="paid">Paid</option>
                    </select>
                  ) : (
                    <span className="capitalize">{p.paymentStatus}</span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={`font-medium uppercase ${
                      p.status === 'confirmed'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : p.status === 'draft'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-600'
                    }`}
                  >
                    {p.status}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right">
                  {p.status === 'draft' && canConfirmPurchase && (
                    <button
                      type="button"
                      onClick={() => void handleConfirmDraft(p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded text-[11px] font-medium hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Confirm
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableShell>

      {/* New Purchase Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4">
          <div className="w-full max-w-4xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {/* Pinned Modal Header */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-semibold">{t.purchases.newPurchase}</h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  ({lines.length} {lines.length === 1 ? 'item' : 'items'})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {outOfStockItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLines(
                        outOfStockItems.map((it) => ({
                          itemId: it.itemId,
                          quantity: String(Math.max(1, round2(it.minimumStock || 10))),
                          rate: String(round2(it.lastPurchaseRate || it.currentMarketRate)),
                          discountPct: '0',
                          gstPct: '5',
                          remarks: 'Out-of-stock replenishment',
                        }))
                      );
                      if (!remarks) setRemarks('Out-of-stock emergency replenishment');
                      pushToast({
                        title: `Loaded ${outOfStockItems.length} out-of-stock item(s)`,
                        variant: 'info',
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 rounded-lg hover:opacity-90"
                  >
                    <PackageX className="w-3.5 h-3.5" />
                    Load Out-of-Stock ({outOfStockItems.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCaptureMode('bill')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-amber-500"
                >
                  <ReceiptText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Auto-Fill from Bill
                </button>
                <button
                  type="button"
                  onClick={() => setCaptureMode('requirement_list')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:border-emerald-500"
                >
                  <Camera className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Scan Requirement List
                </button>
                <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600 ml-1">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Form Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">{t.purchases.supplier} *</label>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="">Select Supplier</option>
                    {activeSuppliers.map((s) => (
                      <option key={s.supplierId} value={s.supplierId}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">{t.purchases.invoiceNo} *</label>
                  <input
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    placeholder="INV-2026-001"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t.purchases.purchaseDate} *</label>
                  <input
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t.purchases.paymentStatus}</label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="pending">Pending</option>
                    <option value="partial">Partial</option>
                    <option value="paid">Paid</option>
                  </select>
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Invoice Line Items</h3>
                  <button
                    type="button"
                    onClick={addLine}
                    className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
                  >
                    + Add Line
                  </button>
                </div>
                <div className="max-h-[42dvh] min-h-[140px] overflow-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="px-2.5 py-2">Item</th>
                        <th className="px-2.5 py-2 w-20">Qty</th>
                        <th className="px-2.5 py-2 w-24">Rate (₹)</th>
                        <th className="px-2.5 py-2 w-20">Disc %</th>
                        <th className="px-2.5 py-2 w-20">GST %</th>
                        <th className="px-2.5 py-2 text-right">Total (₹)</th>
                        <th className="px-2 py-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {lines.map((line, idx) => {
                        const item = activeItems.find((i) => i.itemId === line.itemId);
                        const qty = Number(line.quantity) || 0;
                        const rate = Number(line.rate) || 0;
                        const disc = (qty * rate * (Number(line.discountPct) || 0)) / 100;
                        const taxable = qty * rate - disc;
                        const gst = (taxable * (Number(line.gstPct) || 0)) / 100;
                        const lineTotal = round2(taxable + gst);
                        return (
                          <tr key={idx}>
                            <td className="px-2 py-2 min-w-[200px]">
                              <select
                                value={line.itemId}
                                onChange={(e) => {
                                  const found = activeItems.find((i) => i.itemId === e.target.value);
                                  updateLine(idx, {
                                    itemId: e.target.value,
                                    rate: found ? String(found.lastPurchaseRate || found.currentMarketRate) : '0',
                                  });
                                }}
                                className={`w-full px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border rounded ${
                                  !line.itemId && line.detectedName
                                    ? 'border-amber-400 dark:border-amber-600'
                                    : 'border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                <option value="">Select Item...</option>
                                {activeItems.map((it) => (
                                  <option key={it.itemId} value={it.itemId}>
                                    {it.name} ({it.unit})
                                  </option>
                                ))}
                              </select>
                              {line.detectedName && (
                                <span
                                  className={`block text-[10px] mt-0.5 ${
                                    line.itemId ? 'text-slate-400' : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  Scanned: {line.detectedName}
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={line.quantity}
                                onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                                className="w-full px-2 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                              />
                              {item && <span className="text-[10px] text-slate-400">{item.unit}</span>}
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={line.rate}
                                onChange={(e) => updateLine(idx, { rate: e.target.value })}
                                className="w-full px-2 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.1"
                                value={line.discountPct}
                                onChange={(e) => updateLine(idx, { discountPct: e.target.value })}
                                className="w-full px-2 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.1"
                                value={line.gstPct}
                                onChange={(e) => updateLine(idx, { gstPct: e.target.value })}
                                className="w-full px-2 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold">
                              {formatINR(lineTotal)}
                            </td>
                            <td className="px-2 py-2">
                              <button
                                type="button"
                                onClick={() => removeLine(idx)}
                                className="text-slate-400 hover:text-red-600"
                                aria-label="Remove line"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={addLine}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Another Item
                  </button>
                </div>
              </div>

              {/* Invoice Upload & Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-3">
                  <div>
                    <label className="block font-medium mb-1">{t.purchases.uploadInvoice}</label>
                    <label className="flex items-center gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:border-amber-500">
                      <FileUp className="w-4 h-4 text-slate-500" />
                      <span className="truncate">{invoiceFile ? invoiceFile.name : 'Choose PDF, Excel, or Image file...'}</span>
                      <input
                        type="file"
                        accept=".pdf,.xlsx,.xls,.csv,image/*"
                        onChange={(e) => {
                          setInvoiceFile(e.target.files?.[0] || null);
                          e.currentTarget.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">{t.common.remarks}</label>
                    <input
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Delivery quality notes, challan number..."
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-1.5 font-mono tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Subtotal:</span>
                    <span>{formatINR(totals.subtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Discount:</span>
                    <span className="text-emerald-600">-{formatINR(totals.discount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">GST Tax:</span>
                    <span>+{formatINR(totals.gst)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-700 text-sm font-bold">
                    <span>Grand Total:</span>
                    <span>{formatINR(totals.total)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Pinned Modal Footer */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 text-xs">
              <div className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                Total: {formatINR(totals.total)}
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCreatePurchase(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 dark:bg-slate-700 text-white font-medium disabled:opacity-50"
                >
                  {t.purchases.saveDraft}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCreatePurchase(true)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium disabled:opacity-50"
                >
                  {submitting ? 'Processing...' : t.purchases.confirmPurchase}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <DocumentCaptureModal
        open={captureMode !== null}
        mode={captureMode || 'bill'}
        title={
          captureMode === 'requirement_list'
            ? 'Upload or Capture Kitchen Requirement List'
            : 'Upload or Capture Supplier Bill'
        }
        subtitle={
          captureMode === 'requirement_list'
            ? 'Upload an Excel/CSV sheet, PDF, or photo of a requirement list to pre-fill items and quantities into New Purchase Entry.'
            : 'Upload an Excel/CSV bill (.xlsx, .xls, .csv), PDF, or photo to auto-fill supplier, invoice number, items, quantities, and rates.'
        }
        onClose={() => setCaptureMode(null)}
        onExtracted={handleDocumentExtracted}
      />
    </div>
  );
}
