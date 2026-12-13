import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, hydrateFullCatalogInBackground, initializeLocalDatabase } from '../db/localDb';
import { refreshFastIndex } from '../lib/fastSearch';
import { demoStorageKey, disableDemoMode, enableDemoMode, isDemoMode } from '../lib/demoMode';
import { seedDemoDatabase } from '../lib/demoSeed';
import {
  enqueueSync,
  getPendingSyncCount,
  getSyncHealth,
  requestPersistentStorage,
  runSyncNow,
  type SyncStatus,
} from '../lib/syncEngine';
import type { LanguageCode, ShopFeatures, ShopPlan, StaffMember } from '../types/models';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface AppContextValue {
  ready: boolean;
  currentStaff: StaffMember | null;
  setCurrentStaff: (staff: StaffMember | null, remember?: boolean) => void;
  logout: () => void;
  lang: LanguageCode;
  toggleLang: () => void;
  syncStatus: SyncStatus;
  pendingCount: number;
  triggerSync: () => Promise<void>;
  hydrationProgress: { loaded: number; total: number } | null;
  canInstallPwa: boolean;
  installPwa: () => Promise<void>;
  pharmacyName: string;
  pharmacyNameBn: string;
  address: string;
  phone: string;
  dgdaLicense: string;
  receiptWidth: '58mm' | '80mm';
  setReceiptWidth: (width: '58mm' | '80mm') => Promise<void>;
  shopPlan: ShopPlan;
  setShopPlan: (plan: ShopPlan) => Promise<void>;
  isLiteMode: boolean;
  shopFeatures: ShopFeatures;
  syncIntervalMinutes: 15 | 30 | 60;
  setSyncIntervalMinutes: (mins: 15 | 30 | 60) => Promise<void>;
  syncHealth: {
    pendingOps: number;
    oldestPendingDays: number;
    daysSinceLastSync: number;
    deadLetterCount: number;
    needs3DayWarning: boolean;
    needs7DayBackupWarning: boolean;
  };
  authToken: string | null;
  setAuthToken: (token: string | null) => void;
  demoMode: boolean;
  switchDemoRole: (role: 'owner' | 'manager' | 'salesperson') => Promise<void>;
  resetDemo: () => Promise<void>;
  exitDemo: () => void;
  demoToast: string;
  showDemoDisabledToast: (msg?: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const SESSION_KEY = 'pharmadesk_session_staff_id';
const REMEMBER_KEY = 'pharmadesk_remember_staff_id';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [currentStaff, setCurrentStaffState] = useState<StaffMember | null>(null);
  const [lang, setLang] = useState<LanguageCode>('en');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(navigator.onLine ? 'synced' : 'offline');
  const [hydrationProgress, setHydrationProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const demoMode = isDemoMode();
  const [demoToast, setDemoToast] = useState('');
  const [authToken, setAuthToken] = useState<string | null>(() =>
    demoMode ? null : sessionStorage.getItem('pharmadesk_auth_token')
  );
  const [syncHealth, setSyncHealth] = useState({
    pendingOps: 0,
    oldestPendingDays: 0,
    daysSinceLastSync: 0,
    deadLetterCount: 0,
    needs3DayWarning: false,
    needs7DayBackupWarning: false,
  });

  const settingsRows = useLiveQuery(() => db.settings.toArray(), [], []);
  const pendingCount = useLiveQuery(() => getPendingSyncCount(), [], 0);

  const settingsMap = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const s of settingsRows) m.set(s.key, s.value);
    return m;
  }, [settingsRows]);

  const shopPlan = ((settingsMap.get('shopPlan') as ShopPlan) || 'standard');
  const isLiteMode = shopPlan === 'lite';
  const syncIntervalMinutes = (Number(settingsMap.get('syncIntervalMinutes') || 60) as 15 | 30 | 60);
  const shopFeatures: ShopFeatures = React.useMemo(() => {
    const raw = settingsMap.get('shopFeatures');
    let parsed: Partial<ShopFeatures> = {};
    if (raw) {
      try {
        parsed = JSON.parse(raw) as Partial<ShopFeatures>;
      } catch {
        parsed = {};
      }
    }
    return {
      baki: shopPlan !== 'lite',
      supplierLedger: shopPlan !== 'lite',
      reports: shopPlan !== 'lite',
      whatsappShare: shopPlan !== 'lite',
      multiBranch: shopPlan === 'pro',
      exportData: shopPlan === 'pro',
      advancedPermissions: shopPlan === 'pro',
      liteMode: isLiteMode,
      ...parsed,
    };
  }, [settingsMap, shopPlan, isLiteMode]);

  const refreshSyncHealth = useCallback(async () => {
    const h = await getSyncHealth();
    setSyncHealth(h);
  }, []);

  const triggerSync = useCallback(async () => {
    if (demoMode) {
      setSyncStatus('offline');
      return;
    }
    if (!navigator.onLine) {
      setSyncStatus('offline');
      await refreshSyncHealth();
      return;
    }
    setSyncStatus('syncing');
    const res = await runSyncNow(authToken || undefined);
    setSyncStatus(res.error ? 'error' : 'synced');
    await refreshSyncHealth();
  }, [authToken, demoMode, refreshSyncHealth]);

  useEffect(() => {
    let mounted = true;
    if (demoMode) {
      enableDemoMode();
      let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'robots';
        document.head.appendChild(meta);
      }
      meta.content = 'noindex, nofollow';

      seedDemoDatabase(false)
        .then(async () => {
          const savedDemoId = sessionStorage.getItem('pharmadesk_demo_staff_id') || 'demo-owner';
          const [staff] = await Promise.all([db.staff.get(savedDemoId), refreshFastIndex()]);
          if (mounted) {
            setCurrentStaffState(staff || (await db.staff.get('demo-owner')) || null);
            setReady(true);
          }
        })
        .catch((err) => {
          console.error('Demo seed error:', err);
          if (mounted) setReady(true);
        });
      return () => {
        mounted = false;
      };
    }

    void requestPersistentStorage();
    initializeLocalDatabase()
      .then(async () => {
        const savedStaffId =
          sessionStorage.getItem(demoStorageKey(SESSION_KEY)) ||
          localStorage.getItem(demoStorageKey(REMEMBER_KEY));
        const [staff] = await Promise.all([
          savedStaffId ? db.staff.get(savedStaffId) : Promise.resolve(undefined),
          refreshFastIndex(),
          refreshSyncHealth(),
        ]);
        if (mounted) {
          setCurrentStaffState(staff && staff.isActive ? staff : null);
          setReady(true);
          setTimeout(() => {
            void hydrateFullCatalogInBackground((prog) => {
              if (mounted) setHydrationProgress(prog);
              if (prog === null) {
                void refreshFastIndex();
              }
            });
          }, 150);
        }
      })
      .catch((err) => {
        console.error('DB init error:', err);
        if (mounted) setReady(true);
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      void triggerSync();
    };
    const handleOffline = () => {
      setSyncStatus('offline');
    };
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void getPendingSyncCount().then((cnt) => {
          if (cnt > 0) void triggerSync();
        });
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    document.addEventListener('visibilitychange', handleVisibility);

    const intervalMs = (syncIntervalMinutes || 60) * 60 * 1000;
    const syncTimer = setInterval(() => {
      if (navigator.onLine) {
        void getPendingSyncCount().then((cnt) => {
          if (cnt > 0) void triggerSync();
        });
      }
    }, intervalMs);

    return () => {
      clearInterval(syncTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [triggerSync, syncIntervalMinutes]);

  const setCurrentStaff = (staff: StaffMember | null, remember = false) => {
    setCurrentStaffState(staff);
    const sKey = demoMode ? 'pharmadesk_demo_staff_id' : SESSION_KEY;
    const rKey = demoMode ? 'pharmadesk_demo_remember_id' : REMEMBER_KEY;
    if (staff) {
      sessionStorage.setItem(sKey, staff.id);
      if (remember && !demoMode) {
        localStorage.setItem(rKey, staff.id);
      } else {
        localStorage.removeItem(rKey);
      }
    } else {
      sessionStorage.removeItem(sKey);
      localStorage.removeItem(rKey);
    }
  };

  const showDemoDisabledToast = (msg = 'Not available in demo') => {
    setDemoToast(msg);
    setTimeout(() => setDemoToast(''), 2500);
  };

  const switchDemoRole = async (role: 'owner' | 'manager' | 'salesperson') => {
    if (!demoMode) return;
    const id = role === 'owner' ? 'demo-owner' : role === 'manager' ? 'demo-manager' : 'demo-sales';
    const staff = await db.staff.get(id);
    if (staff) setCurrentStaff(staff, false);
  };

  const resetDemo = async () => {
    if (!demoMode) return;
    await seedDemoDatabase(true);
    await refreshFastIndex();
    const owner = await db.staff.get('demo-owner');
    setCurrentStaff(owner || null, false);
  };

  const exitDemo = () => {
    disableDemoMode();
    window.location.href = '/';
  };

  const logout = () => {
    setCurrentStaff(null, false);
  };

  const toggleLang = () => {
    setLang((prev) => (prev === 'en' ? 'bn' : 'en'));
  };

  const setReceiptWidth = async (width: '58mm' | '80mm') => {
    const item = { key: 'receiptWidth', value: width, updatedAt: new Date().toISOString() };
    await db.settings.put(item);
    await enqueueSync('setting', item.key, 'upsert', item);
  };

  const setShopPlan = async (plan: ShopPlan) => {
    const item = { key: 'shopPlan', value: plan, updatedAt: new Date().toISOString() };
    await db.settings.put(item);
    await enqueueSync('setting', item.key, 'upsert', item);
  };

  const setSyncIntervalMinutes = async (mins: 15 | 30 | 60) => {
    const item = { key: 'syncIntervalMinutes', value: String(mins), updatedAt: new Date().toISOString() };
    await db.settings.put(item);
    await enqueueSync('setting', item.key, 'upsert', item);
  };

  const installPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  return (
    <AppContext.Provider
      value={{
        ready,
        currentStaff,
        setCurrentStaff,
        logout,
        lang,
        toggleLang,
        syncStatus: !navigator.onLine ? 'offline' : syncStatus,
        pendingCount,
        triggerSync,
        hydrationProgress,
        canInstallPwa: !demoMode && Boolean(installPrompt),
        installPwa,
        pharmacyName: settingsMap.get('pharmacyName') || 'Dhaka Care Pharmacy',
        pharmacyNameBn: settingsMap.get('pharmacyNameBn') || 'ঢাকা কেয়ার ফার্মেসি',
        address: settingsMap.get('address') || 'House 14, Road 2, Mirpur-10, Dhaka',
        phone: settingsMap.get('phone') || '01711-223344',
        dgdaLicense: settingsMap.get('dgdaLicense') || 'DGDA-DHAKA-22941',
        receiptWidth: (settingsMap.get('receiptWidth') as '58mm' | '80mm') || '80mm',
        setReceiptWidth,
        shopPlan,
        setShopPlan,
        isLiteMode,
        shopFeatures,
        syncIntervalMinutes,
        setSyncIntervalMinutes,
        syncHealth,
        authToken,
        setAuthToken: (t: string | null) => {
          if (demoMode) return;
          setAuthToken(t);
          if (t) sessionStorage.setItem('pharmadesk_auth_token', t);
          else sessionStorage.removeItem('pharmadesk_auth_token');
        },
        demoMode,
        switchDemoRole,
        resetDemo,
        exitDemo,
        demoToast,
        showDemoDisabledToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
