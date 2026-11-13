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
