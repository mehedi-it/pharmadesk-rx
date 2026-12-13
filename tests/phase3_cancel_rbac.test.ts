import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../src/db/localDb';
import {
  approveSaleCancel,
  getStaffCancelStats,
  rejectSaleCancel,
  requestSaleCancel,
  verifySeniorPinOffline,
} from '../src/lib/cancelService';
import { canRolePerformOp } from '../worker/auth';

describe('Phase 3: Cancel-with-Approval & RBAC Enforcement', () => {
  beforeEach(async () => {
    await db.sales.clear();
    await db.sale_items.clear();
    await db.batches.clear();
    await db.staff.clear();
    await db.op_log.clear();

    await db.staff.bulkPut([
      {
        id: 'staff-owner',
        name: 'Mehedi',
        role: 'owner',
        jobTitle: 'Owner',
        pin: '1234',
        shift: 'Day',
        canEditMrp: true,
        canViewProfit: true,
        canDeleteInvoice: true,
        canApproveCancel: true,
        isActive: true,
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'staff-sales',
        name: 'Rahim',
        role: 'salesperson',
        jobTitle: 'Salesman',
        pin: '2222',
        shift: 'Morning',
        canEditMrp: false,
        canViewProfit: false,
        canDeleteInvoice: false,
        canApproveCancel: false,
        isActive: true,
        updatedAt: new Date().toISOString(),
      },
    ]);

    await db.batches.put({
      id: 'batch-1',
      medicineId: 'med-1',
      batchNo: 'B-101',
      expiryDate: '2027-12-01',
      qtyStrips: 8, // 2 strips already sold from 10
      tpPerStrip: 8,
      mrpPerStrip: 12,
      isWrittenOff: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    await db.sales.put({
      id: 'sale-1',
      invoiceNo: 'D1-261212-0001',
      customerName: 'Walk-in',
      staffId: 'staff-sales',
      staffName: 'Rahim',
      paymentMode: 'Cash',
      subtotal: 24,
      discount: 0,
      grandTotal: 24,
      paidAmount: 24,
      dueAmount: 0,
      totalCost: 16,
      profit: 8,
      status: 'completed',
      createdAt: new Date().toISOString(),
    });

    await db.sale_items.put({
      id: 'si-1',
      saleId: 'sale-1',
      medicineId: 'med-1',
      medicineName: 'Napa 500 mg',
      batchId: 'batch-1',
      unitType: 'Strip',
      qty: 2,
      stripsDeducted: 2,
      unitPrice: 12,
      subtotal: 24,
      costTotal: 16,
    });
  });

  it('keeps stock unchanged on cancel_pending and reverses batch stock only after senior approval', async () => {
    await requestSaleCancel({
      saleId: 'sale-1',
      reason: 'Wrong medicine',
      staffId: 'staff-sales',
    });

    const pendingSale = await db.sales.get('sale-1');
    const batchBefore = await db.batches.get('batch-1');
    expect(pendingSale?.status).toBe('cancel_pending');
    expect(batchBefore?.qtyStrips).toBe(8); // unchanged while pending

    const senior = await verifySeniorPinOffline('1234');
    expect(senior?.id).toBe('staff-owner');

    await approveSaleCancel({
      saleId: 'sale-1',
      approverId: senior!.id,
      note: 'Verified return',
      writeOff: false,
    });

    const cancelledSale = await db.sales.get('sale-1');
    const batchAfter = await db.batches.get('batch-1');
    expect(cancelledSale?.status).toBe('cancelled'); // preserved in audit trail
    expect(batchAfter?.qtyStrips).toBe(10); // 8 + 2 reversed

    const stats = await getStaffCancelStats('staff-sales');
    expect(stats.today.approved).toBe(1);
    expect(stats.cancelRatePct).toBe(100);
  });

  it('restores completed status when senior rejects cancel request', async () => {
    await requestSaleCancel({
      saleId: 'sale-1',
      reason: 'Duplicate bill entry',
      staffId: 'staff-sales',
    });
    await rejectSaleCancel({
      saleId: 'sale-1',
      approverId: 'staff-owner',
      note: 'Customer kept medicine',
    });
    const sale = await db.sales.get('sale-1');
    const batch = await db.batches.get('batch-1');
    expect(sale?.status).toBe('completed');
    expect(batch?.qtyStrips).toBe(8);
  });

  it('blocks salesperson from approving cancel or editing master data on server', () => {
    const salesPerms = {
      canEditMrp: false,
      canGiveDiscount: true,
      canViewProfit: false,
      canDeleteInvoice: false,
      canApproveCancel: false,
    };
    expect(canRolePerformOp('salesperson', salesPerms, 'sale_created')).toBe(true);
    expect(canRolePerformOp('salesperson', salesPerms, 'sale_cancel_requested')).toBe(true);
    expect(canRolePerformOp('salesperson', salesPerms, 'sale_cancel_approved')).toBe(false);
    expect(canRolePerformOp('salesperson', salesPerms, 'master_data_edit')).toBe(false);
  });
});
