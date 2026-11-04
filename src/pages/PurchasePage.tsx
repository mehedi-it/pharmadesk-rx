import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  QrCode,
  CheckCircle2,
  Trash2,
  PackagePlus,
  SlidersHorizontal,
  Plus,
  X,
  Search,
  Edit3,
  Layers,
} from 'lucide-react';
import { db } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { enqueueSync } from '../lib/syncEngine';
import { AppShell } from '../components/AppShell';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import type { Batch, Medicine, PurchaseItem, Supplier } from '../types/models';

type PurchaseMode = 'purchase' | 'edit';
type AdjustAction = 'set' | 'add' | 'deduct';

function formatExpiryInput(isoDate: string): string {
  if (!isoDate || !isoDate.includes('-')) return '08/28';
  const [y, m] = isoDate.split('-');
  return `${m}/${y.slice(-2)}`;
}

function parseExpiryToIso(mmYy: string): string {
  const parts = mmYy.split('/');
  const month = (parts[0] || '12').replace(/\D/g, '').padStart(2, '0').slice(0, 2);
  const yr = (parts[1] || '28').replace(/\D/g, '');
  const fullYear = yr.length === 2 ? `20${yr}` : yr.length === 4 ? yr : '2028';
  const safeMonth = Math.min(12, Math.max(1, Number(month) || 12));
  return `${fullYear}-${String(safeMonth).padStart(2, '0')}-28`;
}

