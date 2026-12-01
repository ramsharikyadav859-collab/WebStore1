import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Database,
  IndianRupee,
  Package,
  PackageX,
  ShoppingBag,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { HorizontalRankChart, SimpleBarChart } from '../components/Charts';
import { seedStarterCatalog } from '../services/firestoreService';
import { formatIndianDate, formatINR, formatQty, getTodayISO, shiftDateISO } from '../utils/formatters';

export function DashboardPage() {
  const {
    userProfile,
    items,
    purchases,
    stockTransactions,
    priceHistory,
    categories,
    isManagerOrAdmin,
    t,
    pushToast,
  } = useApp();

  const [seeding, setSeeding] = useState(false);
  const today = getTodayISO();

  const stats = useMemo(() => {
    const activeItems = items.filter((i) => i.isActive);
    const totalItems = activeItems.length;
    const totalStockQty = activeItems.reduce((sum, i) => sum + (i.currentStock || 0), 0);
    const totalInventoryValue = activeItems.reduce(
      (sum, i) => sum + (i.currentStock || 0) * (i.lastPurchaseRate || i.currentMarketRate || 0),
      0
    );
    const todayPurchases = purchases
      .filter((p) => p.status === 'confirmed' && p.purchaseDate === today)
      .reduce((sum, p) => sum + (p.totalAmount || 0), 0);

    const todayConsumption = stockTransactions
      .filter((tx) => (tx.type === 'stock_out' || tx.type === 'wastage') && tx.transactionDate === today)
      .reduce((sum, tx) => sum + (tx.quantity || 0), 0);

    const lowStock = activeItems.filter((i) => i.currentStock > 0 && i.currentStock <= i.minimumStock).length;
    const outOfStock = activeItems.filter((i) => i.currentStock <= 0).length;
    const priceHikes = priceHistory.filter((ph) => ph.isAlertTriggered).length;

    return {
      totalItems,
      totalStockQty,
      totalInventoryValue,
      todayPurchases,
      todayConsumption,
      lowStock,
      outOfStock,
      priceHikes,
    };
  }, [items, purchases, stockTransactions, priceHistory, today]);

  // Chart 1: Daily grocery consumption (Last 7 days)
  const dailyConsumptionData = useMemo(() => {
    const days: string[] = [];
    for (let i = 6; i >= 0; i--) {
      days.push(shiftDateISO(today, -i));
    }
    return days.map((iso) => {
      const total = stockTransactions
        .filter((tx) => tx.transactionDate === iso && (tx.type === 'stock_out' || tx.type === 'wastage'))
        .reduce((sum, tx) => sum + tx.quantity, 0);
      return {
        label: iso.slice(5).split('-').reverse().join('/'),
        value: total,
      };
    });
  }, [stockTransactions, today]);

  // Chart 2: Monthly purchase expenses (Last 6 months)
  const monthlyExpenseData = useMemo(() => {
    const map = new Map<string, number>();
    purchases
      .filter((p) => p.status === 'confirmed')
      .forEach((p) => {
        const ym = p.purchaseDate.slice(0, 7); // YYYY-MM
        map.set(ym, (map.get(ym) || 0) + p.totalAmount);
      });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([ym, total]) => ({
        label: ym,
        value: total,
      }));
  }, [purchases]);

  // Chart 3: Price increases by category (average % increase)
  const categoryHikeData = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    priceHistory.forEach((ph) => {
      if (ph.percentageIncreased > 0) {
        const prev = map.get(ph.categoryName) || { sum: 0, count: 0 };
        map.set(ph.categoryName, { sum: prev.sum + ph.percentageIncreased, count: prev.count + 1 });
      }
    });
    return Array.from(map.entries())
      .map(([cat, agg]) => ({
        label: cat,
        value: agg.sum / agg.count,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [priceHistory]);

  // Chart 4: Supplier-wise purchase expenses
  const supplierSpendData = useMemo(() => {
    const map = new Map<string, number>();
    purchases
      .filter((p) => p.status === 'confirmed')
      .forEach((p) => {
        map.set(p.supplierName, (map.get(p.supplierName) || 0) + p.totalAmount);
      });
    return Array.from(map.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [purchases]);

  const handleSeedStarter = async () => {
    if (!userProfile) return;
    setSeeding(true);
    try {
      await seedStarterCatalog(userProfile);
      pushToast({
        title: 'Starter catalog loaded',
        description: 'Categories, items, suppliers, quotes, and alerts have been saved to Firestore.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Failed to seed starter catalog',
        description: err instanceof Error ? err.message : 'Unknown error',
        variant: 'error',
      });
    } finally {
      setSeeding(false);
    }
  };

  const kpiCards = [
    {
      label: t.dashboard.totalItems,
      value: formatQty(stats.totalItems),
      icon: Package,
      to: '/items',
      tone: 'text-slate-900 dark:text-slate-100',
    },
    {
      label: t.dashboard.totalStockQty,
      value: formatQty(stats.totalStockQty),
      icon: Utensils,
      to: '/daily-register',
      tone: 'text-slate-900 dark:text-slate-100',
    },
    {
      label: t.dashboard.inventoryValue,
      value: formatINR(stats.totalInventoryValue),
      icon: IndianRupee,
      to: '/reports',
      tone: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      label: t.dashboard.todayPurchases,
      value: formatINR(stats.todayPurchases),
      icon: ShoppingBag,
      to: '/purchases',
      tone: 'text-slate-900 dark:text-slate-100',
    },
    {
      label: t.dashboard.todayConsumption,
      value: `${formatQty(stats.todayConsumption)} units`,
      icon: ArrowRight,
      to: '/stock-out',
      tone: 'text-slate-900 dark:text-slate-100',
    },
    {
      label: t.dashboard.lowStockItems,
      value: formatQty(stats.lowStock),
      icon: AlertTriangle,
      to: '/alerts',
      tone: stats.lowStock > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100',
    },
    {
      label: t.dashboard.outOfStockItems,
      value: formatQty(stats.outOfStock),
      icon: PackageX,
      to: '/alerts',
      tone: stats.outOfStock > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100',
    },
    {
      label: t.dashboard.priceHikeAlerts,
      value: formatQty(stats.priceHikes),
      icon: TrendingUp,
      to: '/price-history',
      tone: stats.priceHikes > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.dashboard.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{t.dashboard.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/daily-register"
            className="px-4 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {t.nav.dailyRegister}
          </Link>
          {isManagerOrAdmin && (
            <Link
              to="/purchases"
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              + {t.purchases.newPurchase}
            </Link>
          )}
        </div>
      </div>

      {/* Starter Catalog Banner when Firestore is fresh */}
      {isManagerOrAdmin && items.length === 0 && categories.length === 0 && (
        <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/60 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.dashboard.initStarterTitle}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t.dashboard.initStarterDesc}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedStarter()}
            className="px-4 py-2 text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {seeding ? 'Populating Firestore...' : t.dashboard.initStarterBtn}
          </button>
        </div>
      )}

      {/* 8 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</span>
                <Icon className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
              </div>
              <p className={`mt-2 font-mono tabular-nums text-2xl font-bold ${card.tone}`}>{card.value}</p>
            </Link>
          );
        })}
      </div>

      {/* 4 Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.dashboard.dailyConsumptionChart}
          </h2>
          <SimpleBarChart
            data={dailyConsumptionData}
            valueType="number"
            barColor="#0f172a"
            emptyText="Record Stock Out or Daily Register consumption to populate this chart."
          />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.dashboard.monthlyExpensesChart}
          </h2>
          <SimpleBarChart
            data={monthlyExpenseData}
            valueType="currency"
            barColor="#d97706"
            emptyText="Confirm a purchase invoice to track monthly grocery expenditure."
          />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            {t.dashboard.categoryHikeChart}
          </h2>
          <HorizontalRankChart
            data={categoryHikeData}
            valueType="percent"
            accentColor="#dc2626"
            emptyText="No category price increases logged yet."
          />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            {t.dashboard.supplierSpendChart}
          </h2>
          <HorizontalRankChart
            data={supplierSpendData}
            valueType="currency"
            accentColor="#16a34a"
            emptyText="No confirmed supplier purchases recorded yet."
          />
        </div>
      </div>

      {/* Recent Activity Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.dashboard.recentActivity}
          </h2>
          <Link to="/stock-in" className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline">
            Record Movement
          </Link>
        </div>
        {stockTransactions.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No stock movements recorded yet. Use Stock In, Stock Out, or Purchase Management to log inventory updates.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Item</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold text-right">Quantity</th>
                  <th className="px-4 py-3 font-semibold text-right">Stock After</th>
                  <th className="px-4 py-3 font-semibold text-right">Value</th>
                  <th className="px-4 py-3 font-semibold">Staff / Dept</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {stockTransactions.slice(0, 10).map((tx) => {
                  const isAdd = tx.type === 'stock_in' || tx.type === 'purchase';
                  return (
                    <tr key={tx.transactionId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatIndianDate(tx.transactionDate)}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">{tx.itemName}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`font-medium ${
                            isAdd
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : tx.type === 'wastage'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {tx.type.replace('_', ' ').toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {isAdd ? '+' : '-'}
                        {formatQty(tx.quantity)} {tx.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatQty(tx.newStock)} {tx.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">
                        {formatINR(tx.totalValue)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                        {tx.createdByName} · {tx.department || 'Kitchen'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
