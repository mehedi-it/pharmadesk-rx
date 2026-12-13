export interface BudgetInput {
  shops: number;
  devicesPerShop: number;
  salesPerShopPerDay: number;
  syncIntervalMinutes: number;
  avgUniqueBatchesPerSyncChunk: number;
}

export interface BudgetReport {
  dailyWorkerRequests: number;
  dailyD1RowsWritten: number;
  dailyD1RowsRead: number;
  workerRequestPctOfFree: number;
  d1WritePctOfFree: number;
  d1ReadPctOfFree: number;
  within70PctMargin: boolean;
}

export const CLOUDFLARE_FREE_LIMITS = {
  workerRequestsPerDay: 100_000,
  d1RowsWrittenPerDay: 100_000,
  d1RowsReadPerDay: 5_000_000,
  d1StorageBytes: 500 * 1024 * 1024,
  workerCpuMsPerReq: 10,
};

export function calculateFreeTierBudget(input: BudgetInput): BudgetReport {
  const activeHoursPerDay = 14;
  const syncsPerDevicePerDay = Math.ceil((activeHoursPerDay * 60) / input.syncIntervalMinutes);
  const totalDevices = input.shops * input.devicesPerShop;

  // Each sync does 1 push (if ops exist) + 1 pull = ~2 requests
  const dailyWorkerRequests = totalDevices * syncsPerDevicePerDay * 2 + input.shops * 2;

  // Each sale writes: 1 row in `sales` (with items_json) + 1 row in `applied_ops` = 2 rows
  // Plus 1 aggregated batch update per unique batch touched per sync chunk + 1 shop_seq + 1 shops update
  const totalSalesPerDay = input.shops * input.salesPerShopPerDay;
  const totalPushChunks = totalDevices * syncsPerDevicePerDay;
  const dailyD1RowsWritten =
    totalSalesPerDay * 2 +
    totalPushChunks * (input.avgUniqueBatchesPerSyncChunk + 2);

  // Each pull reads changed sales/batches/expenses (~20 rows) + 1 shop row + 1 applied_ops check
  const dailyD1RowsRead = totalPushChunks * 25;

  const workerRequestPctOfFree = Number(
    ((dailyWorkerRequests / CLOUDFLARE_FREE_LIMITS.workerRequestsPerDay) * 100).toFixed(2)
  );
  const d1WritePctOfFree = Number(
    ((dailyD1RowsWritten / CLOUDFLARE_FREE_LIMITS.d1RowsWrittenPerDay) * 100).toFixed(2)
  );
  const d1ReadPctOfFree = Number(
    ((dailyD1RowsRead / CLOUDFLARE_FREE_LIMITS.d1RowsReadPerDay) * 100).toFixed(2)
  );

  return {
    dailyWorkerRequests,
    dailyD1RowsWritten,
    dailyD1RowsRead,
    workerRequestPctOfFree,
    d1WritePctOfFree,
    d1ReadPctOfFree,
    within70PctMargin: workerRequestPctOfFree <= 70 && d1WritePctOfFree <= 70 && d1ReadPctOfFree <= 70,
  };
}

if (typeof process !== 'undefined' && process.argv[1]?.includes('budget-calculator')) {
  const report = calculateFreeTierBudget({
    shops: 50,
    devicesPerShop: 3,
    salesPerShopPerDay: 300,
    syncIntervalMinutes: 60,
    avgUniqueBatchesPerSyncChunk: 10,
  });
  console.log('=== PharmaDesk Rx Cloudflare Free-Tier Budget (50 Shops x 3 Devices x 300 Sales/Day) ===');
  console.log(JSON.stringify(report, null, 2));
}
