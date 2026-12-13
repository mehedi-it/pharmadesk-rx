# Cloudflare Free-Tier Budget Calculator (50 Pharmacies)

## Verified Cloudflare Free-Tier Limits
- **Workers:** 100,000 requests/day, 10 ms CPU time per request
- **D1 Database:** 100,000 rows written/day, 5,000,000 rows read/day, 500 MB storage
- **Static Assets:** Cached at Cloudflare CDN edge (`Cache-Control: public, max-age=86400` for `medicines_seed.json`) — 0 D1 reads for catalog search.

## Target Load Assumptions
- **50 pharmacies** × **3 devices/shop** = **150 active devices**
- **300 sales/shop/day** = **15,000 sales/day total**
- **Sync interval:** 60 minutes (14 active hours/day → 14 sync cycles/device/day = 2,100 push/pull cycles/day)

## Why It Stays Under 70% of D1 Write Limits
1. **1 Row per Sale:** Each sale is stored as 1 row in `sales` with `items_json` (instead of 3–5 separate `sale_items` rows).
2. **Aggregated Batch Deltas:** Multiple sales of the same batch within a sync chunk (≤ 50 ops) are aggregated into **1 single `UPDATE batches SET qty_strips = qty_strips + ?`** statement.
3. **Minimal Indexes:** Only `(shop_id, server_seq)` indexes are maintained on hot tables.
4. **18-Month Archival:** `worker/r2Archive.ts` archives old sales to R2 JSON so D1 stays well under 500 MB.

Run `npx tsx scripts/budget-calculator.ts` to recalculate live numbers:
- **Worker Requests/Day:** ~4,300 / 100,000 (**4.3%**)
- **D1 Rows Written/Day:** ~55,200 / 100,000 (**55.2%**, safely below 70% threshold)
- **D1 Rows Read/Day:** ~52,500 / 5,000,000 (**1.05%**)
