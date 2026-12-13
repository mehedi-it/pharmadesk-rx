import { db, makeCompositeKey, type PharmaDeskDB } from '../db/localDb';
import type {
  Batch,
  Customer,
  Expense,
  LedgerTransaction,
  Medicine,
  Sale,
  SaleItem,
  StaffMember,
  Supplier,
} from '../types/models';

const DEMO_BASE_CATALOG: Array<[string, string, string, string, string, number, number]> = [
  ['Napa', 'Paracetamol', '500 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 1.2, 10],
  ['Napa Extend', 'Paracetamol', '665 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 2.0, 10],
  ['Napa Extra', 'Paracetamol + Caffeine', '500 mg+65 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 2.5, 10],
  ['Ace', 'Paracetamol', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 1.2, 10],
  ['Ace Plus', 'Paracetamol + Caffeine', '500 mg+65 mg', 'Tablet', 'Square Pharmaceuticals PLC', 2.5, 10],
  ['Seclo', 'Omeprazole', '20 mg', 'Capsule', 'Square Pharmaceuticals PLC', 6.0, 10],
  ['Sergel', 'Esomeprazole', '20 mg', 'Capsule', 'Healthcare Pharmaceuticals Ltd.', 7.0, 10],
  ['Maxpro', 'Esomeprazole', '20 mg', 'Tablet', 'Renata PLC', 7.0, 10],
  ['Monas', 'Montelukast', '10 mg', 'Tablet', 'ACME Laboratories Ltd.', 17.5, 10],
  ['Fexo', 'Fexofenadine', '120 mg', 'Tablet', 'Square Pharmaceuticals PLC', 9.0, 10],
  ['Tufnil', 'Tolfenamic Acid', '200 mg', 'Tablet', 'Eskayef Pharmaceuticals Ltd.', 10.0, 10],
  ['Zimax', 'Azithromycin', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 35.0, 6],
  ['Ciprocin', 'Ciprofloxacin', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 15.0, 10],
  ['Cef-3', 'Cefixime', '200 mg', 'Capsule', 'Square Pharmaceuticals PLC', 35.0, 10],
  ['Moxacil', 'Amoxicillin', '500 mg', 'Capsule', 'Square Pharmaceuticals PLC', 7.0, 10],
  ['Filmet', 'Metronidazole', '400 mg', 'Tablet', 'Square Pharmaceuticals PLC', 1.7, 10],
  ['Alatrol', 'Cetirizine', '10 mg', 'Tablet', 'Square Pharmaceuticals PLC', 3.0, 10],
  ['Bizoran', 'Amlodipine + Olmesartan', '5 mg+20 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 12.0, 10],
  ['Osartil', 'Losartan Potassium', '50 mg', 'Tablet', 'Incepta Pharmaceuticals Ltd.', 8.0, 10],
  ['Comet', 'Metformin', '500 mg', 'Tablet', 'Square Pharmaceuticals PLC', 4.0, 10],
  ['Secrin', 'Glimepiride', '2 mg', 'Tablet', 'Healthcare Pharmaceuticals Ltd.', 6.0, 10],
  ['Atova', 'Atorvastatin', '10 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 10.0, 10],
  ['Neuro-B', 'Vitamin B1+B6+B12', '100 mg+200 mg+200 mcg', 'Tablet', 'Square Pharmaceuticals PLC', 10.0, 10],
  ['Calbo-D', 'Calcium + Vitamin D3', '500 mg+200 IU', 'Tablet', 'Square Pharmaceuticals PLC', 8.0, 10],
  ['Entacyd Plus', 'Aluminium + Magnesium', '400 mg+400 mg', 'Tablet', 'Square Pharmaceuticals PLC', 2.0, 10],
  ['Losectil', 'Omeprazole', '20 mg', 'Capsule', 'Eskayef Pharmaceuticals Ltd.', 5.5, 10],
  ['Pantonix', 'Pantoprazole', '20 mg', 'Tablet', 'Incepta Pharmaceuticals Ltd.', 7.0, 10],
  ['Amodis', 'Metronidazole', '400 mg', 'Tablet', 'Incepta Pharmaceuticals Ltd.', 1.7, 10],
  ['Azithrocin', 'Azithromycin', '500 mg', 'Tablet', 'Beximco Pharmaceuticals Ltd.', 35.0, 6],
  ['Benalgin', 'Paracetamol', '500 mg', 'Tablet', 'Benham Pharmaceuticals Ltd.', 1.2, 10],
];

const EXTRA_STRENGTHS = ['10 mg', '20 mg', '40 mg', '50 mg', '100 mg', '250 mg', '500 mg', '120 mg/5 ml', '100 ml', '200 mg'];
const EXTRA_FORMS = ['Tablet', 'Capsule', 'Syrup', 'Suspension', 'Drop'];
const EXTRA_COMPANIES = [
  'Square Pharmaceuticals PLC',
  'Beximco Pharmaceuticals Ltd.',
  'Incepta Pharmaceuticals Ltd.',
  'Renata PLC',
  'Opsonin Pharma Ltd.',
  'Eskayef Pharmaceuticals Ltd.',
  'ACME Laboratories Ltd.',
  'Healthcare Pharmaceuticals Ltd.',
  'Aristopharma Ltd.',
  'Benham Pharmaceuticals Ltd.',
];

function isoOffsetDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function isoHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

export async function seedDemoDatabase(forceReset = false, targetDb: PharmaDeskDB = db): Promise<void> {
  if (forceReset) {
    await Promise.all([
      targetDb.medicines.clear(),
      targetDb.batches.clear(),
      targetDb.sales.clear(),
      targetDb.sale_items.clear(),
      targetDb.customers.clear(),
      targetDb.suppliers.clear(),
      targetDb.ledger_transactions.clear(),
      targetDb.expenses.clear(),
      targetDb.staff.clear(),
      targetDb.settings.clear(),
      targetDb.op_log.clear(),
      targetDb.dead_letters.clear(),
      targetDb.sync_queue.clear(),
      targetDb.held_bills.clear(),
    ]);
  } else {
    const existingCount = await targetDb.medicines.count();
    const existingStaff = await targetDb.staff.count();
    if (existingCount >= 300 && existingStaff >= 3) return;
  }

  const now = new Date().toISOString();

  // 1. Generate 300 common Bangladeshi medicines deterministically
  const medicines: Medicine[] = [];
  for (let i = 0; i < 300; i++) {
    const base = DEMO_BASE_CATALOG[i % DEMO_BASE_CATALOG.length];
    const variantRound = Math.floor(i / DEMO_BASE_CATALOG.length);
    const brandName = variantRound === 0 ? base[0] : `${base[0]} ${variantRound + 1}X`;
    const genericName = base[1];
    const strength = variantRound === 0 ? base[2] : EXTRA_STRENGTHS[i % EXTRA_STRENGTHS.length];
    const dosageForm = variantRound === 0 ? base[3] : EXTRA_FORMS[i % EXTRA_FORMS.length];
    const manufacturerName = variantRound === 0 ? base[4] : EXTRA_COMPANIES[i % EXTRA_COMPANIES.length];
    const mrpPerPiece = Number((base[5] + variantRound * 0.5).toFixed(2));
    const piecesPerStrip = base[6];
    const mrpPerStrip = Number((mrpPerPiece * piecesPerStrip).toFixed(2));
    const tpPerStrip = Number((mrpPerStrip * 0.85).toFixed(2));

    medicines.push({
      id: `demo-med-${String(i + 1).padStart(3, '0')}`,
      compositeKey: makeCompositeKey(brandName, strength, dosageForm, manufacturerName),
      brandName,
      genericName,
      strength,
      dosageForm,
      manufacturerName,
      packSize: `10x${piecesPerStrip}`,
      piecesPerStrip,
      stripsPerBox: 10,
      mrpPerStrip,
      mrpPerPiece,
      tpPerStrip,
      barcode: `8801000${String(i + 1).padStart(5, '0')}`,
      rackLocation: `R${(i % 6) + 1}-S${(i % 4) + 1}`,
      reorderLevelStrips: 5,
      updatedAt: now,
    });
  }

  // 2. Batches with expired, 30, 60, 90 day expiries + low stock + healthy stock
  const batches: Batch[] = [];
  for (let i = 0; i < 60; i++) {
    const m = medicines[i];
    const expiryDate =
      i < 4
        ? isoOffsetDays(-12 - i) // expired
        : i < 10
          ? isoOffsetDays(15 + i) // <= 30 days
          : i < 18
            ? isoOffsetDays(42 + i) // <= 60 days
            : i < 26
              ? isoOffsetDays(72 + i) // <= 90 days
              : isoOffsetDays(240 + i * 3);
    const qtyStrips = i % 7 === 0 ? 2 : 14 + (i % 25); // some low stock (<= reorderLevelStrips)
    batches.push({
      id: `demo-batch-${String(i + 1).padStart(3, '0')}`,
      medicineId: m.id,
      batchNo: `DM-${2600 + i}`,
      expiryDate,
      qtyStrips,
      tpPerStrip: m.tpPerStrip,
      mrpPerStrip: m.mrpPerStrip,
      isWrittenOff: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 3. 3 Demo Staff (Owner, Manager, Salesperson) with fake credentials
  const staff: StaffMember[] = [
    {
      id: 'demo-owner',
      name: 'Demo Owner',
      role: 'owner',
      jobTitle: 'Owner',
      phone: '01700-000001',
      pin: '1234',
      shift: 'Full Day',
      canEditMrp: true,
      canGiveDiscount: true,
      canViewProfit: true,
      canDeleteInvoice: true,
      canApproveCancel: true,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'demo-manager',
      name: 'Demo Manager',
      role: 'salesperson',
      jobTitle: 'Manager',
      phone: '01700-000002',
      pin: '1111',
      shift: 'Morning',
      canEditMrp: true,
      canGiveDiscount: true,
      canViewProfit: true,
      canDeleteInvoice: false,
      canApproveCancel: true,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'demo-sales',
      name: 'Demo Salesperson',
      role: 'salesperson',
      jobTitle: 'Salesman',
      phone: '01700-000003',
      pin: '2222',
      shift: 'Evening',
      canEditMrp: false,
      canGiveDiscount: true,
      canViewProfit: false,
      canDeleteInvoice: false,
      canApproveCancel: false,
      isActive: true,
      updatedAt: now,
    },
  ];

  // 4. 5 Baki Customers & 2 Suppliers with dues (fake names & fake 01700 numbers)
  const customers: Customer[] = [
    { id: 'demo-cust-1', name: 'Sample Customer A', phone: '01700-000101', address: 'Block A, Demo Road', totalCredit: 1450, totalRepaid: 500, currentDue: 950, updatedAt: now },
    { id: 'demo-cust-2', name: 'Sample Customer B', phone: '01700-000102', address: 'Block B, Demo Road', totalCredit: 820, totalRepaid: 220, currentDue: 600, updatedAt: now },
    { id: 'demo-cust-3', name: 'Sample Customer C', phone: '01700-000103', address: 'Block C, Demo Road', totalCredit: 1200, totalRepaid: 0, currentDue: 1200, updatedAt: now },
    { id: 'demo-cust-4', name: 'Sample Customer D', phone: '01700-000104', address: 'Block D, Demo Road', totalCredit: 500, totalRepaid: 150, currentDue: 350, updatedAt: now },
    { id: 'demo-cust-5', name: 'Sample Customer E', phone: '01700-000105', address: 'Block E, Demo Road', totalCredit: 640, totalRepaid: 240, currentDue: 400, updatedAt: now },
  ];

  const suppliers: Supplier[] = [
    { id: 'demo-sup-1', name: 'Demo SR One', company: 'Square Pharmaceuticals PLC', phone: '01700-000201', totalBilled: 45000, totalPaid: 32000, currentDue: 13000, updatedAt: now },
    { id: 'demo-sup-2', name: 'Demo SR Two', company: 'Beximco Pharmaceuticals Ltd.', phone: '01700-000202', totalBilled: 28000, totalPaid: 20000, currentDue: 8000, updatedAt: now },
  ];

  // 5. 40 Sample Sales across the 3 demo staff + 1 pending cancel request
  const sales: Sale[] = [];
  const saleItems: SaleItem[] = [];
  const modes: Sale['paymentMode'][] = ['Cash', 'Cash', 'bKash', 'Nagad', 'Baki'];
  for (let i = 0; i < 40; i++) {
    const st = staff[i % staff.length];
    const med = medicines[i % 20];
    const batch = batches[i % 20];
    const qtyStrips = (i % 3) + 1;
    const subtotal = Number((med.mrpPerStrip * qtyStrips).toFixed(2));
    const totalCost = Number((med.tpPerStrip * qtyStrips).toFixed(2));
    const profit = Number((subtotal - totalCost).toFixed(2));
    const paymentMode = i === 0 ? 'Cash' : modes[i % modes.length];
    const isBaki = paymentMode === 'Baki';
    const cust = isBaki ? customers[i % customers.length] : undefined;
    const saleId = `demo-sale-${String(i + 1).padStart(3, '0')}`;
    const createdAt = isoHoursAgo(i < 18 ? i * 0.4 : 24 + (i - 18) * 3);

    const isPendingCancel = i === 1; // 1 pending cancel request from Demo Manager/Salesperson
    sales.push({
      id: saleId,
      invoiceNo: `DM-261213-${String(40 - i).padStart(4, '0')}`,
      customerId: cust?.id,
      customerName: cust?.name || 'Walk-in Customer',
      customerPhone: cust?.phone || '',
      staffId: i === 1 ? 'demo-sales' : st.id,
      staffName: i === 1 ? 'Demo Salesperson' : st.name,
      paymentMode,
      subtotal,
      discount: 0,
      grandTotal: subtotal,
      paidAmount: isBaki ? 0 : subtotal,
      dueAmount: isBaki ? subtotal : 0,
      totalCost,
      profit,
      status: isPendingCancel ? 'cancel_pending' : 'completed',
      cancelReason: isPendingCancel ? 'Wrong strength selected' : undefined,
      cancelRequestedBy: isPendingCancel ? 'demo-sales' : undefined,
      cancelRequestedAt: isPendingCancel ? createdAt : undefined,
      createdAt,
    });

    saleItems.push({
      id: `demo-si-${String(i + 1).padStart(3, '0')}`,
      saleId,
      medicineId: med.id,
      medicineName: `${med.brandName} ${med.strength}`,
      batchId: batch.id,
      unitType: 'Strip',
      qty: qtyStrips,
      stripsDeducted: qtyStrips,
      unitPrice: med.mrpPerStrip,
      subtotal,
      costTotal: totalCost,
    });
  }

  // 6. Cash drawer expenses & ledger transactions
  const expenses: Expense[] = [
    { id: 'demo-exp-1', category: 'Tea / Snacks', note: 'Counter tea & snacks', amount: 180, staffName: 'Demo Owner', createdAt: now },
    { id: 'demo-exp-2', category: 'Packaging / Bags', note: 'Medicine poly bags', amount: 350, staffName: 'Demo Manager', createdAt: now },
  ];

  const ledgerTx: LedgerTransaction[] = [
    { id: 'demo-ltx-1', partyType: 'customer', partyId: 'demo-cust-1', partyName: 'Sample Customer A', txType: 'payment', amount: 500, paymentMode: 'Cash', note: 'Demo partial baki collection', staffName: 'Demo Owner', createdAt: now },
  ];

  const settings = [
    { key: 'pharmacyName', value: 'Demo Pharmacy Dhaka', updatedAt: now },
    { key: 'pharmacyNameBn', value: 'ডেমো ফার্মেসি ঢাকা', updatedAt: now },
    { key: 'address', value: 'Road 10, Sample Block, Dhaka', updatedAt: now },
    { key: 'phone', value: '01700-000000', updatedAt: now },
    { key: 'dgdaLicense', value: 'DGDA-DEMO-0000', updatedAt: now },
    { key: 'openingCash', value: '5000', updatedAt: now },
    { key: 'receiptWidth', value: '80mm', updatedAt: now },
    { key: 'shopPlan', value: 'standard', updatedAt: now },
  ];

  await targetDb.transaction(
    'rw',
    [
      targetDb.medicines,
      targetDb.batches,
      targetDb.staff,
      targetDb.customers,
      targetDb.suppliers,
      targetDb.sales,
      targetDb.sale_items,
      targetDb.expenses,
      targetDb.ledger_transactions,
      targetDb.settings,
    ],
    async () => {
      await targetDb.medicines.bulkPut(medicines);
      await targetDb.batches.bulkPut(batches);
      await targetDb.staff.bulkPut(staff);
      await targetDb.customers.bulkPut(customers);
      await targetDb.suppliers.bulkPut(suppliers);
      await targetDb.sales.bulkPut(sales);
      await targetDb.sale_items.bulkPut(saleItems);
      await targetDb.expenses.bulkPut(expenses);
      await targetDb.ledger_transactions.bulkPut(ledgerTx);
      await targetDb.settings.bulkPut(settings);
    }
  );
}
