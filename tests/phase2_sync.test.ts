import { describe, it, expect } from 'vitest';
import { aggregateStockDeltas, stripCostFieldsFromPull } from '../worker/syncOps';
import { calculateFreeTierBudget } from '../scripts/budget-calculator';
import { chunkArray } from '../src/lib/syncEngine';

describe('Phase 2: Delta Sync Engine, Cost Stripping & Free-Tier Budget', () => {
  it('aggregates stock deltas across two offline devices selling the same batch', () => {
    const deltas = aggregateStockDeltas([
      {
        opType: 'sale_created',
        data: { items: [{ batchId: 'batch-napa-1', stripsDeducted: 3 }] },
      },
      {
        opType: 'sale_created',
        data: { items: [{ batchId: 'batch-napa-1', stripsDeducted: 2 }] },
      },
      {
        opType: 'purchase_created',
        data: { batchDeltas: [{ batchId: 'batch-napa-1', deltaStrips: 10 }] },
      },
      {
        opType: 'sale_cancel_approved',
        data: { writeOff: false, items: [{ batchId: 'batch-napa-1', stripsDeducted: 1 }] },
      },
    ]);

    // -3 - 2 + 10 + 1 = +6 net strips
    expect(deltas.get('batch-napa-1')).toBe(6);
  });

  it('chunks ops into batches of <= 50', () => {
    const ops = Array.from({ length: 123 }, (_, i) => i);
    const chunks = chunkArray(ops, 50);
    expect(chunks.length).toBe(3);
    expect(chunks[0].length).toBe(50);
    expect(chunks[1].length).toBe(50);
    expect(chunks[2].length).toBe(23);
  });

  it('strips cost price & profit fields when salesperson lacks canViewProfit', () => {
    const { sales, batches } = stripCostFieldsFromPull(
      'salesperson',
      {
        canEditMrp: false,
        canGiveDiscount: true,
        canViewProfit: false,
        canDeleteInvoice: false,
        canApproveCancel: false,
      },
      [{ id: 's1', grand_total: 100, total_cost: 80, profit: 20 }],
      [{ id: 'b1', mrp_per_strip: 12, tp_per_strip: 9.5 }]
    );

    expect(sales[0]).not.toHaveProperty('total_cost');
    expect(sales[0]).not.toHaveProperty('profit');
    expect(batches[0]).not.toHaveProperty('tp_per_strip');
    expect(batches[0].mrp_per_strip).toBe(12);
  });

  it('keeps 50 shops x 3 devices x 300 sales/day under 70% of Cloudflare Free Tier', () => {
    const report = calculateFreeTierBudget({
      shops: 50,
      devicesPerShop: 3,
      salesPerShopPerDay: 300,
      syncIntervalMinutes: 60,
      avgUniqueBatchesPerSyncChunk: 10,
    });
    expect(report.within70PctMargin).toBe(true);
    expect(report.d1WritePctOfFree).toBeLessThan(70);
    expect(report.workerRequestPctOfFree).toBeLessThan(70);
  });
});
