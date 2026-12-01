import React, { useMemo, useState } from 'react';
import { AlertTriangle, Pencil, Plus, TrendingUp, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { PriceTrendLineChart, SimpleBarChart } from '../components/Charts';
import { DataTableShell } from '../components/DataTableShell';
import { recordManualPriceChange, updatePriceHistoryNotes } from '../services/firestoreService';
import type { PriceHistoryEntry } from '../types/models';
import { formatIndianDate, formatINR, getTodayISO } from '../utils/formatters';

export function PriceHistoryPage() {
  const { userProfile, hotel, items, suppliers, priceHistory, dataLoading, canEditMaster, t, pushToast } = useApp();
  const [itemFilter, setItemFilter] = useState('all');
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [addModal, setAddModal] = useState(false);
  const [editNoteEntry, setEditNoteEntry] = useState<PriceHistoryEntry | null>(null);
  const [noteForm, setNoteForm] = useState({ reason: '', managementNotes: '' });
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    itemId: '',
    supplierId: '',
    previousPrice: '',
    newPrice: '',
    changeDate: getTodayISO(),
    reason: '',
    managementNotes: '',
  });

  const filtered = useMemo(() => {
    return priceHistory.filter((ph) => {
      if (itemFilter !== 'all' && ph.itemId !== itemFilter) return false;
      if (alertsOnly && !ph.isAlertTriggered) return false;
      return true;
    });
  }, [priceHistory, itemFilter, alertsOnly]);

  const paged = useMemo(() => {
    const start = (page - 1) * 12;
    return filtered.slice(start, start + 12);
  }, [filtered, page]);

  // Price trend chart points for selected item or top alerted item
  const chartPoints = useMemo(() => {
    const targetItemId = itemFilter !== 'all' ? itemFilter : priceHistory[0]?.itemId;
    if (!targetItemId) return [];
    return [...priceHistory]
      .filter((ph) => ph.itemId === targetItemId)
      .sort((a, b) => a.changeDate.localeCompare(b.changeDate))
      .map((ph) => ({
        date: ph.changeDate,
        price: ph.newPrice,
        label: ph.itemName,
      }));
  }, [priceHistory, itemFilter]);

  // Monthly average % increase chart
  const monthlyHikeSummary = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    priceHistory.forEach((ph) => {
      const ym = ph.changeDate.slice(0, 7);
      const cur = map.get(ym) || { sum: 0, count: 0 };
      map.set(ym, { sum: cur.sum + ph.percentageIncreased, count: cur.count + 1 });
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([ym, agg]) => ({
        label: ym,
        value: Math.max(0, agg.sum / agg.count),
      }));
  }, [priceHistory]);

  const handleLogRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    const item = items.find((i) => i.itemId === form.itemId);
    if (!item) return;
    const sup = suppliers.find((s) => s.supplierId === form.supplierId);
    setSaving(true);
    try {
      await recordManualPriceChange(userProfile, {
        item,
        supplierId: sup?.supplierId || '',
        supplierName: sup?.name || item.preferredSupplierName || 'Market Benchmark',
        previousPrice: Number(form.previousPrice) || 0,
        newPrice: Number(form.newPrice) || 0,
        changeDate: form.changeDate,
        reason: form.reason,
        managementNotes: form.managementNotes,
        thresholdPct: hotel?.priceHikeThresholdPct ?? 5,
      });
      pushToast({ title: 'Price revision recorded', variant: 'success' });
      setAddModal(false);
    } catch (err) {
      pushToast({ title: 'Failed to log price revision', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !editNoteEntry) return;
    setSaving(true);
    try {
      await updatePriceHistoryNotes(userProfile, editNoteEntry, noteForm.reason, noteForm.managementNotes);
      pushToast({ title: 'Management notes updated', variant: 'success' });
      setEditNoteEntry(null);
    } catch (err) {
      pushToast({ title: 'Update failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-red-600 dark:text-red-400" />
            {t.nav.priceHistory}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Immutable historical price ledger with automatic alerts for hikes above {hotel?.priceHikeThresholdPct ?? 5}%.
          </p>
        </div>
        {canEditMaster && (
          <button
            type="button"
            onClick={() => setAddModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Log Price Change
          </button>
        )}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
            Item Rate Trajectory {chartPoints[0] ? `— ${chartPoints[0].label}` : ''}
          </h2>
          <PriceTrendLineChart points={chartPoints} />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Monthly Average Price Variance (%)
          </h2>
          <SimpleBarChart data={monthlyHikeSummary} valueType="percent" barColor="#dc2626" />
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <select
          value={itemFilter}
          onChange={(e) => {
            setItemFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg min-w-[220px]"
        >
          <option value="all">All Grocery Items</option>
          {items.map((it) => (
            <option key={it.itemId} value={it.itemId}>
              {it.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => {
            setAlertsOnly((prev) => !prev);
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
            alertsOnly
              ? 'bg-red-600 text-white border-red-600'
              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          Hikes &gt;{hotel?.priceHikeThresholdPct ?? 5}% Only
        </button>
      </div>

      <DataTableShell
        loading={dataLoading}
        isEmpty={filtered.length === 0}
        emptyTitle="No price history records"
        emptyDescription="Price changes are recorded automatically on purchase confirmations and supplier quote updates."
        page={page}
        pageSize={12}
        totalItems={filtered.length}
        onPageChange={setPage}
      >
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-4 py-3 font-semibold">Date</th>
              <th className="px-4 py-3 font-semibold">Item</th>
              <th className="px-4 py-3 font-semibold">Supplier</th>
              <th className="px-4 py-3 font-semibold text-right">Previous</th>
              <th className="px-4 py-3 font-semibold text-right">New Price</th>
              <th className="px-4 py-3 font-semibold text-right">Change (₹ / %)</th>
              <th className="px-4 py-3 font-semibold">Reason &amp; Management Notes</th>
              <th className="px-4 py-3 font-semibold text-right">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {paged.map((ph) => {
              const isHike = ph.amountIncreased > 0;
              return (
                <tr key={ph.historyId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">
                    {formatIndianDate(ph.changeDate)}
                  </td>
                  <td className="px-4 py-2.5">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{ph.itemName}</p>
                    <p className="text-[11px] text-slate-500">{ph.categoryName}</p>
                  </td>
                  <td className="px-4 py-2.5">{ph.supplierName}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                    {formatINR(ph.previousPrice)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                    {formatINR(ph.newPrice)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    <span
                      className={
                        ph.isAlertTriggered
                          ? 'font-bold text-red-600 dark:text-red-400'
                          : isHike
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }
                    >
                      {isHike ? '+' : ''}
                      {formatINR(ph.amountIncreased)} ({isHike ? '+' : ''}
                      {ph.percentageIncreased.toFixed(2)}%)
                    </span>
                    {ph.isAlertTriggered && (
                      <span className="block text-[10px] font-semibold text-red-600 dark:text-red-400">
                        HIKE ALERT
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 max-w-[260px]">
                    <p className="text-slate-800 dark:text-slate-200">{ph.reason || '—'}</p>
                    {ph.managementNotes && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{ph.managementNotes}</p>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {canEditMaster && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditNoteEntry(ph);
                          setNoteForm({ reason: ph.reason || '', managementNotes: ph.managementNotes || '' });
                        }}
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Edit management notes"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </DataTableShell>

      {/* Log Price Change Modal */}
      {addModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold">Log Price Revision</h2>
              <button type="button" onClick={() => setAddModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleLogRevision} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Item *</label>
                <select
                  required
                  value={form.itemId}
                  onChange={(e) => {
                    const it = items.find((i) => i.itemId === e.target.value);
                    setForm({
                      ...form,
                      itemId: e.target.value,
                      previousPrice: it ? String(it.currentMarketRate || it.lastPurchaseRate) : '',
                      supplierId: it?.preferredSupplierId || '',
                    });
                  }}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Select Item...</option>
                  {items.map((it) => (
                    <option key={it.itemId} value={it.itemId}>
                      {it.name} ({it.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Supplier</label>
                <select
                  value={form.supplierId}
                  onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Market Benchmark</option>
                  {suppliers.map((s) => (
                    <option key={s.supplierId} value={s.supplierId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Date *</label>
                <input
                  type="date"
                  required
                  value={form.changeDate}
                  onChange={(e) => setForm({ ...form, changeDate: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Previous Price (₹) *</label>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  value={form.previousPrice}
                  onChange={(e) => setForm({ ...form, previousPrice: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">New Price (₹) *</label>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  value={form.newPrice}
                  onChange={(e) => setForm({ ...form, newPrice: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Reason *</label>
                <input
                  required
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="Seasonal shortage, GST revision, supplier hike..."
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Management Notes</label>
                <textarea
                  rows={2}
                  value={form.managementNotes}
                  onChange={(e) => setForm({ ...form, managementNotes: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-medium disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Notes Modal */}
      {editNoteEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold">Edit Management Notes</h2>
              <button type="button" onClick={() => setEditNoteEntry(null)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveNotes} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Reason</label>
                <input
                  value={noteForm.reason}
                  onChange={(e) => setNoteForm({ ...noteForm, reason: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Management Notes</label>
                <textarea
                  rows={3}
                  value={noteForm.managementNotes}
                  onChange={(e) => setNoteForm({ ...noteForm, managementNotes: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditNoteEntry(null)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-medium"
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
