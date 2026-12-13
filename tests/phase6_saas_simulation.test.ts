import { describe, it, expect } from 'vitest';
import { Hono } from 'hono';
import { signAuthToken, verifyAuthToken } from '../worker/auth';
import { aggregateStockDeltas, registerSyncAndAuthRoutes, type WorkerEnv } from '../worker/syncOps';
import { calculateFreeTierBudget } from '../scripts/budget-calculator';

// Minimal in-memory D1 mock to test multi-tenant Worker routes & idempotency end-to-end
function createMockD1() {
  const appliedOps = new Set<string>();
  const batches = new Map<string, { id: string; shop_id: string; qty_strips: number; server_seq: number }>([
    ['batch-shared', { id: 'batch-shared', shop_id: 'shop-a', qty_strips: 10, server_seq: 1 }],
    ['batch-b', { id: 'batch-b', shop_id: 'shop-b', qty_strips: 20, server_seq: 1 }],
  ]);
  const sales = new Map<string, Record<string, unknown>>([
    ['sale-b-1', { id: 'sale-b-1', shop_id: 'shop-b', server_seq: 1, grand_total: 500, total_cost: 400, profit: 100 }],
  ]);
  const seqs = new Map<string, number>();

  const makeStmt = (sql: string, args: unknown[] = []) => ({
    bind: (...bArgs: unknown[]) => makeStmt(sql, bArgs),
    first: async <T = Record<string, unknown>>(): Promise<T | null> => {
      if (sql.includes('FROM shops WHERE id')) return { billing_status: 'active', plan: 'standard', shop_features: '{}' } as T;
      if (sql.includes('INSERT INTO shop_seq')) {
        const shopId = String(args[0]);
        const next = (seqs.get(shopId) || 1) + 1;
        seqs.set(shopId, next);
        return { current_seq: next } as T;
      }
      return null;
    },
    all: async <T = Record<string, unknown>>() => {
      if (sql.includes('FROM applied_ops')) {
        const shopId = String(args[0]);
        const hits = args.slice(1).filter((id) => appliedOps.has(`${shopId}:${String(id)}`)).map((id) => ({ op_id: String(id) }));
        return { results: hits as T[] };
      }
      if (sql.includes('FROM sales WHERE shop_id')) {
        const shopId = String(args[0]);
        const cursor = Number(args[1] || 0);
        const rows = Array.from(sales.values()).filter((s) => s.shop_id === shopId && Number(s.server_seq) > cursor);
        return { results: rows as T[] };
      }
      if (sql.includes('FROM batches WHERE shop_id')) {
        const shopId = String(args[0]);
        const cursor = Number(args[1] || 0);
        const rows = Array.from(batches.values()).filter((b) => b.shop_id === shopId && b.server_seq > cursor);
        return { results: rows as T[] };
      }
      return { results: [] as T[] };
    },
    run: async () => ({ success: true }),
    _exec: () => {
      if (sql.includes('INSERT OR IGNORE INTO applied_ops')) {
        appliedOps.add(`${String(args[1])}:${String(args[0])}`);
      } else if (sql.includes('INSERT OR REPLACE INTO sales')) {
        sales.set(String(args[0]), {
          id: String(args[0]),
          shop_id: String(args[1]),
          server_seq: Number(args[2]),
          grand_total: Number(args[13]),
        });
      } else if (sql.includes('UPDATE batches SET qty_strips = qty_strips +')) {
        const delta = Number(args[0]);
        const seq = Number(args[1]);
        const batchId = String(args[3]);
        const shopId = String(args[4]);
        const b = batches.get(batchId);
        if (b && b.shop_id === shopId) {
          b.qty_strips += delta;
          b.server_seq = seq;
        }
      }
    },
  });

  return {
    batches,
    sales,
    db: {
      prepare: (sql: string) => makeStmt(sql),
      batch: async (stmts: Array<{ _exec: () => void }>) => {
        for (const s of stmts) s._exec();
        return [];
      },
    } as unknown as D1Database,
  };
}

