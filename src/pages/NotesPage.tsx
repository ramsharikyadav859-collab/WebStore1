import React, { useMemo, useState } from 'react';
import { Pencil, Plus, StickyNote, Trash2, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DataTableShell } from '../components/DataTableShell';
import { removeNote, saveNote } from '../services/firestoreService';
import type { FollowUpStatus, NoteEntityType, NoteEntry, NotePriority } from '../types/models';
import { formatIndianDateTime } from '../utils/formatters';

export function NotesPage() {
  const { userProfile, notes, items, suppliers, purchases, stockTransactions, dataLoading, isAdmin, t, pushToast } =
    useApp();

  const [entityFilter, setEntityFilter] = useState<'all' | NoteEntityType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FollowUpStatus>('all');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<NoteEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteEntry | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    entityType: 'item' as NoteEntityType,
    entityId: '',
    title: '',
    description: '',
    priority: 'medium' as NotePriority,
    followUpStatus: 'open' as FollowUpStatus,
  });

  const entityOptions = useMemo(() => {
    if (form.entityType === 'item') return items.map((i) => ({ id: i.itemId, label: i.name }));
    if (form.entityType === 'supplier') return suppliers.map((s) => ({ id: s.supplierId, label: s.name }));
    if (form.entityType === 'purchase')
      return purchases.map((p) => ({ id: p.purchaseId, label: `${p.invoiceNumber} (${p.supplierName})` }));
    if (form.entityType === 'stock_transaction')
      return stockTransactions.slice(0, 50).map((tx) => ({
        id: tx.transactionId,
        label: `${tx.itemName} (${tx.type} ${tx.quantity} ${tx.unit})`,
      }));
    return [];
  }, [form.entityType, items, suppliers, purchases, stockTransactions]);

  const filtered = useMemo(() => {
    return notes.filter((n) => {
      if (entityFilter !== 'all' && n.entityType !== entityFilter) return false;
      if (statusFilter !== 'all' && n.followUpStatus !== statusFilter) return false;
      return true;
    });
  }, [notes, entityFilter, statusFilter]);

  const paged = useMemo(() => {
    const start = (page - 1) * 12;
    return filtered.slice(start, start + 12);
  }, [filtered, page]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      entityType: 'item',
      entityId: '',
      title: '',
      description: '',
      priority: 'medium',
      followUpStatus: 'open',
    });
    setModalOpen(true);
  };

  const openEdit = (n: NoteEntry) => {
    setEditing(n);
    setForm({
      entityType: n.entityType,
      entityId: n.entityId || '',
      title: n.title,
      description: n.description,
      priority: n.priority,
      followUpStatus: n.followUpStatus,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    const found = entityOptions.find((opt) => opt.id === form.entityId);
    setSaving(true);
    try {
      await saveNote(userProfile, {
        noteId: editing?.noteId,
        entityType: form.entityType,
        entityId: form.entityId,
        entityLabel: found?.label || editing?.entityLabel || 'General',
        title: form.title,
        description: form.description,
        priority: form.priority,
        followUpStatus: form.followUpStatus,
      });
      pushToast({ title: editing ? 'Note updated' : 'Note created', variant: 'success' });
      setModalOpen(false);
    } catch (err) {
      pushToast({ title: 'Save failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!userProfile || !deleteTarget) return;
    setSaving(true);
    try {
      await removeNote(userProfile, deleteTarget.noteId);
      pushToast({ title: 'Note deleted', variant: 'info' });
      setDeleteTarget(null);
    } catch (err) {
      pushToast({ title: 'Delete failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <StickyNote className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            {t.nav.notes}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Attach quality remarks, supplier follow-ups, and kitchen observations to any record.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Add Note
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <select
          value={entityFilter}
          onChange={(e) => {
            setEntityFilter(e.target.value as 'all' | NoteEntityType);
            setPage(1);
          }}
          className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <option value="all">All Linked Records</option>
          <option value="item">Grocery Items</option>
          <option value="supplier">Suppliers</option>
          <option value="purchase">Purchases</option>
          <option value="stock_transaction">Stock Transactions</option>
          <option value="general">General</option>
        </select>

        <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
          {(['all', 'open', 'in_progress', 'resolved'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`px-3 py-1 font-medium rounded-md capitalize ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <DataTableShell
        loading={dataLoading}
        isEmpty={filtered.length === 0}
        emptyTitle="No notes logged yet"
        emptyDescription="Create notes on items, suppliers, or invoices to track quality issues and follow-ups."
        page={page}
        pageSize={12}
        totalItems={filtered.length}
        onPageChange={setPage}
      >
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-4 py-3 font-semibold">Date &amp; Time</th>
              <th className="px-4 py-3 font-semibold">Title &amp; Description</th>
              <th className="px-4 py-3 font-semibold">Linked Record</th>
              <th className="px-4 py-3 font-semibold">Priority</th>
              <th className="px-4 py-3 font-semibold">Follow-Up</th>
              <th className="px-4 py-3 font-semibold">Created By</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {paged.map((n) => {
              const canMutate = isAdmin || n.createdBy === userProfile?.uid;
              return (
                <tr key={n.noteId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatIndianDateTime(n.createdAt)}
                  </td>
                  <td className="px-4 py-2.5 max-w-md">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</p>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">{n.description}</p>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="capitalize text-slate-500">{n.entityType.replace('_', ' ')}</span>
                    {n.entityLabel && <p className="font-medium text-slate-800 dark:text-slate-200">{n.entityLabel}</p>}
                  </td>
                  <td className="px-4 py-2.5 uppercase font-semibold">
                    <span
                      className={
                        n.priority === 'urgent'
                          ? 'text-red-600 dark:text-red-400'
                          : n.priority === 'high'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }
                    >
                      {n.priority}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 capitalize">
                    <span
                      className={
                        n.followUpStatus === 'resolved'
                          ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                          : 'text-amber-700 dark:text-amber-400 font-medium'
                      }
                    >
                      {n.followUpStatus.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{n.createdByName}</td>
                  <td className="px-4 py-2.5 text-right">
                    {canMutate && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(n)}
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Edit note"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(n)}
                          className="p-1.5 rounded hover:bg-red-50 text-red-600 dark:hover:bg-red-950/40"
                          title="Delete note"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="text-base font-semibold">{editing ? 'Edit Note' : 'New Operational Note'}</h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {!editing && (
                <>
                  <div>
                    <label className="block font-medium mb-1">Entity Type</label>
                    <select
                      value={form.entityType}
                      onChange={(e) => setForm({ ...form, entityType: e.target.value as NoteEntityType, entityId: '' })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <option value="item">Grocery Item</option>
                      <option value="supplier">Supplier</option>
                      <option value="purchase">Purchase Invoice</option>
                      <option value="stock_transaction">Stock Transaction</option>
                      <option value="general">General</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Specific Record</label>
                    <select
                      disabled={form.entityType === 'general'}
                      value={form.entityId}
                      onChange={(e) => setForm({ ...form, entityId: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-50"
                    >
                      <option value="">General / Unlinked</option>
                      {entityOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Note Title *</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Description *</label>
                <textarea
                  required
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Priority</label>
                <select
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value as NotePriority })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Follow-Up Status</label>
                <select
                  value={form.followUpStatus}
                  onChange={(e) => setForm({ ...form, followUpStatus: e.target.value as FollowUpStatus })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="resolved">Resolved</option>
                </select>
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
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-amber-600 text-white font-medium"
                >
                  {saving ? 'Saving...' : t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Note?"
        description={`Are you sure you want to delete "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        danger
        loading={saving}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
