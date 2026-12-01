import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Eye, FolderPlus, Pencil, Plus, Power, Search, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { DataTableShell } from '../components/DataTableShell';
import { saveCategory, saveGroceryItem, toggleItemActive } from '../services/firestoreService';
import { ITEM_UNITS, type GroceryItem, type ItemUnit } from '../types/models';
import { formatIndianDate, formatINR, formatQty } from '../utils/formatters';

export function GroceryItemsPage() {
  const {
    userProfile,
    items,
    categories,
    suppliers,
    stockTransactions,
    notes,
    dataLoading,
    canEditMaster,
    t,
    pushToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [sortBy, setSortBy] = useState<'name_asc' | 'name_desc' | 'stock_asc' | 'stock_desc'>('name_asc');
  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Modals
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<GroceryItem | null>(null);
  const [detailItem, setDetailItem] = useState<GroceryItem | null>(null);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Item form state
  const [form, setForm] = useState({
    itemCode: '',
    name: '',
    nameHi: '',
    categoryId: '',
    unit: 'kg' as ItemUnit,
    openingStock: '0',
    currentStock: '0',
    minimumStock: '10',
    lastPurchaseRate: '0',
    currentMarketRate: '0',
    preferredSupplierId: '',
    description: '',
    remarks: '',
    isActive: true,
  });

  // Category form state
  const [catForm, setCatForm] = useState({ name: '', nameHi: '', description: '' });

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = items.filter((item) => {
      if (statusFilter === 'active' && !item.isActive) return false;
      if (statusFilter === 'inactive' && item.isActive) return false;
      if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !(item.nameHi || '').toLowerCase().includes(q) &&
        !item.itemCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      if (sortBy === 'name_desc') return b.name.localeCompare(a.name);
      if (sortBy === 'stock_asc') return a.currentStock - b.currentStock;
      return b.currentStock - a.currentStock;
    });
    return list;
  }, [items, search, categoryFilter, statusFilter, sortBy]);

  const pagedItems = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, page]);

  const openAddItem = () => {
    setEditingItem(null);
    const defaultCat = categories.find((c) => c.isActive) || categories[0];
    setForm({
      itemCode: `GRC-${String(items.length + 1).padStart(3, '0')}`,
      name: '',
      nameHi: '',
      categoryId: defaultCat?.categoryId || '',
      unit: 'kg',
      openingStock: '0',
      currentStock: '0',
      minimumStock: '10',
      lastPurchaseRate: '0',
      currentMarketRate: '0',
      preferredSupplierId: '',
      description: '',
      remarks: '',
      isActive: true,
    });
    setItemModalOpen(true);
  };

  const openEditItem = (item: GroceryItem) => {
    setEditingItem(item);
    setForm({
      itemCode: item.itemCode,
      name: item.name,
      nameHi: item.nameHi || '',
      categoryId: item.categoryId,
      unit: item.unit,
      openingStock: String(item.openingStock),
      currentStock: String(item.currentStock),
      minimumStock: String(item.minimumStock),
      lastPurchaseRate: String(item.lastPurchaseRate),
      currentMarketRate: String(item.currentMarketRate),
      preferredSupplierId: item.preferredSupplierId || '',
      description: item.description || '',
      remarks: item.remarks || '',
      isActive: item.isActive,
    });
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    if (!form.categoryId) {
      pushToast({ title: 'Create a category first', description: 'Please add a grocery category before adding items.', variant: 'warning' });
      return;
    }
    const cat = categories.find((c) => c.categoryId === form.categoryId);
    const sup = suppliers.find((s) => s.supplierId === form.preferredSupplierId);

    setSaving(true);
    try {
      await saveGroceryItem(userProfile, {
        itemId: editingItem?.itemId,
        itemCode: form.itemCode,
        name: form.name,
        nameHi: form.nameHi,
        categoryId: form.categoryId,
        categoryName: cat?.name || 'General',
        unit: form.unit,
        openingStock: Number(form.openingStock) || 0,
        currentStock: Number(form.currentStock) || 0,
        minimumStock: Number(form.minimumStock) || 0,
        lastPurchaseRate: Number(form.lastPurchaseRate) || 0,
        currentMarketRate: Number(form.currentMarketRate) || 0,
        preferredSupplierId: sup?.supplierId || '',
        preferredSupplierName: sup?.name || '',
        description: form.description,
        remarks: form.remarks,
        isActive: form.isActive,
      });
      pushToast({ title: editingItem ? 'Item updated' : 'Item added', variant: 'success' });
      setItemModalOpen(false);
    } catch (err) {
      pushToast({ title: 'Failed to save item', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !catForm.name.trim()) return;
    setSaving(true);
    try {
      await saveCategory(userProfile, {
        name: catForm.name,
        nameHi: catForm.nameHi,
        description: catForm.description,
        isActive: true,
      });
      setCatForm({ name: '', nameHi: '', description: '' });
      pushToast({ title: 'Category created', variant: 'success' });
    } catch (err) {
      pushToast({ title: 'Failed to save category', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: GroceryItem) => {
    if (!userProfile) return;
    try {
      await toggleItemActive(userProfile, item);
      pushToast({
        title: item.isActive ? `${item.name} deactivated` : `${item.name} activated`,
        variant: 'info',
      });
    } catch (err) {
      pushToast({ title: 'Action failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{t.items.title}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {items.filter((i) => i.isActive).length} active items · {categories.length} categories
          </p>
        </div>
        {canEditMaster && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCatModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <FolderPlus className="w-4 h-4" />
              {t.items.manageCategories}
            </button>
            <button
              type="button"
              onClick={openAddItem}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {t.items.addItem}
            </button>
          </div>
        )}
      </div>

      {/* Filters Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by item name, Hindi name, or code..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c.categoryId} value={c.categoryId}>
              {c.name}
            </option>
          ))}
        </select>

        <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['active', 'inactive', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            setSortBy((prev) =>
              prev === 'name_asc'
                ? 'name_desc'
                : prev === 'name_desc'
                ? 'stock_asc'
                : prev === 'stock_asc'
                ? 'stock_desc'
                : 'name_asc'
            )
          }
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg whitespace-nowrap"
        >
          <ArrowUpDown className="w-3.5 h-3.5" />
          Sort:{' '}
          {sortBy === 'name_asc'
            ? 'Name A–Z'
            : sortBy === 'name_desc'
            ? 'Name Z–A'
            : sortBy === 'stock_asc'
            ? 'Stock Low–High'
            : 'Stock High–Low'}
        </button>
      </div>

      {/* Items Table */}
      <DataTableShell
        loading={dataLoading}
        isEmpty={filteredItems.length === 0}
        emptyTitle="No grocery items match your filters"
        emptyDescription="Add grocery items to track daily stock levels, supplier quotes, and purchase rates."
        emptyAction={
          canEditMaster && (
            <button
              type="button"
              onClick={openAddItem}
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg"
            >
              + {t.items.addItem}
            </button>
          )
        }
        page={page}
        pageSize={pageSize}
        totalItems={filteredItems.length}
        onPageChange={setPage}
      >
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-4 py-3 font-semibold">{t.items.itemCode}</th>
              <th className="px-4 py-3 font-semibold">{t.items.name}</th>
              <th className="px-4 py-3 font-semibold">{t.items.category}</th>
              <th className="px-4 py-3 font-semibold text-right">{t.items.currentStock}</th>
              <th className="px-4 py-3 font-semibold text-right">{t.items.minimumStock}</th>
              <th className="px-4 py-3 font-semibold text-right">{t.items.lastRate}</th>
              <th className="px-4 py-3 font-semibold text-right">{t.items.marketRate}</th>
              <th className="px-4 py-3 font-semibold">{t.items.preferredSupplier}</th>
              <th className="px-4 py-3 font-semibold text-right">{t.common.actions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {pagedItems.map((item) => {
              const isOut = item.currentStock <= 0;
              const isLow = item.currentStock > 0 && item.currentStock <= item.minimumStock;
              return (
                <tr key={item.itemId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {item.itemCode}
                  </td>
                  <td className="px-4 py-2.5">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{item.name}</p>
                    {item.nameHi && <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.nameHi}</p>}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{item.categoryName}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                    <span
                      className={
                        isOut
                          ? 'text-red-600 dark:text-red-400'
                          : isLow
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }
                    >
                      {formatQty(item.currentStock)} {item.unit}
                    </span>
                    {isOut && <span className="block text-[10px] text-red-600 dark:text-red-400">OUT OF STOCK</span>}
                    {isLow && <span className="block text-[10px] text-amber-600 dark:text-amber-400">LOW STOCK</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatQty(item.minimumStock)} {item.unit}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(item.lastPurchaseRate)}</td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(item.currentMarketRate)}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                    {item.preferredSupplierName || '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setDetailItem(item)}
                        title="View details & history"
                        className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {canEditMaster && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditItem(item)}
                            title="Edit item"
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(item)}
                            title={item.isActive ? t.items.deactivate : t.items.activate}
                            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </DataTableShell>

      {/* Add / Edit Item Modal */}
      {itemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold">
                {editingItem ? t.items.editItem : t.items.addItem}
              </h2>
              <button type="button" onClick={() => setItemModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveItem} className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium mb-1">{t.items.itemCode} *</label>
                <input
                  required
                  value={form.itemCode}
                  onChange={(e) => setForm({ ...form, itemCode: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.category} *</label>
                <select
                  required
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">Select Category</option>
                  {categories.map((c) => (
                    <option key={c.categoryId} value={c.categoryId}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.name} *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.nameHi}</label>
                <input
                  value={form.nameHi}
                  onChange={(e) => setForm({ ...form, nameHi: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.unit} *</label>
                <select
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value as ItemUnit })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {ITEM_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.preferredSupplier}</label>
                <select
                  value={form.preferredSupplierId}
                  onChange={(e) => setForm({ ...form, preferredSupplierId: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="">None</option>
                  {suppliers.filter((s) => s.isActive).map((s) => (
                    <option key={s.supplierId} value={s.supplierId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.openingStock}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.openingStock}
                  onChange={(e) => setForm({ ...form, openingStock: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.currentStock}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.currentStock}
                  onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.minimumStock}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.minimumStock}
                  onChange={(e) => setForm({ ...form, minimumStock: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.lastRate} (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.lastPurchaseRate}
                  onChange={(e) => setForm({ ...form, lastPurchaseRate: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t.items.marketRate} (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.currentMarketRate}
                  onChange={(e) => setForm({ ...form, currentMarketRate: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t.common.remarks}</label>
                <input
                  value={form.remarks}
                  onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">{t.items.description}</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2 flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setItemModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-medium disabled:opacity-50"
                >
                  {saving ? 'Saving...' : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Categories Modal */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold">{t.items.manageCategories}</h2>
              <button type="button" onClick={() => setCatModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input
                required
                placeholder="Category name (e.g. Dry Fruits)"
                value={catForm.name}
                onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
              <input
                placeholder="Hindi name (optional)"
                value={catForm.nameHi}
                onChange={(e) => setCatForm({ ...catForm, nameHi: e.target.value })}
                className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
              <input
                placeholder="Description"
                value={catForm.description}
                onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
                className="sm:col-span-2 px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-slate-900 dark:bg-amber-600 text-white font-medium rounded-lg"
                >
                  + Add Category
                </button>
              </div>
            </form>
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-2">
              {categories.map((c) => (
                <div key={c.categoryId} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium text-slate-900 dark:text-slate-100">{c.name}</p>
                    {c.nameHi && <p className="text-slate-500">{c.nameHi}</p>}
                  </div>
                  <span className="text-slate-500">{c.isActive ? 'Active' : 'Inactive'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Item Detail & Transaction History Drawer/Modal */}
      {detailItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5 my-8">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {detailItem.itemCode} · {detailItem.categoryName}
                </p>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{detailItem.name}</h2>
              </div>
              <button type="button" onClick={() => setDetailItem(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-lg">
                <p className="text-slate-500 dark:text-slate-400">Current Stock</p>
                <p className="font-mono tabular-nums text-base font-bold mt-0.5">
                  {formatQty(detailItem.currentStock)} {detailItem.unit}
                </p>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-lg">
                <p className="text-slate-500 dark:text-slate-400">Minimum Stock</p>
                <p className="font-mono tabular-nums text-base font-bold mt-0.5">
                  {formatQty(detailItem.minimumStock)} {detailItem.unit}
                </p>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-lg">
                <p className="text-slate-500 dark:text-slate-400">Last Purchase Rate</p>
                <p className="font-mono tabular-nums text-base font-bold mt-0.5">
                  {formatINR(detailItem.lastPurchaseRate)}
                </p>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-lg">
                <p className="text-slate-500 dark:text-slate-400">Market Rate</p>
                <p className="font-mono tabular-nums text-base font-bold mt-0.5">
                  {formatINR(detailItem.currentMarketRate)}
                </p>
              </div>
            </div>

            {detailItem.description && (
              <p className="text-xs text-slate-600 dark:text-slate-300">{detailItem.description}</p>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t.items.history}
              </h3>
              <div className="max-h-60 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {stockTransactions.filter((tx) => tx.itemId === detailItem.itemId).length === 0 ? (
                  <p className="p-4 text-center text-slate-500">No stock transactions recorded for this item yet.</p>
                ) : (
                  stockTransactions
                    .filter((tx) => tx.itemId === detailItem.itemId)
                    .map((tx) => (
                      <div key={tx.transactionId} className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                        <div>
                          <span className="font-medium uppercase">{tx.type.replace('_', ' ')}</span>
                          <span className="text-slate-500 ml-2">· {formatIndianDate(tx.transactionDate)}</span>
                          {tx.remarks && <p className="text-slate-500 text-[11px]">{tx.remarks}</p>}
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <p className="font-semibold">
                            {tx.type === 'stock_out' || tx.type === 'wastage' ? '-' : '+'}
                            {formatQty(tx.quantity)} {tx.unit}
                          </p>
                          <p className="text-[11px] text-slate-500">Bal: {formatQty(tx.newStock)}</p>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>

            {notes.filter((n) => n.entityType === 'item' && n.entityId === detailItem.itemId).length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-500">Linked Notes</h3>
                {notes
                  .filter((n) => n.entityType === 'item' && n.entityId === detailItem.itemId)
                  .map((n) => (
                    <div key={n.noteId} className="p-2.5 bg-slate-50 dark:bg-slate-800 rounded-lg text-xs">
                      <span className="font-semibold">{n.title}</span> — {n.description}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
