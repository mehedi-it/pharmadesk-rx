import type { Context, Next } from 'hono';

export type ServerRole = 'super_admin' | 'owner' | 'manager' | 'salesperson';

export interface StaffPermissions {
  canEditMrp: boolean;
  canGiveDiscount: boolean;
  canViewProfit: boolean;
  canDeleteInvoice: boolean;
  canApproveCancel: boolean;
}

export interface AuthTokenPayload {
  sub: string; // staff_id or super_admin id
  shopId: string;
  role: ServerRole;
  perms: StaffPermissions;
  deviceId: string;
  exp: number; // epoch seconds
}

const DEFAULT_DEV_SECRET = 'pharmadesk-rx-hmac-dev-secret-change-in-prod';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const keyCache = new Map<string, Promise<CryptoKey>>();

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const s = secret || DEFAULT_DEV_SECRET;
  let cached = keyCache.get(s);
  if (!cached) {
    const enc = new TextEncoder().encode(s);
    cached = crypto.subtle.importKey('raw', enc, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    keyCache.set(s, cached);
  }
  return cached;
}

export async function signAuthToken(payload: AuthTokenPayload, secret?: string): Promise<string> {
  const key = await importHmacKey(secret || DEFAULT_DEV_SECRET);
  const bodyB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(bodyB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${bodyB64}.${sigB64}`;
}

export async function verifyAuthToken(token: string, secret?: string): Promise<AuthTokenPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [bodyB64, sigB64] = parts;
    const key = await importHmacKey(secret || DEFAULT_DEV_SECRET);
    const sigBytes = fromBase64Url(sigB64);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(bodyB64)
    );
    if (!ok) return null;
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(bodyB64))) as AuthTokenPayload;
    if (!decoded.sub || !decoded.role || !decoded.exp) return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function canRolePerformOp(role: ServerRole, perms: StaffPermissions, opType: string): boolean {
  if (role === 'super_admin' || role === 'owner') return true;
  if (role === 'manager') {
    if (opType === 'sale_cancel_approved' || opType === 'sale_cancel_rejected') {
      return Boolean(perms.canApproveCancel);
    }
    if (opType === 'master_data_edit') {
      return Boolean(perms.canEditMrp);
    }
    return ['sale_created', 'sale_cancel_requested', 'purchase_created', 'stock_adjusted', 'expense_added', 'cash_closing', 'customer_payment'].includes(opType);
  }
  // salesperson
  if (opType === 'sale_cancel_approved' || opType === 'sale_cancel_rejected' || opType === 'master_data_edit' || opType === 'stock_adjusted' || opType === 'purchase_created') {
    return false;
  }
  return ['sale_created', 'sale_cancel_requested', 'expense_added', 'customer_payment'].includes(opType);
}

export function extractBearerToken(c: Context): string | null {
  const auth = c.req.header('Authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
}

export function requireAuthMiddleware(getSecret: (c: Context) => string | undefined) {
  return async (c: Context, next: Next) => {
    const token = extractBearerToken(c);
    if (!token) return c.json({ ok: false, error: 'Unauthorized: missing token' }, 401);
    const payload = await verifyAuthToken(token, getSecret(c));
    if (!payload) return c.json({ ok: false, error: 'Unauthorized: invalid or expired token' }, 401);
    c.set('auth', payload);
    await next();
  };
}

export function requireRoleMiddleware(allowed: ServerRole[]) {
  return async (c: Context, next: Next) => {
    const auth = c.get('auth') as AuthTokenPayload | undefined;
    if (!auth || !allowed.includes(auth.role)) {
      return c.json({ ok: false, error: 'Forbidden: insufficient role' }, 403);
    }
    await next();
  };
}
