import React, { useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { DataTableShell } from '../components/DataTableShell';
import { recordStockMovement } from '../services/firestoreService';
import type { StockTxType } from '../types/models';
import { formatIndianDate, formatINR, formatQty, getTodayISO } from '../utils/formatters';

export function StockMovementPage({ mode }: { mode: 'in' | 'out' }) {
  const { userProfile, items, stockTransactions, dataLoading, t, pushToast } = useApp();
  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);

  const [itemId, setItemId] = useState('');
  const [txType, setTxType] = useState<StockTxType>(mode === 'in' ? 'stock_in' : 'stock_out');
  const [quantity, setQuantity] = useState('');
  const [unitRate, setUnitRate] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [department, setDepartment] = useState(mode === 'in' ? 'Central Store' : 'Main Kitchen');
  const [remarks, setRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [page, setPage] = useState(1);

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

  return (
    <div className="space-y-6">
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
            ? 'Record incoming pantry deliveries, transfers, and direct stock receipts.'
            : 'Issue kitchen ingredients by department or log daily spoilage and wastage.'}
        </p>
      </div>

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

        <div className={mode === 'in' ? 'lg:col-span-2' : 'lg:col-span-2'}>
          <label className="block font-medium mb-1">{t.common.remarks}</label>
          <input
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Shift note, chef requisition #, or reason..."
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
    </div>
  );
}
