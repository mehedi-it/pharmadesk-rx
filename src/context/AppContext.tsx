import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, hydrateFullCatalogInBackground, initializeLocalDatabase } from '../db/localDb';
import { refreshFastIndex } from '../lib/fastSearch';
import { enqueueSync, getPendingSyncCount, runSyncNow, type SyncStatus } from '../lib/syncEngine';
import type { LanguageCode, StaffMember } from '../types/models';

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

  const settingsRows = useLiveQuery(() => db.settings.toArray(), [], []);
  const pendingCount = useLiveQuery(() => getPendingSyncCount(), [], 0);

  const settingsMap = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const s of settingsRows) m.set(s.key, s.value);
    return m;
  }, [settingsRows]);

  const triggerSync = useCallback(async () => {
    if (!navigator.onLine) {
      setSyncStatus('offline');
      return;
    }
    setSyncStatus('syncing');
    const res = await runSyncNow();
    setSyncStatus(res.error ? 'offline' : 'synced');
  }, []);

  useEffect(() => {
    let mounted = true;
    initializeLocalDatabase()
      .then(async () => {
        const savedStaffId = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(REMEMBER_KEY);
        const [staff] = await Promise.all([
          savedStaffId ? db.staff.get(savedStaffId) : Promise.resolve(undefined),
          refreshFastIndex(),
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

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    const syncTimer = setInterval(() => {
      if (navigator.onLine) {
        void getPendingSyncCount().then((cnt) => {
          if (cnt > 0) void triggerSync();
        });
      }
    }, 5 * 60 * 1000);

    return () => {
      clearInterval(syncTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, [triggerSync]);

  const setCurrentStaff = (staff: StaffMember | null, remember = false) => {
    setCurrentStaffState(staff);
    if (staff) {
      sessionStorage.setItem(SESSION_KEY, staff.id);
      if (remember) {
        localStorage.setItem(REMEMBER_KEY, staff.id);
      } else {
        localStorage.removeItem(REMEMBER_KEY);
      }
    } else {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(REMEMBER_KEY);
    }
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
        canInstallPwa: Boolean(installPrompt),
        installPwa,
        pharmacyName: settingsMap.get('pharmacyName') || 'Dhaka Care Pharmacy',
        pharmacyNameBn: settingsMap.get('pharmacyNameBn') || 'ঢাকা কেয়ার ফার্মেসি',
        address: settingsMap.get('address') || 'House 14, Road 2, Mirpur-10, Dhaka',
        phone: settingsMap.get('phone') || '01711-223344',
        dgdaLicense: settingsMap.get('dgdaLicense') || 'DGDA-DHAKA-22941',
        receiptWidth: (settingsMap.get('receiptWidth') as '58mm' | '80mm') || '80mm',
        setReceiptWidth,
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