export function PurchasePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { currentStaff } = useApp();
  const canViewProfit = currentStaff?.role === 'owner' || currentStaff?.canViewProfit;

  const localMedicines = useLiveQuery(() => db.medicines.toArray(), [], []);
  const allBatches = useLiveQuery(() => db.batches.filter((b) => !b.isWrittenOff).toArray(), [], []);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], []);

  const [mode, setMode] = useState<PurchaseMode>(
    searchParams.get('mode') === 'edit' ? 'edit' : 'purchase'
  );

  // Medicine selector + API fallback when local DB < 100
  const [medSearch, setMedSearch] = useState('');
  const [apiResults, setApiResults] = useState<Medicine[]>([]);
  const [selectedMed, setSelectedMed] = useState<Medicine | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  // Inline Rack edit
  const [rackDraft, setRackDraft] = useState('');
  const [rackSaved, setRackSaved] = useState(false);

  // Quick Add Supplier Modal
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [newSupCompany, setNewSupCompany] = useState('');
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');

  // Tab 1: Purchase Invoice Header
  const [supplierName, setSupplierName] = useState('Square Pharmaceuticals');
  const [invoiceNo, setInvoiceNo] = useState(`INV-${Date.now().toString().slice(-5)}`);
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentStatus, setPaymentStatus] = useState<'Paid (Cash)' | 'Paid (bKash/Bank)' | 'Supplier Due'>(
    'Paid (Cash)'
  );
  const [paidAmountInput, setPaidAmountInput] = useState<number>(0);

  // Tab 1: Line Entry Fields
  const [stripsPerBox, setStripsPerBox] = useState(10);
  const [piecesPerStrip, setPiecesPerStrip] = useState(10);
  const [boxQty, setBoxQty] = useState(5);
  const [looseStrips, setLooseStrips] = useState(0);
  const [freeStrips, setFreeStrips] = useState(0);
  const [batchNo, setBatchNo] = useState('');
  const [expiryMmYy, setExpiryMmYy] = useState('08/28');
  const [tpPerBox, setTpPerBox] = useState(0);
  const [unitTp, setUnitTp] = useState(0);
  const [discountPct, setDiscountPct] = useState(0);
  const [vatPct, setVatPct] = useState(0);
  const [mrpUnit, setMrpUnit] = useState(0);
  const [mrpStrip, setMrpStrip] = useState(0);
  const [mrpBox, setMrpBox] = useState(0);
  const [items, setItems] = useState<PurchaseItem[]>([]);

  // Tab 2: Direct Stock Edit / Opening Stock
  const [adjustAction, setAdjustAction] = useState<AdjustAction>('set');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('new');
  const [adjBoxes, setAdjBoxes] = useState(0);
  const [adjStrips, setAdjStrips] = useState(0);
  const [adjPieces, setAdjPieces] = useState(0);
  const [adjBatchNo, setAdjBatchNo] = useState('');
  const [adjExpiryMmYy, setAdjExpiryMmYy] = useState('12/28');
  const [adjUnitTp, setAdjUnitTp] = useState(0);
  const [adjUnitMrp, setAdjUnitMrp] = useState(0);
  const [adjReason, setAdjReason] = useState('Physical Count Correction');
  const [adjCustomNote, setAdjCustomNote] = useState('');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');

  const medSearchRef = useRef<HTMLInputElement>(null);
  const boxQtyRef = useRef<HTMLInputElement>(null);
  const freeStripsRef = useRef<HTMLInputElement>(null);
  const batchNoRef = useRef<HTMLInputElement>(null);
  const expiryRef = useRef<HTMLInputElement>(null);
  const tpBoxRef = useRef<HTMLInputElement>(null);
  const mrpBoxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    medSearchRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'F2' || (e.ctrlKey && e.key.toLowerCase() === 's')) && mode === 'purchase' && items.length > 0) {
        e.preventDefault();
        void handleSavePurchase();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const selectMedicine = (m: Medicine) => {
    setSelectedMed(m);
    setMedSearch(`${m.brandName} ${m.strength}`);
    setDropdownOpen(false);
    setRackDraft(m.rackLocation || '');

    const spb = m.stripsPerBox || 10;
    const pps = m.piecesPerStrip || 10;
    const uMrp = m.mrpPerPiece > 0 ? m.mrpPerPiece : Number((m.mrpPerStrip / pps).toFixed(2));
    const sMrp = m.mrpPerStrip > 0 ? m.mrpPerStrip : Number((uMrp * pps).toFixed(2));
    const bMrp = Number((sMrp * spb).toFixed(2));
    const sTp = m.tpPerStrip > 0 ? m.tpPerStrip : Number((sMrp * 0.85).toFixed(2));
    const bTp = Number((sTp * spb).toFixed(2));
    const uTp = Number((sTp / pps).toFixed(2));

    setStripsPerBox(spb);
    setPiecesPerStrip(pps);
    setTpPerBox(bTp);
    setUnitTp(uTp);
    setMrpUnit(uMrp);
    setMrpStrip(sMrp);
    setMrpBox(bMrp);
    setBatchNo(`B-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(100 + Math.random() * 900)}`);

    // Pre-fill Tab 2
    setSelectedBatchId('new');
    setAdjBatchNo(`OPN-${Math.floor(1000 + Math.random() * 9000)}`);
    setAdjUnitTp(uTp);
    setAdjUnitMrp(uMrp);
    setAdjBoxes(0);
    setAdjStrips(0);
    setAdjPieces(0);
  };

  // Pre-select medicine from URL query (?medicineId=...&mode=edit)
  useEffect(() => {
    const qMedId = searchParams.get('medicineId');
    const qMode = searchParams.get('mode');
    if (qMode === 'edit') setMode('edit');
    if (!qMedId) return;

    const foundLocal = localMedicines.find((m) => m.id === qMedId);
    if (foundLocal) {
      selectMedicine(foundLocal);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, localMedicines, setSearchParams]);

  // Fast search (IndexedDB + API fallback if < 100 local)
  useEffect(() => {
    if (localMedicines.length >= 100 || !medSearch.trim()) return;
    let active = true;
    const timer = setTimeout(() => {
      fetch(`/api/medicines?q=${encodeURIComponent(medSearch.trim())}&limit=15`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { items?: Record<string, unknown>[] } | null) => {
          if (!active || !data?.items) return;
          setApiResults(
            data.items.map((r) => ({
              id: String(r.id ?? ''),
              compositeKey: String(r.composite_key ?? r.id ?? ''),
              brandName: String(r.brand_name ?? ''),
              genericName: String(r.generic_name ?? ''),
              strength: String(r.strength ?? ''),
              dosageForm: String(r.dosage_form ?? 'Tablet'),
              manufacturerName: String(r.manufacturer_name ?? ''),
              packSize: String(r.pack_size ?? '10x10'),
              piecesPerStrip: Number(r.pieces_per_strip ?? 10) || 10,
              stripsPerBox: Number(r.strips_per_box ?? 10) || 10,
              mrpPerStrip: Number(r.mrp_per_strip ?? 0) || 0,
              mrpPerPiece: Number(r.mrp_per_piece ?? 0) || 0,
              tpPerStrip: Number(r.tp_per_strip ?? 0) || 0,
              barcode: String(r.barcode ?? ''),
              rackLocation: String(r.rack_location ?? ''),
              reorderLevelStrips: Number(r.reorder_level_strips ?? 5),
              updatedAt: String(r.updated_at ?? ''),
            }))
          );
        })
        .catch(() => undefined);
    }, 100);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [localMedicines.length, medSearch]);

  const searchSuggestions = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    const pool = localMedicines.length >= 100 ? localMedicines : apiResults.length > 0 ? apiResults : localMedicines;
    if (!q) return pool.slice(0, 8);
    return pool
      .filter(
        (m) =>
          m.brandName.toLowerCase().includes(q) ||
          m.genericName.toLowerCase().includes(q) ||
          m.barcode === q
      )
      .slice(0, 10);
  }, [localMedicines, apiResults, medSearch]);

  // Active batches & current stock for selectedMed
  const medBatches = useMemo(() => {
    if (!selectedMed) return [];
    return allBatches
      .filter((b) => b.medicineId === selectedMed.id && b.qtyStrips > 0)
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  }, [allBatches, selectedMed]);

  const currentTotalStrips = useMemo(
    () => medBatches.reduce((sum, b) => sum + b.qtyStrips, 0),
    [medBatches]
  );

  const activeSpb = Math.max(1, selectedMed ? stripsPerBox : 10);
  const activePps = Math.max(1, selectedMed ? piecesPerStrip : 10);
  const currentBoxes = Math.floor(currentTotalStrips / activeSpb);
  const currentRemStrips = Number((currentTotalStrips % activeSpb).toFixed(2));
  const currentTotalPieces = Math.round(currentTotalStrips * activePps);

  // Tab 1 live calculations
  const addingStrips = boxQty * activeSpb + looseStrips + freeStrips;
  const addingPieces = Math.round(addingStrips * activePps);
  const newTotalStrips = currentTotalStrips + addingStrips;
  const newTotalBoxes = Math.floor(newTotalStrips / activeSpb);
  const newRemStrips = Number((newTotalStrips % activeSpb).toFixed(2));

  const paidStrips = boxQty * activeSpb + looseStrips;
  const grossLineTp = Number(((paidStrips / activeSpb) * tpPerBox).toFixed(2));
  const netLineCost = Number((grossLineTp * (1 - discountPct / 100) * (1 + vatPct / 100)).toFixed(2));
  const totalSellingVal = Number(((addingStrips / activeSpb) * mrpBox).toFixed(2));
  const profitMarginPct = netLineCost > 0 ? ((totalSellingVal - netLineCost) / netLineCost) * 100 : 0;

  // Tab 2 live stock preview
  const inputDeltaStrips = Number((adjBoxes * activeSpb + adjStrips + adjPieces / activePps).toFixed(2));
  const previewTotalStrips =
    adjustAction === 'set'
      ? inputDeltaStrips
      : adjustAction === 'add'
      ? Number((currentTotalStrips + inputDeltaStrips).toFixed(2))
      : Math.max(0, Number((currentTotalStrips - inputDeltaStrips).toFixed(2)));

  const saveRackLocation = async () => {
    if (!selectedMed) return;
    const updated: Medicine = {
      ...selectedMed,
      rackLocation: rackDraft.trim(),
      updatedAt: new Date().toISOString(),
    };
    await db.medicines.put(updated);
    await enqueueSync('medicine', updated.id, 'upsert', updated);
    setSelectedMed(updated);
    setRackSaved(true);
    setTimeout(() => setRackSaved(false), 1800);
  };

  const handleQuickAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupCompany.trim()) return;
    const sup: Supplier = {
      id: `sup-${Date.now()}`,
      company: newSupCompany.trim(),
      name: newSupName.trim() || 'SR / Representative',
      phone: newSupPhone.trim() || '01700-000000',
      totalBilled: 0,
      totalPaid: 0,
      currentDue: 0,
      updatedAt: new Date().toISOString(),
    };
    await db.suppliers.put(sup);
    await enqueueSync('supplier', sup.id, 'upsert', sup);
    setSupplierName(sup.company);
    setNewSupCompany('');
    setNewSupName('');
    setNewSupPhone('');
    setSupModalOpen(false);
  };

  const handleAddPurchaseLine = () => {
    if (!selectedMed) return;
    const expiryDate = parseExpiryToIso(expiryMmYy);
    const totalStripsInLine = boxQty * activeSpb + looseStrips + freeStrips;
    if (totalStripsInLine <= 0) return;

    setItems((prev) => [
      ...prev,
      {
        id: `pi-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        purchaseId: '',
        medicineId: selectedMed.id,
        medicineName: `${selectedMed.brandName} ${selectedMed.strength} ${selectedMed.dosageForm}`,
        batchNo: batchNo.trim() || `B-${Date.now().toString().slice(-4)}`,
        expiryDate,
        boxQty,
        looseStrips,
        freeStrips,
        stripsPerBox: activeSpb,
        piecesPerStrip: activePps,
        tpPerBox,
        mrpPerBox: mrpBox,
        discountPct,
        vatPct,
        totalTp: netLineCost,
      },
    ]);

    // Save updated pack/rack/MRP on medicine immediately
    const updatedMed: Medicine = {
      ...selectedMed,
      stripsPerBox: activeSpb,
      piecesPerStrip: activePps,
      mrpPerPiece: mrpUnit,
      mrpPerStrip: mrpStrip,
      tpPerStrip: Number((tpPerBox / activeSpb).toFixed(2)),
      rackLocation: rackDraft.trim(),
      updatedAt: new Date().toISOString(),
    };
    void db.medicines.put(updatedMed).then(() => enqueueSync('medicine', updatedMed.id, 'upsert', updatedMed));

    setSelectedMed(null);
    setMedSearch('');
    setTimeout(() => medSearchRef.current?.focus(), 20);
  };

  const totalPayable = Number(items.reduce((s, i) => s + i.totalTp, 0).toFixed(2));

  useEffect(() => {
    if (paymentStatus !== 'Supplier Due') {
      setPaidAmountInput(totalPayable);
    }
  }, [totalPayable, paymentStatus]);

  const handleSavePurchase = async () => {
    if (items.length === 0 || !currentStaff) return;
    const now = new Date().toISOString();
    const purchaseId = `pur-${Date.now()}`;
    const paid = paymentStatus === 'Supplier Due' ? Math.min(totalPayable, Math.max(0, paidAmountInput)) : totalPayable;
    const due = Math.max(0, Number((totalPayable - paid).toFixed(2)));
    const sup = suppliers.find((s) => s.company === supplierName);

    await db.transaction(
      'rw',
      [db.purchases, db.purchase_items, db.batches, db.suppliers, db.ledger_transactions, db.sync_queue],
      async () => {
        const purchase = {
          id: purchaseId,
          invoiceNo,
          supplierId: sup?.id,
          supplierName,
          purchaseDate,
          paymentStatus,
          totalPayable,
          paidAmount: paid,
          dueAmount: due,
          staffId: currentStaff.id,
          createdAt: now,
        };
        await db.purchases.put(purchase);
        await enqueueSync('purchase', purchase.id, 'upsert', purchase);

        for (const item of items) {
          const spb = item.stripsPerBox || 10;
          const totalStrips = item.boxQty * spb + (item.looseStrips || 0) + item.freeStrips;
          const tpPerStrip = Number((item.tpPerBox / spb).toFixed(2));
          const mrpPerStrip = Number((item.mrpPerBox / spb).toFixed(2));

          const pi = { ...item, purchaseId };
          await db.purchase_items.put(pi);
          await enqueueSync('purchase_item', pi.id, 'upsert', pi);

          const batch: Batch = {
            id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            medicineId: item.medicineId,
            batchNo: item.batchNo,
            expiryDate: item.expiryDate,
            qtyStrips: totalStrips,
            tpPerStrip,
            mrpPerStrip,
            isWrittenOff: false,
            createdAt: now,
            updatedAt: now,
          };
          await db.batches.put(batch);
          await enqueueSync('batch', batch.id, 'upsert', batch);
        }

        if (due > 0 && sup) {
          const updatedSup = {
            ...sup,
            totalBilled: sup.totalBilled + totalPayable,
            totalPaid: sup.totalPaid + paid,
            currentDue: sup.currentDue + due,
            updatedAt: now,
          };
          await db.suppliers.put(updatedSup);
          await enqueueSync('supplier', updatedSup.id, 'upsert', updatedSup);

          const ltx = {
            id: `ltx-${Date.now()}`,
            partyType: 'supplier' as const,
            partyId: sup.id,
            partyName: sup.company,
            txType: 'credit' as const,
            amount: due,
            paymentMode: 'Supplier Due',
            referenceNo: invoiceNo,
            note: `${items.length} items purchased (Paid ৳${paid})`,
            staffName: currentStaff.name,
            createdAt: now,
          };
          await db.ledger_transactions.put(ltx);
          await enqueueSync('ledger_tx', ltx.id, 'upsert', ltx);
        }
      }
    );

    setItems([]);
    setBannerMsg(`Purchase #${invoiceNo} saved! Stock batches & D1 sync queue updated.`);
    setTimeout(() => setBannerMsg(''), 4000);
  };

  const handleSaveDirectEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMed) return;
    const now = new Date().toISOString();
    const expiryIso = parseExpiryToIso(adjExpiryMmYy);
    const tpPerStrip = Number((adjUnitTp * activePps).toFixed(2));
    const mrpPerStrip = Number((adjUnitMrp * activePps).toFixed(2));

    await db.transaction('rw', [db.batches, db.medicines, db.sync_queue], async () => {
      if (selectedBatchId !== 'new') {
        const existing = await db.batches.get(selectedBatchId);
        if (existing) {
          const nextQty =
            adjustAction === 'set'
              ? inputDeltaStrips
              : adjustAction === 'add'
              ? existing.qtyStrips + inputDeltaStrips
              : Math.max(0, existing.qtyStrips - inputDeltaStrips);
          const updatedBatch: Batch = {
            ...existing,
            qtyStrips: Number(nextQty.toFixed(2)),
            expiryDate: expiryIso,
            tpPerStrip,
            mrpPerStrip,
            writeOffReason: adjReason === 'Expired Write-Off' || adjReason === 'Damaged / Broken' ? `${adjReason} ${adjCustomNote}`.trim() : existing.writeOffReason,
            updatedAt: now,
          };
          await db.batches.put(updatedBatch);
          await enqueueSync('batch', updatedBatch.id, 'upsert', updatedBatch);
        }
      } else {
        // If "Set Exact Physical Stock" on whole medicine with no specific batch, zero old batches and create clean count batch
        if (adjustAction === 'set') {
          for (const b of medBatches) {
            const zeroed = { ...b, qtyStrips: 0, writeOffReason: `Replaced by physical count (${adjReason})`, updatedAt: now };
            await db.batches.put(zeroed);
            await enqueueSync('batch', zeroed.id, 'upsert', zeroed);
          }
        }
        const batch: Batch = {
          id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          medicineId: selectedMed.id,
          batchNo: adjBatchNo.trim() || `OPN-${Date.now().toString().slice(-4)}`,
          expiryDate: expiryIso,
          qtyStrips: adjustAction === 'deduct' ? 0 : inputDeltaStrips,
          tpPerStrip,
          mrpPerStrip,
          isWrittenOff: false,
          writeOffReason: adjCustomNote || adjReason,
          createdAt: now,
          updatedAt: now,
        };
        await db.batches.put(batch);
        await enqueueSync('batch', batch.id, 'upsert', batch);
      }

      const updatedMed: Medicine = {
        ...selectedMed,
        mrpPerPiece: adjUnitMrp,
        mrpPerStrip,
        tpPerStrip,
        rackLocation: rackDraft.trim(),
        updatedAt: now,
      };
      await db.medicines.put(updatedMed);
      await enqueueSync('medicine', updatedMed.id, 'upsert', updatedMed);
      setSelectedMed(updatedMed);
    });

    setBannerMsg(`Stock updated for ${selectedMed.brandName} (${adjReason})!`);
    setTimeout(() => setBannerMsg(''), 4000);
  };

  return (
    <AppShell title="Stock-In Purchase & Stock Editor" titleBn="পার্চেজ ও স্টক এডিট">
      {bannerMsg && (
        <div className="p-4 rounded-lg bg-success-container text-on-success-container font-label text-label-lg flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{bannerMsg}</span>
        </div>
      )}

      {/* Top Mode Switcher */}
      <div
        role="tablist"
        aria-label="Stock entry mode"
        className="grid grid-cols-1 sm:grid-cols-2 p-1.5 rounded-xl bg-pale-lavender border border-soft-border-purple gap-1.5 max-w-2xl"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'purchase'}
          onClick={() => setMode('purchase')}
          className={`min-h-[48px] px-4 rounded-lg font-label text-label-lg inline-flex items-center justify-center gap-2 transition-colors ${
            mode === 'purchase' ? 'bg-primary text-on-primary shadow-sm' : 'text-muted-slate hover:text-primary'
          }`}
        >
          <PackagePlus className="w-5 h-5" />
          <span>New Purchase Entry (Stock-In)</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'edit'}
          onClick={() => setMode('edit')}
          className={`min-h-[48px] px-4 rounded-lg font-label text-label-lg inline-flex items-center justify-center gap-2 transition-colors ${
            mode === 'edit' ? 'bg-primary text-on-primary shadow-sm' : 'text-muted-slate hover:text-primary'
          }`}
        >
          <SlidersHorizontal className="w-5 h-5" />
          <span>Quick Stock Edit / Opening Stock</span>
        </button>
      </div>

      {/* Medicine Search Selector (Shared across both modes) */}
      <section className="bg-surface-card border border-soft-border-purple rounded-xl p-4 shadow-sm flex flex-col gap-3 relative">
        <label className="font-label text-label-md text-on-surface">
          Select Medicine (Brand, Generic, or Barcode)
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1 flex items-center">
            <Search className="w-5 h-5 text-muted-slate absolute left-3" />
            <input
              ref={medSearchRef}
              data-search-input="true"
              type="search"
              value={medSearch}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setMedSearch(e.target.value);
                setDropdownOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchSuggestions[0]) {
                  e.preventDefault();
                  selectMedicine(searchSuggestions[0]);
                  setTimeout(() => {
                    boxQtyRef.current?.focus();
                    boxQtyRef.current?.select();
                  }, 30);
                } else if (e.key === 'Escape') {
                  setDropdownOpen(false);
                }
              }}
              placeholder="Type medicine name (e.g. Napa, Seclo, Maxpro)... [Enter]"
              className="w-full min-h-[48px] pl-10 pr-4 rounded-md bg-surface border border-soft-border-purple text-body-md focus:outline-none focus:border-primary"
            />
          </div>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="min-h-[48px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1.5 hover:bg-vibrant-violet shrink-0"
          >
            <QrCode className="w-5 h-5" />
            <span className="hidden sm:inline">Scan</span>
          </button>
        </div>

        {dropdownOpen && searchSuggestions.length > 0 && (
          <div className="border border-soft-border-purple rounded-lg bg-surface-card shadow-lg divide-y divide-soft-border-purple max-h-64 overflow-y-auto">
            {searchSuggestions.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => selectMedicine(m)}
                className="w-full px-4 py-2.5 text-left hover:bg-pale-lavender flex items-center justify-between gap-2"
              >
                <div>
                  <p className="font-title text-title-md text-on-surface">
                    {m.brandName} {m.strength} ({m.dosageForm})
                  </p>
                  <p className="text-body-md text-muted-slate">
                    {m.genericName} • {m.manufacturerName}
                  </p>
                </div>
                <span className="font-label text-label-md text-primary tabular-nums shrink-0">
                  ৳{m.mrpPerPiece.toFixed(2)}/pc
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Live Current Stock & Batch Summary Banner */}
      {selectedMed && (
        <section className="bg-pale-lavender border-2 border-soft-border-purple rounded-xl p-4 lg:p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="px-2.5 py-0.5 rounded-full bg-primary text-on-primary font-label text-label-md">
                {selectedMed.dosageForm} • {selectedMed.manufacturerName}
              </span>
              <h2 className="font-headline text-headline-md text-on-surface mt-1">
                {selectedMed.brandName} {selectedMed.strength}
              </h2>
              <p className="font-body text-body-md text-muted-slate">{selectedMed.genericName}</p>
            </div>

            <div className="flex flex-wrap gap-3 items-center">
              <div className="bg-surface-card border border-soft-border-purple rounded-lg px-4 py-2.5">
                <p className="font-label text-label-md text-muted-slate">Current Total Stock</p>
                <p className="font-title text-title-lg text-primary tabular-nums">
                  {currentBoxes} Box, {currentRemStrips} Strip ({currentTotalPieces.toLocaleString()} Pcs)
                </p>
              </div>
              {canViewProfit && (
                <div className="bg-surface-card border border-soft-border-purple rounded-lg px-4 py-2.5">
                  <p className="font-label text-label-md text-muted-slate">Last TP / Selling MRP</p>
                  <p className="font-title text-title-md text-on-surface tabular-nums">
                    TP ৳{selectedMed.tpPerStrip.toFixed(2)} • MRP ৳{selectedMed.mrpPerStrip.toFixed(2)}/strip
                  </p>
                </div>
              )}
              <div className="bg-surface-card border border-soft-border-purple rounded-lg px-3 py-2 flex items-center gap-2">
                <input
                  type="text"
                  value={rackDraft}
                  onChange={(e) => setRackDraft(e.target.value)}
                  placeholder="Rack (R1-S2)"
                  className="w-28 min-h-[36px] px-2 rounded-sm bg-surface border border-soft-border-purple font-label text-label-md"
                />
                <button
                  type="button"
                  onClick={() => void saveRackLocation()}
                  className="min-h-[36px] px-2.5 rounded-sm bg-primary text-on-primary font-label text-label-md"
                >
                  {rackSaved ? 'Saved' : 'Save Rack'}
                </button>
              </div>
            </div>
          </div>

          {/* Active Batches List */}
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-soft-border-purple">
            <span className="font-label text-label-md text-primary inline-flex items-center gap-1">
              <Layers className="w-4 h-4" />
              Active Batches:
            </span>
            {medBatches.length === 0 ? (
              <span className="text-body-md text-muted-slate">No active batches in stock yet.</span>
            ) : (
              medBatches.map((b) => (
                <span
                  key={b.id}
                  className="px-2.5 py-1 rounded-md bg-surface-card border border-soft-border-purple font-label text-label-md tabular-nums"
                >
                  {b.batchNo} • Exp {formatExpiryInput(b.expiryDate)} • {b.qtyStrips} Strip (
                  {Math.round(b.qtyStrips * activePps)} Pcs)
                </span>
              ))
            )}
          </div>
        </section>
      )}

      {/* TAB 1: NEW PURCHASE ENTRY (STOCK-IN) */}
      {mode === 'purchase' && (
        <>
          {/* Supplier & Invoice Header */}
          <section className="bg-surface-card border border-soft-border-purple rounded-xl p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md">Supplier / Company</span>
                <button
                  type="button"
                  onClick={() => setSupModalOpen(true)}
                  className="font-label text-label-md text-primary hover:underline inline-flex items-center gap-0.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Quick Add
                </button>
              </div>
              <select
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.company}>
                    {s.company} ({s.name})
                  </option>
                ))}
                <option value="Square Pharmaceuticals">Square Pharmaceuticals</option>
                <option value="Beximco Pharmaceuticals">Beximco Pharmaceuticals</option>
                <option value="Incepta Pharmaceuticals">Incepta Pharmaceuticals</option>
                <option value="Renata Limited">Renata Limited</option>
              </select>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Supplier Invoice No.</span>
              <input
                type="text"
                value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Purchase Date</span>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Payment Status</span>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as typeof paymentStatus)}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              >
                <option value="Paid (Cash)">Paid (Cash)</option>
                <option value="Paid (bKash/Bank)">Paid (bKash/Bank)</option>
                <option value="Supplier Due">Supplier Due / Partial</option>
              </select>
            </label>
          </section>

          {/* Complete Line Entry Form */}
          {selectedMed && (
            <section className="bg-surface-card border border-soft-border-purple rounded-xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-title text-title-lg text-on-surface">Add Purchase Line Item</h3>
                <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md tabular-nums">
                  + Adding {addingPieces.toLocaleString()} Pieces → New Total Stock: {newTotalBoxes} Boxes,{' '}
                  {newRemStrips} Strips
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Strips / Box</span>
                  <input
                    type="number"
                    min={1}
                    value={stripsPerBox}
                    onChange={(e) => setStripsPerBox(Math.max(1, Number(e.target.value)))}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Pieces / Strip</span>
                  <input
                    type="number"
                    min={1}
                    value={piecesPerStrip}
                    onChange={(e) => setPiecesPerStrip(Math.max(1, Number(e.target.value)))}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Purchase Boxes</span>
                  <input
                    ref={boxQtyRef}
                    type="number"
                    min={0}
                    value={boxQty}
                    onChange={(e) => setBoxQty(Math.max(0, Number(e.target.value)))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        freeStripsRef.current?.focus();
                        freeStripsRef.current?.select();
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Loose Strips + Bonus Free</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="number"
                      min={0}
                      value={looseStrips}
                      onChange={(e) => setLooseStrips(Math.max(0, Number(e.target.value)))}
                      placeholder="Loose"
                      className="min-h-[44px] px-2 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                    />
                    <input
                      ref={freeStripsRef}
                      type="number"
                      min={0}
                      value={freeStrips}
                      onChange={(e) => setFreeStrips(Math.max(0, Number(e.target.value)))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          batchNoRef.current?.focus();
                          batchNoRef.current?.select();
                        }
                      }}
                      placeholder="Free"
                      className="min-h-[44px] px-2 rounded-md bg-pale-lavender border border-soft-border-purple tabular-nums"
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Batch / Lot No.</span>
                  <input
                    ref={batchNoRef}
                    type="text"
                    value={batchNo}
                    onChange={(e) => setBatchNo(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        expiryRef.current?.focus();
                        expiryRef.current?.select();
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Expiry (MM/YY)</span>
                  <input
                    ref={expiryRef}
                    type="text"
                    value={expiryMmYy}
                    onChange={(e) => setExpiryMmYy(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        tpBoxRef.current?.focus();
                        tpBoxRef.current?.select();
                      }
                    }}
                    placeholder="08/28"
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">TP per Box (৳)</span>
                  <input
                    ref={tpBoxRef}
                    type="number"
                    step="0.01"
                    value={tpPerBox}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setTpPerBox(val);
                      setUnitTp(Number((val / (activeSpb * activePps)).toFixed(2)));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        mrpBoxRef.current?.focus();
                        mrpBoxRef.current?.select();
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Unit TP / Piece (৳)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={unitTp}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setUnitTp(val);
                      setTpPerBox(Number((val * activeSpb * activePps).toFixed(2)));
                    }}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Discount % / VAT %</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={discountPct}
                      onChange={(e) => setDiscountPct(Number(e.target.value))}
                      placeholder="Disc %"
                      className="min-h-[44px] px-2 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={vatPct}
                      onChange={(e) => setVatPct(Number(e.target.value))}
                      placeholder="VAT %"
                      className="min-h-[44px] px-2 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                    />
                  </div>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Selling MRP / Unit (৳)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={mrpUnit}
                    onChange={(e) => {
                      const u = Number(e.target.value);
                      setMrpUnit(u);
                      const s = Number((u * activePps).toFixed(2));
                      setMrpStrip(s);
                      setMrpBox(Number((s * activeSpb).toFixed(2)));
                    }}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Selling MRP / Strip (৳)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={mrpStrip}
                    onChange={(e) => {
                      const s = Number(e.target.value);
                      setMrpStrip(s);
                      setMrpUnit(Number((s / activePps).toFixed(2)));
                      setMrpBox(Number((s * activeSpb).toFixed(2)));
                    }}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Selling MRP / Box (৳)</span>
                  <input
                    ref={mrpBoxRef}
                    type="number"
                    step="1"
                    value={mrpBox}
                    onChange={(e) => {
                      const b = Number(e.target.value);
                      setMrpBox(b);
                      const s = Number((b / activeSpb).toFixed(2));
                      setMrpStrip(s);
                      setMrpUnit(Number((s / activePps).toFixed(2)));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddPurchaseLine();
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-soft-border-purple">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-title text-title-md tabular-nums">
                    Line Cost: <strong className="text-primary">৳ {netLineCost.toLocaleString('en-IN')}</strong>
                  </span>
                  {canViewProfit && (
                    <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md tabular-nums">
                      Net Margin: {profitMarginPct.toFixed(1)}%
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleAddPurchaseLine}
                  className="min-h-[46px] px-6 rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet inline-flex items-center gap-1.5"
                >
                  <Plus className="w-5 h-5" />
                  <span>Add to Purchase Bill</span>
                </button>
              </div>
            </section>
          )}

          {/* Purchase Bill Cart & Save */}
          <section className="bg-surface-card border border-soft-border-purple rounded-xl shadow-sm overflow-hidden flex flex-col">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-pale-lavender border-b border-soft-border-purple">
                  <tr>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary">Medicine</th>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary">Batch & Expiry</th>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary">Qty + Bonus</th>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary text-right">TP / Box</th>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary text-right">MRP / Box</th>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary text-right">Net Cost</th>
                    <th className="px-2 py-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-soft-border-purple">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-muted-slate">
                        Search and select a medicine above to add items to this purchase bill.
                      </td>
                    </tr>
                  ) : (
                    items.map((item, idx) => (
                      <tr key={item.id}>
                        <td className="px-4 py-3 font-title text-title-md">{item.medicineName}</td>
                        <td className="px-4 py-3 tabular-nums">
                          {item.batchNo} • {formatExpiryInput(item.expiryDate)}
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {item.boxQty} Box{item.looseStrips ? ` + ${item.looseStrips} Strip` : ''}
                          {item.freeStrips ? ` (+${item.freeStrips} Free)` : ''}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">৳ {item.tpPerBox.toFixed(2)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">৳ {item.mrpPerBox.toFixed(2)}</td>
                        <td className="px-4 py-3 text-right font-title tabular-nums">
                          ৳ {item.totalTp.toLocaleString('en-IN')}
                        </td>
                        <td className="px-2 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-muted-slate hover:text-error p-1"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-4 border-t border-soft-border-purple bg-surface flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <p className="font-title text-title-lg text-on-surface tabular-nums">
                  Total Payable: <span className="text-primary">৳ {totalPayable.toLocaleString('en-IN')}</span>
                </p>
                {paymentStatus === 'Supplier Due' && (
                  <label className="flex items-center gap-2">
                    <span className="font-label text-label-md text-muted-slate">Paid Now (৳):</span>
                    <input
                      type="number"
                      min={0}
                      max={totalPayable}
                      value={paidAmountInput}
                      onChange={(e) => setPaidAmountInput(Number(e.target.value))}
                      className="w-28 min-h-[38px] px-2 rounded-md bg-surface-card border border-soft-border-purple tabular-nums"
                    />
                  </label>
                )}
              </div>
              <button
                type="button"
                disabled={items.length === 0}
                onClick={() => void handleSavePurchase()}
                className="min-h-[48px] px-6 rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet disabled:opacity-50 inline-flex items-center gap-2"
              >
                <span>Save & Update Stock</span>
                <span className="hidden lg:inline font-mono text-[12px] bg-primary-30 px-2 py-0.5 rounded">[F2]</span>
              </button>
            </div>
          </section>
        </>
      )}

      {/* TAB 2: QUICK STOCK EDIT / OPENING STOCK */}
      {mode === 'edit' && (
        <section className="bg-surface-card border border-soft-border-purple rounded-xl p-5 shadow-sm">
          {!selectedMed ? (
            <p className="text-center text-muted-slate py-8">
              Search and select any medicine above to edit its stock, opening balance, or batches.
            </p>
          ) : (
            <form onSubmit={handleSaveDirectEdit} className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-primary" />
                  <h3 className="font-title text-title-lg">Direct Stock Adjustment / Opening Stock</h3>
                </div>
                <span className="px-3 py-1 rounded-full bg-pale-lavender text-primary font-label text-label-md tabular-nums">
                  Current: {currentTotalStrips} Strip → Updated: {previewTotalStrips} Strip (
                  {Math.round(previewTotalStrips * activePps)} Pcs)
                </span>
              </div>

              {/* Action Pills */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'set', label: 'Set Exact Physical Stock' },
                    { id: 'add', label: 'Add Stock (+)' },
                    { id: 'deduct', label: 'Deduct / Damage (-)' },
                  ] as { id: AdjustAction; label: string }[]
                ).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setAdjustAction(a.id)}
                    className={`min-h-[44px] px-3 rounded-md font-label text-label-md border transition-colors ${
                      adjustAction === a.id
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface border-soft-border-purple text-on-surface hover:bg-pale-lavender'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Target Batch</span>
                  <select
                    value={selectedBatchId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedBatchId(id);
                      const found = medBatches.find((b) => b.id === id);
                      if (found) {
                        setAdjBatchNo(found.batchNo);
                        setAdjExpiryMmYy(formatExpiryInput(found.expiryDate));
                        setAdjUnitTp(Number((found.tpPerStrip / activePps).toFixed(2)));
                        setAdjUnitMrp(Number((found.mrpPerStrip / activePps).toFixed(2)));
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                  >
                    <option value="new">+ Create New / Opening Batch</option>
                    {medBatches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.batchNo} ({b.qtyStrips} Strip • Exp {formatExpiryInput(b.expiryDate)})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Boxes ({activeSpb} Strip/Box)</span>
                  <input
                    type="number"
                    min={0}
                    value={adjBoxes}
                    onChange={(e) => setAdjBoxes(Math.max(0, Number(e.target.value)))}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Strips ({activePps} Pcs/Strip)</span>
                  <input
                    type="number"
                    min={0}
                    value={adjStrips}
                    onChange={(e) => setAdjStrips(Math.max(0, Number(e.target.value)))}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Loose Pieces</span>
                  <input
                    type="number"
                    min={0}
                    value={adjPieces}
                    onChange={(e) => setAdjPieces(Math.max(0, Number(e.target.value)))}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Batch No.</span>
                  <input
                    type="text"
                    value={adjBatchNo}
                    onChange={(e) => setAdjBatchNo(e.target.value)}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Expiry (MM/YY)</span>
                  <input
                    type="text"
                    value={adjExpiryMmYy}
                    onChange={(e) => setAdjExpiryMmYy(e.target.value)}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Unit TP / Piece (৳)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={adjUnitTp}
                    onChange={(e) => setAdjUnitTp(Number(e.target.value))}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Unit MRP / Piece (৳)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={adjUnitMrp}
                    onChange={(e) => setAdjUnitMrp(Number(e.target.value))}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Adjustment Reason</span>
                  <select
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                  >
                    <option>Opening Stock Entry</option>
                    <option>Physical Count Correction</option>
                    <option>Damaged / Broken</option>
                    <option>Expired Write-Off</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Note (Optional)</span>
                  <input
                    type="text"
                    value={adjCustomNote}
                    onChange={(e) => setAdjCustomNote(e.target.value)}
                    placeholder="Additional note..."
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="min-h-[48px] px-6 rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet"
                >
                  Save Stock Adjustment
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Quick Add Supplier Modal */}
      {supModalOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleQuickAddSupplier}
            className="w-full max-w-sm bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-title text-title-lg">Quick Add Supplier</h3>
              <button type="button" onClick={() => setSupModalOpen(false)}>
                <X className="w-5 h-5 text-muted-slate" />
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Company Name</span>
              <input
                type="text"
                required
                value={newSupCompany}
                onChange={(e) => setNewSupCompany(e.target.value)}
                placeholder="e.g. Opsonin Pharma"
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">SR / Contact Name</span>
              <input
                type="text"
                value={newSupName}
                onChange={(e) => setNewSupName(e.target.value)}
                placeholder="e.g. Faruk (SR)"
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Phone</span>
              <input
                type="text"
                value={newSupPhone}
                onChange={(e) => setNewSupPhone(e.target.value)}
                placeholder="017XX-XXXXXX"
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
              />
            </label>
            <button
              type="submit"
              className="min-h-[46px] rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet"
            >
              Save Supplier
            </button>
          </form>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          const found = localMedicines.find((m) => m.barcode === code);
          if (found) selectMedicine(found);
          else {
            setMedSearch(code);
            setDropdownOpen(true);
          }
        }}
      />
    </AppShell>
  );
}
