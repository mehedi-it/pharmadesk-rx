import { db } from '../db/localDb';
import { enqueueOp } from './syncEngine';
import type { Sale, StaffMember } from '../types/models';

export const QUICK_CANCEL_REASONS = [
  'Wrong medicine / strength',
  'Customer returned / changed mind',
  'Duplicate bill entry',
  'Wrong quantity / price',
  'Damaged / expired pack',
];

export async function requestSaleCancel(params: {
  saleId: string;
  reason: string;
  staffId: string;
  shopId?: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.sales.update(params.saleId, {
    status: 'cancel_pending',
    cancelReason: params.reason,
    cancelRequestedBy: params.staffId,
    cancelRequestedAt: now,
  });
  await enqueueOp(
    'sale_cancel_requested',
    params.staffId,
    {
      saleId: params.saleId,
      reason: params.reason,
      requestedAt: now,
    },
    params.shopId || 'shop-dhaka-care'
  );
}

export async function approveSaleCancel(params: {
  saleId: string;
  approverId: string;
  note?: string;
  writeOff?: boolean;
  shopId?: string;
}): Promise<void> {
  const sale = await db.sales.get(params.saleId);
  if (!sale || sale.status === 'cancelled') return;

  const items = await db.sale_items.where('saleId').equals(params.saleId).toArray();
  const now = new Date().toISOString();

  await db.transaction('rw', [db.sales, db.batches, db.customers, db.ledger_transactions], async () => {
    await db.sales.update(params.saleId, {
      status: 'cancelled',
      cancelApprovedBy: params.approverId,
      cancelApprovedAt: now,
      cancelNote: params.note || (params.writeOff ? 'Approved (Written off damaged/expired)' : 'Approved'),
    });

    // Reverse batch stock unless approver marked damaged/expired write-off
    if (!params.writeOff) {
      for (const item of items) {
        if (item.batchId) {
          const batch = await db.batches.get(item.batchId);
          if (batch) {
            await db.batches.update(batch.id, {
              qtyStrips: Number((batch.qtyStrips + item.stripsDeducted).toFixed(4)),
              updatedAt: now,
            });
          }
        }
      }
    }

    // Reverse Customer Baki if applicable
    if (sale.paymentMode === 'Baki' && sale.customerId && sale.dueAmount > 0) {
      const customer = await db.customers.get(sale.customerId);
      if (customer) {
        await db.customers.update(customer.id, {
          totalCredit: Math.max(0, customer.totalCredit - sale.dueAmount),
          currentDue: Math.max(0, customer.currentDue - sale.dueAmount),
          updatedAt: now,
        });
      }
      await db.ledger_transactions.put({
        id: `ltx-rev-${params.saleId}-${Date.now()}`,
        partyType: 'customer',
        partyId: sale.customerId,
        partyName: sale.customerName,
        txType: 'payment',
        amount: sale.dueAmount,
        paymentMode: 'Cancel Reversal',
        referenceNo: sale.invoiceNo,
        note: `Reversal for cancelled invoice ${sale.invoiceNo}`,
        staffName: params.approverId,
        createdAt: now,
      });
    }
  });

  await enqueueOp(
    'sale_cancel_approved',
    params.approverId,
    {
      saleId: params.saleId,
      approvedAt: now,
      note: params.note || '',
      writeOff: Boolean(params.writeOff),
      items: items.map((i) => ({ batchId: i.batchId, stripsDeducted: i.stripsDeducted })),
    },
    params.shopId || 'shop-dhaka-care'
  );
}

export async function rejectSaleCancel(params: {
  saleId: string;
  approverId: string;
  note?: string;
  shopId?: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.sales.update(params.saleId, {
    status: 'completed',
    cancelApprovedBy: params.approverId,
    cancelApprovedAt: now,
    cancelNote: params.note || 'Rejected by senior',
  });
  await enqueueOp(
    'sale_cancel_rejected',
    params.approverId,
    {
      saleId: params.saleId,
      rejectedAt: now,
      note: params.note || 'Rejected by senior',
    },
    params.shopId || 'shop-dhaka-care'
  );
}

export async function verifySeniorPinOffline(pin: string): Promise<StaffMember | null> {
  const all = await db.staff.filter((s) => s.isActive && s.pin === pin).toArray();
  const senior = all.find(
    (s) => s.role === 'owner' || (s.jobTitle === 'Manager' && s.canApproveCancel)
  );
  return senior || null;
}

export interface StaffCancelStats {
  today: { pending: number; approved: number; rejected: number };
  month: { pending: number; approved: number; rejected: number };
  cancelRatePct: number;
  recent5: Sale[];
}

export async function getStaffCancelStats(staffId: string): Promise<StaffCancelStats> {
  const allSales = await db.sales.where('staffId').equals(staffId).toArray();
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const monthPrefix = new Date().toISOString().slice(0, 7);

  const cancelSales = allSales
    .filter((s) => s.status === 'cancel_pending' || s.status === 'cancelled' || Boolean(s.cancelRequestedAt))
    .sort((a, b) => (b.cancelRequestedAt || b.createdAt).localeCompare(a.cancelRequestedAt || a.createdAt));

  const today = { pending: 0, approved: 0, rejected: 0 };
  const month = { pending: 0, approved: 0, rejected: 0 };

  for (const s of cancelSales) {
    const dt = s.cancelRequestedAt || s.createdAt;
    const isRejected = s.status === 'completed' && Boolean(s.cancelRequestedAt);
    const bucket = s.status === 'cancel_pending' ? 'pending' : s.status === 'cancelled' ? 'approved' : isRejected ? 'rejected' : null;
    if (!bucket) continue;
    if (dt.startsWith(monthPrefix)) month[bucket]++;
    if (dt.startsWith(todayPrefix)) today[bucket]++;
  }

  const cancelRatePct =
    allSales.length > 0
      ? Number((((month.pending + month.approved) / allSales.length) * 100).toFixed(1))
      : 0;

  return {
    today,
    month,
    cancelRatePct,
    recent5: cancelSales.slice(0, 5),
  };
}
