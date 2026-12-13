import React, { useCallback, useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Home,
  ShoppingBag,
  Pill,
  PackagePlus,
  AlertTriangle,
  Wallet,
  BarChart3,
  Settings,
  UserCheck,
  QrCode,
  RefreshCw,
  WifiOff,
  CheckCircle2,
  Grid,
  Cross,
  Keyboard,
  X,
  Download,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useGlobalKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { trackDemoTrialClick } from '../lib/demoMode';

interface AppShellProps {
  title: string;
  titleBn: string;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { to: '/', label: 'Home Dashboard', labelBn: 'হোম', icon: Home, shortcut: 'Alt+1' },
  { to: '/pos', label: 'Quick Sell (POS)', labelBn: 'দ্রুত বিক্রয়', icon: ShoppingBag, shortcut: 'Alt+2' },
  { to: '/medicines', label: 'Medicine Catalog', labelBn: 'ওষুধ তালিকা', icon: Pill, shortcut: 'Alt+3' },
  { to: '/purchase', label: 'Stock-In Purchase', labelBn: 'স্টক ইন', icon: PackagePlus, shortcut: 'Alt+4' },
  { to: '/alerts', label: 'Inventory Alerts', labelBn: 'মেয়াদ সতর্কতা', icon: AlertTriangle, shortcut: 'Alt+5' },
  { to: '/ledgers', label: 'Baki & Supplier Ledger', labelBn: 'বাকি খাতা', icon: Wallet, shortcut: 'Alt+6' },
  { to: '/reports', label: 'Cash Book & Reports', labelBn: 'ক্যাশ ও রিপোর্ট', icon: BarChart3, shortcut: 'Alt+7' },
  { to: '/settings', label: 'Staff & Settings', labelBn: 'সেটিংস', icon: Settings, shortcut: 'Alt+8' },
];

export function AppShell({ title, titleBn, children }: AppShellProps) {
  const {
    pharmacyName,
    pharmacyNameBn,
    currentStaff,
    logout,
    lang,
    toggleLang,
    syncStatus,
    pendingCount,
    triggerSync,
    hydrationProgress,
    canInstallPwa,
    installPwa,
    isLiteMode,
    syncHealth,
    demoMode,
    switchDemoRole,
    shopPlan,
    setShopPlan,
    resetDemo,
    exitDemo,
    demoToast,
  } = useApp();
  const navigate = useNavigate();
  const [helpOpen, setHelpOpen] = useState(false);

  const toggleHelp = useCallback(() => setHelpOpen((v) => !v), []);
  useGlobalKeyboardShortcuts(toggleHelp);

  useEffect(() => {
    const onEsc = () => setHelpOpen(false);
    window.addEventListener('pharmadesk:escape', onEsc);
    return () => window.removeEventListener('pharmadesk:escape', onEsc);
  }, []);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-on-surface">
      {/* Persistent Desktop Sidebar (260px) */}
      <aside className="hidden lg:flex lg:w-[260px] lg:shrink-0 bg-[#FFFFFF] border-r border-[#E2E8F0] min-h-screen sticky top-0 h-screen flex-col justify-between p-4 no-print">
        <div className="flex flex-col gap-6 overflow-y-auto">
          <div className="flex items-center gap-2.5 px-2">
            <div className="w-10 h-10 rounded-lg bg-[#7C3AED] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Cross className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="font-title text-title-md text-[#0F172A] truncate">{pharmacyName}</p>
              <p className="font-bengali text-bengali-sm text-[#475569] truncate">{pharmacyNameBn}</p>
            </div>
          </div>

          <nav aria-label="Main navigation" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `flex items-center justify-between gap-2 min-h-[44px] px-3.5 rounded-lg font-label text-label-lg transition-colors duration-150 ${
                      isActive
                        ? 'bg-[#F5F3FF] text-[#7C3AED]'
                        : 'text-[#475569] hover:bg-[#F5F3FF] hover:text-[#7C3AED]'
                    }`
                  }
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="truncate">{lang === 'bn' ? item.labelBn : item.label}</span>
                  </span>
                  <span className="text-[11px] font-mono text-[#475569]/70 shrink-0">{item.shortcut}</span>
                </NavLink>
              );
            })}
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/', { replace: true });
              }}
              className="flex items-center justify-between gap-2 min-h-[44px] px-3.5 rounded-lg text-[#475569] hover:bg-[#F5F3FF] hover:text-[#7C3AED] font-label text-label-lg transition-colors duration-150 w-full text-left"
            >
              <span className="flex items-center gap-2.5">
                <UserCheck className="w-5 h-5 shrink-0" />
                <span>{lang === 'bn' ? 'পিন পরিবর্তন' : 'Switch Staff PIN'}</span>
              </span>
              <span className="text-[11px] font-mono text-[#475569]/70">Alt+9</span>
            </button>
          </nav>
        </div>

        {/* Mehedi IT Solution Brand Footer */}
        <div className="bg-[#F5F3FF] border border-[#EDE9FE] rounded-lg p-4 flex flex-col gap-1">
          <div className="flex items-center gap-1.5">
            <span className="w-5 h-5 rounded-sm bg-[#7C3AED] text-white flex items-center justify-center text-[11px] font-bold">
              M
            </span>
            <span className="font-label text-label-md text-[#7C3AED]">Mehedi IT Solution</span>
          </div>
          <p className="font-body text-xs text-[#475569] tabular-nums">
            Powered by Mehedi IT Solution (mehediit.com) | Hotline: 01788326333
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#F8FAFC]">
        {/* Sticky Top Header */}
        <header className="h-16 sticky top-0 z-20 bg-[#FFFFFF] border-b border-[#E2E8F0] px-4 lg:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#7C3AED] text-white flex items-center justify-center shrink-0 lg:hidden">
              <Cross className="w-5 h-5" />
            </div>
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-[#F5F3FF] border border-[#EDE9FE] text-[#7C3AED] text-xs font-semibold shrink-0">
              PharmaDesk Rx
            </span>
            <div className="min-w-0 flex items-center gap-2">
              <h1 className="font-headline text-title-lg lg:text-headline-md text-[#0F172A] truncate">{title}</h1>
              <span className="hidden md:inline font-bengali text-bengali-md text-[#475569] truncate">{titleBn}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hydrationProgress && (
              <span className="hidden xl:inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full bg-pale-lavender border border-soft-border-purple text-primary font-label text-label-md tabular-nums">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>
                  Syncing offline catalog: {hydrationProgress.loaded.toLocaleString()} /{' '}
                  {hydrationProgress.total.toLocaleString()}...
                </span>
              </span>
            )}

            <button
              type="button"
              onClick={toggleHelp}
              title="Keyboard Shortcuts (F1 or ?)"
              className="hidden lg:inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-md bg-surface-card border border-soft-border-purple text-muted-slate hover:text-primary hover:bg-pale-lavender font-label text-label-md"
            >
              <Keyboard className="w-4 h-4" />
              <span className="text-[11px] font-mono bg-pale-lavender text-primary px-1.5 py-0.5 rounded-sm">F1</span>
            </button>

            {canInstallPwa && (
              <button
                type="button"
                onClick={() => void installPwa()}
                className="min-h-[38px] px-3 rounded-lg bg-[#F5F3FF] border border-[#EDE9FE] text-[#7C3AED] hover:bg-[#EDE9FE] font-label text-label-md inline-flex items-center gap-1.5 transition-colors"
                title="Install PharmaDesk Rx as an offline desktop/mobile app"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            {/* Sync Status Pill */}
            <button
              type="button"
              onClick={() => void triggerSync()}
              title="Click to sync now"
              className={`min-h-[38px] px-3 rounded-full border font-label text-label-md inline-flex items-center gap-1.5 transition-colors ${
                syncStatus === 'error'
                  ? 'bg-rose-50 border-rose-300 text-rose-700'
                  : syncStatus === 'offline'
                  ? 'bg-warning-container border-warning text-on-warning-container'
                  : syncStatus === 'syncing'
                  ? 'bg-pale-lavender border-primary text-primary'
                  : 'bg-success-container/70 border-success/40 text-on-success-container'
              }`}
            >
              {syncStatus === 'error' ? (
                <>
                  <AlertTriangle className="w-4 h-4" />
                  <span className="hidden md:inline">Sync Failed ({pendingCount})</span>
                  <span className="md:hidden tabular-nums">!{pendingCount}</span>
                </>
              ) : syncStatus === 'offline' ? (
                <>
                  <WifiOff className="w-4 h-4" />
                  <span className="hidden md:inline">Offline Mode ({pendingCount} Pending)</span>
                  <span className="md:hidden tabular-nums">{pendingCount}</span>
                </>
              ) : syncStatus === 'syncing' ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span className="hidden md:inline">Syncing...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span className="hidden md:inline">
                    Online & Synced{pendingCount > 0 ? ` (${pendingCount})` : ''}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={toggleLang}
              className="min-h-[38px] px-3 rounded-md bg-surface-card border border-soft-border-purple font-label text-label-md text-on-surface hover:bg-pale-lavender"
            >
              {lang === 'en' ? 'EN / বাং' : 'বাং / EN'}
            </button>

            <div className="inline-flex items-center gap-2 min-h-[38px] pl-3 pr-1.5 rounded-full bg-pale-lavender border border-soft-border-purple">
              <span className="font-label text-label-md text-primary truncate max-w-[110px]">
                {currentStaff
                  ? `${currentStaff.name} (${currentStaff.jobTitle || (currentStaff.role === 'owner' ? 'Owner' : 'Staff')})`
                  : 'Guest'}
              </span>
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate('/', { replace: true });
                }}
                className="px-3 py-1.5 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-label text-label-md transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
              >
                Logout / Lock
              </button>
            </div>
          </div>
        </header>

        {/* Persistent Demo Mode Banner */}
        {demoMode && (
          <div className="bg-[#6D28D9] text-white px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-sm no-print">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">Demo mode - sample data, nothing is saved online</span>
              <div className="inline-flex items-center gap-1 rounded-lg bg-white/15 p-0.5">
                {(['owner', 'manager', 'salesperson'] as const).map((r) => {
                  const active =
                    (r === 'owner' && currentStaff?.role === 'owner') ||
                    (r === 'manager' && currentStaff?.jobTitle === 'Manager') ||
                    (r === 'salesperson' && currentStaff?.role === 'salesperson' && currentStaff?.jobTitle !== 'Manager');
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => void switchDemoRole(r)}
                      className={`px-2 py-1 rounded-md capitalize font-semibold transition-colors ${
                        active ? 'bg-white text-[#6D28D9]' : 'text-white/90 hover:bg-white/10'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
              <select
                aria-label="Demo plan mode"
                value={shopPlan}
                onChange={(e) => void setShopPlan(e.target.value as 'lite' | 'standard' | 'pro')}
                className="rounded-md bg-white/15 px-2 py-1 text-xs font-semibold text-white outline-none"
              >
                <option value="lite" className="text-slate-900">Lite Plan</option>
                <option value="standard" className="text-slate-900">Standard Plan</option>
                <option value="pro" className="text-slate-900">Pro Plan</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void resetDemo()}
                className="rounded-md bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25"
              >
                Reset demo
              </button>
              <a
                href="https://wa.me/8801788326333?text=I%20want%20to%20start%20a%20PharmaDesk%20Rx%20free%20trial"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackDemoTrialClick()}
                className="rounded-md bg-emerald-400 text-slate-950 px-3 py-1 font-bold hover:bg-emerald-300"
              >
                Start free trial
              </a>
              <button
                type="button"
                onClick={exitDemo}
                className="rounded-md border border-white/30 px-2.5 py-1 font-semibold hover:bg-white/10"
              >
                Exit
              </button>
            </div>
          </div>
        )}

        {demoToast && (
          <div className="fixed bottom-20 right-4 z-50 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-bold shadow-lg">
            {demoToast}
          </div>
        )}

        {/* Sync & Backup Warnings */}
        {(syncHealth.needs3DayWarning || syncHealth.needs7DayBackupWarning || syncHealth.deadLetterCount > 0) && (
          <div className="px-4 lg:px-6 pt-3 flex flex-col gap-2 max-w-[1220px] w-full mx-auto no-print">
            {syncHealth.needs3DayWarning && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 flex items-center justify-between">
                <span>
                  Device has unsynced data older than {Math.floor(syncHealth.oldestPendingDays)} days ({syncHealth.pendingOps} ops pending).
                </span>
                <button type="button" onClick={() => void triggerSync()} className="underline font-bold">
                  Sync Now
                </button>
              </div>
            )}
            {syncHealth.needs7DayBackupWarning && (
              <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 flex items-center justify-between">
                <span>Over 7 days without cloud sync. Download a local JSON backup to stay safe.</span>
                <button type="button" onClick={() => navigate('/settings')} className="underline font-bold">
                  Backup Now
                </button>
              </div>
            )}
            {syncHealth.deadLetterCount > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 flex items-center justify-between">
                <span>{syncHealth.deadLetterCount} failed sync operation(s) in Dead-Letter queue.</span>
                <button type="button" onClick={() => navigate('/dead-letters')} className="underline font-bold">
                  Review Ops
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main Workspace */}
        <main className="flex-1 p-4 lg:p-6 pb-24 lg:pb-6 max-w-[1220px] w-full mx-auto flex flex-col gap-6">
          {children}
        </main>

        {/* Unified Main Layout Footer */}
        <footer className="border-t border-[#E2E8F0] bg-[#FFFFFF] px-4 lg:px-6 py-3 text-center text-sm text-[#475569] tabular-nums mb-16 lg:mb-0 no-print">
          Powered by Mehedi IT Solution (mehediit.com) | Hotline: 01788326333
        </footer>

        {/* Mobile Bottom Navigation */}
        {isLiteMode ? (
          <nav
            aria-label="Lite mobile navigation"
            className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface-card border-t border-soft-border-purple px-1 py-1 grid grid-cols-5 items-center no-print shadow-lg"
          >
            <NavLink
              to="/pos"
              className={({ isActive }) =>
                `flex flex-col items-center justify-center min-h-[48px] ${isActive ? 'text-primary' : 'text-muted-slate'}`
              }
            >
              <ShoppingBag className="w-5 h-5" />
              <span className="font-label text-[11px]">Sell</span>
            </NavLink>
            <NavLink
              to="/purchase"
              className={({ isActive }) =>
                `flex flex-col items-center justify-center min-h-[48px] ${isActive ? 'text-primary' : 'text-muted-slate'}`
              }
            >
              <PackagePlus className="w-5 h-5" />
              <span className="font-label text-[11px]">Stock</span>
            </NavLink>
            <NavLink
              to="/alerts"
              className={({ isActive }) =>
                `flex flex-col items-center justify-center min-h-[48px] ${isActive ? 'text-primary' : 'text-muted-slate'}`
              }
            >
              <AlertTriangle className="w-5 h-5" />
              <span className="font-label text-[11px]">Expiry</span>
            </NavLink>
            <NavLink
              to="/cash-out"
              className={({ isActive }) =>
                `flex flex-col items-center justify-center min-h-[48px] ${isActive ? 'text-primary' : 'text-muted-slate'}`
              }
            >
              <Wallet className="w-5 h-5" />
              <span className="font-label text-[11px]">Cash</span>
            </NavLink>
            <NavLink
              to="/settings"
              className={({ isActive }) =>
                `flex flex-col items-center justify-center min-h-[48px] ${isActive ? 'text-primary' : 'text-muted-slate'}`
              }
            >
              <Grid className="w-5 h-5" />
              <span className="font-label text-[11px]">More</span>
            </NavLink>
          </nav>
        ) : (
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-surface-card border-t border-soft-border-purple px-1 py-1 grid grid-cols-5 items-center no-print shadow-lg"
        >
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-h-[48px] ${
                isActive ? 'text-primary' : 'text-muted-slate'
              }`
            }
          >
            <Home className="w-5 h-5" />
            <span className="font-label text-[11px]">Home</span>
          </NavLink>

          <NavLink
            to="/pos"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-h-[48px] ${
                isActive ? 'text-primary' : 'text-muted-slate'
              }`
            }
          >
            <ShoppingBag className="w-5 h-5" />
            <span className="font-label text-[11px]">Quick Sell</span>
          </NavLink>

          <div className="flex flex-col items-center justify-center -mt-6">
            <button
              type="button"
              onClick={() => navigate('/pos?scan=1')}
              aria-label="Camera Barcode Scan"
              className="w-14 h-14 rounded-full bg-primary text-on-primary shadow-lg flex items-center justify-center border-4 border-surface-card hover:bg-vibrant-violet"
            >
              <QrCode className="w-6 h-6" />
            </button>
          </div>

          <NavLink
            to="/medicines"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-h-[48px] ${
                isActive ? 'text-primary' : 'text-muted-slate'
              }`
            }
          >
            <Pill className="w-5 h-5" />
            <span className="font-label text-[11px]">Stock</span>
          </NavLink>

          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center min-h-[48px] ${
                isActive ? 'text-primary' : 'text-muted-slate'
              }`
            }
          >
            <Grid className="w-5 h-5" />
            <span className="font-label text-[11px]">More</span>
          </NavLink>
        </nav>
        )}
      </div>

      {/* Keyboard Shortcuts Cheat Sheet Modal (F1 or ?) */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4 no-print">
          <div className="w-full max-w-2xl bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-soft-border-purple pb-3">
              <div className="flex items-center gap-2">
                <Keyboard className="w-5 h-5 text-primary" />
                <h2 className="font-title text-title-lg text-on-surface">Keyboard Shortcuts (Zero-Mouse Mode)</h2>
              </div>
              <button type="button" onClick={() => setHelpOpen(false)} className="text-muted-slate">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-body-md">
              <div className="bg-pale-lavender/60 border border-soft-border-purple rounded-lg p-4 flex flex-col gap-2">
                <h3 className="font-title text-title-md text-primary">Global Navigation</h3>
                <div className="flex justify-between"><span>Shortcuts Help</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">F1 / ?</kbd></div>
                <div className="flex justify-between"><span>Focus Search</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">/ or Ctrl+K</kbd></div>
                <div className="flex justify-between"><span>Switch Pages</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">Alt + 1..9</kbd></div>
                <div className="flex justify-between"><span>Close Modal / Clear</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">Esc</kbd></div>
              </div>

              <div className="bg-pale-lavender/60 border border-soft-border-purple rounded-lg p-4 flex flex-col gap-2">
                <h3 className="font-title text-title-md text-primary">Quick Sell POS (/pos)</h3>
                <div className="flex justify-between"><span>Select & Add Medicine</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">↑ ↓ + Enter</kbd></div>
                <div className="flex justify-between"><span>Switch Unit (in Qty)</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">B / S / P</kbd></div>
                <div className="flex justify-between"><span>Cycle Payment Mode</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">Alt + M</kbd></div>
                <div className="flex justify-between"><span>Customer / Discount</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">F8 / F9</kbd></div>
                <div className="flex justify-between"><span>Hold / View Held Bills</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">F4 / F6</kbd></div>
                <div className="flex justify-between"><span>Complete Sale & Print</span><kbd className="font-mono bg-surface-card px-2 py-0.5 rounded border border-soft-border-purple">F2 / Ctrl+Enter</kbd></div>
              </div>

              <div className="bg-surface border border-soft-border-purple rounded-lg p-4 flex flex-col gap-2">
                <h3 className="font-title text-title-md text-primary">Stock Purchase (/purchase)</h3>
                <div className="flex justify-between"><span>Next Field / Add Line</span><kbd className="font-mono bg-pale-lavender px-2 py-0.5 rounded border border-soft-border-purple">Enter</kbd></div>
                <div className="flex justify-between"><span>Save & Update Stock</span><kbd className="font-mono bg-pale-lavender px-2 py-0.5 rounded border border-soft-border-purple">F2 / Ctrl+S</kbd></div>
              </div>

              <div className="bg-surface border border-soft-border-purple rounded-lg p-4 flex flex-col gap-2">
                <h3 className="font-title text-title-md text-primary">Medicine Catalog (/medicines)</h3>
                <div className="flex justify-between"><span>Navigate Rows</span><kbd className="font-mono bg-pale-lavender px-2 py-0.5 rounded border border-soft-border-purple">↑ / ↓</kbd></div>
                <div className="flex justify-between"><span>Edit & Save MRP</span><kbd className="font-mono bg-pale-lavender px-2 py-0.5 rounded border border-soft-border-purple">Enter</kbd></div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
