import React, { useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  ClipboardCheck,
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Scale,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  StickyNote,
  Sun,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { markAllNotificationsRead, markNotificationRead } from '../services/firestoreService';
import { formatIndianDate, getTodayISO } from '../utils/formatters';

const HOTEL_EMBLEM_SRC = '/src/assets/images/hotel_brand_emblem_1796117259777.jpg';

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    userProfile,
    hotel,
    items,
    suppliers,
    purchases,
    notes,
    notifications,
    indents,
    orderLists,
    signOut,
    theme,
    toggleTheme,
    language,
    setLanguage,
    t,
    isAdmin,
    canIssueStock,
  } = useApp();

  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [emblemError, setEmblemError] = useState(false);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.isRead),
    [notifications]
  );

  const lowStockCount = useMemo(
    () => items.filter((i) => i.isActive && i.currentStock <= i.minimumStock).length,
    [items]
  );

  const openIndentCount = useMemo(
    () => indents.filter((i) => i.status === 'pending' || i.status === 'partial').length,
    [indents]
  );

  const pendingOrderListCount = useMemo(
    () => orderLists.filter((o) => o.status === 'pending_manager').length,
    [orderLists]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ label: string; meta: string; path: string }> = [];
    items
      .filter((i) => i.name.toLowerCase().includes(q) || i.itemCode.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((i) =>
        results.push({ label: i.name, meta: `Item · ${i.itemCode} · ${i.currentStock} ${i.unit}`, path: '/items' })
      );
    suppliers
      .filter((s) => s.name.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((s) =>
        results.push({ label: s.name, meta: `Supplier · ${s.contactPerson || s.phone || 'Vendor'}`, path: '/suppliers' })
      );
    purchases
      .filter((p) => p.invoiceNumber.toLowerCase().includes(q) || p.supplierName.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((p) =>
        results.push({ label: `Inv ${p.invoiceNumber}`, meta: `Purchase · ${p.supplierName}`, path: '/purchases' })
      );
    notes
      .filter((n) => n.title.toLowerCase().includes(q))
      .slice(0, 2)
      .forEach((n) => results.push({ label: n.title, meta: `Note · ${n.priority}`, path: '/notes' }));
    return results;
  }, [searchQuery, items, suppliers, purchases, notes]);

  const navItems = [
    { to: '/', label: t.nav.dashboard, icon: LayoutDashboard },
    { to: '/items', label: t.nav.items, icon: Package },
    { to: '/indents', label: t.nav.indents, icon: ClipboardCheck, count: openIndentCount },
    ...(canIssueStock
      ? [
          { to: '/stock-in', label: t.nav.stockIn, icon: ArrowDownToLine },
          { to: '/stock-out', label: t.nav.stockOut, icon: ArrowUpFromLine },
          { to: '/daily-register', label: t.nav.dailyRegister, icon: ClipboardList },
          { to: '/order-lists', label: t.nav.orderLists, icon: ShoppingBag, count: pendingOrderListCount },
        ]
      : []),
    { to: '/purchases', label: t.nav.purchases, icon: ShoppingCart },
    { to: '/suppliers', label: t.nav.suppliers, icon: Building2 },
    { to: '/price-comparison', label: t.nav.priceComparison, icon: Scale },
    { to: '/price-history', label: t.nav.priceHistory, icon: TrendingUp },
    { to: '/notes', label: t.nav.notes, icon: StickyNote },
    { to: '/alerts', label: t.nav.alerts, icon: AlertTriangle, count: lowStockCount },
    { to: '/reports', label: t.nav.reports, icon: BarChart3 },
    { to: '/users', label: t.nav.users, icon: Users },
    { to: '/settings', label: t.nav.settings, icon: Settings },
  ];

  const todayFormatted = formatIndianDate(getTodayISO());
  const roleLabel = userProfile ? t.roles[userProfile.role] : '';

  const SidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
        {!emblemError ? (
          <img
            src={HOTEL_EMBLEM_SRC}
            alt="Hotel Emblem"
            referrerPolicy="no-referrer"
            onError={() => setEmblemError(true)}
            className="w-9 h-9 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
          />
        ) : (
          <div className="w-9 h-9 rounded-lg bg-slate-900 dark:bg-amber-600 text-amber-300 dark:text-white flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
        )}
        <div className="min-w-0">
          <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            {hotel?.name || 'The Grand Aurum Palace'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{t.shortTitle}</p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5" aria-label="Primary Sidebar Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-slate-900 text-white dark:bg-amber-600 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`
              }
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                  {item.count}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="truncate">{userProfile?.displayName || 'Staff'}</span>
          <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 shrink-0">{roleLabel}</span>
        </div>
        {isAdmin && (
          <p className="px-1 pt-0.5 text-[11px] text-slate-400 dark:text-slate-500 truncate">
            {userProfile?.email}
          </p>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[260px] shrink-0 sticky top-0 h-screen no-print">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-[268px] max-w-[85vw] h-full z-10">{SidebarContent}</aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Global Search */}
            <div className="relative max-w-md w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => window.setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.topbar.searchPlaceholder}
                className="w-full pl-9 pr-8 py-1.5 text-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {searchFocused && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg overflow-hidden z-40">
                  {searchResults.map((res, idx) => (
                    <button
                      key={res.label + idx}
                      type="button"
                      onMouseDown={() => {
                        setSearchQuery('');
                        navigate(res.path);
                      }}
                      className="w-full text-left px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-3 border-b last:border-b-0 border-slate-100 dark:border-slate-800"
                    >
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{res.label}</span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">{res.meta}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden md:inline-block font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {todayFormatted}
            </span>

            {/* Language Selector */}
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  language === 'en'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage('hi')}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  language === 'hi'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                हिन्दी
              </button>
            </div>

            {/* Light/Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.topbar.lightMode : t.topbar.darkMode}
              title={theme === 'dark' ? t.topbar.lightMode : t.topbar.darkMode}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label={t.topbar.notifications}
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications.length > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded bg-red-600 text-white font-mono text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadNotifications.length > 9 ? '9+' : unreadNotifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {t.topbar.notifications}
                    </span>
                    {unreadNotifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllNotificationsRead(unreadNotifications.map((n) => n.notificationId))}
                        className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
                      >
                        {t.topbar.markAllRead}
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.slice(0, 8).length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                        {t.topbar.noNotifications}
                      </p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.notificationId}
                          onClick={() => {
                            if (!n.isRead) void markNotificationRead(n.notificationId);
                            setNotifOpen(false);
                            if (n.type === 'low_stock' || n.type === 'out_of_stock') navigate('/alerts');
                            else if (n.type === 'price_hike') navigate('/price-history');
                            else if (n.type === 'purchase_confirmed') navigate('/purchases');
                            else if (n.type === 'indent_request') navigate('/indents');
                            else if (n.type === 'order_list') navigate('/order-lists');
                          }}
                          className={`px-4 py-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors ${
                            !n.isRead ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {n.title}
                            </span>
                            <span
                              className={`text-[10px] font-medium shrink-0 ${
                                n.severity === 'critical'
                                  ? 'text-red-600 dark:text-red-400'
                                  : n.severity === 'warning'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {n.severity.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      navigate('/alerts');
                    }}
                    className="w-full px-4 py-2.5 text-xs font-medium text-center border-t border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    View Low Stock &amp; Price Alerts
                  </button>
                </div>
              )}
            </div>

            {/* User Profile + Sign Out */}
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
              <div className="hidden sm:block text-right leading-tight">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 max-w-[120px] truncate">
                  {userProfile?.displayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{roleLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                title={t.topbar.signOut}
                aria-label={t.topbar.signOut}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
