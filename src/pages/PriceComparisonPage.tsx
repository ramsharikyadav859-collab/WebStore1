import React, { useMemo, useState } from 'react';
import { Plus, Scale, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { upsertSupplierPrice } from '../services/firestoreService';
import { formatINR, getTodayISO, round2 } from '../utils/formatters';

export function PriceComparisonPage() {
  const { userProfile, hotel, items, suppliers, supplierPrices, canEditMaster, t, pushToast } = useApp();
  const [search, setSearch] = useState('');
  const [taxMode, setTaxMode] = useState<'incl' | 'excl'>('incl');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    itemId: '',
    supplierId: '',
    quotedUnit: '1 kg Pack',
    conversionFactor: '1',
    quotedRate: '',
    gstPct: '5',
    effectiveDate: getTodayISO(),
    remarks: '',
    recordHike: true,
    hikeReason: 'Updated supplier quotation',
  });

  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const activeSuppliers = useMemo(() => suppliers.filter((s) => s.isActive), [suppliers]);

  // Build comparison matrix rows per item that has quotes (or all active items)
  const comparisonRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems
      .filter((it) => !q || it.name.toLowerCase().includes(q) || it.itemCode.toLowerCase().includes(q))
      .map((item) => {
        const quotes = supplierPrices.filter((sp) => sp.itemId === item.itemId);
        const rates = quotes.map((qt) =>
          taxMode === 'incl' ? qt.normalizedRateInclGst : qt.normalizedRateExclGst
        );
        const lowest = rates.length > 0 ? Math.min(...rates) : 0;
        const highest = rates.length > 0 ? Math.max(...rates) : 0;
        const diff = round2(highest - lowest);
        const diffPct = lowest > 0 ? round2((diff / lowest) * 100) : 0;
        const lowestQuote = quotes.find(
          (qt) => (taxMode === 'incl' ? qt.normalizedRateInclGst : qt.normalizedRateExclGst) === lowest
        );
        return {
          item,
          quotes,
          lowest,
          highest,
          diff,
          diffPct,
          lowestSupplierName: lowestQuote?.supplierName || '—',
        };
      })
      .filter((row) => row.quotes.length > 0);
  }, [activeItems, supplierPrices, search, taxMode]);

  const quotedSuppliers = useMemo(() => {
    const ids = new Set(supplierPrices.map((sp) => sp.supplierId));
    return suppliers.filter((s) => ids.has(s.supplierId));
  }, [suppliers, supplierPrices]);

  const handleSaveQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    const item = activeItems.find((i) => i.itemId === form.itemId);
    const supplier = activeSuppliers.find((s) => s.supplierId === form.supplierId);
    if (!item || !supplier) {
      pushToast({ title: 'Select both item and supplier', variant: 'warning' });
      return;
    }
    setSaving(true);
    try {
      await upsertSupplierPrice(userProfile, {
        item,
        supplier,
        quotedUnit: form.quotedUnit,
        conversionFactor: Number(form.conversionFactor) || 1,
        quotedRate: Number(form.quotedRate) || 0,
        gstPct: Number(form.gstPct) || 0,
        effectiveDate: form.effectiveDate,
        remarks: form.remarks,
        recordPriceHikeIfChanged: form.recordHike,
        previousBenchmarkRate: item.lastPurchaseRate || item.currentMarketRate,
        hikeReason: form.hikeReason,
        thresholdPct: hotel?.priceHikeThresholdPct ?? 5,
      });
      pushToast({ title: 'Supplier quotation saved', variant: 'success' });
      setModalOpen(false);
    } catch (err) {
      pushToast({ title: 'Failed to save quote', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const previewNormExcl = round2((Number(form.quotedRate) || 0) / Math.max(0.001, Number(form.conversionFactor) || 1));
  const previewNormIncl = round2(previewNormExcl * (1 + (Number(form.gstPct) || 0) / 100));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Scale className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            {t.nav.priceComparison}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Normalize supplier pack quotes to equivalent base units and compare tax-inclusive rates.
          </p>
        </div>
        {canEditMaster && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add / Update Supplier Quote
          </button>
        )}
      </div>

      {/* Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter compared items..."
          className="flex-1 min-w-[220px] max-w-md px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
        />
        <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setTaxMode('incl')}
            className={`px-3 py-1 font-medium rounded-md ${
              taxMode === 'incl'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            GST Inclusive Rate
          </button>
          <button
            type="button"
            onClick={() => setTaxMode('excl')}
            className={`px-3 py-1 font-medium rounded-md ${
              taxMode === 'excl'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Base Rate (Excl. GST)
          </button>
        </div>
      </div>

      {/* Comparison Matrix */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {comparisonRows.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-semibold">No supplier quotes added yet</p>
            <p className="text-xs text-slate-500">
              Add quotes from multiple suppliers to compare normalized unit prices and savings.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="px-4 py-3 font-semibold min-w-[180px]">Item (Base Unit)</th>
                  {quotedSuppliers.map((sup) => (
                    <th key={sup.supplierId} className="px-4 py-3 font-semibold text-right min-w-[130px]">
                      {sup.name}
                    </th>
                  ))}
                  <th className="px-4 py-3 font-semibold text-right">Lowest</th>
                  <th className="px-4 py-3 font-semibold text-right">Highest</th>
                  <th className="px-4 py-3 font-semibold text-right">Spread</th>
                  <th className="px-4 py-3 font-semibold text-right">Prev / Market</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {comparisonRows.map((row) => (
                  <tr key={row.item.itemId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{row.item.name}</p>
                      <p className="text-[11px] text-slate-500">
                        per 1 {row.item.unit} · Best: {row.lowestSupplierName}
                      </p>
                    </td>
                    {quotedSuppliers.map((sup) => {
                      const q = row.quotes.find((x) => x.supplierId === sup.supplierId);
                      if (!q) {
                        return (
                          <td key={sup.supplierId} className="px-4 py-3 text-right text-slate-400">
                            —
                          </td>
                        );
                      }
                      const val = taxMode === 'incl' ? q.normalizedRateInclGst : q.normalizedRateExclGst;
                      const isLowest = val === row.lowest;
                      return (
                        <td key={sup.supplierId} className="px-4 py-3 text-right font-mono tabular-nums">
                          <span
                            className={
                              isLowest
                                ? 'font-bold text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-800 dark:text-slate-200'
                            }
                          >
                            {formatINR(val)}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            {q.quotedUnit} · {q.gstPct}% GST
                          </span>
                        </td>
                      );
                    })}
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                      {formatINR(row.lowest)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatINR(row.highest)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <span>{formatINR(row.diff)}</span>
                      <span className="block text-[10px] text-amber-700 dark:text-amber-400">+{row.diffPct}%</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                      <p>{formatINR(row.item.lastPurchaseRate)}</p>
                      <p className="text-[10px]">Mkt: {formatINR(row.item.currentMarketRate)}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Update Quote Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold">Add / Update Supplier Quotation</h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveQuote} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Grocery Item *</label>
                <select
                  required
                  value={form.itemId}
                  onChange={(e) => setForm({ ...form, itemId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Select Item...</option>
                  {activeItems.map((it) => (
                    <option key={it.itemId} value={it.itemId}>
                      {it.name} (Base: {it.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Supplier *</label>
                <select
                  required
                  value={form.supplierId}
                  onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Select Supplier...</option>
                  {activeSuppliers.map((s) => (
                    <option key={s.supplierId} value={s.supplierId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Quoted Pack Label *</label>
                <input
                  required
                  value={form.quotedUnit}
                  onChange={(e) => setForm({ ...form, quotedUnit: e.target.value })}
                  placeholder="e.g. 25 kg Bag"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Base Units per Pack *</label>
                <input
                  type="number"
                  required
                  min="0.001"
                  step="0.001"
                  value={form.conversionFactor}
                  onChange={(e) => setForm({ ...form, conversionFactor: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Quoted Pack Rate (₹) *</label>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  value={form.quotedRate}
                  onChange={(e) => setForm({ ...form, quotedRate: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">GST (%) *</label>
                <input
                  type="number"
                  required
                  min="0"
                  max="100"
                  step="0.1"
                  value={form.gstPct}
                  onChange={(e) => setForm({ ...form, gstPct: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Effective Date *</label>
                <input
                  type="date"
                  required
                  value={form.effectiveDate}
                  onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                />
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-800 rounded-lg font-mono tabular-nums">
                <p className="text-[11px] text-slate-500">Normalized Base Unit Rate:</p>
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  {formatINR(previewNormIncl)} <span className="font-normal text-[10px]">(incl. GST)</span>
                </p>
                <p className="text-[10px] text-slate-500">Excl. GST: {formatINR(previewNormExcl)}</p>
              </div>
              <label className="sm:col-span-2 flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  checked={form.recordHike}
                  onChange={(e) => setForm({ ...form, recordHike: e.target.checked })}
                />
                <span>Log Price History &amp; trigger alert if rate increased &gt;{hotel?.priceHikeThresholdPct ?? 5}%</span>
              </label>
              <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-medium disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Quotation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
