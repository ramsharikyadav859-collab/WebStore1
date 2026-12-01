import React, { useEffect, useState } from 'react';
import { Database, Save, Settings as SettingsIcon } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { seedStarterCatalog, updateHotelSettings } from '../services/firestoreService';

export function SettingsPage() {
  const { userProfile, hotel, items, isAdmin, isManagerOrAdmin, t, pushToast } = useApp();
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [form, setForm] = useState({
    name: 'The Grand Aurum Palace',
    address: '',
    city: 'New Delhi',
    gstNumber: '',
    phone: '',
    email: '',
    lowStockAlertEnabled: true,
    priceHikeThresholdPct: '5',
  });

  useEffect(() => {
    if (hotel) {
      setForm({
        name: hotel.name || '',
        address: hotel.address || '',
        city: hotel.city || '',
        gstNumber: hotel.gstNumber || '',
        phone: hotel.phone || '',
        email: hotel.email || '',
        lowStockAlertEnabled: hotel.lowStockAlertEnabled ?? true,
        priceHikeThresholdPct: String(hotel.priceHikeThresholdPct ?? 5),
      });
    }
  }, [hotel]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !isAdmin) return;
    setSaving(true);
    try {
      await updateHotelSettings(userProfile, {
        name: form.name,
        address: form.address,
        city: form.city,
        gstNumber: form.gstNumber,
        phone: form.phone,
        email: form.email,
        lowStockAlertEnabled: form.lowStockAlertEnabled,
        priceHikeThresholdPct: Number(form.priceHikeThresholdPct) || 5,
      });
      pushToast({ title: 'Hotel settings updated', variant: 'success' });
    } catch (err) {
      pushToast({ title: 'Update failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSeed = async () => {
    if (!userProfile) return;
    setSeeding(true);
    try {
      await seedStarterCatalog(userProfile);
      pushToast({ title: 'Starter catalog populated in Firestore', variant: 'success' });
    } catch (err) {
      pushToast({ title: 'Seed failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <SettingsIcon className="w-6 h-6 text-amber-600 dark:text-amber-400" />
          {t.nav.settings}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Configure hotel property metadata, GSTIN, alert thresholds, and database utilities.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 className="text-sm font-semibold">Hotel Property &amp; Alert Thresholds</h2>
          {!isAdmin && <span className="text-slate-500">Read-only (Admin required to edit)</span>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block font-medium mb-1">Hotel Name *</label>
            <input
              required
              disabled={!isAdmin}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">City</label>
            <input
              disabled={!isAdmin}
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Hotel GSTIN</label>
            <input
              disabled={!isAdmin}
              value={form.gstNumber}
              onChange={(e) => setForm({ ...form, gstNumber: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Phone</label>
            <input
              disabled={!isAdmin}
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Procurement Email</label>
            <input
              disabled={!isAdmin}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-60"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium mb-1">Address</label>
            <input
              disabled={!isAdmin}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Price Hike Alert Threshold (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              disabled={!isAdmin}
              value={form.priceHikeThresholdPct}
              onChange={(e) => setForm({ ...form, priceHikeThresholdPct: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono tabular-nums disabled:opacity-60"
            />
          </div>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={form.lowStockAlertEnabled}
                onChange={(e) => setForm({ ...form, lowStockAlertEnabled: e.target.checked })}
              />
              <span>Enable automatic low-stock &amp; out-of-stock notifications</span>
            </label>
          </div>
        </div>

        {isAdmin && (
          <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-amber-600 text-white font-medium rounded-lg hover:opacity-90 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        )}
      </form>

      {isManagerOrAdmin && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <h3 className="text-sm font-semibold">Starter Kitchen Catalog</h3>
              <p className="text-slate-500 dark:text-slate-400">
                Currently tracking <strong className="font-mono">{items.length}</strong> grocery items in Firestore. You can seed standard Indian hotel categories, items, and supplier quotes at any time.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeed()}
            className="px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
          >
            {seeding ? 'Populating...' : 'Populate Starter Catalog'}
          </button>
        </div>
      )}
    </div>
  );
}
