export const DEMO_MODE_KEY = 'pharmadesk_demo_mode';
export const DEMO_TRIAL_CLICKS_KEY = 'pharmadesk_demo_trial_clicks';

export function isDemoMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.pathname === '/demo' || window.location.pathname.startsWith('/demo/')) {
    return true;
  }
  try {
    return sessionStorage.getItem(DEMO_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function enableDemoMode(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(DEMO_MODE_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function disableDemoMode(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(DEMO_MODE_KEY);
    sessionStorage.removeItem('pharmadesk_demo_staff_id');
  } catch {
    // ignore storage errors
  }
}

export function demoStorageKey(baseKey: string): string {
  return isDemoMode() ? `pharmadesk_demo_${baseKey}` : baseKey;
}

export function trackDemoTrialClick(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const prev = Number(localStorage.getItem(DEMO_TRIAL_CLICKS_KEY) || '0');
    const next = prev + 1;
    localStorage.setItem(DEMO_TRIAL_CLICKS_KEY, String(next));
    return next;
  } catch {
    return 0;
  }
}
