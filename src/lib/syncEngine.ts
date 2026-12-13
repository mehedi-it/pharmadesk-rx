import { db, generateUlid, getOrCreateDeviceMeta } from '../db/localDb';
import { isDemoMode } from './demoMode';
import type { DeadLetterOp, OpLogEntry, OpType, SyncQueueItem } from '../types/models';

export type SyncStatus = 'synced' | 'offline' | 'syncing' | 'error';

const PRIORITY_OPS = new Set<OpType>([
  'sale_cancel_requested',
  'sale_cancel_approved',
  'sale_cancel_rejected',
]);

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported browsers
  }
  return false;
}

export async function enqueueOp(
  opType: OpType,
  staffId: string,
  payload: unknown,
  shopId = 'shop-dhaka-care'
): Promise<OpLogEntry> {
  if (isDemoMode()) {
    return {
      opId: generateUlid(),
      shopId: 'demo-shop',
      deviceId: 'demo-device',
      staffId,
      opType,
      payload: JSON.stringify(payload),
      createdAt: new Date().toISOString(),
    };
  }
  const meta = await getOrCreateDeviceMeta(shopId);
  const entry: OpLogEntry = {
    opId: generateUlid(),
    shopId,
    deviceId: meta.deviceId,
    staffId,
    opType,
    payload: JSON.stringify(payload),
    createdAt: new Date().toISOString(),
  };
  await db.op_log.put(entry);
  return entry;
}

export async function getSyncHealth(shopId = 'shop-dhaka-care'): Promise<{
  pendingOps: number;
  oldestPendingDays: number;
  daysSinceLastSync: number;
  deadLetterCount: number;
  needs3DayWarning: boolean;
  needs7DayBackupWarning: boolean;
}> {
  const [pendingOpsList, legacyCount, deadLetterCount, meta] = await Promise.all([
    db.op_log.filter((o) => !o.syncedAt).toArray(),
    db.sync_queue.filter((item) => !item.syncedAt).count(),
    db.dead_letters.count(),
    getOrCreateDeviceMeta(shopId),
  ]);
  const pendingOps = pendingOpsList.length + legacyCount;
  const now = Date.now();
  let oldestPendingDays = 0;
  if (pendingOpsList.length > 0) {
    const minTs = Math.min(...pendingOpsList.map((o) => new Date(o.createdAt).getTime()));
    oldestPendingDays = Math.max(0, (now - minTs) / (1000 * 60 * 60 * 24));
  }
  const lastSyncTs = meta.lastSyncAt ? new Date(meta.lastSyncAt).getTime() : 0;
  const daysSinceLastSync = lastSyncTs > 0 ? Math.max(0, (now - lastSyncTs) / (1000 * 60 * 60 * 24)) : 0;
  return {
    pendingOps,
    oldestPendingDays,
    daysSinceLastSync,
    deadLetterCount,
    needs3DayWarning: oldestPendingDays >= 3,
    needs7DayBackupWarning: lastSyncTs > 0 ? daysSinceLastSync >= 7 : oldestPendingDays >= 7,
  };
}

export function chunkArray<T>(arr: T[], size = 50): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

export async function enqueueSync(
  entityType: SyncQueueItem['entityType'],
  entityId: string,
  action: 'upsert' | 'delete',
  payload: unknown
): Promise<void> {
  if (isDemoMode()) return;
  const item: SyncQueueItem = {
    id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    entityType,
    entityId,
    action,
    payload: JSON.stringify(payload),
    createdAt: new Date().toISOString(),
  };
  await db.sync_queue.put(item);
}

export async function getPendingSyncCount(): Promise<number> {
  const [opCount, legacyCount] = await Promise.all([
    db.op_log.filter((item) => !item.syncedAt).count(),
    db.sync_queue.filter((item) => !item.syncedAt).count(),
  ]);
  return opCount + legacyCount;
}

