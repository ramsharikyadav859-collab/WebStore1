import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  MessageSquareShare,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  createOrderListWithItems,
  updateOrderListItemQty,
  updateOrderListStatus,
} from '../services/firestoreService';
import type { GroceryItem, OrderListItem, OrderListStatus } from '../types/models';
import { formatIndianDate, formatINR, formatQty, getTodayISO, round2 } from '../utils/formatters';

interface OrderListsNavState {
  prefillItems?: Array<{ itemId: string; orderQty: number; remarks?: string }>;
  title?: string;
}

export function OrderListsPage() {
  const {
    userProfile,
    hotel,
    items,
    categories,
    suppliers,
    indents,
    indentItems,
    orderLists,
    orderListItems,
    isManagerOrAdmin,
    pushToast,
  } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const navState = (location.state as OrderListsNavState | null) || null;

  const activeItems = useMemo(() => items.filter((i) => i.isActive), [items]);
  const activeSuppliers = useMemo(() => suppliers.filter((s) => s.isActive), [suppliers]);
  const itemById = useMemo(() => {
    const map = new Map<string, GroceryItem>();
    activeItems.forEach((it) => map.set(it.itemId, it));
    return map;
  }, [activeItems]);

  const [tab, setTab] = useState<'queue' | 'builder'>(
    navState?.prefillItems?.length ? 'builder' : isManagerOrAdmin ? 'queue' : 'builder'
  );

  // Builder state
  const [builderSearch, setBuilderSearch] = useState('');
  const [builderCategory, setBuilderCategory] = useState('all');
  const [builderStockOnly, setBuilderStockOnly] = useState<'all' | 'low_or_out' | 'out'>('all');
  const [orderTitle, setOrderTitle] = useState(
    navState?.title || `Grocery Requirement (${formatIndianDate(getTodayISO())})`
  );
  const [neededDate, setNeededDate] = useState(getTodayISO());
  const [builderSupplierId, setBuilderSupplierId] = useState('');
  const [builderRemarks, setBuilderRemarks] = useState('');
  const [selectedQtyMap, setSelectedQtyMap] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (navState?.prefillItems) {
      navState.prefillItems.forEach((p) => {
        if (p.itemId && p.orderQty > 0) {
          map[p.itemId] = String(round2(p.orderQty));
        }
      });
    }
    return map;
  });
  const [selectedRemarksMap, setSelectedRemarksMap] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (navState?.prefillItems) {
      navState.prefillItems.forEach((p) => {
        if (p.itemId && p.remarks) map[p.itemId] = p.remarks;
      });
    }
    return map;
  });
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Manager Queue & WhatsApp state
  const [queueFilter, setQueueFilter] = useState<'all' | OrderListStatus>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [whatsappSupplierId, setWhatsappSupplierId] = useState<string>('');
  const [filterVendorItemsOnly, setFilterVendorItemsOnly] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingQtyMap, setEditingQtyMap] = useState<Record<string, string>>({});
  const [updatingList, setUpdatingList] = useState(false);

  // Apply incoming prefill state if navigated while mounted
  useEffect(() => {
    if (navState?.prefillItems && navState.prefillItems.length > 0) {
      const next: Record<string, string> = {};
      navState.prefillItems.forEach((p) => {
        if (p.itemId && p.orderQty > 0) next[p.itemId] = String(round2(p.orderQty));
      });
      setSelectedQtyMap(next);
      if (navState.title) setOrderTitle(navState.title);
      setTab('builder');
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [navState, location.pathname, navigate]);

  const orderItemsByListId = useMemo(() => {
    const map = new Map<string, OrderListItem[]>();
    orderListItems.forEach((li) => {
      const arr = map.get(li.orderListId) || [];
      arr.push(li);
      map.set(li.orderListId, arr);
    });
    return map;
  }, [orderListItems]);

  const filteredQueue = useMemo(() => {
    return orderLists.filter((o) => queueFilter === 'all' || o.status === queueFilter);
  }, [orderLists, queueFilter]);

  useEffect(() => {
    if (filteredQueue.length === 0) {
      setSelectedOrderId('');
      return;
    }
    if (!filteredQueue.some((o) => o.orderListId === selectedOrderId)) {
      setSelectedOrderId(filteredQueue[0].orderListId);
    }
  }, [filteredQueue, selectedOrderId]);

  const selectedOrder = useMemo(
    () => orderLists.find((o) => o.orderListId === selectedOrderId) || null,
    [orderLists, selectedOrderId]
  );

  useEffect(() => {
    if (selectedOrder) {
      setWhatsappSupplierId(selectedOrder.targetSupplierId || '');
      const lines = orderItemsByListId.get(selectedOrder.orderListId) || [];
      const qtyInit: Record<string, string> = {};
      lines.forEach((l) => {
        qtyInit[l.orderListItemId] = String(l.orderQty);
      });
      setEditingQtyMap(qtyInit);
    }
  }, [selectedOrder, orderItemsByListId]);

  const selectedOrderLinesAll = useMemo(
    () => (selectedOrder ? orderItemsByListId.get(selectedOrder.orderListId) || [] : []),
    [selectedOrder, orderItemsByListId]
  );

  const selectedVendor = useMemo(
    () => activeSuppliers.find((s) => s.supplierId === whatsappSupplierId) || null,
    [activeSuppliers, whatsappSupplierId]
  );

  const visibleOrderLines = useMemo(() => {
    if (!filterVendorItemsOnly || !whatsappSupplierId) return selectedOrderLinesAll;
    return selectedOrderLinesAll.filter(
      (l) => !l.preferredSupplierId || l.preferredSupplierId === whatsappSupplierId
    );
  }, [selectedOrderLinesAll, filterVendorItemsOnly, whatsappSupplierId]);

  const whatsappMessage = useMemo(() => {
    if (!selectedOrder) return '';
    const hotelName = hotel?.name || 'Hotel Kitchen Store';
    const headerLines = [
      `*${hotelName} — Grocery Order Requirement*`,
      `Order Ref: ${selectedOrder.orderNumber}`,
      `Required By: ${formatIndianDate(selectedOrder.neededDate)}`,
    ];
    if (selectedVendor) {
      headerLines.push(`Vendor: ${selectedVendor.name}`);
    }
    headerLines.push('');
    headerLines.push('*Items Required:*');

    visibleOrderLines.forEach((line, idx) => {
      const liveQty = Number(editingQtyMap[line.orderListItemId] ?? line.orderQty) || line.orderQty;
      const noteSuffix = line.remarks ? ` (${line.remarks})` : '';
      headerLines.push(`${idx + 1}. ${line.itemName} — *${formatQty(liveQty)} ${line.unit}*${noteSuffix}`);
    });

    if (selectedOrder.remarks) {
      headerLines.push('');
      headerLines.push(`Note: ${selectedOrder.remarks}`);
    }
    headerLines.push('');
    headerLines.push('Please confirm current rate & delivery schedule.');
    return headerLines.join('\n');
  }, [selectedOrder, hotel, selectedVendor, visibleOrderLines, editingQtyMap]);

  const whatsappLink = useMemo(() => {
    const encoded = encodeURIComponent(whatsappMessage);
    const digits = (selectedVendor?.phone || '').replace(/\D/g, '');
    if (digits.length >= 10) {
      const formattedPhone = digits.length === 10 ? `91${digits}` : digits;
      return `https://wa.me/${formattedPhone}?text=${encoded}`;
    }
    return `https://wa.me/?text=${encoded}`;
  }, [whatsappMessage, selectedVendor]);

  // Builder helpers
  const filteredBuilderItems = useMemo(() => {
    const q = builderSearch.trim().toLowerCase();
    return activeItems.filter((it) => {
      if (builderCategory !== 'all' && it.categoryId !== builderCategory) return false;
      if (builderStockOnly === 'out' && it.currentStock > 0) return false;
      if (builderStockOnly === 'low_or_out' && it.currentStock > it.minimumStock) return false;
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
  }, [activeItems, builderSearch, builderCategory, builderStockOnly]);

  const selectedEntries = useMemo(() => {
    const list: Array<{ item: GroceryItem; qty: number; remarks: string }> = [];
    Object.entries(selectedQtyMap).forEach(([id, rawQty]) => {
      const qty = round2(Number(rawQty) || 0);
      const item = itemById.get(id);
      if (item && qty > 0) {
        list.push({ item, qty, remarks: selectedRemarksMap[id] || '' });
      }
    });
    return list;
  }, [selectedQtyMap, selectedRemarksMap, itemById]);

  const builderEstimatedTotal = useMemo(
    () =>
      round2(
        selectedEntries.reduce(
          (acc, entry) => acc + entry.qty * (entry.item.lastPurchaseRate || entry.item.currentMarketRate),
          0
        )
      ),
    [selectedEntries]
  );

  const toggleItemSelection = (item: GroceryItem) => {
    setSelectedQtyMap((prev) => {
      const next = { ...prev };
      if (next[item.itemId]) {
        delete next[item.itemId];
      } else {
        const suggested = Math.max(1, round2(item.minimumStock - item.currentStock || 10));
        next[item.itemId] = String(suggested);
      }
      return next;
    });
  };

  const selectOutOfStockPreset = () => {
    const next: Record<string, string> = { ...selectedQtyMap };
    let added = 0;
    activeItems.forEach((it) => {
      if (it.currentStock <= 0) {
        next[it.itemId] = String(Math.max(1, round2(it.minimumStock || 10)));
        added += 1;
      }
    });
    setSelectedQtyMap(next);
    pushToast({
      title: added > 0 ? `Selected ${added} out-of-stock item(s)` : 'No out-of-stock items found',
      variant: added > 0 ? 'info' : 'warning',
    });
  };

  const selectLowStockPreset = () => {
    const next: Record<string, string> = { ...selectedQtyMap };
    let added = 0;
    activeItems.forEach((it) => {
      if (it.currentStock <= it.minimumStock) {
        next[it.itemId] = String(Math.max(1, round2(it.minimumStock - it.currentStock || 10)));
        added += 1;
      }
    });
    setSelectedQtyMap(next);
    pushToast({
      title: added > 0 ? `Selected ${added} low/out-of-stock item(s)` : 'All items are above minimum stock',
      variant: added > 0 ? 'info' : 'warning',
    });
  };

  const selectFromPendingIndents = () => {
    const openIndentIds = new Set(
      indents.filter((i) => i.status === 'pending' || i.status === 'partial').map((i) => i.indentId)
    );
    const shortfallByItem = new Map<string, number>();
    indentItems.forEach((line) => {
      if (!openIndentIds.has(line.indentId)) return;
      const remaining = Math.max(0, round2(line.requestedQty - line.issuedQty));
      if (remaining > 0) {
        shortfallByItem.set(line.itemId, round2((shortfallByItem.get(line.itemId) || 0) + remaining));
      }
    });

    const next: Record<string, string> = { ...selectedQtyMap };
    let added = 0;
    shortfallByItem.forEach((needed, id) => {
      const it = itemById.get(id);
      if (!it) return;
      const netNeeded = round2(needed - Math.max(0, it.currentStock));
      if (netNeeded > 0) {
        next[id] = String(netNeeded);
        added += 1;
      }
    });
    setSelectedQtyMap(next);
    pushToast({
      title:
        added > 0
          ? `Added ${added} item shortfall(s) from open indents`
          : 'Current store stock covers all open indent items',
      variant: added > 0 ? 'info' : 'warning',
    });
  };

  const handleSubmitOrderList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    if (selectedEntries.length === 0) {
      pushToast({ title: 'Select at least one item with order quantity', variant: 'warning' });
      return;
    }

    setSubmittingOrder(true);
    try {
      const targetSupplier = activeSuppliers.find((s) => s.supplierId === builderSupplierId) || null;
      const createdId = await createOrderListWithItems(userProfile, {
        title: orderTitle.trim() || `Grocery Order (${formatIndianDate(neededDate)})`,
        neededDate,
        targetSupplier,
        remarks: builderRemarks,
        lines: selectedEntries.map((entry) => ({
          item: entry.item,
          orderQty: entry.qty,
          remarks: entry.remarks,
        })),
      });
      pushToast({
        title: 'Order list sent to Manager',
        description: `${selectedEntries.length} item(s) saved for WhatsApp dispatch & purchase.`,
        variant: 'success',
      });
      setSelectedQtyMap({});
      setSelectedRemarksMap({});
      setBuilderRemarks('');
      setSelectedOrderId(createdId);
      setTab('queue');
    } catch (err) {
      pushToast({
        title: 'Failed to create order list',
        description: err instanceof Error ? err.message : 'Unable to save order list',
        variant: 'error',
      });
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!whatsappMessage || !selectedOrder) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(whatsappMessage);
      } else {
        const el = document.createElement('textarea');
        el.value = whatsappMessage;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedId(selectedOrder.orderListId);
      window.setTimeout(() => setCopiedId(null), 2500);
      pushToast({
        title: 'Copied for WhatsApp',
        description: 'Paste the requirement list directly into your vendor WhatsApp chat.',
        variant: 'success',
      });
    } catch {
      pushToast({
        title: 'Copy blocked by browser',
        description: 'Select the message text inside the preview box and press Ctrl/Cmd+C.',
        variant: 'warning',
      });
    }
  };

  const handleSaveLineQty = async (line: OrderListItem) => {
    if (!userProfile || !isManagerOrAdmin) return;
    const qty = Number(editingQtyMap[line.orderListItemId]);
    if (!Number.isFinite(qty) || qty <= 0) {
      pushToast({ title: 'Enter a quantity greater than zero', variant: 'warning' });
      return;
    }
    try {
      await updateOrderListItemQty(userProfile, line, qty);
      pushToast({ title: `Updated ${line.itemName} qty to ${qty} ${line.unit}`, variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed to update quantity',
        description: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleMarkStatus = async (status: OrderListStatus) => {
    if (!userProfile || !selectedOrder || !isManagerOrAdmin) return;
    setUpdatingList(true);
    try {
      await updateOrderListStatus(userProfile, selectedOrder, status, {
        targetSupplier: selectedVendor,
      });
      pushToast({
        title: `Order ${selectedOrder.orderNumber} marked ${status.replace('_', ' ')}`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Error updating order list',
        variant: 'error',
      });
    } finally {
      setUpdatingList(false);
    }
  };

  const handleConvertToPurchase = () => {
    if (!selectedOrder) return;
    const prefillLines = visibleOrderLines.map((line) => ({
      itemId: line.itemId,
      quantity: Number(editingQtyMap[line.orderListItemId] ?? line.orderQty) || line.orderQty,
      rate: line.estimatedRate,
      remarks: line.remarks || '',
    }));

    navigate('/purchases', {
      state: {
        orderListId: selectedOrder.orderListId,
        supplierId: whatsappSupplierId || selectedOrder.targetSupplierId || '',
        remarks: `From Order List ${selectedOrder.orderNumber}: ${selectedOrder.title}`,
        prefillLines,
      },
    });
  };

  const pendingManagerCount = useMemo(
    () => orderLists.filter((o) => o.status === 'pending_manager').length,
    [orderLists]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <ShoppingBag className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            Vendor Order Lists &amp; WhatsApp Dispatch
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Storekeeper selects order items &amp; quantities; Manager reviews, copies formatted requirements for WhatsApp vendors, and converts to purchases.
          </p>
        </div>

        <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              tab === 'queue'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Manager Order Queue ({orderLists.length})
            {pendingManagerCount > 0 ? ` · ${pendingManagerCount} Pending` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('builder')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              tab === 'builder'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Select Items &amp; Create List
          </button>
        </div>
      </div>

      {/* TAB 1: STOREKEEPER ORDER LIST BUILDER */}
      {tab === 'builder' && (
        <form onSubmit={handleSubmitOrderList} className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="lg:col-span-2">
                <label className="block font-medium mb-1">Order List Title *</label>
                <input
                  required
                  value={orderTitle}
                  onChange={(e) => setOrderTitle(e.target.value)}
                  placeholder="Morning Produce & Dairy Order..."
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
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
                <label className="block font-medium mb-1">Suggested Vendor (Optional)</label>
                <select
                  value={builderSupplierId}
                  onChange={(e) => setBuilderSupplierId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Any / Multiple Vendors</option>
                  {activeSuppliers.map((s) => (
                    <option key={s.supplierId} value={s.supplierId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={selectOutOfStockPreset}
                  className="px-3 py-1.5 text-xs font-medium bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 rounded-lg hover:opacity-90"
                >
                  + Select Out-of-Stock Items
                </button>
                <button
                  type="button"
                  onClick={selectLowStockPreset}
                  className="px-3 py-1.5 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900 rounded-lg hover:opacity-90"
                >
                  + Select Low-Stock Items
                </button>
                <button
                  type="button"
                  onClick={selectFromPendingIndents}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg hover:opacity-90"
                >
                  + From Open Indents Shortfall
                </button>
                {selectedEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedQtyMap({});
                      setSelectedRemarksMap({});
                    }}
                    className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-red-600"
                  >
                    Clear Selection
                  </button>
                )}
              </div>

              <div className="flex items-center gap-4 text-xs">
                <span className="text-slate-500">
                  Selected:{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {selectedEntries.length}
                  </strong>{' '}
                  items · Est.{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatINR(builderEstimatedTotal)}
                  </strong>
                </span>
                <button
                  type="submit"
                  disabled={submittingOrder || selectedEntries.length === 0}
                  className="px-4 py-2 bg-slate-900 dark:bg-amber-600 text-white font-medium rounded-lg hover:opacity-90 disabled:opacity-50"
                >
                  {submittingOrder ? 'Sending...' : 'Submit Order List to Manager'}
                </button>
              </div>
            </div>
          </div>

          {/* Search & Item Selection Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={builderSearch}
                  onChange={(e) => setBuilderSearch(e.target.value)}
                  placeholder="Search items to add to vendor order..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>

              <select
                value={builderCategory}
                onChange={(e) => setBuilderCategory(e.target.value)}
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

              <select
                value={builderStockOnly}
                onChange={(e) => setBuilderStockOnly(e.target.value as 'all' | 'low_or_out' | 'out')}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="all">All Stock Levels</option>
                <option value="low_or_out">Low &amp; Out of Stock</option>
                <option value="out">Out of Stock Only</option>
              </select>

              <input
                value={builderRemarks}
                onChange={(e) => setBuilderRemarks(e.target.value)}
                placeholder="Order note for manager/vendor..."
                className="min-w-[220px] px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="px-4 py-2.5 w-10">Pick</th>
                    <th className="px-4 py-2.5 font-semibold">Grocery Item</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Current Stock</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Min Stock</th>
                    <th className="px-4 py-2.5 font-semibold">Preferred Supplier</th>
                    <th className="px-4 py-2.5 font-semibold w-36">Order Qty</th>
                    <th className="px-4 py-2.5 font-semibold">Item Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredBuilderItems.map((it) => {
                    const checked = Boolean(selectedQtyMap[it.itemId] && Number(selectedQtyMap[it.itemId]) > 0);
                    const isOut = it.currentStock <= 0;
                    const isLow = !isOut && it.currentStock <= it.minimumStock;

                    return (
                      <tr
                        key={it.itemId}
                        className={
                          checked
                            ? 'bg-amber-50/40 dark:bg-amber-950/20'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItemSelection(it)}
                            className="w-4 h-4 accent-amber-600 rounded"
                          />
                        </td>
                        <td className="px-4 py-2">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{it.name}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {it.itemCode} · {it.categoryName}
                          </p>
                        </td>
                        <td
                          className={`px-4 py-2 text-right font-mono tabular-nums font-bold ${
                            isOut
                              ? 'text-red-600 dark:text-red-400'
                              : isLow
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {formatQty(it.currentStock)} {it.unit}
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-500">
                          {formatQty(it.minimumStock)} {it.unit}
                        </td>
                        <td className="px-4 py-2 text-slate-600 dark:text-slate-300">
                          {it.preferredSupplierName || '—'}
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder="0"
                              value={selectedQtyMap[it.itemId] ?? ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSelectedQtyMap((prev) => {
                                  const next = { ...prev };
                                  if (val === '' || Number(val) <= 0) {
                                    delete next[it.itemId];
                                  } else {
                                    next[it.itemId] = val;
                                  }
                                  return next;
                                });
                              }}
                              className="w-24 px-2 py-1 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                            />
                            <span className="text-slate-500">{it.unit}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2">
                          <input
                            value={selectedRemarksMap[it.itemId] ?? ''}
                            onChange={(e) =>
                              setSelectedRemarksMap((prev) => ({
                                ...prev,
                                [it.itemId]: e.target.value,
                              }))
                            }
                            placeholder="Brand / grade note..."
                            className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: MANAGER ORDER QUEUE & WHATSAPP DISPATCH */}
      {tab === 'queue' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Saved Order Lists */}
          <div className="lg:col-span-5 space-y-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['pending_manager', 'Pending'],
                  ['ordered', 'Ordered'],
                  ['purchased', 'Purchased'],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setQueueFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                    queueFilter === st
                      ? 'bg-slate-900 dark:bg-amber-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredQueue.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No vendor order lists yet</p>
                <p className="text-xs text-slate-500">
                  Switch to "Select Items &amp; Create List" to prepare an order requirement for WhatsApp dispatch.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('builder')}
                  className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg"
                >
                  Create Order List
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredQueue.map((ord) => {
                  const isSelected = ord.orderListId === selectedOrderId;
                  const lines = orderItemsByListId.get(ord.orderListId) || [];
                  const estTotal = lines.reduce((acc, l) => acc + l.orderQty * l.estimatedRate, 0);

                  return (
                    <button
                      key={ord.orderListId}
                      type="button"
                      onClick={() => setSelectedOrderId(ord.orderListId)}
                      className={`w-full text-left p-4 rounded-xl border transition-colors ${
                        isSelected
                          ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-500 dark:border-amber-600'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {ord.orderNumber}
                        </span>
                        <span
                          className={`text-[11px] font-bold uppercase ${
                            ord.status === 'purchased'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : ord.status === 'ordered'
                              ? 'text-blue-700 dark:text-blue-400'
                              : ord.status === 'cancelled'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {ord.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1 truncate">
                        {ord.title}
                      </p>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mt-1.5">
                        <span>
                          By {ord.createdByName} · Need {formatIndianDate(ord.neededDate)}
                        </span>
                        <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                          {ord.itemCount} items · {formatINR(estTotal)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Selected List Details & WhatsApp Copy/Paste */}
          <div className="lg:col-span-7">
            {!selectedOrder ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
                Select an order list from the left column to review items, copy WhatsApp requirement text, or convert to a Purchase Entry.
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <div className="flex items-center gap-2.5 text-xs">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {selectedOrder.orderNumber}
                      </span>
                      <span className="uppercase font-semibold text-amber-700 dark:text-amber-400">
                        {selectedOrder.status.replace('_', ' ')}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {selectedOrder.title}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Prepared by {selectedOrder.createdByName} · Needed {formatIndianDate(selectedOrder.neededDate)}
                      {selectedOrder.orderedByName ? ` · Ordered by ${selectedOrder.orderedByName}` : ''}
                    </p>
                  </div>

                  {isManagerOrAdmin && (
                    <div className="flex flex-wrap items-center gap-2">
                      {(selectedOrder.status === 'pending_manager' || selectedOrder.status === 'ordered') && (
                        <button
                          type="button"
                          onClick={handleConvertToPurchase}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          Convert to Purchase
                        </button>
                      )}
                      {selectedOrder.status === 'pending_manager' && (
                        <button
                          type="button"
                          disabled={updatingList}
                          onClick={() => void handleMarkStatus('ordered')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Mark Ordered
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Vendor Selection for WhatsApp */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-800/40 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="block font-medium mb-1">Target Vendor for WhatsApp Order</label>
                    <select
                      value={whatsappSupplierId}
                      onChange={(e) => setWhatsappSupplierId(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <option value="">All Items (General Vendor Broadcast)</option>
                      {activeSuppliers.map((s) => (
                        <option key={s.supplierId} value={s.supplierId}>
                          {s.name} {s.phone ? `(${s.phone})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end">
                    <label className="inline-flex items-center gap-2 cursor-pointer py-2">
                      <input
                        type="checkbox"
                        disabled={!whatsappSupplierId}
                        checked={filterVendorItemsOnly}
                        onChange={(e) => setFilterVendorItemsOnly(e.target.checked)}
                        className="w-4 h-4 accent-amber-600 rounded"
                      />
                      <span className="text-slate-700 dark:text-slate-300">
                        Only include items linked to this vendor (or unlinked)
                      </span>
                    </label>
                  </div>
                </div>

                {/* Items Table */}
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Item</th>
                        <th className="px-3 py-2 font-semibold text-right">Stock Then</th>
                        <th className="px-3 py-2 font-semibold w-36">Order Qty</th>
                        <th className="px-3 py-2 font-semibold">Preferred Vendor</th>
                        <th className="px-3 py-2 font-semibold text-right">Est. Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {visibleOrderLines.map((line) => {
                        const edited = editingQtyMap[line.orderListItemId] ?? String(line.orderQty);
                        const changed = Number(edited) !== line.orderQty;
                        return (
                          <tr key={line.orderListItemId}>
                            <td className="px-3 py-2 font-medium">
                              {line.itemName}
                              {line.remarks && (
                                <span className="block text-[10px] text-slate-400">{line.remarks}</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500">
                              {formatQty(line.currentStockAtOrder)} {line.unit}
                            </td>
                            <td className="px-3 py-2">
                              {isManagerOrAdmin &&
                              (selectedOrder.status === 'pending_manager' || selectedOrder.status === 'ordered') ? (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={edited}
                                    onChange={(e) =>
                                      setEditingQtyMap((prev) => ({
                                        ...prev,
                                        [line.orderListItemId]: e.target.value,
                                      }))
                                    }
                                    className="w-20 px-2 py-1 font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded"
                                  />
                                  <span className="text-slate-500">{line.unit}</span>
                                  {changed && (
                                    <button
                                      type="button"
                                      onClick={() => void handleSaveLineQty(line)}
                                      className="text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:underline ml-1"
                                    >
                                      Save
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="font-mono tabular-nums font-semibold">
                                  {formatQty(line.orderQty)} {line.unit}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                              {line.preferredSupplierName || '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {formatINR(line.estimatedRate)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* WhatsApp Copy-Paste Box */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                      WhatsApp Vendor Requirement Message (Ready to Copy &amp; Paste)
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyWhatsApp()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg"
                      >
                        {copiedId === selectedOrder.orderListId ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Copied! Paste in WhatsApp
                          </>
                        ) : (
                          <>
                            <ClipboardCopy className="w-3.5 h-3.5" />
                            Copy for WhatsApp
                          </>
                        )}
                      </button>

                      <a
                        href={whatsappLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium border border-emerald-600 text-emerald-700 dark:text-emerald-400 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                      >
                        <MessageSquareShare className="w-3.5 h-3.5" />
                        Open WhatsApp
                      </a>
                    </div>
                  </div>

                  <textarea
                    readOnly
                    rows={Math.min(14, Math.max(7, visibleOrderLines.length + 7))}
                    value={whatsappMessage}
                    className="w-full p-3.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 leading-relaxed"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
