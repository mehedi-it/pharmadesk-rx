import type { Hono } from 'hono';
import {
  canRolePerformOp,
  requireAuthMiddleware,
  requireRoleMiddleware,
  signAuthToken,
  type AuthTokenPayload,
  type ServerRole,
  type StaffPermissions,
} from './auth';

export interface WorkerEnv {
  DB: D1Database;
  ASSETS: Fetcher;
  JWT_SECRET?: string;
  SUPER_ADMIN_EMAIL?: string;
  SUPER_ADMIN_PASSWORD_HASH?: string;
  R2_ARCHIVE?: R2Bucket;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifySaltedHash(password: string, stored: string): Promise<boolean> {
  const trimmed = stored.trim();
  if (trimmed.includes(':')) {
    const [salt, rawExpected] = trimmed.split(':', 2);
    if (!salt || !rawExpected) return false;
    const actualHex = await sha256Hex(`${salt}:${password}`);
    return actualHex === rawExpected.toLowerCase();
  }
  const actualHex = await sha256Hex(password);
  return actualHex === trimmed.toLowerCase();
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export function checkAndRecordRateLimit(key: string, resetOnSuccess = false): { blocked: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (resetOnSuccess) {
    loginAttempts.delete(key);
    return { blocked: false, retryAfterSec: 0 };
  }
  const cur = loginAttempts.get(key);
  if (!cur || cur.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { blocked: false, retryAfterSec: 0 };
  }
  if (cur.count >= RATE_LIMIT_MAX) {
    return { blocked: true, retryAfterSec: Math.ceil((cur.resetAt - now) / 1000) };
  }
  cur.count += 1;
  return { blocked: false, retryAfterSec: 0 };
}

interface IncomingOp {
  opId: string;
  shopId?: string;
  deviceId: string;
  staffId: string;
  opType: string;
  payload: string;
  createdAt: string;
}

export function aggregateStockDeltas(ops: Array<{ opType: string; data: Record<string, unknown> }>): Map<string, number> {
  const deltas = new Map<string, number>();
  for (const op of ops) {
    if (op.opType === 'sale_created') {
      const items = Array.isArray(op.data.items) ? (op.data.items as Array<Record<string, unknown>>) : [];
      for (const item of items) {
        const batchId = String(item.batchId || '');
        const strips = Number(item.stripsDeducted || 0);
        if (batchId && strips > 0) {
          deltas.set(batchId, (deltas.get(batchId) || 0) - strips);
        }
      }
    } else if (op.opType === 'sale_cancel_approved') {
      const writeOff = Boolean(op.data.writeOff);
      if (!writeOff) {
        const items = Array.isArray(op.data.items) ? (op.data.items as Array<Record<string, unknown>>) : [];
        for (const item of items) {
          const batchId = String(item.batchId || '');
          const strips = Number(item.stripsDeducted || item.stripsReturned || 0);
          if (batchId && strips > 0) {
            deltas.set(batchId, (deltas.get(batchId) || 0) + strips);
          }
        }
      }
    } else if (op.opType === 'stock_adjusted' || op.opType === 'purchase_created') {
      const batchDeltas = Array.isArray(op.data.batchDeltas)
        ? (op.data.batchDeltas as Array<Record<string, unknown>>)
        : op.data.batchId
          ? [{ batchId: op.data.batchId, deltaStrips: op.data.deltaStrips }]
          : [];
      for (const bd of batchDeltas) {
        const batchId = String(bd.batchId || '');
        const delta = Number(bd.deltaStrips || 0);
        if (batchId && delta !== 0) {
          deltas.set(batchId, (deltas.get(batchId) || 0) + delta);
        }
      }
    }
  }
  return deltas;
}

export function stripCostFieldsFromPull(
  role: ServerRole,
  perms: StaffPermissions,
  sales: Record<string, unknown>[],
  batches: Record<string, unknown>[]
): { sales: Record<string, unknown>[]; batches: Record<string, unknown>[] } {
  if (role !== 'salesperson' || perms.canViewProfit) {
    return { sales, batches };
  }
  const cleanSales = sales.map((s) => {
    const copy = { ...s };
    delete copy.total_cost;
    delete copy.totalCost;
    delete copy.profit;
    return copy;
  });
  const cleanBatches = batches.map((b) => {
    const copy = { ...b };
    delete copy.tp_per_strip;
    delete copy.tpPerStrip;
    return copy;
  });
  return { sales: cleanSales, batches: cleanBatches };
}

export function registerSyncAndAuthRoutes(app: Hono<{ Bindings: WorkerEnv }>): void {
  const getSecret = (c: { env: WorkerEnv }) => c.env.JWT_SECRET;

  // Issue shop-scoped HMAC token
  app.post('/api/auth/token', async (c) => {
    try {
      const body = (await c.req.json()) as {
        shopCode?: string;
        staffId?: string;
        deviceId?: string;
        pin?: string;
        password?: string;
      };
      const shopCode = String(body.shopCode || 'DHAKA-CARE').trim().toUpperCase();
      const deviceId = String(body.deviceId || `dev-${Date.now()}`);

      const shop = await c.env.DB.prepare(
        `SELECT id, shop_code, name, plan, billing_status, shop_features FROM shops WHERE UPPER(shop_code) = ? LIMIT 1`
      )
        .bind(shopCode)
        .first<Record<string, unknown>>();

      const shopId = shop ? String(shop.id) : 'shop-dhaka-care';
      const staffId = String(body.staffId || 'staff-owner');

      const staffRow = await c.env.DB.prepare(
        `SELECT id, name, role, job_title, pin, password, can_edit_mrp, can_give_discount, can_view_profit, can_delete_invoice, can_approve_cancel, is_active
         FROM staff WHERE id = ? AND (shop_id = ? OR shop_id IS NULL) LIMIT 1`
      )
        .bind(staffId, shopId)
        .first<Record<string, unknown>>();

      if (staffRow) {
        if (Number(staffRow.is_active) === 0) {
          return c.json({ ok: false, error: 'Account deactivated by owner' }, 403);
        }
        const pinOk = body.pin ? String(staffRow.pin) === String(body.pin) : false;
        const passOk = body.password ? String(staffRow.password) === String(body.password) : false;
        if (!pinOk && !passOk) {
          return c.json({ ok: false, error: 'Invalid PIN or password' }, 401);
        }
      }

      const rawRole = staffRow ? String(staffRow.role) : 'owner';
      const jobTitle = staffRow?.job_title ? String(staffRow.job_title).toLowerCase() : '';
      const role: ServerRole =
        rawRole === 'owner' ? 'owner' : jobTitle === 'manager' ? 'manager' : 'salesperson';

      const perms: StaffPermissions = {
        canEditMrp: staffRow ? Boolean(staffRow.can_edit_mrp) : role === 'owner',
        canGiveDiscount: staffRow ? Boolean(staffRow.can_give_discount) : true,
        canViewProfit: staffRow ? Boolean(staffRow.can_view_profit) : role === 'owner',
        canDeleteInvoice: staffRow ? Boolean(staffRow.can_delete_invoice) : role === 'owner',
        canApproveCancel: staffRow
          ? Boolean(staffRow.can_approve_cancel || role === 'owner')
          : role === 'owner',
      };

      const now = new Date().toISOString();
      await c.env.DB.prepare(
        `INSERT OR REPLACE INTO devices (id, shop_id, device_prefix, last_seen_at, created_at)
         VALUES (?, ?, ?, ?, COALESCE((SELECT created_at FROM devices WHERE id = ?), ?))`
      )
        .bind(deviceId, shopId, deviceId.slice(-2).toUpperCase(), now, deviceId, now)
        .run();

      const payload: AuthTokenPayload = {
        sub: staffId,
        shopId,
        role,
        perms,
        deviceId,
        exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
      };
      const token = await signAuthToken(payload, c.env.JWT_SECRET);

      return c.json({
        ok: true,
        token,
        shop: shop || {
          id: shopId,
          shop_code: shopCode,
          name: 'Dhaka Care Pharmacy',
          plan: 'standard',
          billing_status: 'active',
          shop_features: '{}',
        },
      });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });

  // Super-Admin Login (verified strictly via salted Worker secret; rate-limited + audit-logged)
  app.post('/api/auth/super-admin', async (c) => {
    const ip = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || 'unknown';
    const now = new Date().toISOString();
    const logAttempt = async (actorId: string, action: string, detail: string) => {
      try {
        await c.env.DB.prepare(
          `INSERT INTO audit_logs (id, shop_id, actor_id, actor_role, action, detail, created_at)
           VALUES (?, 'platform', ?, 'super_admin', ?, ?, ?)`
        )
          .bind(`aud-sa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, actorId, action, detail, now)
          .run();
      } catch {
        // Never crash auth handler if audit_logs insert fails in minimal test mocks
      }
    };

    try {
      const body = (await c.req.json()) as { email?: string; username?: string; password?: string };
      const loginId = String(body.email || body.username || '').trim().toLowerCase();
      const password = String(body.password || '');

      const ipLimit = checkAndRecordRateLimit(`ip:${ip}`);
      const acctLimit = loginId ? checkAndRecordRateLimit(`acct:${loginId}`) : { blocked: false, retryAfterSec: 0 };
      if (ipLimit.blocked || acctLimit.blocked) {
        await logAttempt(loginId || 'unknown', 'super_admin_login_rate_limited', `ip=${ip}`);
        c.header('Retry-After', String(Math.max(ipLimit.retryAfterSec, acctLimit.retryAfterSec)));
        return c.json({ ok: false, error: 'Too many failed attempts. Locked for 15 minutes.' }, 429);
      }

      if (!loginId || !password) {
        await logAttempt(loginId || 'unknown', 'super_admin_login_failed', `missing_fields ip=${ip}`);
        return c.json({ ok: false, error: 'Credentials required' }, 401);
      }

      const secretEmail = c.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
      const secretHash = c.env.SUPER_ADMIN_PASSWORD_HASH?.trim();

      const valid =
        Boolean(secretEmail && secretHash) &&
        loginId === secretEmail &&
        (await verifySaltedHash(password, secretHash!));

      if (!valid) {
        await logAttempt(loginId, 'super_admin_login_failed', `invalid_credentials ip=${ip}`);
        return c.json({ ok: false, error: 'Invalid super-admin credentials' }, 401);
      }

      checkAndRecordRateLimit(`ip:${ip}`, true);
      checkAndRecordRateLimit(`acct:${loginId}`, true);
      await logAttempt(loginId, 'super_admin_login_success', `ip=${ip}`);

      const token = await signAuthToken(
        {
          sub: 'sa-secret',
          shopId: 'platform',
          role: 'super_admin',
          perms: {
            canEditMrp: true,
            canGiveDiscount: true,
            canViewProfit: true,
            canDeleteInvoice: true,
            canApproveCancel: true,
          },
          deviceId: 'sa-web',
          exp: Math.floor(Date.now() / 1000) + 60 * 60 * 12,
        },
        c.env.JWT_SECRET
      );
      return c.json({ ok: true, token, name: secretEmail });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });

  // Chunked idempotent op-log push (max 50 ops)
  app.post('/api/sync/push', requireAuthMiddleware(getSecret), async (c) => {
    try {
      const auth = c.get('auth' as never) as AuthTokenPayload;
      const body = (await c.req.json()) as { ops?: IncomingOp[] };
      const ops = Array.isArray(body.ops) ? body.ops : [];

      if (ops.length === 0) {
        return c.json({ ok: true, acceptedIds: [], rejected: [], latestSeq: 0 });
      }
      if (ops.length > 50) {
        return c.json({ ok: false, error: 'Max 50 ops per push chunk' }, 400);
      }

      // Enforce suspended read-only billing status
      const shopRow = await c.env.DB.prepare(`SELECT billing_status FROM shops WHERE id = ? LIMIT 1`)
        .bind(auth.shopId)
        .first<{ billing_status?: string }>();
      if (shopRow?.billing_status === 'suspended') {
        return c.json({ ok: false, error: 'Shop is suspended (read-only mode)' }, 403);
      }

      // Check already-applied op_ids in 1 read
      const placeholders = ops.map(() => '?').join(',');
      const existingRes = await c.env.DB.prepare(
        `SELECT op_id FROM applied_ops WHERE shop_id = ? AND op_id IN (${placeholders})`
      )
        .bind(auth.shopId, ...ops.map((o) => String(o.opId)))
        .all<{ op_id: string }>();
      const alreadyApplied = new Set((existingRes.results || []).map((r) => r.op_id));

      // Increment shop_seq once for this push batch
      const seqRow = await c.env.DB.prepare(
        `INSERT INTO shop_seq (shop_id, current_seq) VALUES (?, 1)
         ON CONFLICT(shop_id) DO UPDATE SET current_seq = current_seq + 1
         RETURNING current_seq`
      )
        .bind(auth.shopId)
        .first<{ current_seq: number }>();
      const seq = Number(seqRow?.current_seq || 1);

      const acceptedIds: string[] = [];
      const rejected: Array<{ opId: string; reason: string }> = [];
      const validOps: Array<{ op: IncomingOp; data: Record<string, unknown> }> = [];
      const statements: D1PreparedStatement[] = [];
      const now = new Date().toISOString();

      for (const op of ops) {
        if (alreadyApplied.has(op.opId)) {
          acceptedIds.push(op.opId);
          continue;
        }
        if (!canRolePerformOp(auth.role, auth.perms, op.opType)) {
          const reason = `Role ${auth.role} cannot push ${op.opType}`;
          rejected.push({ opId: op.opId, reason });
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO sync_dead_letters (id, op_id, shop_id, device_id, op_type, payload, error_message, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(`dl-${op.opId}`, op.opId, auth.shopId, op.deviceId || auth.deviceId, op.opType, op.payload || '', reason, now)
          );
          continue;
        }

        let data: Record<string, unknown>;
        try {
          data = typeof op.payload === 'string' ? (JSON.parse(op.payload) as Record<string, unknown>) : (op.payload as Record<string, unknown>);
        } catch {
          const reason = 'Malformed op payload JSON';
          rejected.push({ opId: op.opId, reason });
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO sync_dead_letters (id, op_id, shop_id, device_id, op_type, payload, error_message, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(`dl-${op.opId}`, op.opId, auth.shopId, op.deviceId || auth.deviceId, op.opType, String(op.payload || ''), reason, now)
          );
          continue;
        }

        acceptedIds.push(op.opId);
        validOps.push({ op, data });
        statements.push(
          c.env.DB.prepare(
            `INSERT OR IGNORE INTO applied_ops (op_id, shop_id, device_id, staff_id, op_type, server_seq, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).bind(op.opId, auth.shopId, op.deviceId || auth.deviceId, auth.sub, op.opType, seq, op.createdAt || now)
        );

        if (op.opType === 'sale_created') {
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO sales (
                id, shop_id, server_seq, op_id, device_id, invoice_no, customer_id, customer_name, customer_phone,
                staff_id, staff_name, payment_mode, subtotal, discount, grand_total, paid_amount, due_amount,
                total_cost, profit, status, items_json, stock_discrepancy, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)`
            ).bind(
              String(data.id),
              auth.shopId,
              seq,
              op.opId,
              op.deviceId || auth.deviceId,
              String(data.invoiceNo || ''),
              data.customerId ? String(data.customerId) : null,
              String(data.customerName || 'Walk-in Customer'),
              String(data.customerPhone || ''),
              auth.sub,
              String(data.staffName || ''),
              String(data.paymentMode || 'Cash'),
              Number(data.subtotal || 0),
              Number(data.discount || 0),
              Number(data.grandTotal || 0),
              Number(data.paidAmount || 0),
              Number(data.dueAmount || 0),
              Number(data.totalCost || 0),
              Number(data.profit || 0),
              JSON.stringify(data.items || []),
              data.stockDiscrepancy ? 1 : 0,
              String(data.createdAt || op.createdAt || now)
            )
          );
        } else if (op.opType === 'sale_cancel_requested') {
          statements.push(
            c.env.DB.prepare(
              `UPDATE sales SET status = 'cancel_pending', cancel_reason = ?, cancel_requested_by = ?, cancel_requested_at = ?, server_seq = ?
               WHERE id = ? AND shop_id = ?`
            ).bind(String(data.reason || ''), auth.sub, String(data.requestedAt || now), seq, String(data.saleId), auth.shopId)
          );
        } else if (op.opType === 'sale_cancel_approved') {
          statements.push(
            c.env.DB.prepare(
              `UPDATE sales SET status = 'cancelled', cancel_reviewed_by = ?, cancel_reviewed_at = ?, cancel_review_note = ?, server_seq = ?
               WHERE id = ? AND shop_id = ?`
            ).bind(auth.sub, String(data.approvedAt || now), String(data.note || ''), seq, String(data.saleId), auth.shopId)
          );
        } else if (op.opType === 'sale_cancel_rejected') {
          statements.push(
            c.env.DB.prepare(
              `UPDATE sales SET status = 'completed', cancel_reviewed_by = ?, cancel_reviewed_at = ?, cancel_review_note = ?, server_seq = ?
               WHERE id = ? AND shop_id = ?`
            ).bind(auth.sub, String(data.rejectedAt || now), String(data.note || ''), seq, String(data.saleId), auth.shopId)
          );
        } else if (op.opType === 'expense_added') {
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO expenses (id, shop_id, server_seq, category, note, amount, staff_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(String(data.id), auth.shopId, seq, String(data.category || 'General'), String(data.note || ''), Number(data.amount || 0), String(data.staffName || ''), String(data.createdAt || now))
          );
        }
      }

      // Aggregate stock deltas per batch (1 write per touched batch across the entire chunk)
      const stockDeltas = aggregateStockDeltas(validOps.map((v) => ({ opType: v.op.opType, data: v.data })));
      for (const [batchId, deltaStrips] of stockDeltas.entries()) {
        statements.push(
          c.env.DB.prepare(
            `UPDATE batches SET qty_strips = qty_strips + ?, server_seq = ?, updated_at = ?
             WHERE id = ? AND shop_id = ?`
          ).bind(deltaStrips, seq, now, batchId, auth.shopId)
        );
      }

      statements.push(
        c.env.DB.prepare(`UPDATE shops SET daily_write_count = daily_write_count + ?, updated_at = ? WHERE id = ?`).bind(
          statements.length + 1,
          now,
          auth.shopId
        )
      );

      if (statements.length > 0) {
        await c.env.DB.batch(statements);
      }

      return c.json({ ok: true, acceptedIds, rejected, latestSeq: seq });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });

  // Cursor-based delta pull with strict shop_id & field-level cost hiding
  app.get('/api/sync/pull', requireAuthMiddleware(getSecret), async (c) => {
    try {
      const auth = c.get('auth' as never) as AuthTokenPayload;
      const cursor = Number(c.req.query('cursor') || 0);
      const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') || 100)));

      const [salesRes, batchesRes, expensesRes, staffRes, shopRow] = await Promise.all([
        c.env.DB.prepare(
          `SELECT * FROM sales WHERE shop_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?`
        )
          .bind(auth.shopId, cursor, limit)
          .all<Record<string, unknown>>(),
        c.env.DB.prepare(
          `SELECT * FROM batches WHERE shop_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?`
        )
          .bind(auth.shopId, cursor, limit)
          .all<Record<string, unknown>>(),
        c.env.DB.prepare(
          `SELECT * FROM expenses WHERE shop_id = ? AND server_seq > ? ORDER BY server_seq ASC LIMIT ?`
        )
          .bind(auth.shopId, cursor, limit)
          .all<Record<string, unknown>>(),
        c.env.DB.prepare(`SELECT id, name, role, job_title, phone, shift, can_edit_mrp, can_give_discount, can_view_profit, can_delete_invoice, can_approve_cancel, is_active, updated_at FROM staff WHERE shop_id = ?`)
          .bind(auth.shopId)
          .all<Record<string, unknown>>(),
        c.env.DB.prepare(`SELECT plan, billing_status, shop_features FROM shops WHERE id = ? LIMIT 1`)
          .bind(auth.shopId)
          .first<Record<string, unknown>>(),
      ]);

      const rawSales = salesRes.results || [];
      const rawBatches = batchesRes.results || [];
      const filtered = stripCostFieldsFromPull(auth.role, auth.perms, rawSales, rawBatches);

      let maxSeq = cursor;
      for (const r of [...rawSales, ...rawBatches, ...(expensesRes.results || [])]) {
        const s = Number(r.server_seq || 0);
        if (s > maxSeq) maxSeq = s;
      }

      return c.json({
        ok: true,
        nextCursor: maxSeq,
        sales: filtered.sales,
        batches: filtered.batches,
        expenses: expensesRes.results || [],
        staff: staffRes.results || [],
        shop: shopRow || null,
      });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });

  // Super-Admin routes (strictly super_admin role)
  app.get('/api/super-admin/ping', requireAuthMiddleware(getSecret), requireRoleMiddleware(['super_admin']), (c) => {
    return c.json({ ok: true, role: 'super_admin' });
  });

  app.get('/api/super-admin/shops', requireAuthMiddleware(getSecret), requireRoleMiddleware(['super_admin']), async (c) => {
    try {
      const [shopsRes, dlRes] = await Promise.all([
        c.env.DB.prepare(
          `SELECT s.*,
            (SELECT COUNT(*) FROM devices d WHERE d.shop_id = s.id) AS device_count
           FROM shops s ORDER BY s.created_at DESC`
        ).all<Record<string, unknown>>(),
        c.env.DB.prepare(`SELECT COUNT(*) AS cnt FROM sync_dead_letters`).first<{ cnt: number }>(),
      ]);
      const shops = shopsRes.results || [];
      const totalDailyWrites = shops.reduce((acc, s) => acc + Number(s.daily_write_count || s.daily_writes || 0), 0);
      const writePct = Number(((totalDailyWrites / 100_000) * 100).toFixed(2));
      return c.json({
        ok: true,
        shops,
        deadLetterCount: Number(dlRes?.cnt || 0),
        usage: {
          totalDailyWrites,
          d1WriteLimit: 100_000,
          writePct,
          warning70Pct: writePct >= 70,
        },
      });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });

  app.post('/api/super-admin/shops', requireAuthMiddleware(getSecret), requireRoleMiddleware(['super_admin']), async (c) => {
    try {
      const body = (await c.req.json()) as {
        name: string;
        shopCode: string;
        plan?: string;
        ownerPhone?: string;
        trialDays?: number;
      };
      const id = `shop-${Date.now()}`;
      const now = new Date();
      const trialEnd = new Date(now.getTime() + (body.trialDays ?? 14) * 86400_000).toISOString();
      await c.env.DB.prepare(
        `INSERT INTO shops (id, shop_code, name, phone, plan, billing_status, trial_ends_at, shop_features, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, '{}', ?)`
      )
        .bind(id, body.shopCode.trim().toUpperCase(), body.name.trim(), body.ownerPhone || '', body.plan || 'standard', trialEnd, now.toISOString())
        .run();
      return c.json({ ok: true, id });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });

  app.patch('/api/super-admin/shops/:id', requireAuthMiddleware(getSecret), requireRoleMiddleware(['super_admin']), async (c) => {
    try {
      const shopId = c.req.param('id');
      const body = (await c.req.json()) as {
        plan?: string;
        billing_status?: string;
        trial_ends_at?: string;
        shop_features?: string;
      };
      await c.env.DB.prepare(
        `UPDATE shops SET
          plan = COALESCE(?, plan),
          billing_status = COALESCE(?, billing_status),
          trial_ends_at = COALESCE(?, trial_ends_at),
          shop_features = COALESCE(?, shop_features)
         WHERE id = ?`
      )
        .bind(body.plan ?? null, body.billing_status ?? null, body.trial_ends_at ?? null, body.shop_features ?? null, shopId)
        .run();
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });

  app.get('/api/super-admin/dead-letters', requireAuthMiddleware(getSecret), requireRoleMiddleware(['super_admin']), async (c) => {
    try {
      const res = await c.env.DB.prepare(
        `SELECT * FROM sync_dead_letters ORDER BY created_at DESC LIMIT 100`
      ).all<Record<string, unknown>>();
      return c.json({ ok: true, items: res.results || [] });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });

  app.get('/api/super-admin/shops/:id/support-view', requireAuthMiddleware(getSecret), requireRoleMiddleware(['super_admin']), async (c) => {
    try {
      const auth = c.get('auth' as never) as AuthTokenPayload;
      const shopId = c.req.param('id');
      const now = new Date().toISOString();
      // Every read-only support view access is logged to audit_logs
      await c.env.DB.prepare(
        `INSERT INTO audit_logs (id, shop_id, actor_id, actor_role, action, detail, created_at)
         VALUES (?, ?, ?, 'super_admin', 'support_view', 'Read-only support inspection', ?)`
      )
        .bind(`aud-${Date.now()}`, shopId, auth.sub, now)
        .run();

      const [shop, devices, salesCount] = await Promise.all([
        c.env.DB.prepare(`SELECT * FROM shops WHERE id = ? LIMIT 1`).bind(shopId).first(),
        c.env.DB.prepare(`SELECT * FROM devices WHERE shop_id = ?`).bind(shopId).all(),
        c.env.DB.prepare(`SELECT COUNT(*) AS cnt FROM sales WHERE shop_id = ?`).bind(shopId).first<{ cnt: number }>(),
      ]);
      return c.json({ ok: true, shop, devices: devices.results || [], totalSales: Number(salesCount?.cnt || 0) });
    } catch (err) {
      return c.json({ ok: false, error: String(err) }, 500);
    }
  });
}
