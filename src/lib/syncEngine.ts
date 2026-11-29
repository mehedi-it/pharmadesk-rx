import { db } from '../db/localDb';
import type { SyncQueueItem } from '../types/models';

export type SyncStatus = 'synced' | 'offline' | 'syncing';

export async function enqueueSync(
  entityType: SyncQueueItem['entityType'],
  entityId: string,
  action: 'upsert' | 'delete',
  payload: unknown
): Promise<void> {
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
  return db.sync_queue.filter((item) => !item.syncedAt).count();
}

export async function runSyncNow(): Promise<{ synced: number; error?: string }> {
  if (!navigator.onLine) {
    return { synced: 0, error: 'Offline' };
  }

  const pending = await db.sync_queue.filter((item) => !item.syncedAt).toArray();
  if (pending.length === 0) {
    return { synced: 0 };
  }

  // Deduplicate queued updates by entityType:entityId so rapid edits flush only the latest state
  const latestMap = new Map<string, SyncQueueItem>();
  for (const item of pending) {
    latestMap.set(`${item.entityType}:${item.entityId}`, item);
  }
  const deduplicated = Array.from(latestMap.values());

  try {
    const res = await fetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: deduplicated }),
    });

    if (!res.ok) {
      throw new Error(`Sync HTTP ${res.status}`);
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

    return { synced: deduplicated.length };
  } catch (err) {
    return {
      synced: 0,
      error: err instanceof Error ? err.message : 'Sync failed',
    };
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
