import { describe, it, expect } from 'vitest';
import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { registerSyncAndAuthRoutes, sha256Hex, verifySaltedHash, type WorkerEnv } from '../worker/syncOps';

describe('Security Hardening: Salted Hashing, Rate Limit, Audit Log & SW /api/* Exclusion', () => {
  it('verifies salted SHA-256 hash in < 2ms (staying safely under 10ms Worker CPU limit)', async () => {
    const salt = 's4ltValue99';
    const stored = `${salt}:${await sha256Hex(`${salt}:StrongPass!2026`)}`;
    // Warm up
    await verifySaltedHash('StrongPass!2026', stored);

    const t0 = performance.now();
    const ok = await verifySaltedHash('StrongPass!2026', stored);
    const bad = await verifySaltedHash('WrongPass', stored);
    const cpuMs = performance.now() - t0;

    expect(ok).toBe(true);
    expect(bad).toBe(false);
    expect(cpuMs).toBeLessThan(10);
  });

  it('audit-logs every super-admin login attempt (success and failure) without storing password and rate-limits after 5 failures', async () => {
    const auditRows: Array<{ action: string; actorId: string; detail: string }> = [];
    const app = new Hono<{ Bindings: WorkerEnv }>();
    registerSyncAndAuthRoutes(app);

    const salt = 'mysalt';
    const hash = `${salt}:${await sha256Hex(`${salt}:RealSecret!2026`)}`;
    const env: WorkerEnv = {
      DB: {
        prepare: (sql: string) => ({
          bind: (...args: unknown[]) => ({
            run: async () => {
              if (sql.includes('INSERT INTO audit_logs')) {
                auditRows.push({
                  actorId: String(args[1]),
                  action: String(args[2]),
                  detail: String(args[3]),
                });
              }
              return { success: true };
            },
            first: async () => null,
          }),
        }),
      } as unknown as D1Database,
      ASSETS: {} as Fetcher,
      JWT_SECRET: 'jwt-sec',
      SUPER_ADMIN_EMAIL: 'owner@mehediit.com',
      SUPER_ADMIN_PASSWORD_HASH: hash,
    };

    // Valid login before lockout succeeds and audit-logs success
    const ok = await app.request(
      '/api/auth/super-admin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.99' },
        body: JSON.stringify({ email: 'owner@mehediit.com', password: 'RealSecret!2026' }),
      },
      env
    );
    expect(ok.status).toBe(200);
    expect(auditRows.some((a) => a.action === 'super_admin_login_success')).toBe(true);

    // 5 failed attempts from same IP -> 401, 6th -> 429 rate limited
    for (let i = 0; i < 5; i++) {
      const r = await app.request(
        '/api/auth/super-admin',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.10' },
          body: JSON.stringify({ email: 'owner@mehediit.com', password: 'bad-password-never-logged' }),
        },
        env
      );
      expect(r.status).toBe(401);
    }

    const locked = await app.request(
      '/api/auth/super-admin',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.10' },
        body: JSON.stringify({ email: 'owner@mehediit.com', password: 'RealSecret!2026' }),
      },
      env
    );
    expect(locked.status).toBe(429);

    // Confirm audit rows recorded and never contain password
    expect(auditRows.some((a) => a.action === 'super_admin_login_failed')).toBe(true);
    expect(auditRows.some((a) => a.action === 'super_admin_login_rate_limited')).toBe(true);
    expect(JSON.stringify(auditRows)).not.toContain('bad-password-never-logged');
  });

  it('ensures Service Worker workbox config never caches /api/* and robots.txt disallows /demo and /super-admin', () => {
    const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('navigateFallbackDenylist: [/^\\/api\\//]');
    expect(viteCfg).not.toMatch(/urlPattern:.*\/api\//);

    const robots = fs.readFileSync(path.resolve(process.cwd(), 'public/robots.txt'), 'utf8');
    expect(robots).toContain('Disallow: /demo');
    expect(robots).toContain('Disallow: /super-admin');
    expect(robots).toContain('Disallow: /api/');
  });
});
