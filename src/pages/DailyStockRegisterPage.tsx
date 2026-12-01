import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Lock, Printer, RefreshCw, Save, Unlock } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { saveDailyStockRows } from '../services/firestoreService';
import type { GroceryItem } from '../types/models';
import { formatIndianDate, formatQty, getTodayISO, round2, shiftDateISO } from '../utils/formatters';

interface EditableRow {
  item: GroceryItem;
  openingStock: number;
  received: number;
  purchased: number;
  consumed: number;
  wastage: number;
  remarks: string;
  isConfirmed: boolean;
  staffName: string;
  confirmedByName?: string;
}

export function DailyStockRegisterPage() {
  const { userProfile, hotel, items, dailyStock, isAdmin, t, pushToast } = useApp();
  const [selectedDate, setSelectedDate] = useState(getTodayISO());
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);

  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const prevDate = useMemo(() => shiftDateISO(selectedDate, -1), [selectedDate]);

  // Build rows from Firestore dailyStock for selectedDate, carrying forward prevDate closing when missing
  useEffect(() => {
    const todayMap = new Map(
      dailyStock.filter((d) => d.date === selectedDate).map((d) => [d.itemId, d])
    );
    const prevMap = new Map(
      dailyStock.filter((d) => d.date === prevDate).map((d) => [d.itemId, d])
    );

    const built: EditableRow[] = activeItems.map((item) => {
      const existing = todayMap.get(item.itemId);
      if (existing) {
        return {
          item,
          openingStock: existing.openingStock,
          received: existing.received,
          purchased: existing.purchased,
          consumed: existing.consumed,
          wastage: existing.wastage,
          remarks: existing.remarks || '',
          isConfirmed: existing.isConfirmed,
          staffName: existing.staffName,
          confirmedByName: existing.confirmedByName,
        };
      }
      const prevEntry = prevMap.get(item.itemId);
      const opening = prevEntry ? prevEntry.closingStock : item.currentStock;
      return {
        item,
        openingStock: opening,
        received: 0,
        purchased: 0,
        consumed: 0,
        wastage: 0,
        remarks: '',
        isConfirmed: false,
        staffName: userProfile?.displayName || 'Staff',
      };
    });
    setRows(built);
  }, [activeItems, dailyStock, selectedDate, prevDate, userProfile]);

  const anyConfirmed = rows.some((r) => r.isConfirmed);
  const allLocked = anyConfirmed && !isAdmin;

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.item.name.toLowerCase().includes(q) || r.item.itemCode.toLowerCase().includes(q)
    );
  }, [rows, search]);

  const updateRowField = (
    itemId: string,
    field: 'openingStock' | 'received' | 'purchased' | 'consumed' | 'wastage' | 'remarks',
    value: string
  ) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.item.itemId !== itemId) return r;
        if (field === 'remarks') return { ...r, remarks: value };
        return { ...r, [field]: Math.max(0, Number(value) || 0) };
      })
    );
  };

  const handleCarryForward = () => {
    const prevMap = new Map(
      dailyStock.filter((d) => d.date === prevDate).map((d) => [d.itemId, d])
    );
    let carried = 0;
    setRows((prev) =>
      prev.map((r) => {
        if (r.isConfirmed && !isAdmin) return r;
        const prevEntry = prevMap.get(r.item.itemId);
        if (prevEntry) {
          carried++;
          return { ...r, openingStock: prevEntry.closingStock };
        }
        return r;
      })
    );
    pushToast({
      title: 'Carry forward complete',
      description:
        carried > 0
          ? `Carried forward closing balances from ${formatIndianDate(prevDate)} for ${carried} items.`
          : `No register found for ${formatIndianDate(prevDate)}; retaining current balances.`,
      variant: 'info',
    });
  };

  const handleSave = async (confirmClosing: boolean) => {
    if (!userProfile || rows.length === 0) return;
    setSaving(true);
    try {
      await saveDailyStockRows(userProfile, selectedDate, rows, confirmClosing);
      pushToast({
        title: confirmClosing ? 'Daily closing confirmed' : 'Daily stock register saved',
        description: `Date ${formatIndianDate(selectedDate)} (${rows.length} items)`,
        variant: 'success',
      });
      setConfirmDialogOpen(false);
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Unable to save daily register',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Print-only Statement Header */}
      <div className="hidden print-only mb-4 pb-3 border-b border-slate-300">
        <h1 className="text-xl font-bold">{hotel?.name || 'The Grand Aurum Palace'} — Daily Stock Statement</h1>
        <p className="text-xs text-slate-600">
          Register Date: {formatIndianDate(selectedDate)} · Prepared by: {userProfile?.displayName}
        </p>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.dailyRegister.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{t.dailyRegister.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
          />
          <button
            type="button"
            disabled={allLocked}
            onClick={handleCarryForward}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t.dailyRegister.carryForward}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            {t.common.print}
          </button>
          <button
            type="button"
            disabled={saving || allLocked || rows.length === 0}
            onClick={() => void handleSave(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-800 dark:bg-slate-700 text-white rounded-lg hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {t.dailyRegister.saveDraft}
          </button>
          {!anyConfirmed ? (
            <button
              type="button"
              disabled={saving || rows.length === 0}
              onClick={() => setConfirmDialogOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t.dailyRegister.confirmClosing}
            </button>
          ) : (
            isAdmin && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white rounded-lg whitespace-nowrap"
              >
                <Unlock className="w-3.5 h-3.5" />
                Unlock Register
              </button>
            )
          )}
        </div>
      </div>

      {/* Status & Search Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter register by item name or code..."
          className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg min-w-[240px]"
        />
        <div className="flex items-center gap-3 text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            Date: <strong className="font-mono text-slate-900 dark:text-slate-100">{formatIndianDate(selectedDate)}</strong>
          </span>
          <span className="text-slate-400">·</span>
          {anyConfirmed ? (
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
              <Lock className="w-3.5 h-3.5" />
              {t.dailyRegister.confirmedBadge}
              {rows[0]?.confirmedByName ? ` (${rows[0].confirmedByName})` : ''}
            </span>
          ) : (
            <span className="font-medium text-amber-700 dark:text-amber-400">Open for Daily Entry</span>
          )}
        </div>
      </div>

      {/* Spreadsheet Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredRows.length === 0 ? (
          <p className="p-10 text-center text-xs text-slate-500">
            No active grocery items found. Add items in Grocery Items first.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-[640px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">Date</th>
                  <th className="px-3 py-3 font-semibold min-w-[180px]">Item</th>
                  <th className="px-3 py-3 font-semibold text-right">{t.dailyRegister.opening}</th>
                  <th className="px-3 py-3 font-semibold text-right">{t.dailyRegister.received}</th>
                  <th className="px-3 py-3 font-semibold text-right">{t.dailyRegister.purchased}</th>
                  <th className="px-3 py-3 font-semibold text-right">{t.dailyRegister.consumed}</th>
                  <th className="px-3 py-3 font-semibold text-right">{t.dailyRegister.wastage}</th>
                  <th className="px-3 py-3 font-semibold text-right">{t.dailyRegister.closing}</th>
                  <th className="px-3 py-3 font-semibold min-w-[160px]">{t.common.remarks}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredRows.map((row) => {
                  const closing = Math.max(
                    0,
                    round2(row.openingStock + row.received + row.purchased - row.consumed - row.wastage)
                  );
                  const rowLocked = row.isConfirmed && !isAdmin;
                  return (
                    <tr key={row.item.itemId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatIndianDate(selectedDate)}
                      </td>
                      <td className="px-3 py-2">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{row.item.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.item.itemCode} · {row.item.unit}
                        </p>
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={rowLocked}
                          value={row.openingStock}
                          onChange={(e) => updateRowField(row.item.itemId, 'openingStock', e.target.value)}
                          className="w-20 px-2 py-1 text-right font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-60"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={rowLocked}
                          value={row.received}
                          onChange={(e) => updateRowField(row.item.itemId, 'received', e.target.value)}
                          className="w-20 px-2 py-1 text-right font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-60"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={rowLocked}
                          value={row.purchased}
                          onChange={(e) => updateRowField(row.item.itemId, 'purchased', e.target.value)}
                          className="w-20 px-2 py-1 text-right font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-60"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={rowLocked}
                          value={row.consumed}
                          onChange={(e) => updateRowField(row.item.itemId, 'consumed', e.target.value)}
                          className="w-20 px-2 py-1 text-right font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-60"
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={rowLocked}
                          value={row.wastage}
                          onChange={(e) => updateRowField(row.item.itemId, 'wastage', e.target.value)}
                          className="w-20 px-2 py-1 text-right font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-60"
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatQty(closing)} {row.item.unit}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          disabled={rowLocked}
                          value={row.remarks}
                          onChange={(e) => updateRowField(row.item.itemId, 'remarks', e.target.value)}
                          placeholder="Notes..."
                          className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-60"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDialogOpen}
        title="Confirm Daily Stock Closing?"
        description={`This will lock the daily stock register for ${formatIndianDate(
          selectedDate
        )} under staff ID ${userProfile?.displayName} and synchronize item closing balances to live inventory. Only an Admin can unlock a confirmed register.`}
        confirmLabel="Confirm & Lock Closing"
        loading={saving}
        onConfirm={() => void handleSave(true)}
        onCancel={() => setConfirmDialogOpen(false)}
      />
    </div>
  );
}
