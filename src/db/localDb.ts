import Dexie, { type Table } from 'dexie';
import { makeCanonicalKey } from '../lib/normalizer';
import { isDemoMode } from '../lib/demoMode';
import type {
  AppSetting,
  Batch,
  Customer,
  DeadLetterOp,
  DeviceMeta,
  Expense,
  Generic,
  HeldBill,
  LedgerTransaction,
  Manufacturer,
  Medicine,
  OpLogEntry,
  Purchase,
  PurchaseItem,
  Sale,
  SaleItem,
  StaffMember,
  Supplier,
  SyncQueueItem,
} from '../types/models';

export const CURRENT_SEED_VERSION = 'v6-zero-space-duplicates';

export class PharmaDeskDB extends Dexie {
  manufacturers!: Table<Manufacturer, string>;
  generics!: Table<Generic, string>;
  medicines!: Table<Medicine, string>;
  batches!: Table<Batch, string>;
  sales!: Table<Sale, string>;
  sale_items!: Table<SaleItem, string>;
  purchases!: Table<Purchase, string>;
  purchase_items!: Table<PurchaseItem, string>;
  customers!: Table<Customer, string>;
  suppliers!: Table<Supplier, string>;
  ledger_transactions!: Table<LedgerTransaction, string>;
  expenses!: Table<Expense, string>;
  staff!: Table<StaffMember, string>;
  settings!: Table<AppSetting, string>;
  sync_queue!: Table<SyncQueueItem, string>;
  held_bills!: Table<HeldBill, string>;
  op_log!: Table<OpLogEntry, string>;
  dead_letters!: Table<DeadLetterOp, string>;
  device_meta!: Table<DeviceMeta, string>;

  constructor(dbName = isDemoMode() ? 'pharmadesk_demo' : 'pharmadesk_rx_db') {
    super(dbName);
    this.version(1).stores({
      manufacturers: 'id, &name',
      generics: 'id, &name',
      medicines: 'id, &compositeKey, brandName, genericName, manufacturerName, barcode, rackLocation',
      batches: 'id, medicineId, batchNo, expiryDate, isWrittenOff',
      sales: 'id, &invoiceNo, customerId, staffId, paymentMode, createdAt',
      sale_items: 'id, saleId, medicineId',
      purchases: 'id, invoiceNo, supplierId, purchaseDate, createdAt',
      purchase_items: 'id, purchaseId, medicineId',
      customers: 'id, &phone, name, currentDue',
      suppliers: 'id, company, name, currentDue',
      ledger_transactions: 'id, partyType, partyId, createdAt',
      expenses: 'id, category, createdAt',
      staff: 'id, name, role, isActive',
      settings: 'key',
      sync_queue: 'id, entityType, entityId, syncedAt, createdAt',
      held_bills: 'id, createdAt',
    });

    // Version 2: non-unique compositeKey index for fast background chunked bulkPut
    this.version(2).stores({
      medicines: 'id, compositeKey, brandName, genericName, manufacturerName, barcode, rackLocation',
    });

    // Version 3 (v7 schema): append-only op_log, dead_letters, and device_meta for multi-tenant delta sync
    this.version(3).stores({
      op_log: 'opId, shopId, opType, syncedAt, createdAt',
      dead_letters: 'id, opId, shopId, createdAt',
      device_meta: 'deviceId, shopId',
    });
  }
}

const ULID_CHARS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function generateUlid(now = Date.now()): string {
  let timePart = '';
  let t = now;
  for (let i = 0; i < 10; i++) {
    timePart = ULID_CHARS[t % 32] + timePart;
    t = Math.floor(t / 32);
  }
  let randPart = '';
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < 16; i++) {
    randPart += ULID_CHARS[bytes[i] % 32];
  }
  return timePart + randPart;
}

export async function getOrCreateDeviceMeta(shopId = 'shop-dhaka-care'): Promise<DeviceMeta> {
  const existing = await db.device_meta.where('shopId').equals(shopId).first();
  if (existing) return existing;
  const randSuffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const meta: DeviceMeta = {
    deviceId: `dev-${generateUlid().slice(-8).toLowerCase()}`,
    shopId,
    prefix: `D${randSuffix.slice(0, 2)}`,
    billCounter: 0,
    lastCursorSeq: 0,
  };
  await db.device_meta.put(meta);
  return meta;
}

