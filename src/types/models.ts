export type UserRole = 'owner' | 'salesperson';
export type ServerRole = 'super_admin' | 'owner' | 'manager' | 'salesperson';
export type ShopPlan = 'lite' | 'standard' | 'pro';
export type BillingStatus = 'active' | 'grace' | 'suspended';
export type CancelStatus = 'completed' | 'cancel_pending' | 'cancelled';
export type PaymentMode = 'Cash' | 'bKash' | 'Nagad' | 'Rocket' | 'Baki';
export type UnitType = 'Box' | 'Strip' | 'Piece';
export type LanguageCode = 'en' | 'bn';

export interface Manufacturer {
  id: string;
  name: string;
  shortName?: string;
  srName?: string;
  srPhone?: string;
}

export interface Generic {
  id: string;
  name: string;
  indication?: string;
  dosageNotes?: string;
}

export interface Medicine {
  id: string;
  compositeKey: string;
  brandName: string;
  genericId?: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  manufacturerId?: string;
  manufacturerName: string;
  packSize: string;
  piecesPerStrip: number;
  stripsPerBox: number;
  mrpPerStrip: number;
  mrpPerPiece: number;
  tpPerStrip: number;
  barcode: string;
  rackLocation: string;
  reorderLevelStrips: number;
  updatedAt: string;
}

export interface Batch {
  id: string;
  medicineId: string;
  batchNo: string;
  expiryDate: string; // YYYY-MM-DD
  qtyStrips: number;
  tpPerStrip: number;
  mrpPerStrip: number;
  isWrittenOff: boolean;
  writeOffReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  totalCredit: number;
  totalRepaid: number;
  currentDue: number;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  company: string;
  phone: string;
  totalBilled: number;
  totalPaid: number;
  currentDue: number;
  updatedAt: string;
}

export interface StaffMember {
  id: string;
  name: string;
  role: UserRole;
  jobTitle?: 'Owner' | 'Manager' | 'Salesman';
  phone?: string;
  pin: string;
  password?: string;
  shift: string;
  canEditMrp: boolean;
  canGiveDiscount?: boolean;
  canViewProfit: boolean;
  canDeleteInvoice: boolean;
  canApproveCancel?: boolean;
  isActive: boolean;
  updatedAt: string;
}

export interface SaleItem {
  id: string;
  saleId: string;
  medicineId: string;
  medicineName: string;
  batchId?: string;
  unitType: UnitType;
  qty: number;
  stripsDeducted: number;
  unitPrice: number;
  subtotal: number;
  costTotal: number;
}

export interface Sale {
  id: string;
  invoiceNo: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  staffId: string;
  staffName: string;
  paymentMode: PaymentMode;
  subtotal: number;
  discount: number;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  totalCost: number;
  profit: number;
  status?: CancelStatus;
  stockDiscrepancy?: boolean;
  cancelReason?: string;
  cancelRequestedBy?: string;
  cancelRequestedAt?: string;
  cancelApprovedBy?: string;
  cancelApprovedAt?: string;
  cancelNote?: string;
  deviceId?: string;
  createdAt: string;
}

export interface PurchaseItem {
  id: string;
  purchaseId: string;
  medicineId: string;
  medicineName: string;
  batchNo: string;
  expiryDate: string;
  boxQty: number;
  looseStrips?: number;
  freeStrips: number;
  stripsPerBox?: number;
  piecesPerStrip?: number;
  tpPerBox: number;
  mrpPerBox: number;
  discountPct?: number;
  vatPct?: number;
  totalTp: number;
}

export interface Purchase {
  id: string;
  invoiceNo: string;
  supplierId?: string;
  supplierName: string;
  purchaseDate: string;
  paymentStatus: 'Paid (Cash)' | 'Paid (bKash)' | 'Paid (bKash/Bank)' | 'Supplier Due';
  totalPayable: number;
  paidAmount: number;
  dueAmount: number;
  staffId: string;
  createdAt: string;
}

export interface LedgerTransaction {
  id: string;
  partyType: 'customer' | 'supplier';
  partyId: string;
  partyName: string;
  txType: 'credit' | 'payment';
  amount: number;
  paymentMode: string;
  referenceNo?: string;
  note?: string;
  staffName: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  category: string;
  note: string;
  amount: number;
  staffName: string;
  createdAt: string;
}

export interface AppSetting {
  key: string;
  value: string;
  updatedAt: string;
}

export interface SyncQueueItem {
  id: string;
  entityType:
    | 'medicine'
    | 'batch'
    | 'sale'
    | 'sale_item'
    | 'purchase'
    | 'purchase_item'
    | 'customer'
    | 'supplier'
    | 'ledger_tx'
    | 'expense'
    | 'staff'
    | 'setting';
  entityId: string;
  action: 'upsert' | 'delete';
  payload: string; // JSON string
  createdAt: string;
  syncedAt?: string;
}

export interface HeldBill {
  id: string;
  label: string;
  customerPhone?: string;
  items: {
    medicine: Medicine;
    unitType: UnitType;
    qty: number;
  }[];
  discount: number;
  createdAt: string;
}

export type OpType =
  | 'sale_created'
  | 'sale_cancel_requested'
  | 'sale_cancel_approved'
  | 'sale_cancel_rejected'
  | 'purchase_created'
  | 'stock_adjusted'
  | 'expense_added'
  | 'cash_closing'
  | 'customer_payment'
  | 'master_data_edit';

export interface OpLogEntry {
  opId: string; // ULID, idempotency key
  shopId: string;
  deviceId: string;
  staffId: string;
  opType: OpType;
  payload: string; // compact JSON
  createdAt: string;
  syncedAt?: string;
  serverSeq?: number;
  retryCount?: number;
  lastError?: string;
}

export interface DeadLetterOp {
  id: string;
  opId: string;
  shopId: string;
  deviceId: string;
  staffId: string;
  opType: string;
  payload: string;
  errorReason: string;
  createdAt: string;
}

export interface DeviceMeta {
  deviceId: string;
  shopId: string;
  prefix: string; // e.g. 'D1', 'A7'
  billCounter: number;
  lastCursorSeq: number;
  lastSyncAt?: string;
}

export interface ShopFeatures {
  baki: boolean;
  supplierLedger: boolean;
  reports: boolean;
  whatsappShare: boolean;
  multiBranch: boolean;
  exportData: boolean;
  advancedPermissions: boolean;
  liteMode?: boolean;
  syncIntervalMinutes?: 15 | 30 | 60;
  alertWindows?: number[];
  defaultUnit?: UnitType;
}

export interface ShopInfo {
  id: string;
  shopCode: string;
  name: string;
  plan: ShopPlan;
  billingStatus: BillingStatus;
  features: ShopFeatures;
  syncIntervalMinutes: 15 | 30 | 60;
}
