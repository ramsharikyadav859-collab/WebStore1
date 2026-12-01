import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Power, Search, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { DataTableShell } from '../components/DataTableShell';
import { saveSupplier } from '../services/firestoreService';
import type { Supplier } from '../types/models';
import { formatINR } from '../utils/formatters';

export function SuppliersPage() {
  const { userProfile, suppliers, purchases, dataLoading, canEditMaster, t, pushToast } = useApp();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    gstNumber: '',
    address: '',
    categoryFocus: '',
    paymentTerms: 'Net 15 Days',
    rating: '4.5',
    isActive: true,
  });

  const spendBySupplier = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    purchases
      .filter((p) => p.status === 'confirmed')
      .forEach((p) => {
        const cur = map.get(p.supplierId) || { count: 0, total: 0 };
        map.set(p.supplierId, { count: cur.count + 1, total: cur.total + p.totalAmount });
      });
    return map;
  }, [purchases]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.contactPerson || '').toLowerCase().includes(q) ||
        (s.categoryFocus || '').toLowerCase().includes(q)
    );
  }, [suppliers, search]);

  const paged = useMemo(() => {
    const start = (page - 1) * 10;
    return filtered.slice(start, start + 10);
  }, [filtered, page]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      contactPerson: '',
      phone: '',
      email: '',
      gstNumber: '',
      address: '',
      categoryFocus: '',
      paymentTerms: 'Net 15 Days',
      rating: '4.5',
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (sup: Supplier) => {
    setEditing(sup);
    setForm({
      name: sup.name,
      contactPerson: sup.contactPerson || '',
      phone: sup.phone || '',
      email: sup.email || '',
      gstNumber: sup.gstNumber || '',
      address: sup.address || '',
      categoryFocus: sup.categoryFocus || '',
      paymentTerms: sup.paymentTerms || '',
      rating: String(sup.rating ?? 4.5),
      isActive: sup.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    setSaving(true);
    try {
      await saveSupplier(userProfile, {
        supplierId: editing?.supplierId,
        name: form.name,
        contactPerson: form.contactPerson,
        phone: form.phone,
        email: form.email,
        gstNumber: form.gstNumber,
        address: form.address,
        categoryFocus: form.categoryFocus,
        paymentTerms: form.paymentTerms,
        rating: Number(form.rating) || 4.5,
        isActive: form.isActive,
      });
      pushToast({ title: editing ? 'Supplier updated' : 'Supplier added', variant: 'success' });
      setModalOpen(false);
    } catch (err) {
      pushToast({ title: 'Save failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (sup: Supplier) => {
    if (!userProfile) return;
    try {
      await saveSupplier(userProfile, {
        supplierId: sup.supplierId,
        name: sup.name,
        contactPerson: sup.contactPerson,
        phone: sup.phone,
        email: sup.email,
        gstNumber: sup.gstNumber,
        address: sup.address,
        categoryFocus: sup.categoryFocus,
        paymentTerms: sup.paymentTerms,
        rating: sup.rating,
        isActive: !sup.isActive,
      });
      pushToast({ title: sup.isActive ? 'Supplier deactivated' : 'Supplier activated', variant: 'info' });
    } catch (err) {
      pushToast({ title: 'Update failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{t.nav.suppliers}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Approved hotel vendors, GST registration, payment terms, and spend tracking.
          </p>
        </div>
        {canEditMaster && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Supplier
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search suppliers by name, contact, or category..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
          />
        </div>
      </div>

      <DataTableShell
        loading={dataLoading}
        isEmpty={filtered.length === 0}
        emptyTitle="No suppliers found"
        emptyDescription="Add wholesale grocery vendors to enable purchase orders and price comparisons."
        page={page}
        pageSize={10}
        totalItems={filtered.length}
        onPageChange={setPage}
      >
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-4 py-3 font-semibold">Supplier Name</th>
              <th className="px-4 py-3 font-semibold">Contact</th>
              <th className="px-4 py-3 font-semibold">GSTIN</th>
              <th className="px-4 py-3 font-semibold">Focus · Terms</th>
              <th className="px-4 py-3 font-semibold text-right">Confirmed Spend</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {paged.map((sup) => {
              const agg = spendBySupplier.get(sup.supplierId) || { count: 0, total: 0 };
              return (
                <tr key={sup.supplierId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5">
                    <p className="font-medium text-slate-900 dark:text-slate-100">{sup.name}</p>
                    {sup.address && <p className="text-[11px] text-slate-500 truncate max-w-[220px]">{sup.address}</p>}
                  </td>
                  <td className="px-4 py-2.5">
                    <p>{sup.contactPerson || '—'}</p>
                    <p className="font-mono text-[11px] text-slate-500">{sup.phone || sup.email || '—'}</p>
                  </td>
                  <td className="px-4 py-2.5 font-mono">{sup.gstNumber || '—'}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                    {sup.categoryFocus || 'General'} · {sup.paymentTerms || 'Standard'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">
                    {formatINR(agg.total)}
                    <span className="block text-[10px] text-slate-500">{agg.count} orders</span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={sup.isActive ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-slate-400'}>
                      {sup.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {canEditMaster && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(sup)}
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Edit supplier"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggle(sup)}
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Toggle status"
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </DataTableShell>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold">{editing ? 'Edit Supplier' : 'Add Supplier'}</h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Vendor / Company Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Contact Person</label>
                <input
                  value={form.contactPerson}
                  onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Phone</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">GSTIN</label>
                <input
                  value={form.gstNumber}
                  onChange={(e) => setForm({ ...form, gstNumber: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Category Focus</label>
                <input
                  value={form.categoryFocus}
                  onChange={(e) => setForm({ ...form, categoryFocus: e.target.value })}
                  placeholder="e.g. Grains & Oils"
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Payment Terms</label>
                <input
                  value={form.paymentTerms}
                  onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Address</label>
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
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
                  {saving ? 'Saving...' : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