export async function nextBillNumber(shopId = 'shop-dhaka-care'): Promise<{ invoiceNo: string; deviceId: string }> {
  const meta = await getOrCreateDeviceMeta(shopId);
  const nextCounter = (meta.billCounter || 0) + 1;
  await db.device_meta.update(meta.deviceId, { billCounter: nextCounter });
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  return {
    invoiceNo: `${meta.prefix}-${datePart}-${String(nextCounter).padStart(4, '0')}`,
    deviceId: meta.deviceId,
  };
}

export const db = new PharmaDeskDB();

export function makeCompositeKey(
  brandName: string,
  strength: string,
  dosageForm: string,
  manufacturerName: string
): string {
  return makeCanonicalKey(brandName, strength, dosageForm, manufacturerName);
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayAt(hour: number, minute: number): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

/**
 * Fast, non-blocking initial boot (< 20ms).
 * Never fetches the large seed JSON here; background hydration handles that.
 */
export async function initializeLocalDatabase(): Promise<void> {
  if (isDemoMode()) return;
  const staffCount = await db.staff.count();
  if (staffCount > 0) return;

  const now = new Date().toISOString();

  await db.transaction(
    'rw',
    [
      db.staff,
      db.settings,
      db.manufacturers,
      db.medicines,
      db.batches,
      db.customers,
      db.suppliers,
      db.sales,
      db.sale_items,
      db.ledger_transactions,
      db.expenses,
    ],
    async () => {
      await db.staff.bulkPut([
        {
          id: 'staff-owner',
          name: 'Mehedi',
          role: 'owner',
          jobTitle: 'Owner',
          phone: '01788326333',
          pin: '1234',
          password: '123456',
          shift: 'Owner / Admin',
          canEditMrp: true,
          canGiveDiscount: true,
          canViewProfit: true,
          canDeleteInvoice: true,
          isActive: true,
          updatedAt: now,
        },
        {
          id: 'staff-rahim',
          name: 'Rahim',
          role: 'salesperson',
          jobTitle: 'Salesman',
          phone: '01711000111',
          pin: '1111',
          password: '111111',
          shift: 'Morning Counter',
          canEditMrp: false,
          canGiveDiscount: true,
          canViewProfit: false,
          canDeleteInvoice: false,
          isActive: true,
          updatedAt: now,
        },
        {
          id: 'staff-karim',
          name: 'Karim',
          role: 'salesperson',
          jobTitle: 'Salesman',
          phone: '01711000222',
          pin: '2222',
          password: '222222',
          shift: 'Evening Counter',
          canEditMrp: false,
          canGiveDiscount: false,
          canViewProfit: false,
          canDeleteInvoice: false,
          isActive: true,
          updatedAt: now,
        },
      ]);

      await db.settings.bulkPut([
        { key: 'pharmacyName', value: 'Dhaka Care Pharmacy', updatedAt: now },
        { key: 'pharmacyNameBn', value: 'ঢাকা কেয়ার ফার্মেসি', updatedAt: now },
        { key: 'address', value: 'House 14, Road 2, Mirpur-10, Dhaka', updatedAt: now },
        { key: 'phone', value: '01711-223344', updatedAt: now },
        { key: 'dgdaLicense', value: 'DGDA-DHAKA-22941', updatedAt: now },
        { key: 'receiptWidth', value: '80mm', updatedAt: now },
        { key: 'openingCash', value: '5000', updatedAt: now },
        { key: 'language', value: 'en', updatedAt: now },
        { key: 'recovery_key', value: 'RX-8492-5107-3394', updatedAt: now },
        { key: 'owner_mobile', value: '01788326333', updatedAt: now },
        { key: 'security_question', value: 'What is your pharmacy city?', updatedAt: now },
        { key: 'security_answer', value: 'Dhaka', updatedAt: now },
      ]);

      await db.manufacturers.bulkPut([
        { id: 'mfg-square', name: 'Square Pharmaceuticals', shortName: 'Square', srName: 'Tariqul (SR)', srPhone: '01715-001122' },
        { id: 'mfg-beximco', name: 'Beximco Pharmaceuticals', shortName: 'Beximco', srName: 'Sajjad (SR)', srPhone: '01816-223344' },
        { id: 'mfg-incepta', name: 'Incepta Pharmaceuticals', shortName: 'Incepta', srName: 'Kamrul (SR)', srPhone: '01912-334455' },
        { id: 'mfg-renata', name: 'Renata Limited', shortName: 'Renata', srName: 'Naim (SR)', srPhone: '01719-445566' },
        { id: 'mfg-opsonin', name: 'Opsonin Pharma', shortName: 'Opsonin', srName: 'Faruk (SR)', srPhone: '01611-556677' },
        { id: 'mfg-healthcare', name: 'Healthcare Pharmaceuticals', shortName: 'Healthcare', srName: 'Mizan (SR)', srPhone: '01722-667788' },
        { id: 'mfg-acme', name: 'ACME Laboratories', shortName: 'ACME', srName: 'Rubel (SR)', srPhone: '01733-778899' },
      ]);

      await db.medicines.bulkPut(getBuiltinSampleMedicines(now));

      await db.batches.bulkPut([
        {
          id: 'batch-napa-1',
          medicineId: 'med-napa-500',
          batchNo: 'BX-4401',
          expiryDate: addDaysIso(420),
          qtyStrips: 124,
          tpPerStrip: 10.2,
          mrpPerStrip: 12.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'batch-napaext-1',
          medicineId: 'med-napa-extend',
          batchNo: 'BX-5102',
          expiryDate: addDaysIso(310),
          qtyStrips: 3,
          tpPerStrip: 17.0,
          mrpPerStrip: 20.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'batch-seclo-1',
          medicineId: 'med-seclo-20',
          batchNo: 'SQ-4412',
          expiryDate: addDaysIso(18),
          qtyStrips: 14,
          tpPerStrip: 51.5,
          mrpPerStrip: 60.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'batch-seclo-2',
          medicineId: 'med-seclo-20',
          batchNo: 'SQ-9921',
          expiryDate: addDaysIso(540),
          qtyStrips: 68,
          tpPerStrip: 51.5,
          mrpPerStrip: 60.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'batch-sergel-1',
          medicineId: 'med-sergel-20',
          batchNo: 'HC-8820',
          expiryDate: addDaysIso(380),
          qtyStrips: 42,
          tpPerStrip: 59.0,
          mrpPerStrip: 70.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'batch-maxpro-1',
          medicineId: 'med-maxpro-20',
          batchNo: 'RN-7711',
          expiryDate: addDaysIso(400),
          qtyStrips: 35,
          tpPerStrip: 59.5,
          mrpPerStrip: 70.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'batch-monas-1',
          medicineId: 'med-monas-10',
          batchNo: 'AC-9081',
          expiryDate: addDaysIso(42),
          qtyStrips: 8,
          tpPerStrip: 145.0,
          mrpPerStrip: 175.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'batch-aceplus-1',
          medicineId: 'med-ace-plus',
          batchNo: 'SQ-7712',
          expiryDate: addDaysIso(300),
          qtyStrips: 4,
          tpPerStrip: 14.3,
          mrpPerStrip: 17.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'batch-tuska-1',
          medicineId: 'med-tuska-100',
          batchNo: 'SQ-3109',
          expiryDate: addDaysIso(54),
          qtyStrips: 3,
          tpPerStrip: 72.0,
          mrpPerStrip: 85.0,
          isWrittenOff: false,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      await db.customers.bulkPut([
        {
          id: 'cust-rafiq',
          name: 'Md. Rafiqul Islam',
          phone: '01712-445566',
          address: 'Mirpur-10, Dhaka',
          totalCredit: 3350,
          totalRepaid: 1500,
          currentDue: 1850,
          updatedAt: now,
        },
        {
          id: 'cust-salma',
          name: 'Mrs. Salma Begum',
          phone: '01819-778899',
          address: 'Section-11, Mirpur',
          totalCredit: 1440,
          totalRepaid: 500,
          currentDue: 940,
          updatedAt: now,
        },
        {
          id: 'cust-kamal',
          name: 'Kamal Hossain',
          phone: '01911-334455',
          address: 'Kazipara, Dhaka',
          totalCredit: 630,
          totalRepaid: 0,
          currentDue: 630,
          updatedAt: now,
        },
      ]);

      await db.suppliers.bulkPut([
        {
          id: 'sup-square',
          name: 'Tariqul Islam (SR)',
          company: 'Square Pharmaceuticals',
          phone: '01715-001122',
          totalBilled: 42000,
          totalPaid: 35500,
          currentDue: 6500,
          updatedAt: now,
        },
        {
          id: 'sup-beximco',
          name: 'Sajjad Hossain (SR)',
          company: 'Beximco Pharmaceuticals',
          phone: '01816-223344',
          totalBilled: 28000,
          totalPaid: 28000,
          currentDue: 0,
          updatedAt: now,
        },
      ]);

      await db.sales.bulkPut([
        {
          id: 'sale-101',
          invoiceNo: 'POS-2611-001',
          customerName: 'Walk-in Customer',
          staffId: 'staff-rahim',
          staffName: 'Rahim',
          paymentMode: 'Cash',
          subtotal: 360,
          discount: 10,
          grandTotal: 350,
          paidAmount: 350,
          dueAmount: 0,
          totalCost: 295,
          profit: 55,
          createdAt: todayAt(9, 45),
        },
        {
          id: 'sale-102',
          invoiceNo: 'POS-2611-002',
          customerName: 'Walk-in Customer',
          staffId: 'staff-owner',
          staffName: 'Mehedi',
          paymentMode: 'bKash',
          subtotal: 840,
          discount: 0,
          grandTotal: 840,
          paidAmount: 840,
          dueAmount: 0,
          totalCost: 705,
          profit: 135,
          createdAt: todayAt(10, 30),
        },
        {
          id: 'sale-103',
          invoiceNo: 'POS-2611-003',
          customerId: 'cust-rafiq',
          customerName: 'Md. Rafiqul Islam',
          customerPhone: '01712-445566',
          staffId: 'staff-rahim',
          staffName: 'Rahim',
          paymentMode: 'Baki',
          subtotal: 850,
          discount: 0,
          grandTotal: 850,
          paidAmount: 0,
          dueAmount: 850,
          totalCost: 710,
          profit: 140,
          createdAt: todayAt(11, 15),
        },
      ]);

      await db.sale_items.bulkPut([
        {
          id: 'si-1',
          saleId: 'sale-101',
          medicineId: 'med-seclo-20',
          medicineName: 'Seclo 20mg Capsule',
          unitType: 'Strip',
          qty: 6,
          stripsDeducted: 6,
          unitPrice: 60,
          subtotal: 360,
          costTotal: 295,
        },
        {
          id: 'si-2',
          saleId: 'sale-102',
          medicineId: 'med-sergel-20',
          medicineName: 'Sergel 20mg Capsule',
          unitType: 'Strip',
          qty: 12,
          stripsDeducted: 12,
          unitPrice: 70,
          subtotal: 840,
          costTotal: 705,
        },
      ]);

      await db.ledger_transactions.bulkPut([
        {
          id: 'ltx-1',
          partyType: 'customer',
          partyId: 'cust-rafiq',
          partyName: 'Md. Rafiqul Islam',
          txType: 'credit',
          amount: 850,
          paymentMode: 'Baki',
          referenceNo: 'POS-2611-003',
          note: 'Napa, Seclo, Monas',
          staffName: 'Rahim',
          createdAt: todayAt(11, 15),
        },
        {
          id: 'ltx-2',
          partyType: 'customer',
          partyId: 'cust-rafiq',
          partyName: 'Md. Rafiqul Islam',
          txType: 'payment',
          amount: 500,
          paymentMode: 'bKash',
          note: 'Partial Payment (bKash)',
          staffName: 'Rahim',
          createdAt: addDaysIso(-4) + 'T14:20:00.000Z',
        },
      ]);

      await db.expenses.bulkPut([
        {
          id: 'exp-1',
          category: 'Tea / Snacks',
          note: 'Counter staff tea',
          amount: 250,
          staffName: 'Mehedi',
          createdAt: todayAt(10, 0),
        },
        {
          id: 'exp-2',
          category: 'Electricity',
          note: 'Generator fuel',
          amount: 600,
          staffName: 'Mehedi',
          createdAt: todayAt(11, 0),
        },
      ]);
    }
  );
}

/**
 * Non-blocking background hydration of all 34,773 BD medicines into IndexedDB.
 * Uses chunked bulkPut(1000) with setTimeout(..., 0) yields so UI stays 60fps.
 */
export async function hydrateFullCatalogInBackground(
  onProgress?: (progress: { loaded: number; total: number } | null) => void
): Promise<void> {
  if (isDemoMode()) {
    onProgress?.(null);
    return;
  }
  try {
    const seedFlag = await db.settings.get('seed_version');
    const currentCount = await db.medicines.count();
    if (seedFlag?.value === CURRENT_SEED_VERSION && currentCount >= 30000) {
      onProgress?.(null);
      return;
    }

    const res = await fetch('/data/medicines_seed.json');
    if (!res.ok) {
      onProgress?.(null);
      return;
    }

    const raw = (await res.json()) as unknown[];
    if (!Array.isArray(raw) || raw.length === 0) {
      onProgress?.(null);
      return;
    }

    // Snapshot existing medicine metadata (rack/barcode) & batches before clearing stale duplicates
    const oldMeds = await db.medicines.toArray();
    const oldMetaByKey = new Map<string, { id: string; rackLocation: string; barcode: string }>();
    const oldKeyById = new Map<string, string>();
    for (const om of oldMeds) {
      const ck = makeCanonicalKey(om.brandName, om.strength, om.dosageForm, om.manufacturerName);
      oldKeyById.set(om.id, ck);
      if (om.rackLocation || om.barcode) {
        oldMetaByKey.set(ck, { id: om.id, rackLocation: om.rackLocation, barcode: om.barcode });
      }
    }

    if (seedFlag?.value !== CURRENT_SEED_VERSION) {
      await db.medicines.clear();
    }

    const now = new Date().toISOString();
    const total = raw.length;
    onProgress?.({ loaded: 0, total });

    const newIdByKey = new Map<string, string>();
    const CHUNK_SIZE = 1000;
    for (let i = 0; i < total; i += CHUNK_SIZE) {
      const slice = raw.slice(i, i + CHUNK_SIZE);
      const mapped: Medicine[] = slice.map((row) => {
        if (Array.isArray(row)) {
          const [
            id,
            brandName,
            genericName,
            strength,
            dosageForm,
            manufacturerName,
            packSize,
            piecesPerStrip,
            stripsPerBox,
            mrpPerStrip,
            mrpPerPiece,
            tpPerStrip,
          ] = row as [string, string, string, string, string, string, string, number, number, number, number, number];
          const ck = makeCanonicalKey(brandName, strength, dosageForm, manufacturerName);
          newIdByKey.set(ck, id);
          const oldMeta = oldMetaByKey.get(ck);
          return {
            id,
            compositeKey: ck,
            brandName,
            genericName,
            strength,
            dosageForm,
            manufacturerName,
            packSize,
            piecesPerStrip: Number(piecesPerStrip) || 10,
            stripsPerBox: Number(stripsPerBox) || 10,
            mrpPerStrip: Number(mrpPerStrip) || 0,
            mrpPerPiece: Number(mrpPerPiece) || 0,
            tpPerStrip: Number(tpPerStrip) || 0,
            barcode: oldMeta?.barcode || '',
            rackLocation: oldMeta?.rackLocation || '',
            reorderLevelStrips: 5,
            updatedAt: now,
          };
        }
        return row as Medicine;
      });

      await db.medicines.bulkPut(mapped);
      onProgress?.({ loaded: Math.min(i + CHUNK_SIZE, total), total });

      // Yield to main thread so UI scrolling & typing never stutter
      await new Promise((r) => setTimeout(r, 0));
    }

    // Re-link any existing batches & sale_items from old duplicate/starter IDs to surviving canonical IDs
    const allBatches = await db.batches.toArray();
    const updatedBatches: Batch[] = [];
    for (const b of allBatches) {
      const ck = oldKeyById.get(b.medicineId);
      const targetId = ck ? newIdByKey.get(ck) : undefined;
      if (targetId && targetId !== b.medicineId) {
        updatedBatches.push({ ...b, medicineId: targetId, updatedAt: now });
      }
    }
    if (updatedBatches.length > 0) {
      await db.batches.bulkPut(updatedBatches);
    }

    const allSaleItems = await db.sale_items.toArray();
    const updatedSaleItems: SaleItem[] = [];
    for (const si of allSaleItems) {
      const ck = oldKeyById.get(si.medicineId);
      const targetId = ck ? newIdByKey.get(ck) : undefined;
      if (targetId && targetId !== si.medicineId) {
        updatedSaleItems.push({ ...si, medicineId: targetId });
      }
    }
    if (updatedSaleItems.length > 0) {
      await db.sale_items.bulkPut(updatedSaleItems);
    }

    await db.settings.put({ key: 'seed_version', value: CURRENT_SEED_VERSION, updatedAt: now });
  } catch (err) {
    console.warn('Background catalog hydration skipped:', err);
  } finally {
    onProgress?.(null);
  }
}

function getBuiltinSampleMedicines(now: string): Medicine[] {
  const rows: Omit<Medicine, 'compositeKey' | 'updatedAt'>[] = [
    {
      id: 'med-napa-500',
      brandName: 'Napa',
      genericName: 'Paracetamol',
      strength: '500 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'Beximco Pharmaceuticals Ltd.',
      packSize: '10x10',
      piecesPerStrip: 10,
      stripsPerBox: 10,
      mrpPerStrip: 12.0,
      mrpPerPiece: 1.2,
      tpPerStrip: 10.2,
      barcode: '8901234500011',
      rackLocation: 'R2-B4',
      reorderLevelStrips: 10,
    },
    {
      id: 'med-napa-extend',
      brandName: 'Napa Extend',
      genericName: 'Paracetamol',
      strength: '665 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'Beximco Pharmaceuticals Ltd.',
      packSize: '10x10',
      piecesPerStrip: 10,
      stripsPerBox: 10,
      mrpPerStrip: 20.0,
      mrpPerPiece: 2.0,
      tpPerStrip: 17.0,
      barcode: '8901234500028',
      rackLocation: 'R2-B5',
      reorderLevelStrips: 8,
    },
    {
      id: 'med-ace-plus',
      brandName: 'Ace Plus',
      genericName: 'Paracetamol + Caffeine',
      strength: '500 mg+65 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'Square Pharmaceuticals Ltd.',
      packSize: '10x10',
      piecesPerStrip: 10,
      stripsPerBox: 10,
      mrpPerStrip: 17.0,
      mrpPerPiece: 1.7,
      tpPerStrip: 14.3,
      barcode: '8901234500035',
      rackLocation: 'R2-B6',
      reorderLevelStrips: 10,
    },
    {
      id: 'med-seclo-20',
      brandName: 'Seclo',
      genericName: 'Omeprazole',
      strength: '20 mg',
      dosageForm: 'Capsule',
      manufacturerName: 'Square Pharmaceuticals Ltd.',
      packSize: '10x10',
      piecesPerStrip: 10,
      stripsPerBox: 10,
      mrpPerStrip: 60.0,
      mrpPerPiece: 6.0,
      tpPerStrip: 51.5,
      barcode: '8901234500042',
      rackLocation: 'R1-A2',
      reorderLevelStrips: 10,
    },
    {
      id: 'med-sergel-20',
      brandName: 'Sergel',
      genericName: 'Esomeprazole',
      strength: '20 mg',
      dosageForm: 'Capsule',
      manufacturerName: 'Healthcare Pharmaceuticals Ltd.',
      packSize: '10x10',
      piecesPerStrip: 10,
      stripsPerBox: 10,
      mrpPerStrip: 70.0,
      mrpPerPiece: 7.0,
      tpPerStrip: 59.0,
      barcode: '8901234500059',
      rackLocation: 'R1-A4',
      reorderLevelStrips: 10,
    },
    {
      id: 'med-maxpro-20',
      brandName: 'Maxpro',
      genericName: 'Esomeprazole',
      strength: '20 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'Renata Limited',
      packSize: '10x10',
      piecesPerStrip: 10,
      stripsPerBox: 10,
      mrpPerStrip: 70.0,
      mrpPerPiece: 7.0,
      tpPerStrip: 59.5,
      barcode: '8901234500066',
      rackLocation: 'R1-A5',
      reorderLevelStrips: 10,
    },
    {
      id: 'med-pantonix-20',
      brandName: 'Pantonix',
      genericName: 'Pantoprazole',
      strength: '20 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'Incepta Pharmaceuticals Ltd.',
      packSize: '10x10',
      piecesPerStrip: 10,
      stripsPerBox: 10,
      mrpPerStrip: 70.0,
      mrpPerPiece: 7.0,
      tpPerStrip: 59.0,
      barcode: '8901234500073',
      rackLocation: 'R1-A6',
      reorderLevelStrips: 8,
    },
    {
      id: 'med-monas-10',
      brandName: 'Monas',
      genericName: 'Montelukast',
      strength: '10 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'ACME Laboratories Ltd.',
      packSize: '3x10',
      piecesPerStrip: 10,
      stripsPerBox: 3,
      mrpPerStrip: 175.0,
      mrpPerPiece: 17.5,
      tpPerStrip: 145.0,
      barcode: '8901234500080',
      rackLocation: 'R3-C1',
      reorderLevelStrips: 5,
    },
    {
      id: 'med-tuska-100',
      brandName: 'Tuska',
      genericName: 'Dextromethorphan',
      strength: '100 ml',
      dosageForm: 'Syrup',
      manufacturerName: 'Square Pharmaceuticals Ltd.',
      packSize: '1x1',
      piecesPerStrip: 1,
      stripsPerBox: 1,
      mrpPerStrip: 85.0,
      mrpPerPiece: 85.0,
      tpPerStrip: 72.0,
      barcode: '8901234500097',
      rackLocation: 'R4-S1',
      reorderLevelStrips: 5,
    },
    {
      id: 'med-fexo-120',
      brandName: 'Fexo',
      genericName: 'Fexofenadine',
      strength: '120 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'Square Pharmaceuticals Ltd.',
      packSize: '5x10',
      piecesPerStrip: 10,
      stripsPerBox: 5,
      mrpPerStrip: 90.0,
      mrpPerPiece: 9.0,
      tpPerStrip: 76.5,
      barcode: '8901234500103',
      rackLocation: 'R3-C4',
      reorderLevelStrips: 6,
    },
    {
      id: 'med-azith-500',
      brandName: 'Zimmax',
      genericName: 'Azithromycin',
      strength: '500 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'Square Pharmaceuticals Ltd.',
      packSize: '3x6',
      piecesPerStrip: 6,
      stripsPerBox: 3,
      mrpPerStrip: 210.0,
      mrpPerPiece: 35.0,
      tpPerStrip: 178.0,
      barcode: '8901234500110',
      rackLocation: 'R5-D1',
      reorderLevelStrips: 5,
    },
    {
      id: 'med-finx-20',
      brandName: 'Finix',
      genericName: 'Rabeprazole',
      strength: '20 mg',
      dosageForm: 'Tablet',
      manufacturerName: 'Opsonin Pharma Ltd.',
      packSize: '10x10',
      piecesPerStrip: 10,
      stripsPerBox: 10,
      mrpPerStrip: 70.0,
      mrpPerPiece: 7.0,
      tpPerStrip: 58.5,
      barcode: '8901234500127',
      rackLocation: 'R1-A8',
      reorderLevelStrips: 8,
    },
  ];

  return rows.map((r) => ({
    ...r,
    compositeKey: makeCompositeKey(r.brandName, r.strength, r.dosageForm, r.manufacturerName),
    updatedAt: now,
  }));
}
