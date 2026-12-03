import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  PackageCheck,
  PackageX,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { createIndentWithItems, issueIndentItems, rejectIndent } from '../services/firestoreService';
import type { GroceryItem, Indent, IndentItem, IndentPriority, IndentStatus } from '../types/models';
import { formatIndianDate, formatQty, getTodayISO, round2 } from '../utils/formatters';

interface IndentDraftLine {
  itemId: string;
  requestedQty: string;
  remarks: string;
}

type StockStatusFilter = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock';

export function IndentsPage() {
  const {
    userProfile,
    items,
    categories,
    indents,
    indentItems,
    canIssueStock,
    canConfirmPurchase,
    isUserOnly,
    pushToast,
  } = useApp();
  const navigate = useNavigate();

  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const itemById = useMemo(() => {
    const map = new Map<string, GroceryItem>();
    activeItems.forEach((it) => map.set(it.itemId, it));
    return map;
  }, [activeItems]);

  const [activeTab, setActiveTab] = useState<'indents' | 'stock'>(isUserOnly ? 'stock' : 'indents');

  // Live Stock Status Check filters
  const [stockSearch, setStockSearch] = useState('');
  const [stockCatFilter, setStockCatFilter] = useState('all');
  const [stockStatusFilter, setStockStatusFilter] = useState<StockStatusFilter>('all');

  // Indents queue filters
  const [indentStatusFilter, setIndentStatusFilter] = useState<'all' | IndentStatus>('all');
  const [indentSearch, setIndentSearch] = useState('');

  // Create Indent modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [department, setDepartment] = useState(userProfile?.department || 'Main Kitchen');
  const [neededDate, setNeededDate] = useState(getTodayISO());
  const [priority, setPriority] = useState<IndentPriority>('normal');
  const [indentRemarks, setIndentRemarks] = useState('');
  const [draftLines, setDraftLines] = useState<IndentDraftLine[]>([
    { itemId: '', requestedQty: '1', remarks: '' },
  ]);
  const [submittingIndent, setSubmittingIndent] = useState(false);

  // Storekeeper Issue modal state
  const [issuingIndent, setIssuingIndent] = useState<Indent | null>(null);
  const [issueDate, setIssueDate] = useState(getTodayISO());
  const [issueRemarks, setIssueRemarks] = useState('');
  const [issueQtyMap, setIssueQtyMap] = useState<Record<string, string>>({});
  const [issuingSubmitting, setIssuingSubmitting] = useState(false);

  // Reject modal state
  const [rejectingIndent, setRejectingIndent] = useState<Indent | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectSubmitting, setRejectSubmitting] = useState(false);

  const stockCounts = useMemo(() => {
    let inStock = 0;
    let lowStock = 0;
    let outOfStock = 0;
    activeItems.forEach((it) => {
      if (it.currentStock <= 0) outOfStock += 1;
      else if (it.currentStock <= it.minimumStock) lowStock += 1;
      else inStock += 1;
    });
    return { total: activeItems.length, inStock, lowStock, outOfStock };
  }, [activeItems]);

  const outOfStockItems = useMemo(
    () => activeItems.filter((it) => it.currentStock <= 0),
    [activeItems]
  );

  const openIndentCount = useMemo(
    () => indents.filter((i) => i.status === 'pending' || i.status === 'partial').length,
    [indents]
  );

  const filteredStockItems = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return activeItems.filter((it) => {
      if (stockCatFilter !== 'all' && it.categoryId !== stockCatFilter) return false;
      if (stockStatusFilter === 'out_of_stock' && it.currentStock > 0) return false;
      if (stockStatusFilter === 'low_stock' && (it.currentStock <= 0 || it.currentStock > it.minimumStock)) {
        return false;
      }
      if (stockStatusFilter === 'in_stock' && it.currentStock <= it.minimumStock) return false;
      if (
        q &&
        !it.name.toLowerCase().includes(q) &&
        !it.itemCode.toLowerCase().includes(q) &&
        !(it.nameHi || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [activeItems, stockSearch, stockCatFilter, stockStatusFilter]);

  const indentItemsMap = useMemo(() => {
    const map = new Map<string, IndentItem[]>();
    indentItems.forEach((line) => {
      const list = map.get(line.indentId) || [];
      list.push(line);
      map.set(line.indentId, list);
    });
    return map;
  }, [indentItems]);

  const filteredIndents = useMemo(() => {
    const q = indentSearch.trim().toLowerCase();
    return indents.filter((ind) => {
      if (indentStatusFilter !== 'all' && ind.status !== indentStatusFilter) return false;
      if (
        q &&
        !ind.indentNumber.toLowerCase().includes(q) &&
        !ind.department.toLowerCase().includes(q) &&
        !ind.requestedByName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [indents, indentStatusFilter, indentSearch]);

  const addItemToDraft = (item: GroceryItem) => {
    setDraftLines((prev) => {
      const cleaned = prev.filter((l) => l.itemId !== '');
      const existingIdx = cleaned.findIndex((l) => l.itemId === item.itemId);
      if (existingIdx >= 0) {
        return cleaned.map((l, idx) =>
          idx === existingIdx
            ? { ...l, requestedQty: String(round2((Number(l.requestedQty) || 0) + 1)) }
            : l
        );
      }
      return [...cleaned, { itemId: item.itemId, requestedQty: '1', remarks: '' }];
    });
    pushToast({
      title: `Added ${item.name} to indent draft`,
      description: `Live stock: ${formatQty(item.currentStock)} ${item.unit}`,
      variant: 'info',
    });
  };

  const draftSelectedCount = useMemo(
    () => draftLines.filter((l) => l.itemId && (Number(l.requestedQty) || 0) > 0).length,
    [draftLines]
  );

  const handleSubmitIndent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    const valid = draftLines
      .map((l) => {
        const item = itemById.get(l.itemId);
        const qty = Number(l.requestedQty) || 0;
        return item && qty > 0 ? { item, requestedQty: qty, remarks: l.remarks } : null;
      })
      .filter((x): x is { item: GroceryItem; requestedQty: number; remarks: string } => x !== null);

    if (valid.length === 0) {
      pushToast({ title: 'Add at least one grocery item with quantity', variant: 'warning' });
      return;
    }

    setSubmittingIndent(true);
    try {
      await createIndentWithItems(userProfile, {
        department,
        neededDate,
        priority,
        remarks: indentRemarks,
        lines: valid,
      });
      pushToast({
        title: 'Requirement Indent submitted',
        description: `${valid.length} item(s) sent to Storekeeper for issuing.`,
        variant: 'success',
      });
      setCreateOpen(false);
      setIndentRemarks('');
      setPriority('normal');
      setDraftLines([{ itemId: '', requestedQty: '1', remarks: '' }]);
      setActiveTab('indents');
    } catch (err) {
      pushToast({
        title: 'Failed to submit indent',
        description: err instanceof Error ? err.message : 'Unable to save indent',
        variant: 'error',
      });
    } finally {
      setSubmittingIndent(false);
    }
  };

  const openIssueModal = (indent: Indent) => {
    const lines = indentItemsMap.get(indent.indentId) || [];
    const initialMap: Record<string, string> = {};
    lines.forEach((line) => {
      const remaining = Math.max(0, round2(line.requestedQty - line.issuedQty));
      const liveItem = itemById.get(line.itemId);
      const available = Math.max(0, round2(liveItem?.currentStock ?? 0));
      const suggested = Math.min(remaining, available);
      initialMap[line.indentItemId] = suggested > 0 ? String(suggested) : '0';
    });
    setIssueQtyMap(initialMap);
    setIssueDate(getTodayISO());
    setIssueRemarks('');
    setIssuingIndent(indent);
  };

  const handleConfirmIssue = async () => {
    if (!userProfile || !issuingIndent) return;
    const lines = indentItemsMap.get(issuingIndent.indentId) || [];
    const requests = lines.map((line) => ({
      indentItem: line,
      issueNowQty: Number(issueQtyMap[line.indentItemId] || 0),
    }));

    setIssuingSubmitting(true);
    try {
      const res = await issueIndentItems(userProfile, issuingIndent, lines, requests, issueDate, issueRemarks);
      pushToast({
        title: res.nextStatus === 'issued' ? 'Indent fully issued' : 'Partial stock issued',
        description: `${res.issuedCount} item(s) deducted from store stock & logged in Stock Out.`,
        variant: 'success',
      });
      setIssuingIndent(null);
    } catch (err) {
      pushToast({
        title: 'Issue failed',
        description: err instanceof Error ? err.message : 'Unable to issue indent items',
        variant: 'error',
      });
    } finally {
      setIssuingSubmitting(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!userProfile || !rejectingIndent) return;
    setRejectSubmitting(true);
    try {
      await rejectIndent(userProfile, rejectingIndent, rejectReason);
      pushToast({ title: `Indent ${rejectingIndent.indentNumber} rejected`, variant: 'info' });
      setRejectingIndent(null);
      setRejectReason('');
    } catch (err) {
      pushToast({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'Error rejecting indent',
        variant: 'error',
      });
    } finally {
      setRejectSubmitting(false);
    }
  };

  const handlePurchaseOutOfStock = (targetItems: Array<{ itemId: string; quantity: number }>) => {
    navigate('/purchases', {
      state: {
        prefillLines: targetItems,
        remarks: 'Out-of-stock replenishment procurement',
      },
    });
  };

  const handleSendToOrderList = (targetItems: Array<{ itemId: string; orderQty: number }>, label: string) => {
    navigate('/order-lists', {
      state: {
        prefillItems: targetItems,
        title: label,
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <ClipboardCheck className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            Requirement Indents &amp; Live Stock Status
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Check real-time store stock availability, indent department requirements, issue available items, and trigger replenishment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canConfirmPurchase && outOfStockItems.length > 0 && (
            <button
              type="button"
              onClick={() =>
                handlePurchaseOutOfStock(
                  outOfStockItems.map((it) => ({
                    itemId: it.itemId,
                    quantity: Math.max(1, round2(it.minimumStock || 10)),
                  }))
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg whitespace-nowrap"
            >
              <ShoppingCart className="w-4 h-4" />
              Purchase Out-of-Stock ({outOfStockItems.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Submit Requirement Indent{draftSelectedCount > 0 ? ` (${draftSelectedCount})` : ''}
          </button>
        </div>
      </div>

      {/* Operational KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-medium">
            In Stock Items
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {stockCounts.inStock}
            <span className="text-xs font-normal text-slate-400 ml-1">/ {stockCounts.total}</span>
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-medium">
            Low Stock Warning
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {stockCounts.lowStock}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-medium">
            Out of Stock
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
            {stockCounts.outOfStock}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-medium">
            Open Indents
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {openIndentCount}
          </p>
        </div>
      </div>

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setActiveTab('stock')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              activeTab === 'stock'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Live Stock Status Check ({activeItems.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('indents')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              activeTab === 'indents'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Requirement Indents ({indents.length})
          </button>
        </div>

        {draftSelectedCount > 0 && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-lg"
          >
            Draft Indent Ready: <strong className="font-mono tabular-nums">{draftSelectedCount}</strong> item(s) — Open &amp; Submit
          </button>
        )}
      </div>

      {/* TAB 1: LIVE STOCK STATUS CHECK */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Check stock by item name, Hindi name, or item code..."
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>

            <select
              value={stockCatFilter}
              onChange={(e) => setStockCatFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              <option value="all">All Categories</option>
              {categories
                .filter((c) => c.isActive)
                .map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {c.name}
                  </option>
                ))}
            </select>

            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  ['all', 'All'],
                  ['in_stock', 'In Stock'],
                  ['low_stock', 'Low Stock'],
                  ['out_of_stock', 'Out of Stock'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStockStatusFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                    stockStatusFilter === key
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[560px]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Item</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold text-right">Available Stock</th>
                    <th className="px-4 py-3 font-semibold text-right">Min Level</th>
                    <th className="px-4 py-3 font-semibold">Stock Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredStockItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No grocery items match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredStockItems.map((it) => {
                      const isOut = it.currentStock <= 0;
                      const isLow = !isOut && it.currentStock <= it.minimumStock;
                      return (
                        <tr key={it.itemId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{it.name}</p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {it.itemCode}
                              {it.nameHi ? ` · ${it.nameHi}` : ''}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{it.categoryName}</td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono tabular-nums font-bold ${
                              isOut
                                ? 'text-red-600 dark:text-red-400'
                                : isLow
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {formatQty(it.currentStock)} {it.unit}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                            {formatQty(it.minimumStock)} {it.unit}
                          </td>
                          <td className="px-4 py-2.5">
                            {isOut ? (
                              <span className="inline-flex items-center gap-1 font-semibold uppercase text-[11px] text-red-600 dark:text-red-400">
                                <PackageX className="w-3.5 h-3.5" />
                                Out of Stock
                              </span>
                            ) : isLow ? (
                              <span className="inline-flex items-center gap-1 font-semibold uppercase text-[11px] text-amber-600 dark:text-amber-400">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Low Stock
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold uppercase text-[11px] text-emerald-700 dark:text-emerald-400">
                                <PackageCheck className="w-3.5 h-3.5" />
                                In Stock
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => addItemToDraft(it)}
                              className="px-2.5 py-1 text-[11px] font-medium bg-slate-900 dark:bg-amber-600 text-white rounded hover:opacity-90"
                            >
                              + Add to Indent
                            </button>
                            {canIssueStock && (isOut || isLow) && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSendToOrderList(
                                    [
                                      {
                                        itemId: it.itemId,
                                        orderQty: Math.max(1, round2(it.minimumStock - it.currentStock || 10)),
                                      },
                                    ],
                                    `Order for ${it.name}`
                                  )
                                }
                                className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                Order List
                              </button>
                            )}
                            {canConfirmPurchase && isOut && (
                              <button
                                type="button"
                                onClick={() =>
                                  handlePurchaseOutOfStock([
                                    { itemId: it.itemId, quantity: Math.max(1, round2(it.minimumStock || 10)) },
                                  ])
                                }
                                className="px-2.5 py-1 text-[11px] font-medium bg-red-600 text-white rounded hover:bg-red-700"
                              >
                                Purchase
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: REQUIREMENT INDENTS QUEUE */}
      {activeTab === 'indents' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={indentSearch}
              onChange={(e) => setIndentSearch(e.target.value)}
              placeholder="Search by indent #, department, or requester..."
              className="flex-1 min-w-[200px] px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['all', 'pending', 'partial', 'issued', 'rejected'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setIndentStatusFilter(st)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize ${
                    indentStatusFilter === st
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredIndents.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No requirement indents found</p>
              <p className="text-xs text-slate-500">
                Department users can submit grocery requirement indents for storekeeper issuing.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredIndents.map((ind) => {
                const lines = indentItemsMap.get(ind.indentId) || [];
                const canAct = canIssueStock && (ind.status === 'pending' || ind.status === 'partial');
                const shortfallForOrder = lines
                  .filter((l) => {
                    const remaining = Math.max(0, round2(l.requestedQty - l.issuedQty));
                    const avail = itemById.get(l.itemId)?.currentStock ?? 0;
                    return remaining > 0 && avail < remaining;
                  })
                  .map((l) => {
                    const remaining = Math.max(0, round2(l.requestedQty - l.issuedQty));
                    const avail = Math.max(0, itemById.get(l.itemId)?.currentStock ?? 0);
                    return {
                      itemId: l.itemId,
                      orderQty: Math.max(1, round2(remaining - avail)),
                    };
                  });

                return (
                  <div
                    key={ind.indentId}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                  >
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-800/30">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {ind.indentNumber}
                          </span>
                          <span className="font-semibold text-slate-700 dark:text-slate-200">{ind.department}</span>
                          {ind.priority === 'urgent' && (
                            <span className="text-[11px] font-bold uppercase text-red-600 dark:text-red-400">
                              URGENT
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-bold uppercase ${
                              ind.status === 'issued'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : ind.status === 'partial'
                                ? 'text-amber-600 dark:text-amber-400'
                                : ind.status === 'rejected'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {ind.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Requested by {ind.requestedByName} · Needed by {formatIndianDate(ind.neededDate)}
                          {ind.issuedByName ? ` · Handled by ${ind.issuedByName}` : ''}
                          {ind.remarks ? ` · Note: ${ind.remarks}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canIssueStock && shortfallForOrder.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSendToOrderList(
                                shortfallForOrder,
                                `Indent ${ind.indentNumber} Shortfall`
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-lg"
                          >
                            <ShoppingBag className="w-3.5 h-3.5" />
                            Build Order List ({shortfallForOrder.length})
                          </button>
                        )}
                        {canConfirmPurchase && shortfallForOrder.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              handlePurchaseOutOfStock(
                                shortfallForOrder.map((s) => ({ itemId: s.itemId, quantity: s.orderQty }))
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-red-600 text-white rounded-lg hover:bg-red-700"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            Purchase Shortfall
                          </button>
                        )}
                        {canAct && (
                          <>
                            <button
                              type="button"
                              onClick={() => setRejectingIndent(ind)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => openIssueModal(ind)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Issue Items
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/50 dark:bg-slate-800/20 text-slate-500 border-b border-slate-100 dark:border-slate-800">
                          <tr>
                            <th className="px-4 py-2 font-medium">Item</th>
                            <th className="px-4 py-2 font-medium text-right">Requested</th>
                            <th className="px-4 py-2 font-medium text-right">Issued</th>
                            <th className="px-4 py-2 font-medium text-right">Remaining</th>
                            <th className="px-4 py-2 font-medium text-right">Live Store Stock</th>
                            <th className="px-4 py-2 font-medium">Availability</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {lines.map((line) => {
                            const liveItem = itemById.get(line.itemId);
                            const liveStock = liveItem?.currentStock ?? 0;
                            const remaining = Math.max(0, round2(line.requestedQty - line.issuedQty));
                            const done = remaining <= 0;
                            const out = !done && liveStock <= 0;
                            const partialAvail = !done && liveStock > 0 && liveStock < remaining;

                            return (
                              <tr key={line.indentItemId}>
                                <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                                  {line.itemName}
                                  {line.remarks && (
                                    <span className="block text-[11px] font-normal text-slate-400">{line.remarks}</span>
                                  )}
                                </td>
                                <td className="px-4 py-2 text-right font-mono tabular-nums">
                                  {formatQty(line.requestedQty)} {line.unit}
                                </td>
                                <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                                  {formatQty(line.issuedQty)} {line.unit}
                                </td>
                                <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold">
                                  {formatQty(remaining)} {line.unit}
                                </td>
                                <td
                                  className={`px-4 py-2 text-right font-mono tabular-nums font-semibold ${
                                    liveStock <= 0
                                      ? 'text-red-600 dark:text-red-400'
                                      : liveStock < remaining
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {formatQty(liveStock)} {line.unit}
                                </td>
                                <td className="px-4 py-2">
                                  {done ? (
                                    <span className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                                      Issued
                                    </span>
                                  ) : out ? (
                                    <span className="text-[11px] font-semibold uppercase text-red-600 dark:text-red-400">
                                      Out of Stock
                                    </span>
                                  ) : partialAvail ? (
                                    <span className="text-[11px] font-semibold uppercase text-amber-600 dark:text-amber-400">
                                      Partial Stock
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                                      Ready to Issue
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Submit Requirement Indent Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4">
          <form
            onSubmit={handleSubmitIndent}
            className="w-full max-w-3xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
          >
            <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div>
                <h2 className="text-base font-semibold">Submit Requirement Indent</h2>
                <p className="text-xs text-slate-500">
                  Live store availability is shown beside each item. Out-of-stock requests notify Storekeeper &amp; Manager for procurement.
                </p>
              </div>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Department *</label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="Main Kitchen">Main Kitchen</option>
                    <option value="Tandoor & Curry">Tandoor &amp; Curry</option>
                    <option value="Bakery & Pastry">Bakery &amp; Pastry</option>
                    <option value="Banquet Kitchen">Banquet Kitchen</option>
                    <option value="Room Service">Room Service</option>
                    <option value="Coffee Shop">Coffee Shop</option>
                    <option value="Staff Canteen">Staff Canteen</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Needed By Date *</label>
                  <input
                    type="date"
                    required
                    value={neededDate}
                    onChange={(e) => setNeededDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as IndentPriority)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    <option value="normal">Normal</option>
                    <option value="urgent">Urgent (Immediate Prep)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Requested Grocery Items ({draftLines.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setDraftLines((p) => [...p, { itemId: '', requestedQty: '1', remarks: '' }])}
                    className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
                  >
                    + Add Item Line
                  </button>
                </div>

                <div className="max-h-[42dvh] min-h-[140px] overflow-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="px-3 py-2">Grocery Item</th>
                        <th className="px-3 py-2 w-28">Live Stock</th>
                        <th className="px-3 py-2 w-28">Req Qty</th>
                        <th className="px-3 py-2">Item Note</th>
                        <th className="px-2 py-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {draftLines.map((line, idx) => {
                        const found = itemById.get(line.itemId);
                        return (
                          <tr key={idx}>
                            <td className="px-3 py-2 min-w-[220px]">
                              <select
                                value={line.itemId}
                                onChange={(e) =>
                                  setDraftLines((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, itemId: e.target.value } : r))
                                  )
                                }
                                className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                              >
                                <option value="">Select Grocery Item...</option>
                                {activeItems.map((it) => (
                                  <option key={it.itemId} value={it.itemId}>
                                    {it.name} ({it.unit}) — Avail: {formatQty(it.currentStock)}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums">
                              {found ? (
                                <span
                                  className={
                                    found.currentStock <= 0
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : found.currentStock <= found.minimumStock
                                      ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }
                                >
                                  {formatQty(found.currentStock)} {found.unit}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={line.requestedQty}
                                onChange={(e) =>
                                  setDraftLines((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, requestedQty: e.target.value } : r))
                                  )
                                }
                                className="w-full px-2 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                value={line.remarks}
                                onChange={(e) =>
                                  setDraftLines((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, remarks: e.target.value } : r))
                                  )
                                }
                                placeholder="Optional kitchen prep note"
                                className="w-full px-2 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftLines((prev) =>
                                    prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)
                                  )
                                }
                                className="text-slate-400 hover:text-red-600"
                                aria-label="Remove indent line"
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
              </div>

              <div className="text-xs">
                <label className="block font-medium mb-1">General Remarks</label>
                <input
                  value={indentRemarks}
                  onChange={(e) => setIndentRemarks(e.target.value)}
                  placeholder="Event / banquet / shift instructions..."
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="shrink-0 flex items-center justify-end gap-3 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 text-xs">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingIndent}
                className="px-5 py-2 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-medium disabled:opacity-50"
              >
                {submittingIndent ? 'Submitting...' : 'Submit Indent'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Storekeeper Issue Items Modal */}
      {issuingIndent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold">
                  Issue Stock for {issuingIndent.indentNumber} ({issuingIndent.department})
                </h2>
                <p className="text-xs text-slate-500">
                  Issuing deducts store inventory atomically and logs Stock Out entries. Lines with 0 stock stay pending.
                </p>
              </div>
              <button type="button" onClick={() => setIssuingIndent(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Issue Date *</label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Issue Remarks</label>
                <input
                  value={issueRemarks}
                  onChange={(e) => setIssueRemarks(e.target.value)}
                  placeholder={`Issued to ${issuingIndent.department}...`}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Remaining</th>
                    <th className="px-3 py-2 text-right">Available Stock</th>
                    <th className="px-3 py-2 w-32">Issue Now Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(indentItemsMap.get(issuingIndent.indentId) || []).map((line) => {
                    const liveItem = itemById.get(line.itemId);
                    const avail = Math.max(0, round2(liveItem?.currentStock ?? 0));
                    const remaining = Math.max(0, round2(line.requestedQty - line.issuedQty));
                    const maxIssuable = Math.min(remaining, avail);

                    return (
                      <tr key={line.indentItemId}>
                        <td className="px-3 py-2 font-medium">
                          {line.itemName}
                          {avail <= 0 && remaining > 0 && (
                            <span className="block text-[10px] text-red-600 dark:text-red-400">
                              Out of stock — add to Vendor Order List after issuing available lines
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatQty(remaining)} {line.unit}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                            avail <= 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {formatQty(avail)} {line.unit}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="0"
                            max={maxIssuable}
                            step="0.01"
                            disabled={maxIssuable <= 0}
                            value={issueQtyMap[line.indentItemId] ?? '0'}
                            onChange={(e) =>
                              setIssueQtyMap((prev) => ({
                                ...prev,
                                [line.indentItemId]: e.target.value,
                              }))
                            }
                            className="w-full px-2 py-1.5 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded disabled:opacity-50"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setIssuingIndent(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={issuingSubmitting}
                onClick={() => void handleConfirmIssue()}
                className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium disabled:opacity-50"
              >
                {issuingSubmitting ? 'Issuing Stock...' : 'Confirm & Issue Stock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Indent Modal */}
      {rejectingIndent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold">Reject Indent {rejectingIndent.indentNumber}</h3>
            <div className="text-xs">
              <label className="block font-medium mb-1">Reason for rejection *</label>
              <input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Duplicate request, item unavailable, or cancelled by chef..."
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setRejectingIndent(null)}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rejectSubmitting}
                onClick={() => void handleConfirmReject()}
                className="px-4 py-1.5 rounded-lg bg-red-600 text-white font-medium disabled:opacity-50"
              >
                {rejectSubmitting ? 'Updating...' : 'Reject Indent'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
