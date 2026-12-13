import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { MedicinesPage } from './pages/MedicinesPage';
import { PurchasePage } from './pages/PurchasePage';
import { AlertsPage } from './pages/AlertsPage';
import { LedgersPage } from './pages/LedgersPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { CashOutPage } from './pages/CashOutPage';
import { WeeklyCountPage } from './pages/WeeklyCountPage';
import DeadLettersPage from './pages/DeadLettersPage';
import { SuperAdminLoginPage } from './pages/SuperAdminLoginPage';
import { SuperAdminPage } from './pages/SuperAdminPage';
import { DemoSuperAdminPage } from './pages/DemoSuperAdminPage';
import { enableDemoMode } from './lib/demoMode';

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { ready, currentStaff } = useApp();
  if (!ready) return null;
  if (!currentStaff) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function RootEntry() {
  const { ready, currentStaff } = useApp();
  if (!ready) return null;
  if (!currentStaff) {
    return <LoginPage />;
  }
  return <DashboardPage />;
}

function DemoEntry() {
  const { ready, currentStaff } = useApp();
  React.useEffect(() => {
    enableDemoMode();
  }, []);
  if (!ready || !currentStaff) return null;
  return <Navigate to="/pos" replace />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RootEntry />} />
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route
        path="/pos"
        element={
          <RequireAuth>
            <PosPage />
          </RequireAuth>
        }
      />
      <Route
        path="/medicines"
        element={
          <RequireAuth>
            <MedicinesPage />
          </RequireAuth>
        }
      />
      <Route
        path="/purchase"
        element={
          <RequireAuth>
            <PurchasePage />
          </RequireAuth>
        }
      />
      <Route
        path="/alerts"
        element={
          <RequireAuth>
            <AlertsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/ledgers"
        element={
          <RequireAuth>
            <LedgersPage />
          </RequireAuth>
        }
      />
      <Route
        path="/reports"
        element={
          <RequireAuth>
            <ReportsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireAuth>
            <SettingsPage />
          </RequireAuth>
        }
      />
      <Route
        path="/cash-out"
        element={
          <RequireAuth>
            <CashOutPage />
          </RequireAuth>
        }
      />
      <Route
        path="/weekly-count"
        element={
          <RequireAuth>
            <WeeklyCountPage />
          </RequireAuth>
        }
      />
      <Route
        path="/dead-letters"
        element={
          <RequireAuth>
            <DeadLettersPage />
          </RequireAuth>
        }
      />
      <Route path="/demo" element={<DemoEntry />} />
      <Route path="/demo/super-admin" element={<DemoSuperAdminPage />} />
      <Route path="/super-admin/login" element={<SuperAdminLoginPage />} />
      <Route path="/super-admin" element={<SuperAdminPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </BrowserRouter>
  );
}
