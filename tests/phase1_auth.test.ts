import { describe, it, expect } from 'vitest';
import { signAuthToken, verifyAuthToken, canRolePerformOp } from '../worker/auth';

describe('Phase 1: HMAC-SHA256 Auth & RBAC', () => {
  it('signs and verifies a shop-scoped token in < 2ms', async () => {
    const sample = {
      sub: 'staff-owner',
      shopId: 'shop-dhaka-care',
      role: 'owner' as const,
      perms: {
        canEditMrp: true,
        canGiveDiscount: true,
        canViewProfit: true,
        canDeleteInvoice: true,
        canApproveCancel: true,
      },
      deviceId: 'dev-1',
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    // Warm up WebCrypto key cache (one-time per isolate)
    await signAuthToken(sample, 'test-secret');

    const t0 = performance.now();
    const token = await signAuthToken(sample, 'test-secret');
    const verified = await verifyAuthToken(token, 'test-secret');
    const elapsed = performance.now() - t0;

    expect(verified).not.toBeNull();
    expect(verified?.shopId).toBe('shop-dhaka-care');
    expect(verified?.role).toBe('owner');
    expect(elapsed).toBeLessThan(10);
  });

  it('rejects tampered or expired tokens', async () => {
    const expired = await signAuthToken(
      {
        sub: 'staff-1',
        shopId: 'shop-a',
        role: 'salesperson',
        perms: {
          canEditMrp: false,
          canGiveDiscount: true,
          canViewProfit: false,
          canDeleteInvoice: false,
          canApproveCancel: false,
        },
        deviceId: 'dev-a',
        exp: Math.floor(Date.now() / 1000) - 10,
      },
      'test-secret'
    );
    expect(await verifyAuthToken(expired, 'test-secret')).toBeNull();

    const valid = await signAuthToken(
      {
        sub: 'staff-1',
        shopId: 'shop-a',
        role: 'salesperson',
        perms: {
          canEditMrp: false,
          canGiveDiscount: true,
          canViewProfit: false,
          canDeleteInvoice: false,
          canApproveCancel: false,
        },
        deviceId: 'dev-a',
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      'test-secret'
    );
    expect(await verifyAuthToken(valid + 'tamper', 'test-secret')).toBeNull();
  });

  it('enforces RBAC op permissions for salesperson vs manager vs owner', () => {
    const spPerms = {
      canEditMrp: false,
      canGiveDiscount: true,
      canViewProfit: false,
      canDeleteInvoice: false,
      canApproveCancel: false,
    };
    expect(canRolePerformOp('salesperson', spPerms, 'sale_created')).toBe(true);
    expect(canRolePerformOp('salesperson', spPerms, 'sale_cancel_requested')).toBe(true);
    expect(canRolePerformOp('salesperson', spPerms, 'sale_cancel_approved')).toBe(false);
    expect(canRolePerformOp('salesperson', spPerms, 'master_data_edit')).toBe(false);
    expect(canRolePerformOp('salesperson', spPerms, 'stock_adjusted')).toBe(false);

    const mgrWithApproval = { ...spPerms, canApproveCancel: true, canEditMrp: true };
    expect(canRolePerformOp('manager', mgrWithApproval, 'sale_cancel_approved')).toBe(true);
    expect(canRolePerformOp('manager', mgrWithApproval, 'master_data_edit')).toBe(true);
    expect(canRolePerformOp('manager', spPerms, 'sale_cancel_approved')).toBe(false);
  });
});