export async function runSyncNow(authToken?: string): Promise<{ synced: number; pulled?: number; error?: string }> {
  if (isDemoMode()) {
    return { synced: 0, pulled: 0 };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, error: 'Offline' };
  }

  let totalSynced = 0;
  let totalPulled = 0;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

  // 1. Push append-only op_log in chunks of <= 50 (priority ops first)
  const pendingOps = await db.op_log.filter((item) => !item.syncedAt).toArray();
  if (pendingOps.length > 0 && authToken) {
    pendingOps.sort((a, b) => {
      const pa = PRIORITY_OPS.has(a.opType) ? 0 : 1;
      const pb = PRIORITY_OPS.has(b.opType) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.createdAt.localeCompare(b.createdAt);
    });

    const chunks = chunkArray(pendingOps, 50);
    for (const chunk of chunks) {
      const res = await fetch('/api/sync/push', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ops: chunk }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => `HTTP ${res.status}`);
        return { synced: totalSynced, error: errText };
      }
      const result = (await res.json()) as {
        acceptedIds?: string[];
        rejected?: Array<{ opId: string; reason: string }>;
        latestSeq?: number;
      };
      const now = new Date().toISOString();
      const acceptedSet = new Set(result.acceptedIds || chunk.map((c) => c.opId));
      const rejectedMap = new Map((result.rejected || []).map((r) => [r.opId, r.reason]));

      const toUpdate: OpLogEntry[] = [];
      const deadLetters: DeadLetterOp[] = [];
      for (const op of chunk) {
        if (rejectedMap.has(op.opId)) {
          deadLetters.push({
            id: `dl-${op.opId}`,
            opId: op.opId,
            shopId: op.shopId,
            deviceId: op.deviceId,
            staffId: op.staffId,
            opType: op.opType,
            payload: op.payload,
            errorReason: rejectedMap.get(op.opId) || 'Rejected by server',
            createdAt: now,
          });
          toUpdate.push({ ...op, syncedAt: now, lastError: rejectedMap.get(op.opId) });
        } else if (acceptedSet.has(op.opId)) {
          toUpdate.push({ ...op, syncedAt: now, serverSeq: result.latestSeq });
          totalSynced++;
        }
      }
      if (toUpdate.length > 0) await db.op_log.bulkPut(toUpdate);
      if (deadLetters.length > 0) await db.dead_letters.bulkPut(deadLetters);
    }
  }

  // 2. Pull delta changes using per-device cursor
  if (authToken) {
    const meta = await getOrCreateDeviceMeta();
    const pullRes = await fetch(`/api/sync/pull?cursor=${meta.lastCursorSeq || 0}&limit=100`, {
      headers,
    });
    if (pullRes.ok) {
      const pullData = (await pullRes.json()) as {
        nextCursor?: number;
        sales?: unknown[];
        batches?: unknown[];
        expenses?: unknown[];
        staff?: unknown[];
      };
      if (Array.isArray(pullData.sales) && pullData.sales.length > 0) {
        await db.sales.bulkPut(pullData.sales as never[]);
        totalPulled += pullData.sales.length;
      }
      if (Array.isArray(pullData.batches) && pullData.batches.length > 0) {
        await db.batches.bulkPut(pullData.batches as never[]);
        totalPulled += pullData.batches.length;
      }
      if (Array.isArray(pullData.expenses) && pullData.expenses.length > 0) {
        await db.expenses.bulkPut(pullData.expenses as never[]);
        totalPulled += pullData.expenses.length;
      }
      if (Array.isArray(pullData.staff) && pullData.staff.length > 0) {
        await db.staff.bulkPut(pullData.staff as never[]);
        totalPulled += pullData.staff.length;
      }
      await db.device_meta.update(meta.deviceId, {
        lastCursorSeq: pullData.nextCursor ?? meta.lastCursorSeq,
        lastSyncAt: new Date().toISOString(),
      });
    }
  }

  // 3. Legacy sync_queue compatibility (batched <= 50)
  const pending = await db.sync_queue.filter((item) => !item.syncedAt).toArray();
  if (pending.length === 0) {
    return { synced: totalSynced, pulled: totalPulled };
  }

  // Deduplicate queued updates by entityType:entityId so rapid edits flush only the latest state
  const latestMap = new Map<string, SyncQueueItem>();
  for (const item of pending) {
    latestMap.set(`${item.entityType}:${item.entityId}`, item);
  }
  const deduplicated = Array.from(latestMap.values());

  try {
    for (const chunk of chunkArray(deduplicated, 50)) {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify({ items: chunk }),
      });

      if (!res.ok) {
        throw new Error(`Sync HTTP ${res.status}`);
      }
    }

    const now = new Date().toISOString();
    await db.sync_queue.bulkPut(
      pending.map((item) => ({
        ...item,
        syncedAt: now,
      }))
    );

    // Prune resolved sync_queue rows older than 24 hours
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const staleIds = await db.sync_queue
      .filter((item) => Boolean(item.syncedAt && item.syncedAt < cutoff))
      .primaryKeys();
    if (staleIds.length > 0) {
      await db.sync_queue.bulkDelete(staleIds);
    }

    return { synced: totalSynced + deduplicated.length, pulled: totalPulled };
  } catch (err) {
    return { synced: totalSynced, pulled: totalPulled, error: err instanceof Error ? err.message : 'Sync failed' };
  }
}