describe('Phase 6: Multi-Device Sync, Idempotency, Tenant Isolation, CPU & 50-Shop Load', () => {
  it('preserves stock across two offline devices selling the same batch and handles duplicate op replay', async () => {
    const mock = createMockD1();
    const app = new Hono<{ Bindings: WorkerEnv }>();
    registerSyncAndAuthRoutes(app);

    const tokenA = await signAuthToken(
      {
        sub: 'staff-a1',
        shopId: 'shop-a',
        role: 'owner',
        perms: { canEditMrp: true, canGiveDiscount: true, canViewProfit: true, canDeleteInvoice: true, canApproveCancel: true },
        deviceId: 'dev-1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      'sec'
    );

    const env = { DB: mock.db, ASSETS: {} as Fetcher, JWT_SECRET: 'sec' };
    const ops = [
      {
        opId: '01JDEV1OP0000000000000001',
        deviceId: 'dev-1',
        staffId: 'staff-a1',
        opType: 'sale_created',
        payload: JSON.stringify({ id: 'sale-a-1', invoiceNo: 'D1-001', grandTotal: 36, items: [{ batchId: 'batch-shared', stripsDeducted: 3 }] }),
        createdAt: new Date().toISOString(),
      },
      {
        opId: '01JDEV2OP0000000000000002',
        deviceId: 'dev-2',
        staffId: 'staff-a2',
        opType: 'sale_created',
        payload: JSON.stringify({ id: 'sale-a-2', invoiceNo: 'D2-001', grandTotal: 48, items: [{ batchId: 'batch-shared', stripsDeducted: 4 }] }),
        createdAt: new Date().toISOString(),
      },
    ];

    // Push once
    const res1 = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ ops }),
    }, env);
    expect(res1.status).toBe(200);
    expect(mock.batches.get('batch-shared')?.qty_strips).toBe(3); // 10 - 3 - 4 = 3

    // Replay the exact same ops (idempotency check)
    const res2 = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ ops }),
    }, env);
    expect(res2.status).toBe(200);
    expect(mock.batches.get('batch-shared')?.qty_strips).toBe(3); // Still 3! No double deduction
  });

  it('prevents Shop A from reading or mutating Shop B data (strict tenant isolation)', async () => {
    const mock = createMockD1();
    const app = new Hono<{ Bindings: WorkerEnv }>();
    registerSyncAndAuthRoutes(app);
    const env = { DB: mock.db, ASSETS: {} as Fetcher, JWT_SECRET: 'sec' };

    const tokenA = await signAuthToken(
      {
        sub: 'staff-a1',
        shopId: 'shop-a',
        role: 'owner',
        perms: { canEditMrp: true, canGiveDiscount: true, canViewProfit: true, canDeleteInvoice: true, canApproveCancel: true },
        deviceId: 'dev-1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      'sec'
    );

    // Pull as Shop A -> must never receive sale-b-1 or batch-b
    const pullRes = await app.request('/api/sync/pull?cursor=0', {
      headers: { Authorization: `Bearer ${tokenA}` },
    }, env);
    const pullData = (await pullRes.json()) as { sales: Array<{ id: string }>; batches: Array<{ id: string }> };
    expect(pullData.sales.some((s) => s.id === 'sale-b-1')).toBe(false);
    expect(pullData.batches.some((b) => b.id === 'batch-b')).toBe(false);

    // Shop A cannot access super-admin routes
    const saRes = await app.request('/api/super-admin/ping', {
      headers: { Authorization: `Bearer ${tokenA}` },
    }, env);
    expect(saRes.status).toBe(403);
  });

  it('processes 50-op delta aggregation + token verification within < 10ms Worker CPU budget', async () => {
    const sampleToken = await signAuthToken(
      {
        sub: 'staff-1',
        shopId: 'shop-a',
        role: 'owner',
        perms: { canEditMrp: true, canGiveDiscount: true, canViewProfit: true, canDeleteInvoice: true, canApproveCancel: true },
        deviceId: 'dev-1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      'sec'
    );
    await verifyAuthToken(sampleToken, 'sec'); // warm crypto key

    const ops50 = Array.from({ length: 50 }, (_, i) => ({
      opType: 'sale_created',
      data: { items: [{ batchId: `batch-${i % 10}`, stripsDeducted: 2 }] },
    }));

    const t0 = performance.now();
    await verifyAuthToken(sampleToken, 'sec');
    const deltas = aggregateStockDeltas(ops50);
    const cpuMs = performance.now() - t0;

    expect(deltas.size).toBe(10);
    expect(cpuMs).toBeLessThan(10);
  });

  it('simulates 50 shops x 3 devices x 300 sales/day safely under 70% of Cloudflare Free Tier', () => {
    const report = calculateFreeTierBudget({
      shops: 50,
      devicesPerShop: 3,
      salesPerShopPerDay: 300,
      syncIntervalMinutes: 60,
      avgUniqueBatchesPerSyncChunk: 10,
    });
    expect(report.within70PctMargin).toBe(true);
    expect(report.dailyD1RowsWritten).toBeLessThan(70_000);
    expect(report.dailyWorkerRequests).toBeLessThan(70_000);
  });
});
