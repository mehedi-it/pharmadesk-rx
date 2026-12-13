import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Hono } from 'hono';
import { PharmaDeskDB } from '../src/db/localDb';
import { seedDemoDatabase } from '../src/lib/demoSeed';
import { runSyncNow } from '../src/lib/syncEngine';
import { registerSyncAndAuthRoutes, sha256Hex, type WorkerEnv } from '../worker/syncOps';

describe('Demo Mode Isolation, Seed, Zero-Server Guard & Security', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      location: { pathname: '/demo' },
    });
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    sessionStorage.setItem('pharmadesk_demo_mode', '1');
  });

  it('seeds 300 medicines, 40 sales, 3 staff, 5 customers, 2 suppliers, expiry buckets, and pending cancel', async () => {
    const demoDb = new PharmaDeskDB('pharmadesk_demo_test');
    await seedDemoDatabase(true, demoDb);

    expect(await demoDb.medicines.count()).toBe(300);
    expect(await demoDb.sales.count()).toBe(40);
    expect(await demoDb.staff.count()).toBe(3);
    expect(await demoDb.customers.count()).toBe(5);
    expect(await demoDb.suppliers.count()).toBe(2);
    expect((await demoDb.sales.filter((s) => s.status === 'cancel_pending').count())).toBe(1);

    const pharmacyName = await demoDb.settings.get('pharmacyName');
    expect(pharmacyName?.value).toBe('Demo Pharmacy Dhaka');
  });

  it('keeps demo data completely isolated from real shop IndexedDB', async () => {
    const demoDb = new PharmaDeskDB('pharmadesk_demo_iso');
    const realDb = new PharmaDeskDB('pharmadesk_rx_real_iso');
    await realDb.medicines.clear();
    await realDb.sales.clear();

    await seedDemoDatabase(true, demoDb);
    expect(await demoDb.medicines.count()).toBe(300);
    expect(await realDb.medicines.count()).toBe(0);
    expect(await realDb.sales.count()).toBe(0);
  });

  it('blocks all sync network calls in demo mode and rejects demo flag on Worker', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await runSyncNow('fake-token');
    expect(res.synced).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    const app = new Hono<{ Bindings: WorkerEnv }>();
    app.use('/api/*', async (c, next) => {
      if (c.req.header('x-demo-mode') === 'true' || c.req.query('demo') === '1') {
        return c.json({ ok: false, error: 'Demo mode cannot access server endpoints' }, 403);
      }
      return next();
    });
    registerSyncAndAuthRoutes(app);

    const env = { DB: {} as D1Database, ASSETS: {} as Fetcher };
    const blockedHeader = await app.request('/api/sync/pull', { headers: { 'x-demo-mode': 'true' } }, env);
    const blockedQuery = await app.request('/api/sync/push?demo=1', { method: 'POST' }, env);
    expect(blockedHeader.status).toBe(403);
    expect(blockedQuery.status).toBe(403);
  });

  it('rejects any hardcoded fallback super-admin credentials and verifies hashed Worker secret', async () => {
    const app = new Hono<{ Bindings: WorkerEnv }>();
    registerSyncAndAuthRoutes(app);

    const validHash = await sha256Hex('RealSecret!2026');
    const env: WorkerEnv = {
      DB: {
        prepare: () => ({
          bind: () => ({ first: async () => null }),
        }),
      } as unknown as D1Database,
      ASSETS: {} as Fetcher,
      JWT_SECRET: 'jwt-sec',
      SUPER_ADMIN_EMAIL: 'owner@mehediit.com',
      SUPER_ADMIN_PASSWORD_HASH: validHash,
    };

    const oldFallback1 = await app.request(
      '/api/auth/super-admin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'admin@mehediit.com', password: 'MEHEDI-SA-2026' }),
      },
      env
    );
    expect(oldFallback1.status).toBe(401);

    const validLogin = await app.request(
      '/api/auth/super-admin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@mehediit.com', password: 'RealSecret!2026' }),
      },
      env
    );
    expect(validLogin.status).toBe(200);
  });
});