export async function exportFullBackupJson(): Promise<string> {
  const [
    manufacturers,
    generics,
    medicines,
    batches,
    sales,
    sale_items,
    purchases,
    purchase_items,
    customers,
    suppliers,
    ledger_transactions,
    expenses,
    staff,
    settings,
  ] = await Promise.all([
    db.manufacturers.toArray(),
    db.generics.toArray(),
    db.medicines.toArray(),
    db.batches.toArray(),
    db.sales.toArray(),
    db.sale_items.toArray(),
    db.purchases.toArray(),
    db.purchase_items.toArray(),
    db.customers.toArray(),
    db.suppliers.toArray(),
    db.ledger_transactions.toArray(),
    db.expenses.toArray(),
    db.staff.toArray(),
    db.settings.toArray(),
  ]);

  return JSON.stringify(
    {
      app: 'PharmaDesk Rx by Mehedi IT Solution',
      exportedAt: new Date().toISOString(),
      version: 1,
      data: {
        manufacturers,
        generics,
        medicines,
        batches,
        sales,
        sale_items,
        purchases,
        purchase_items,
        customers,
        suppliers,
        ledger_transactions,
        expenses,
        staff,
        settings,
      },
    },
    null,
    2
  );
}

export async function restoreFullBackupJson(jsonText: string): Promise<void> {
  const parsed = JSON.parse(jsonText) as { data?: Record<string, unknown[]> };
  const data = parsed.data;
  if (!data) throw new Error('Invalid backup file format');

  await db.transaction(
    'rw',
    [
      db.manufacturers,
      db.generics,
      db.medicines,
      db.batches,
      db.sales,
      db.sale_items,
      db.purchases,
      db.purchase_items,
      db.customers,
      db.suppliers,
      db.ledger_transactions,
      db.expenses,
      db.staff,
      db.settings,
    ],
    async () => {
      if (Array.isArray(data.manufacturers)) await db.manufacturers.bulkPut(data.manufacturers as never[]);
      if (Array.isArray(data.generics)) await db.generics.bulkPut(data.generics as never[]);
      if (Array.isArray(data.medicines)) await db.medicines.bulkPut(data.medicines as never[]);
      if (Array.isArray(data.batches)) await db.batches.bulkPut(data.batches as never[]);
      if (Array.isArray(data.sales)) await db.sales.bulkPut(data.sales as never[]);
      if (Array.isArray(data.sale_items)) await db.sale_items.bulkPut(data.sale_items as never[]);
      if (Array.isArray(data.purchases)) await db.purchases.bulkPut(data.purchases as never[]);
      if (Array.isArray(data.purchase_items)) await db.purchase_items.bulkPut(data.purchase_items as never[]);
      if (Array.isArray(data.customers)) await db.customers.bulkPut(data.customers as never[]);
      if (Array.isArray(data.suppliers)) await db.suppliers.bulkPut(data.suppliers as never[]);
      if (Array.isArray(data.ledger_transactions))
        await db.ledger_transactions.bulkPut(data.ledger_transactions as never[]);
      if (Array.isArray(data.expenses)) await db.expenses.bulkPut(data.expenses as never[]);
      if (Array.isArray(data.staff)) await db.staff.bulkPut(data.staff as never[]);
      if (Array.isArray(data.settings)) await db.settings.bulkPut(data.settings as never[]);
    }
  );
}
