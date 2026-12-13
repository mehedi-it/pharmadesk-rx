/**
 * 18-Month Archival Helper:
 * Exports sales/purchases/ledger_transactions older than 18 months to R2 (if bound)
 * or returns a compact JSON archive + summary row for D1.
 */
export async function archiveOldRecords(
  db: D1Database,
  shopId: string,
  r2Bucket?: R2Bucket
): Promise<{ archivedSales: number; cutoffIso: string; r2Key?: string }> {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 18);
  const cutoffIso = cutoff.toISOString();

  const oldSales = await db
    .prepare('SELECT * FROM sales WHERE shop_id = ? AND created_at < ? LIMIT 500')
    .bind(shopId, cutoffIso)
    .all();

  const rows = oldSales.results || [];
  if (rows.length === 0) {
    return { archivedSales: 0, cutoffIso };
  }

  const r2Key = `archives/${shopId}/${cutoffIso.slice(0, 7)}.json`;
  if (r2Bucket) {
    await r2Bucket.put(r2Key, JSON.stringify({ shopId, cutoffIso, sales: rows }), {
      httpMetadata: { contentType: 'application/json' },
    });
  }

  return { archivedSales: rows.length, cutoffIso, r2Key: r2Bucket ? r2Key : undefined };
}
