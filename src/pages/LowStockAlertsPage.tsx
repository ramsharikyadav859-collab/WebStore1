import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, PackageX, ShoppingBag, ShoppingCart } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { markAllNotificationsRead, markNotificationRead } from '../services/firestoreService';
import { formatIndianDateTime, formatINR, formatQty, round2 } from '../utils/formatters';

export function LowStockAlertsPage() {
  const { items, notifications, canIssueStock, canConfirmPurchase, t } = useApp();
  const navigate = useNavigate();

  const alertItems = useMemo(() => {
    return items
      .filter((i) => i.isActive && i.currentStock <= i.minimumStock)
      .sort((a, b) => a.currentStock - b.currentStock);
  }, [items]);

  const outOfStockItems = useMemo(
    () => alertItems.filter((i) => i.currentStock <= 0),
    [alertItems]
  );

  const unreadIds = useMemo(
    () => notifications.filter((n) => !n.isRead).map((n) => n.notificationId),
    [notifications]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            {t.nav.alerts}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Items at or below minimum threshold requiring immediate store replenishment.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canIssueStock && (
            <Link
              to="/stock-in"
              className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              Record Stock In
            </Link>
          )}
          {canIssueStock && alertItems.length > 0 && (
            <button
              type="button"
              onClick={() =>
                navigate('/order-lists', {
                  state: {
                    title: 'Low & Out-of-Stock Replenishment List',
                    prefillItems: alertItems.map((it) => ({
                      itemId: it.itemId,
                      orderQty: Math.max(1, round2(it.minimumStock - it.currentStock || 10)),
                    })),
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-lg"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Prepare Order List ({alertItems.length})
            </button>
          )}
          {canConfirmPurchase && outOfStockItems.length > 0 && (
            <button
              type="button"
              onClick={() =>
                navigate('/purchases', {
                  state: {
                    remarks: 'Immediate procurement for out-of-stock grocery items',
                    prefillLines: outOfStockItems.map((it) => ({
                      itemId: it.itemId,
                      quantity: Math.max(1, round2(it.minimumStock || 10)),
                      rate: it.lastPurchaseRate || it.currentMarketRate,
                    })),
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Purchase Out-of-Stock ({outOfStockItems.length})
            </button>
          )}
          {canConfirmPurchase && (
            <Link
              to="/purchases"
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg"
            >
              Create Purchase Order
            </Link>
          )}
        </div>
      </div>

      {/* Low Stock & Out of Stock Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Critical Inventory Thresholds ({alertItems.length})</h2>
        </div>
        {alertItems.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            All active grocery items are currently above minimum stock thresholds.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="px-4 py-3 font-semibold">Item</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold text-right">Current Stock</th>
                  <th className="px-4 py-3 font-semibold text-right">Minimum Stock</th>
                  <th className="px-4 py-3 font-semibold text-right">Shortfall</th>
                  <th className="px-4 py-3 font-semibold text-right">Est. Reorder Cost</th>
                  <th className="px-4 py-3 font-semibold">Preferred Supplier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {alertItems.map((it) => {
                  const isOut = it.currentStock <= 0;
                  const shortfall = Math.max(0, it.minimumStock - it.currentStock);
                  const reorderCost = shortfall * (it.lastPurchaseRate || it.currentMarketRate);
                  return (
                    <tr key={it.itemId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          {isOut ? (
                            <PackageX className="w-4 h-4 text-red-600 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          )}
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{it.name}</p>
                            <p className="text-[11px] font-mono text-slate-500">{it.itemCode}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{it.categoryName}</td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums font-bold ${
                          isOut ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatQty(it.currentStock)} {it.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatQty(it.minimumStock)} {it.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                        {formatQty(shortfall)} {it.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(reorderCost)}</td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                        {it.preferredSupplierName || 'Unassigned'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* System Notifications Feed */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Recent Alert Feed</h2>
          {unreadIds.length > 0 && (
            <button
              type="button"
              onClick={() => void markAllNotificationsRead(unreadIds)}
              className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
            >
              Mark all read ({unreadIds.length})
            </button>
          )}
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {notifications.slice(0, 20).length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">No system notifications recorded yet.</p>
          ) : (
            notifications.slice(0, 20).map((n) => (
              <div
                key={n.notificationId}
                className={`px-5 py-3 flex items-center justify-between gap-4 text-xs ${
                  !n.isRead ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''
                }`}
              >
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {n.title}{' '}
                    <span className="font-normal text-slate-500 ml-1">· {formatIndianDateTime(n.createdAt)}</span>
                  </p>
                  <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => void markNotificationRead(n.notificationId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Check className="w-3 h-3" />
                    Mark Read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
