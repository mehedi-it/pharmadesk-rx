import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Search,
  QrCode,
  Trash2,
  Printer,
  X,
  Layers,
  PauseCircle,
  Zap,
  Receipt,
  CheckCircle2,
} from 'lucide-react';
import { db, makeCompositeKey, nextBillNumber } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { enqueueOp, enqueueSync } from '../lib/syncEngine';
import { parsePosCommand, refreshFastIndex, resolvePosCommand, searchFast } from '../lib/fastSearch';
import { AppShell } from '../components/AppShell';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { CompactThermalReceipt, ReceiptModal } from '../components/ReceiptModal';
import type { Medicine, PaymentMode, Sale, SaleItem, UnitType } from '../types/models';

interface CartRow {
  medicine: Medicine;
  unitType: UnitType;
  qty: number;
  customUnitPrice?: number;
}

export function PosPage() {
  const { currentStaff, hydrationProgress, isLiteMode, demoMode, showDemoDisabledToast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const customers = useLiveQuery(() => db.customers.toArray(), [], []);
  const heldBills = useLiveQuery(() => db.held_bills.toArray(), [], []);

  const [posMode, setPosMode] = useState<'calculator' | 'modal'>('calculator');
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<CartRow[]>([]);
  const [discountInput, setDiscountInput] = useState<string>('0');
  const [discountType, setDiscountType] = useState<'tk' | 'pct'>('tk');
  const [cashGivenInput, setCashGivenInput] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash');
  const [customerPhone, setCustomerPhone] = useState('');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [substituteGeneric, setSubstituteGeneric] = useState<string | null>(null);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [lastCompletedSale, setLastCompletedSale] = useState<{
    sale: Sale;
    items: SaleItem[];
    changeAmount: number;
  } | null>(null);
  const [receiptModalSale, setReceiptModalSale] = useState<{
    sale: Sale;
    items: SaleItem[];
    changeAmount: number;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [indexTick, setIndexTick] = useState(0);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);
  const customerInputRef = useRef<HTMLInputElement>(null);
  const discountInputRef = useRef<HTMLInputElement>(null);
  const qtyInputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  useEffect(() => {
    searchInputRef.current?.focus();
    void refreshFastIndex().then(() => setIndexTick((t) => t + 1));
  }, []);

  useEffect(() => {
    if (!hydrationProgress) {
      setIndexTick((t) => t + 1);
    }
  }, [hydrationProgress]);

  useEffect(() => {
    if (searchParams.get('scan') === '1') {
      setScannerOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // <1ms synchronous RAM search + strength-aware calculator command resolution
  const { searchResults, parsedCmd } = useMemo(() => {
    void indexTick;
    const rawCmd = parsePosCommand(query);
    if (rawCmd.kind === 'quick_amount') {
      return { searchResults: [], parsedCmd: rawCmd };
    }
    if (rawCmd.kind === 'empty') {
      return { searchResults: searchFast('', 10), parsedCmd: rawCmd };
    }
    // Check direct full-query matches first (e.g. "napa 500" matches "Napa 500 mg")
    const directHits = searchFast(query, 10);
    const fallbackHits = directHits.length > 0 ? directHits : searchFast(rawCmd.searchQuery, 10);
    const topEntry = fallbackHits[highlightedIdx] || fallbackHits[0];
    const resolved = resolvePosCommand(query, topEntry);
    const finalHits =
      resolved.kind === 'med_qty' && resolved.searchQuery !== query
        ? searchFast(resolved.searchQuery, 10)
        : fallbackHits;
    return { searchResults: finalHits, parsedCmd: resolved };
  }, [query, indexTick, highlightedIdx]);

  const substitutes = useMemo(() => {
    if (!substituteGeneric) return [];
    return searchFast(substituteGeneric, 20).map((e) => e.medicine);
  }, [substituteGeneric]);

  const getUnitPrice = (row: CartRow): number => {
    if (row.customUnitPrice !== undefined) return row.customUnitPrice;
    const med = row.medicine;
    if (row.unitType === 'Box') return Number((med.mrpPerStrip * med.stripsPerBox).toFixed(2));
    if (row.unitType === 'Piece') return Number((med.mrpPerPiece || med.mrpPerStrip / med.piecesPerStrip).toFixed(2));
    return med.mrpPerStrip;
  };

  const addMedicineToCart = (med: Medicine, qty = 1, unitType: UnitType = 'Strip', focusQty = false) => {
    setCart((prev) => {
      const existingIdx = prev.findIndex((r) => r.medicine.id === med.id && r.unitType === unitType);
      let next: CartRow[];
      let targetIdx: number;
      if (existingIdx >= 0) {
        next = prev.map((r, i) => (i === existingIdx ? { ...r, qty: r.qty + qty } : r));
        targetIdx = existingIdx;
      } else {
        next = [...prev, { medicine: med, unitType, qty }];
        targetIdx = next.length - 1;
      }
      if (focusQty) {
        setTimeout(() => {
          qtyInputRefs.current[targetIdx]?.focus();
          qtyInputRefs.current[targetIdx]?.select();
        }, 15);
      }
      return next;
    });
  };

  const addQuickCounterAmount = (amount: number) => {
    const now = new Date().toISOString();
    const quickMed: Medicine = {
      id: `quick-${Date.now()}`,
      compositeKey: makeCompositeKey(`Counter Item ৳${amount}`, '', 'Item', 'Counter'),
      brandName: `Quick Counter Item`,
      genericName: 'Miscellaneous / Surgical',
      strength: `৳${amount}`,
      dosageForm: 'Item',
      manufacturerName: 'Counter',
      packSize: '1x1',
      piecesPerStrip: 1,
      stripsPerBox: 1,
      mrpPerStrip: amount,
      mrpPerPiece: amount,
      tpPerStrip: amount,
      barcode: '',
      rackLocation: '',
      reorderLevelStrips: 0,
      updatedAt: now,
    };
    setCart((prev) => [...prev, { medicine: quickMed, unitType: 'Piece', qty: 1, customUnitPrice: amount }]);
  };

  const handleBarcodeDetected = (code: string) => {
    const hits = searchFast(code, 1);
    if (hits[0]) {
      addMedicineToCart(hits[0].medicine, 1, 'Strip');
    } else {
      setQuery(code);
    }
  };

  // Totals & Calculator Change
  const subtotal = cart.reduce((sum, r) => sum + getUnitPrice(r) * r.qty, 0);
  const rawDiscount = Number(discountInput) || 0;
  const discountValue =
    discountType === 'pct' ? Number(((subtotal * Math.min(100, rawDiscount)) / 100).toFixed(2)) : rawDiscount;
  const grandTotal = Math.max(0, Number((subtotal - discountValue).toFixed(2)));

  const totalPieces = cart.reduce((sum, r) => {
    const mult =
      r.unitType === 'Box'
        ? r.medicine.stripsPerBox * r.medicine.piecesPerStrip
        : r.unitType === 'Strip'
        ? r.medicine.piecesPerStrip
        : 1;
    return sum + Math.round(r.qty * mult);
  }, 0);

  const cashGivenNum = Number(cashGivenInput) || 0;
  const changeAmount = cashGivenNum > 0 ? Number((cashGivenNum - grandTotal).toFixed(2)) : 0;

  const handleHoldBill = async () => {
    if (cart.length === 0) return;
    await db.held_bills.put({
      id: `hold-${Date.now()}`,
      label: `Bill #${heldBills.length + 1} (${cart.length} items • ৳${grandTotal.toFixed(0)})`,
      customerPhone,
      items: cart.map(({ medicine, unitType, qty }) => ({ medicine, unitType, qty })),
      discount: discountValue,
      createdAt: new Date().toISOString(),
    });
    setCart([]);
    setDiscountInput('0');
    setCashGivenInput('');
    setCustomerPhone('');
    searchInputRef.current?.focus();
  };

  const handleCompleteSale = (printNow = false) => {
    if (cart.length === 0 || !currentStaff) return;

    // Snapshot current cart & totals immediately for < 50ms UI reset
    const cartSnapshot = [...cart];
    const subtotalSnap = Number(subtotal.toFixed(2));
    const discountSnap = discountValue;
    const grandTotalSnap = grandTotal;
    const paymentModeSnap = paymentMode;
    const customerPhoneSnap = customerPhone.trim();
    const changeSnap = changeAmount;
    const staffSnap = currentStaff;

    const now = new Date().toISOString();
    const saleId = `sale-${Date.now()}`;
    const invoiceNo = `POS-${now.slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;

    const matchedCustomer = customers.find((c) => c.phone === customerPhoneSnap);
    const isBaki = paymentModeSnap === 'Baki';
    const bakiCustomer =
      isBaki && !matchedCustomer
        ? {
            id: `cust-${Date.now()}`,
            name: `Customer (${customerPhoneSnap || 'Walk-in'})`,
            phone: customerPhoneSnap || `01700-${Math.floor(100000 + Math.random() * 900000)}`,
            totalCredit: 0,
            totalRepaid: 0,
            currentDue: 0,
            updatedAt: now,
          }
        : matchedCustomer;

    let totalCost = 0;
    const saleItems: SaleItem[] = cartSnapshot.map((row) => {
      const stripsPerUnit =
        row.unitType === 'Box'
          ? row.medicine.stripsPerBox
          : row.unitType === 'Piece'
          ? 1 / Math.max(1, row.medicine.piecesPerStrip)
          : 1;
      const stripsDeducted = Number((row.qty * stripsPerUnit).toFixed(2));
      const unitPrice = getUnitPrice(row);
      const itemSubtotal = Number((unitPrice * row.qty).toFixed(2));
      const itemCost = Number((row.medicine.tpPerStrip * stripsDeducted).toFixed(2));
      totalCost += itemCost;
      return {
        id: `si-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        saleId,
        medicineId: row.medicine.id,
        medicineName: `${row.medicine.brandName} ${row.medicine.strength}`.trim(),
        batchId: '',
        unitType: row.unitType,
        qty: row.qty,
        stripsDeducted,
        unitPrice,
        subtotal: itemSubtotal,
        costTotal: itemCost,
      };
    });

    const sale: Sale = {
      id: saleId,
      invoiceNo,
      customerId: bakiCustomer?.id,
      customerName: bakiCustomer?.name || 'Walk-in Customer',
      customerPhone: bakiCustomer?.phone || customerPhoneSnap,
      staffId: staffSnap.id,
      staffName: staffSnap.name,
      paymentMode: paymentModeSnap,
      subtotal: subtotalSnap,
      discount: discountSnap,
      grandTotal: grandTotalSnap,
      paidAmount: isBaki ? 0 : grandTotalSnap,
      dueAmount: isBaki ? grandTotalSnap : 0,
      totalCost: Number(totalCost.toFixed(2)),
      profit: Number((grandTotalSnap - totalCost).toFixed(2)),
      createdAt: now,
    };

    const completedPayload = { sale, items: saleItems, changeAmount: changeSnap };
    setLastCompletedSale(completedPayload);

    // Clear cart & refocus search in < 50ms!
    setCart([]);
    setDiscountInput('0');
    setCashGivenInput('');
    setCustomerPhone('');
    setQuery('');
    setPaymentMode('Cash');

    if (printNow && !demoMode) {
      const changeText = changeSnap > 0 ? ` • Change: ৳${changeSnap.toFixed(0)}` : '';
      setToastMsg(`Printing ৳${grandTotalSnap.toFixed(0)}${changeText}`);
      setTimeout(() => setToastMsg(''), 4500);
      setTimeout(() => {
        window.print();
        searchInputRef.current?.focus();
      }, 60);
    } else if (printNow && demoMode) {
      showDemoDisabledToast();
      setTimeout(() => searchInputRef.current?.focus(), 10);
    } else if (posMode === 'modal') {
      setReceiptModalSale(completedPayload);
    } else {
      const changeText = changeSnap > 0 ? ` • Change: ৳${changeSnap.toFixed(0)}` : '';
      setToastMsg(`Saved ৳${grandTotalSnap.toFixed(0)}${changeText} • [Ctrl+P to Print]`);
      setTimeout(() => setToastMsg(''), 4500);
      setTimeout(() => searchInputRef.current?.focus(), 10);
    }

    // Persist asynchronously to IndexedDB + sync_queue in background
    void (async () => {
      try {
        const billMeta = await nextBillNumber();
        sale.invoiceNo = billMeta.invoiceNo;
        sale.deviceId = billMeta.deviceId;
        sale.status = 'completed';

        let hasStockDiscrepancy = false;
        await db.transaction(
          'rw',
          [db.batches, db.sales, db.sale_items, db.customers, db.ledger_transactions, db.sync_queue, db.op_log],
          async () => {
            for (const si of saleItems) {
              if (!si.medicineId.startsWith('quick-')) {
                const medBatches = await db.batches
                  .where('medicineId')
                  .equals(si.medicineId)
                  .filter((b) => !b.isWrittenOff && b.qtyStrips > 0)
                  .sortBy('expiryDate');
                let remaining = si.stripsDeducted;
                for (const b of medBatches) {
                  if (remaining <= 0) break;
                  if (!si.batchId) si.batchId = b.id;
                  const take = Math.min(b.qtyStrips, remaining);
                  const updatedBatch = { ...b, qtyStrips: Number((b.qtyStrips - take).toFixed(2)), updatedAt: now };
                  await db.batches.put(updatedBatch);
                  await enqueueSync('batch', b.id, 'upsert', updatedBatch);
                  remaining = Number((remaining - take).toFixed(2));
                }
                if (remaining > 0) {
                  hasStockDiscrepancy = true;
                }
              }
              await db.sale_items.put(si);
              await enqueueSync('sale_item', si.id, 'upsert', si);
            }

            sale.stockDiscrepancy = hasStockDiscrepancy;
            await db.sales.put(sale);
            await enqueueSync('sale', sale.id, 'upsert', sale);
            await enqueueOp('sale_created', staffSnap.id, { ...sale, items: saleItems });

            if (isBaki && bakiCustomer) {
              const updatedCustomer = {
                ...bakiCustomer,
                totalCredit: bakiCustomer.totalCredit + grandTotalSnap,
                currentDue: bakiCustomer.currentDue + grandTotalSnap,
                updatedAt: now,
              };
              await db.customers.put(updatedCustomer);
              await enqueueSync('customer', updatedCustomer.id, 'upsert', updatedCustomer);

              const ltx = {
                id: `ltx-${Date.now()}`,
                partyType: 'customer' as const,
                partyId: bakiCustomer.id,
                partyName: bakiCustomer.name,
                txType: 'credit' as const,
                amount: grandTotalSnap,
                paymentMode: 'Baki',
                referenceNo: invoiceNo,
                note: saleItems.map((i) => i.medicineName).join(', '),
                staffName: staffSnap.name,
                createdAt: now,
              };
              await db.ledger_transactions.put(ltx);
              await enqueueSync('ledger_tx', ltx.id, 'upsert', ltx);
            }
          }
        );
        void refreshFastIndex().then(() => setIndexTick((t) => t + 1));
      } catch (err) {
        console.error('Background sale persist error:', err);
      }
    })();
  };

  // Global POS keyboard shortcuts
  useEffect(() => {
    const modes: PaymentMode[] = ['Cash', 'bKash', 'Nagad', 'Rocket', 'Baki'];
    const onKeyDown = (e: KeyboardEvent) => {
      if (receiptModalSale) {
        if (e.key === 'Enter' || e.key.toLowerCase() === 'p') {
          e.preventDefault();
          window.print();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setReceiptModalSale(null);
          setTimeout(() => searchInputRef.current?.focus(), 15);
        }
        return;
      }

      if (e.ctrlKey && e.key.toLowerCase() === 'p' && lastCompletedSale) {
        e.preventDefault();
        window.print();
      } else if (e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setPaymentMode((prev) => modes[(modes.indexOf(prev) + 1) % modes.length]);
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (paymentMode === 'Baki') customerInputRef.current?.focus();
        else {
          cashInputRef.current?.focus();
          cashInputRef.current?.select();
        }
      } else if (e.key === 'F9') {
        e.preventDefault();
        discountInputRef.current?.focus();
        discountInputRef.current?.select();
      } else if (e.key === 'F4') {
        e.preventDefault();
        void handleHoldBill();
      } else if (e.key === 'F6') {
        e.preventDefault();
        setHeldModalOpen((v) => !v);
      } else if (e.key === 'F2') {
        e.preventDefault();
        handleCompleteSale(true);
      } else if (e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        handleCompleteSale(false);
      } else if (e.key === 'Escape') {
        if (heldModalOpen || substituteGeneric || scannerOpen) {
          setHeldModalOpen(false);
          setSubstituteGeneric(null);
          setScannerOpen(false);
        } else {
          setQuery('');
          searchInputRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleCommandEnter = () => {
    if (parsedCmd.kind === 'empty') {
      if (cart.length > 0) handleCompleteSale(false);
      return;
    }
    if (parsedCmd.kind === 'quick_amount') {
      addQuickCounterAmount(parsedCmd.amount);
      setQuery('');
      setHighlightedIdx(0);
      return;
    }
    const target = searchResults[highlightedIdx] || searchResults[0];
    if (target) {
      addMedicineToCart(target.medicine, parsedCmd.qty, parsedCmd.unitType, !parsedCmd.explicitQty);
      if (parsedCmd.explicitQty) {
        setQuery('');
        setHighlightedIdx(0);
      }
    }
  };

  const previewTarget = searchResults[highlightedIdx] || searchResults[0];

  return (
    <AppShell title="Quick Sell (5s Calculator POS)" titleBn="দ্রুত বিক্রয় কাউন্টার">
      {/* Top Mode & Reprint Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex p-1 rounded-lg bg-pale-lavender border border-soft-border-purple gap-1">
          <button
            type="button"
            onClick={() => setPosMode('calculator')}
            className={`min-h-[38px] px-3 rounded-md font-label text-label-md inline-flex items-center gap-1.5 ${
              posMode === 'calculator' ? 'bg-primary text-on-primary shadow-sm' : 'text-muted-slate'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>⚡ Calculator POS</span>
          </button>
          <button
            type="button"
            onClick={() => setPosMode('modal')}
            className={`min-h-[38px] px-3 rounded-md font-label text-label-md inline-flex items-center gap-1.5 ${
              posMode === 'modal' ? 'bg-primary text-on-primary shadow-sm' : 'text-muted-slate'
            }`}
          >
            <Receipt className="w-4 h-4" />
            <span>Standard Receipt Modal</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {toastMsg && (
            <span className="px-3 py-1.5 rounded-full bg-success-container text-on-success-container font-label text-label-md inline-flex items-center gap-1.5 animate-pulse">
              <CheckCircle2 className="w-4 h-4" />
              <span>{toastMsg}</span>
            </span>
          )}
          {lastCompletedSale && (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[38px] px-3 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1.5 hover:bg-vibrant-violet"
              >
                <Printer className="w-4 h-4" />
                <span>Print Last [Ctrl+P]</span>
              </button>
              <button
                type="button"
                onClick={() => setReceiptModalSale(lastCompletedSale)}
                className="min-h-[38px] px-3 rounded-md bg-surface-card border border-soft-border-purple text-primary font-label text-label-md hover:bg-pale-lavender"
              >
                Preview / WhatsApp
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left 62%: Smart Command Bar, Instant Results & Compact Prescription Table */}
        <section className="lg:col-span-7 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 flex items-center">
              <Search className="w-5 h-5 text-primary absolute left-3" />
              <input
                ref={searchInputRef}
                data-search-input="true"
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightedIdx((i) => Math.min(Math.max(0, searchResults.length - 1), i + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightedIdx((i) => Math.max(0, i - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCommandEnter();
                  }
                }}
                placeholder="Type: 'napa 20' (pcs), 'seclo 2s' (strip), '85' (৳), or Enter to checkout..."
                className="w-full min-h-[50px] pl-10 pr-4 rounded-lg bg-surface-card border-2 border-primary/40 focus:border-primary text-body-lg font-medium focus:outline-none shadow-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="min-h-[50px] px-3.5 rounded-lg bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1.5 hover:bg-vibrant-violet shrink-0"
            >
              <QrCode className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setHeldModalOpen(true)}
              className="min-h-[50px] px-3 rounded-lg bg-pale-lavender text-primary border border-soft-border-purple font-label text-label-md inline-flex items-center gap-1.5 shrink-0"
            >
              <PauseCircle className="w-4 h-4" />
              <span className="hidden sm:inline">Held</span>
              <span className="px-1.5 rounded-full bg-primary text-on-primary text-[12px] tabular-nums">
                {heldBills.length}
              </span>
            </button>
          </div>

          {/* Live Command Preview Strip */}
          {query.trim() && (
            <div className="px-3 py-1.5 rounded-md bg-pale-lavender border border-soft-border-purple flex flex-wrap items-center justify-between gap-2 text-label-md text-primary">
              {parsedCmd.kind === 'quick_amount' ? (
                <span>Enter → Add Quick Counter Item (৳ {parsedCmd.amount.toFixed(2)})</span>
              ) : previewTarget ? (
                <span>
                  Enter → Add{' '}
                  <strong>
                    {parsedCmd.kind === 'med_qty' ? `${parsedCmd.qty} ${parsedCmd.unitType}` : '1 Strip'}
                  </strong>{' '}
                  of <strong>{previewTarget.medicine.brandName} {previewTarget.medicine.strength}</strong>
                </span>
              ) : (
                <span className="text-muted-slate">No matching medicine</span>
              )}
              <span className="hidden lg:inline font-mono text-[11px]">↑↓ Select • Enter Add • Empty+Enter Checkout</span>
            </div>
          )}

          {/* Compact Instant Search Dropdown (shown when typing) */}
          {query.trim() && searchResults.length > 0 && (
            <div className="bg-surface-card border border-soft-border-purple rounded-lg shadow-md divide-y divide-soft-border-purple max-h-60 overflow-y-auto">
              {searchResults.map((entry, idx) => {
                const m = entry.medicine;
                const active = idx === highlightedIdx;
                return (
                  <div
                    key={m.id}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => {
                      addMedicineToCart(
                        m,
                        parsedCmd.kind === 'med_qty' ? parsedCmd.qty : 1,
                        parsedCmd.kind === 'med_qty' ? parsedCmd.unitType : 'Strip'
                      );
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className={`px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer ${
                      active ? 'bg-pale-lavender' : 'hover:bg-pale-lavender/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-title text-title-md text-on-surface truncate">
                          {m.brandName} {m.strength}
                        </span>
                        <span className="text-[12px] text-muted-slate">{m.dosageForm}</span>
                        {entry.matchedBy === 'generic' && (
                          <span className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-[11px]">
                            Generic: {m.genericName}
                          </span>
                        )}
                        {m.rackLocation && (
                          <span className="px-1.5 py-0.5 rounded-sm bg-primary/10 text-primary font-label text-[11px]">
                            {m.rackLocation}
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-muted-slate truncate">
                        {m.genericName} • {m.manufacturerName} • Stock: {entry.stockStrips} Strip
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSubstituteGeneric(m.genericName);
                        }}
                        className="px-2 py-1 rounded-sm bg-surface border border-soft-border-purple text-primary text-[11px] font-label"
                      >
                        <Layers className="w-3.5 h-3.5 inline mr-0.5" />
                        Alt
                      </button>
                      <span className="font-title text-title-md text-primary tabular-nums">
                        ৳{m.mrpPerPiece.toFixed(2)}/pc
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* High-Density Prescription Table */}
          <article className="bg-surface-card border border-soft-border-purple rounded-lg shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-pale-lavender border-b border-soft-border-purple">
                  <tr>
                    <th className="px-2.5 py-2 font-label text-label-md text-primary w-8">#</th>
                    <th className="px-2.5 py-2 font-label text-label-md text-primary">Medicine + Strength</th>
                    <th className="px-2 py-2 font-label text-label-md text-primary hidden sm:table-cell">Rack</th>
                    <th className="px-2 py-2 font-label text-label-md text-primary">Unit</th>
                    <th className="px-2 py-2 font-label text-label-md text-primary">Qty</th>
                    <th className="px-2 py-2 font-label text-label-md text-primary text-right">Rate</th>
                    <th className="px-2.5 py-2 font-label text-label-md text-primary text-right">Total</th>
                    <th className="px-2 py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-soft-border-purple">
                  {cart.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-muted-slate">
                        Ready for next patient. Type <code className="font-mono text-primary">napa 20</code> or{' '}
                        <code className="font-mono text-primary">seclo 2s</code> and press{' '}
                        <kbd className="font-mono bg-pale-lavender px-1.5 py-0.5 rounded">Enter</kbd>.
                      </td>
                    </tr>
                  ) : (
                    cart.map((row, idx) => {
                      const rate = getUnitPrice(row);
                      return (
                        <tr key={`${row.medicine.id}-${idx}`} className="hover:bg-pale-lavender/30">
                          <td className="px-2.5 py-2 text-muted-slate tabular-nums">{idx + 1}</td>
                          <td className="px-2.5 py-2 font-title text-body-md">
                            {row.medicine.brandName} {row.medicine.strength}
                          </td>
                          <td className="px-2 py-2 hidden sm:table-cell">
                            {row.medicine.rackLocation && (
                              <span className="px-1.5 py-0.5 rounded-sm bg-pale-lavender text-primary text-[11px] font-label">
                                {row.medicine.rackLocation}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <div className="inline-flex rounded-sm bg-pale-lavender p-0.5 gap-0.5">
                              {(['Piece', 'Strip', 'Box'] as UnitType[]).map((u) => (
                                <button
                                  key={u}
                                  type="button"
                                  onClick={() =>
                                    setCart((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, unitType: u } : item))
                                    )
                                  }
                                  className={`px-1.5 py-0.5 rounded-sm font-label text-[12px] ${
                                    row.unitType === u ? 'bg-primary text-on-primary' : 'text-muted-slate'
                                  }`}
                                >
                                  {u.charAt(0)}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            <input
                              ref={(el) => {
                                qtyInputRefs.current[idx] = el;
                              }}
                              type="number"
                              min={1}
                              value={row.qty}
                              onChange={(e) => {
                                const val = Math.max(0, Number(e.target.value));
                                setCart((prev) => prev.map((item, i) => (i === idx ? { ...item, qty: val } : item)));
                              }}
                              onKeyDown={(e) => {
                                const k = e.key.toLowerCase();
                                if (k === 'b' || k === 's' || k === 'p') {
                                  e.preventDefault();
                                  const nextUnit: UnitType = k === 'b' ? 'Box' : k === 'p' ? 'Piece' : 'Strip';
                                  setCart((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, unitType: nextUnit } : item))
                                  );
                                } else if (e.key === 'Delete' || (e.key === 'Backspace' && row.qty <= 1)) {
                                  e.preventDefault();
                                  setCart((prev) => prev.filter((_, i) => i !== idx));
                                  searchInputRef.current?.focus();
                                } else if (e.key === 'Enter') {
                                  e.preventDefault();
                                  searchInputRef.current?.focus();
                                  searchInputRef.current?.select();
                                }
                              }}
                              className="w-14 h-8 text-center font-title tabular-nums rounded-sm border border-soft-border-purple bg-surface"
                            />
                          </td>
                          <td className="px-2 py-2 text-right text-muted-slate tabular-nums">
                            ৳{rate.toFixed(2)}
                          </td>
                          <td className="px-2.5 py-2 text-right font-title text-primary tabular-nums">
                            ৳{(rate * row.qty).toFixed(2)}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                              aria-label="Remove"
                              className="text-muted-slate hover:text-error p-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </section>

        {/* Right 38%: Giant Digital Calculator Readout & 1-Key Checkout */}
        <section className="lg:col-span-5 bg-surface-card border border-soft-border-purple rounded-xl p-5 shadow-sm flex flex-col gap-4 sticky top-20">
          {/* Giant Calculator Display */}
          <div className="bg-pale-lavender border-2 border-soft-border-purple rounded-xl p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between text-label-md text-muted-slate">
              <span>
                {cart.length} Items • {totalPieces} Pieces
              </span>
              <span className="tabular-nums">Subtotal: ৳{subtotal.toFixed(2)}</span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="font-title text-title-md text-primary">GRAND TOTAL</span>
              <span className="text-4xl lg:text-5xl font-bold text-primary tabular-nums">
                ৳ {grandTotal.toFixed(0)}
              </span>
            </div>
          </div>

          {/* Discount & Cash Given Calculator Inputs */}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md text-muted-slate">
                  Discount <span className="hidden lg:inline font-mono text-[11px]">[F9]</span>
                </span>
                <button
                  type="button"
                  onClick={() => setDiscountType((t) => (t === 'tk' ? 'pct' : 'tk'))}
                  className="text-[11px] font-label px-1.5 py-0.5 rounded bg-pale-lavender text-primary"
                >
                  {discountType === 'tk' ? '৳' : '%'}
                </button>
              </div>
              <input
                ref={discountInputRef}
                type="number"
                min={0}
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    cashInputRef.current?.focus();
                    cashInputRef.current?.select();
                  }
                }}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple font-title tabular-nums"
              />
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-muted-slate">
                Cash Given (৳) <span className="hidden lg:inline font-mono text-[11px]">[F8]</span>
              </span>
              <input
                ref={cashInputRef}
                type="number"
                min={0}
                value={cashGivenInput}
                onChange={(e) => setCashGivenInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCompleteSale(false);
                  }
                }}
                placeholder={String(Math.ceil(grandTotal))}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple font-title tabular-nums"
              />
            </label>
          </div>

          {/* Live Change / Return Readout */}
          {cashGivenNum > 0 && (
            <div
              className={`p-3 rounded-lg flex items-center justify-between font-title text-title-lg tabular-nums ${
                changeAmount >= 0
                  ? 'bg-success-container text-on-success-container'
                  : 'bg-error-container text-on-error-container'
              }`}
            >
              <span>{changeAmount >= 0 ? 'Change / Return:' : 'Remaining Due:'}</span>
              <span>৳ {Math.abs(changeAmount).toFixed(0)}</span>
            </div>
          )}

          {/* Payment Mode */}
          <div>
            <p className="font-label text-label-md text-muted-slate mb-1.5">
              Payment Mode <span className="hidden lg:inline font-mono text-[11px] text-primary">[Alt+M]</span>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { mode: 'Cash', cls: 'bg-primary text-on-primary' },
                  { mode: 'bKash', cls: 'bg-bkash text-on-bkash' },
                  { mode: 'Nagad', cls: 'bg-nagad text-on-nagad' },
                  { mode: 'Rocket', cls: 'bg-rocket text-on-rocket' },
                  { mode: 'Baki', cls: 'bg-error-container text-on-error-container' },
                ] as { mode: PaymentMode; cls: string }[]
              ).map((p) => (
                <button
                  key={p.mode}
                  type="button"
                  onClick={() => setPaymentMode(p.mode)}
                  className={`min-h-[38px] px-3 rounded-md font-label text-label-md border transition-all ${
                    paymentMode === p.mode
                      ? `${p.cls} border-transparent ring-2 ring-primary/30`
                      : 'bg-surface border-soft-border-purple text-on-surface'
                  }`}
                >
                  {p.mode === 'Baki' ? 'Customer Baki' : p.mode}
                </button>
              ))}
            </div>
          </div>

          {paymentMode === 'Baki' && (
            <>
              <input
                ref={customerInputRef}
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                list="customer-phones"
                placeholder="Customer phone (required for Baki)..."
                className="w-full min-h-[44px] px-3 rounded-md bg-surface border border-error text-body-md"
              />
              <datalist id="customer-phones">
                {customers.map((c) => (
                  <option key={c.id} value={c.phone}>
                    {c.name} (Due: ৳{c.currentDue})
                  </option>
                ))}
              </datalist>
            </>
          )}

          <div className="flex flex-wrap gap-2">
            {isLiteMode ? (
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => handleCompleteSale(false)}
                className="w-full min-h-[56px] px-4 rounded-xl bg-primary text-on-primary hover:bg-vibrant-violet disabled:opacity-50 font-label text-lg font-bold inline-flex items-center justify-center gap-2 shadow-sm"
              >
                <Zap className="w-5 h-5" />
                <span>Done — Save Sale [Enter]</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={cart.length === 0}
                  onClick={() => void handleHoldBill()}
                  className="min-h-[52px] px-3 rounded-md bg-pale-lavender text-primary border border-soft-border-purple font-label text-label-md disabled:opacity-40"
                >
                  Hold [F4]
                </button>
                <button
                  type="button"
                  disabled={cart.length === 0}
                  onClick={() => handleCompleteSale(false)}
                  className="flex-1 min-h-[52px] px-3 rounded-md bg-surface-card text-primary border-2 border-primary hover:bg-pale-lavender disabled:opacity-50 font-label text-label-md inline-flex items-center justify-center gap-1.5"
                >
                  <Zap className="w-4 h-4" />
                  <span>Save Only</span>
                </button>
                <button
                  type="button"
                  disabled={cart.length === 0}
                  onClick={() => handleCompleteSale(true)}
                  className="flex-1 min-h-[52px] px-3 rounded-md bg-primary text-on-primary hover:bg-vibrant-violet disabled:opacity-50 font-label text-label-lg inline-flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  <span>Complete & Print [F2]</span>
                </button>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Generic Substitute Drawer */}
      {substituteGeneric && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex justify-end">
          <div className="w-full max-w-md bg-surface-card h-full p-6 flex flex-col gap-4 shadow-xl overflow-y-auto">
            <div className="flex items-center justify-between border-b border-soft-border-purple pb-3">
              <div>
                <h3 className="font-title text-title-lg">Generic Substitutes</h3>
                <p className="font-body text-body-md text-primary">{substituteGeneric}</p>
              </div>
              <button type="button" onClick={() => setSubstituteGeneric(null)} className="p-2 text-muted-slate">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex flex-col gap-2">
              {substitutes.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-lg border border-soft-border-purple bg-surface flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-title text-title-md">
                      {s.brandName} {s.strength}
                    </p>
                    <p className="text-body-md text-muted-slate">
                      {s.manufacturerName} • ৳{s.mrpPerStrip.toFixed(2)}/Strip
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      addMedicineToCart(s, 1, 'Strip');
                      setSubstituteGeneric(null);
                      searchInputRef.current?.focus();
                    }}
                    className="min-h-[38px] px-3 rounded-md bg-primary text-on-primary font-label text-label-md"
                  >
                    + Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Held Bills Modal */}
      {heldModalOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-surface-card border border-soft-border-purple rounded-xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-title text-title-lg">Held Bills ({heldBills.length})</h3>
              <button type="button" onClick={() => setHeldModalOpen(false)}>
                <X className="w-5 h-5 text-muted-slate" />
              </button>
            </div>
            {heldBills.length === 0 ? (
              <p className="text-muted-slate">No held bills.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {heldBills.map((hb) => (
                  <div
                    key={hb.id}
                    className="p-3 rounded-md border border-soft-border-purple flex items-center justify-between"
                  >
                    <div>
                      <p className="font-title text-title-md">{hb.label}</p>
                      <p className="text-body-md text-muted-slate">{new Date(hb.createdAt).toLocaleTimeString()}</p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setCart(hb.items);
                        setDiscountInput(String(hb.discount));
                        setCustomerPhone(hb.customerPhone || '');
                        await db.held_bills.delete(hb.id);
                        setHeldModalOpen(false);
                        searchInputRef.current?.focus();
                      }}
                      className="min-h-[38px] px-3 rounded-md bg-primary text-on-primary font-label text-label-md"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Hidden Print-Ready Receipt Container for 1-Click Printing without Modal */}
      {!receiptModalSale && lastCompletedSale && (
        <div className="hidden">
          <CompactThermalReceipt
            sale={lastCompletedSale.sale}
            items={lastCompletedSale.items}
            changeAmount={lastCompletedSale.changeAmount}
            withPrintId
          />
        </div>
      )}

      {/* 58mm / 80mm Thermal Receipt Modal (Preview & WhatsApp) */}
      {receiptModalSale && (
        <ReceiptModal
          sale={receiptModalSale.sale}
          items={receiptModalSale.items}
          changeAmount={receiptModalSale.changeAmount}
          onClose={() => {
            setReceiptModalSale(null);
            setTimeout(() => searchInputRef.current?.focus(), 15);
          }}
        />
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
      />
    </AppShell>
  );
}
