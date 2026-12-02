import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './contexts/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { ToastContainer } from './components/ToastContainer';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { GroceryItemsPage } from './pages/GroceryItemsPage';
import { IndentsPage } from './pages/IndentsPage';
import { OrderListsPage } from './pages/OrderListsPage';
import { StockMovementPage } from './pages/StockMovementPage';
import { DailyStockRegisterPage } from './pages/DailyStockRegisterPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { PriceComparisonPage } from './pages/PriceComparisonPage';
import { PriceHistoryPage } from './pages/PriceHistoryPage';
import { NotesPage } from './pages/NotesPage';
import { LowStockAlertsPage } from './pages/LowStockAlertsPage';
import { ReportsPage } from './pages/ReportsPage';
import { UserManagementPage } from './pages/UserManagementPage';
import { SettingsPage } from './pages/SettingsPage';

function StorekeeperOrAboveRoute({ children }: { children: React.ReactNode }) {
  const { canIssueStock } = useApp();
  if (!canIssueStock) {
    return <Navigate to="/indents" replace />;
  }
  return <>{children}</>;
}

function ProtectedShell({ children }: { children: React.ReactNode }) {
  const { authUser, userProfile, authLoading, signOut } = useApp();

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Verifying hotel credentials...
      </div>
    );
  }

  if (!authUser || !userProfile) {
    return <LoginPage />;
  }

  if (userProfile.status !== 'active') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Account Deactivated</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Your staff account ({userProfile.email}) is currently marked inactive. Contact your Hotel Administrator to restore access.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return <Layout>{children}</Layout>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <BrowserRouter>
          <ProtectedShell>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/items" element={<GroceryItemsPage />} />
              <Route path="/indents" element={<IndentsPage />} />
              <Route
                path="/stock-in"
                element={
                  <StorekeeperOrAboveRoute>
                    <StockMovementPage mode="in" />
                  </StorekeeperOrAboveRoute>
                }
              />
              <Route
                path="/stock-out"
                element={
                  <StorekeeperOrAboveRoute>
                    <StockMovementPage mode="out" />
                  </StorekeeperOrAboveRoute>
                }
              />
              <Route
                path="/daily-register"
                element={
                  <StorekeeperOrAboveRoute>
                    <DailyStockRegisterPage />
                  </StorekeeperOrAboveRoute>
                }
              />
              <Route
                path="/order-lists"
                element={
                  <StorekeeperOrAboveRoute>
                    <OrderListsPage />
                  </StorekeeperOrAboveRoute>
                }
              />
              <Route path="/purchases" element={<PurchasesPage />} />
              <Route path="/suppliers" element={<SuppliersPage />} />
              <Route path="/price-comparison" element={<PriceComparisonPage />} />
              <Route path="/price-history" element={<PriceHistoryPage />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/alerts" element={<LowStockAlertsPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/users" element={<UserManagementPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ProtectedShell>
          <ToastContainer />
        </BrowserRouter>
      </AppProvider>
    </ErrorBoundary>
  );
}
