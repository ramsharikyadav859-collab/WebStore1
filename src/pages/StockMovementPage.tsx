import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownToLine, ArrowUpFromLine, Camera, CheckCircle2, ClipboardCheck, Trash2 } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { DataTableShell } from '../components/DataTableShell';
import { DocumentCaptureModal } from '../components/DocumentCaptureModal';
import type { ExtractedDocumentResult } from '../services/documentExtractor';
import { recordStockMovement } from '../services/firestoreService';
import type { StockTxType } from '../types/models';
import { formatIndianDate, formatINR, formatQty, getTodayISO, round2 } from '../utils/formatters';

interface ChallanDraftRow {
  itemId: string;
  detectedName: string;
  quantity: string;
  unitRate: string;
  remarks: string;
}

export function StockMovementPage({ mode }: { mode: 'in' | 'out' }) {
  const { userProfile, items, stockTransactions, indents, dataLoading, t, pushToast } = useApp();
  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const openIndents = useMemo(
    () => indents.filter((ind) => ind.status === 'pending' || ind.status === 'partial'),
    [indents]
  );

  const [itemId, setItemId] = useState('');
  const [txType, setTxType] = useState<StockTxType>(mode === 'in' ? 'stock_in' : 'stock_out');
  const [quantity, setQuantity] = useState('');
  const [unitRate, setUnitRate] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [department, setDepartment] = useState(mode === 'in' ? 'Central Store' : 'Main Kitchen');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [page, setPage] = useState(1);

  // Bill / Challan capture state for Stock In
  const [captureOpen, setCaptureOpen] = useState(false);
  const [challanRows, setChallanRows] = useState<ChallanDraftRow[]>([]);
  const [challanRefInfo, setChallanRefInfo] = useState('');
  const [batchSubmitting, setBatchSubmitting] = useState(false);

  const selectedItem = activeItems.find((i) => i.itemId === itemId);

  const filteredTransactions = useMemo(() => {
    const allowed: StockTxType[] =
      mode === 'in' ? ['stock_in', 'purchase', 'adjustment'] : ['stock_out', 'wastage'];
    return stockTransactions.filter((tx) => allowed.includes(tx.type));
  }, [stockTransactions, mode]);

  const paged = useMemo(() => {
    const start = (page - 1) * 12;
    return filteredTransactions.slice(start, start + 12);
  }, [filteredTransactions, page]);

  const handleChallanExtracted = (result: ExtractedDocumentResult) => {
    if (result.documentDate) setDate(result.documentDate);
    const refParts: string[] = [];
    if (result.invoiceNumber) refParts.push(`Challan/Bill #${result.invoiceNumber}`);
    if (result.supplierName) refParts.push(result.supplierName);
    if (result.remarks) refParts.push(result.remarks);
    const joinedRef = refParts.join(' · ').slice(0, 350);
    setChallanRefInfo(joinedRef);
    if (joinedRef) setRemarks(joinedRef);

    const mapped: ChallanDraftRow[] = result.items.map((it) => ({
      itemId: it.matchedItemId,
      detectedName: it.rawName,
      quantity: String(it.quantity),
      unitRate: String(round2(it.rate)),
      remarks: it.remarks || joinedRef,
    }));
    setChallanRows(mapped);

    // If exactly 1 item matched, also prefill the single-item fast entry form
    if (mapped.length === 1 && mapped[0].itemId) {
      setItemId(mapped[0].itemId);
      setQuantity(mapped[0].quantity);
      setUnitRate(mapped[0].unitRate);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !selectedItem) return;
    setSubmitting(true);
    try {
      await recordStockMovement(userProfile, {
        itemId: selectedItem.itemId,
        type: mode === 'in' ? 'stock_in' : txType,
        quantity: Number(quantity),
        unitRate: unitRate ? Number(unitRate) : undefined,
        transactionDate: date,
        department,
        remarks,
      });
      pushToast({
        title: mode === 'in' ? 'Stock received' : 'Stock issued',
        description: `${quantity} ${selectedItem.unit} of ${selectedItem.name} recorded.`,
        variant: 'success',
      });
      setQuantity('');
      setRemarks('');
    } catch (err) {
      pushToast({
        title: 'Transaction failed',
        description: err instanceof Error ? err.message : 'Unable to record stock movement',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordAllChallanRows = async () => {
    if (!userProfile) return;
    const valid = challanRows.filter((r) => r.itemId && (Number(r.quantity) || 0) > 0);
    if (valid.length === 0) {
      pushToast({
        title: 'Match at least one item',
        description: 'Select the matching grocery item for extracted lines before recording Stock In.',
        variant: 'warning',
      });
      return;
    }

    setBatchSubmitting(true);
    let successCount = 0;
    const remainingRows: ChallanDraftRow[] = [];

    for (const row of challanRows) {
      const qty = Number(row.quantity) || 0;
      if (!row.itemId || qty <= 0) {
        remainingRows.push(row);
        continue;
      }
      try {
        await recordStockMovement(userProfile, {
          itemId: row.itemId,
          type: 'stock_in',
          quantity: qty,
          unitRate: row.unitRate ? Number(row.unitRate) : undefined,
          transactionDate: date,
          department,
          remarks: row.remarks || challanRefInfo,
        });
        successCount += 1;
      } catch (err) {
        remainingRows.push(row);
        pushToast({
          title: `Failed for ${row.detectedName || 'item'}`,
          description: err instanceof Error ? err.message : 'Error recording movement',
          variant: 'error',
        });
      }
    }

    setBatchSubmitting(false);
    setChallanRows(remainingRows);

    if (successCount > 0) {
      pushToast({
        title: `Recorded ${successCount} Stock In entr${successCount === 1 ? 'y' : 'ies'}`,
        description:
          remainingRows.length > 0
            ? `${remainingRows.length} unmatched or failed row(s) left for review.`
            : 'All challan items added to inventory and daily stock register.',
        variant: 'success',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            {mode === 'in' ? (
              <ArrowDownToLine className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <ArrowUpFromLine className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            )}
            {mode === 'in' ? t.nav.stockIn : t.nav.stockOut}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {mode === 'in'
              ? 'Record incoming pantry deliveries, transfers, and direct stock receipts or scan a delivery challan/bill.'
              : 'Issue kitchen ingredients by department or log daily spoilage and wastage.'}
          </p>
        </div>

        {mode === 'in' && (
          <button
            type="button"
            onClick={() => setCaptureOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg whitespace-nowrap shrink-0"
          >
            <Camera className="w-4 h-4" />
            Upload Bill / Challan (Excel / PDF / Photo)
          </button>
        )}
      </div>

      {/* Pending User Indents Callout (Stock Out) */}
      {mode === 'out' && openIndents.length > 0 && (
        <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200">
            <ClipboardCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>{openIndents.length}</strong> open department requirement indent(s) awaiting Storekeeper issue.
            </span>
          </div>
          <Link
            to="/indents"
            className="px-3.5 py-1.5 font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90"
          >
            Review &amp; Issue Indents
          </Link>
        </div>
      )}

      {/* Extracted Challan / Bill Batch Review Panel (Stock In) */}
      {mode === 'in' && challanRows.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Extracted Bill / Challan Items ({challanRows.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {challanRefInfo ? `${challanRefInfo} · ` : ''}Verify matched items, quantities, and rates before recording Stock In.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setChallanRows([])}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={batchSubmitting}
                onClick={() => void handleRecordAllChallanRows()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {batchSubmitting ? 'Recording...' : 'Record All Matched Stock In'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="px-3 py-2 font-semibold">Grocery Item</th>
                  <th className="px-3 py-2 font-semibold w-28">Qty</th>
                  <th className="px-3 py-2 font-semibold w-28">Rate (₹)</th>
                  <th className="px-3 py-2 font-semibold">Remarks</th>
                  <th className="px-3 py-2 font-semibold text-right w-32">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {challanRows.map((row, idx) => {
                  const matched = activeItems.find((i) => i.itemId === row.itemId);
                  return (
                    <tr key={idx}>
                      <td className="px-3 py-2 min-w-[220px]">
                        <select
                          value={row.itemId}
                          onChange={(e) => {
                            const found = activeItems.find((i) => i.itemId === e.target.value);
                            setChallanRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? {
                                      ...r,
                                      itemId: e.target.value,
                                      unitRate:
                                        Number(r.unitRate) > 0
                                          ? r.unitRate
                                          : found
                                          ? String(found.lastPurchaseRate || found.currentMarketRate)
                                          : '0',
                                    }
                                  : r
                              )
                            );
                          }}
                          className={`w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border rounded ${
                            row.itemId
                              ? 'border-slate-200 dark:border-slate-700'
                              : 'border-amber-400 dark:border-amber-600'
                          }`}
                        >
                          <option value="">Select matching item...</option>
                          {activeItems.map((it) => (
                            <option key={it.itemId} value={it.itemId}>
                              {it.name} ({it.unit})
                            </option>
                          ))}
                        </select>
                        {row.detectedName && (
                          <p className={`text-[11px] mt-0.5 ${row.itemId ? 'text-slate-400' : 'text-amber-600 dark:text-amber-400'}`}>
                            Scanned: {row.detectedName}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={row.quantity}
                          onChange={(e) =>
                            setChallanRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                        />
                        {matched && <span className="text-[10px] text-slate-400">{matched.unit}</span>}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.unitRate}
                          onChange={(e) =>
                            setChallanRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, unitRate: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          value={row.remarks}
                          onChange={(e) =>
                            setChallanRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, remarks: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                        />
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (row.itemId) setItemId(row.itemId);
                            setQuantity(row.quantity);
                            setUnitRate(row.unitRate);
                            setRemarks(row.remarks);
                          }}
                          className="text-amber-700 dark:text-amber-400 hover:underline mr-2.5 font-medium"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => setChallanRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 align-middle"
                          aria-label="Remove extracted row"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Fast Entry Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs"
      >
        <div className="lg:col-span-2">
          <label className="block font-medium mb-1">Grocery Item *</label>
          <select
            required
            value={itemId}
            onChange={(e) => {
              setItemId(e.target.value);
              const found = activeItems.find((i) => i.itemId === e.target.value);
              if (found) setUnitRate(String(found.lastPurchaseRate || found.currentMarketRate));
            }}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <option value="">Select Grocery Item...</option>
            {activeItems.map((it) => (
              <option key={it.itemId} value={it.itemId}>
                {it.name} ({it.itemCode}) — Avail: {formatQty(it.currentStock)} {it.unit}
              </option>
            ))}
          </select>
        </div>

        {mode === 'out' && (
          <div>
            <label className="block font-medium mb-1">Movement Type *</label>
            <select
              value={txType}
              onChange={(e) => setTxType(e.target.value as StockTxType)}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              <option value="stock_out">Kitchen Consumption (Stock Out)</option>
              <option value="wastage">Spoilage / Wastage</option>
            </select>
          </div>
        )}

        <div>
          <label className="block font-medium mb-1">
            Quantity {selectedItem ? `(${selectedItem.unit})` : ''} *
          </label>
          <input
            type="number"
            required
            min="0.01"
            step="0.01"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="0.00"
            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
          />
        </div>

        <div>
          <label className="block font-medium mb-1">Unit Rate (₹)</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={unitRate}
            onChange={(e) => setUnitRate(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
          />
        </div>

        <div>
          <label className="block font-medium mb-1">{t.common.date} *</label>
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
          />
        </div>

        <div>
          <label className="block font-medium mb-1">Kitchen / Department</label>
          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <option value="Central Store">Central Store</option>
            <option value="Main Kitchen">Main Kitchen</option>
            <option value="Tandoor & Curry">Tandoor &amp; Curry</option>
            <option value="Bakery & Pastry">Bakery &amp; Pastry</option>
            <option value="Banquet Kitchen">Banquet Kitchen</option>
            <option value="Room Service">Room Service</option>
          </select>
        </div>

        <div className="lg:col-span-2">
          <label className="block font-medium mb-1">{t.common.remarks}</label>
          <input
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Shift note, chef requisition #, or challan number..."
            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
          />
        </div>

        <div className="lg:col-span-4 flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {selectedItem ? (
              <span>
                Current Balance:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatQty(selectedItem.currentStock)} {selectedItem.unit}
                </strong>
              </span>
            ) : (
              'Select an item to view current stock balance'
            )}
          </div>
          <button
            type="submit"
            disabled={submitting || !selectedItem}
            className="px-5 py-2 bg-slate-900 dark:bg-amber-600 text-white font-medium rounded-lg hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? 'Recording...' : mode === 'in' ? 'Record Stock In' : 'Record Stock Out'}
          </button>
        </div>
      </form>

      {/* Recent Ledger Table */}
      <DataTableShell
        loading={dataLoading}
        isEmpty={filteredTransactions.length === 0}
        emptyTitle="No transactions recorded yet"
        emptyDescription="Submit the form above to record stock movements atomically."
        page={page}
        pageSize={12}
        totalItems={filteredTransactions.length}
        onPageChange={setPage}
      >
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-4 py-3 font-semibold">Date</th>
              <th className="px-4 py-3 font-semibold">Item</th>
              <th className="px-4 py-3 font-semibold">Type</th>
              <th className="px-4 py-3 font-semibold text-right">Qty</th>
              <th className="px-4 py-3 font-semibold text-right">Prev Stock</th>
              <th className="px-4 py-3 font-semibold text-right">New Stock</th>
              <th className="px-4 py-3 font-semibold text-right">Value</th>
              <th className="px-4 py-3 font-semibold">Department · Staff</th>
              <th className="px-4 py-3 font-semibold">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {paged.map((tx) => (
              <tr key={tx.transactionId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">
                  {formatIndianDate(tx.transactionDate)}
                </td>
                <td className="px-4 py-2.5 font-medium">{tx.itemName}</td>
                <td className="px-4 py-2.5 uppercase font-medium">
                  <span
                    className={
                      tx.type === 'wastage'
                        ? 'text-red-600 dark:text-red-400'
                        : mode === 'in'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {tx.type.replace('_', ' ')}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                  {formatQty(tx.quantity)} {tx.unit}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                  {formatQty(tx.previousStock)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">
                  {formatQty(tx.newStock)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(tx.totalValue)}</td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                  {tx.department || '—'} · {tx.createdByName}
                </td>
                <td className="px-4 py-2.5 text-slate-500 max-w-[200px] truncate">{tx.remarks || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableShell>

      <DocumentCaptureModal
        open={captureOpen}
        mode="challan"
        title="Upload or Capture Bill / Delivery Challan for Stock In"
        subtitle="Upload an Excel/CSV sheet (.xlsx, .xls, .csv), PDF, or photo of a bill/challan to auto-fill incoming items, quantities, and rates."
        onClose={() => setCaptureOpen(false)}
        onExtracted={(result) => handleChallanExtracted(result)}
      />
    </div>
  );
}
