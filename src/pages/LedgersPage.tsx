import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Search, Share2, Banknote, X } from 'lucide-react';
import { db } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { enqueueSync } from '../lib/syncEngine';
import { AppShell } from '../components/AppShell';

export function LedgersPage() {
  const { currentStaff, pharmacyName } = useApp();
  const [partyType, setPartyType] = useState<'customer' | 'supplier'>('customer');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('cust-rafiq');
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payAmount, setPayAmount] = useState<number>(500);
  const [payMode, setPayMode] = useState<string>('Cash');

  const customers = useLiveQuery(() => db.customers.toArray(), [], []);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], []);
  const transactions = useLiveQuery(() => db.ledger_transactions.toArray(), [], []);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
    );
  }, [customers, search]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter(
      (s) => !q || s.company.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.phone.includes(q)
    );
  }, [suppliers, search]);

  const selectedCustomer = customers.find((c) => c.id === selectedId) || filteredCustomers[0];
  const selectedSupplier = suppliers.find((s) => s.id === selectedId) || filteredSuppliers[0];

  const activeParty = partyType === 'customer' ? selectedCustomer : selectedSupplier;

  const partyHistory = useMemo(() => {
    if (!activeParty) return [];
    return transactions
      .filter((t) => t.partyType === partyType && t.partyId === activeParty.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [transactions, partyType, activeParty]);

  const handleCollectOrPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeParty || payAmount <= 0 || !currentStaff) return;
    const now = new Date().toISOString();

    await db.transaction('rw', [db.customers, db.suppliers, db.ledger_transactions, db.sync_queue], async () => {
      if (partyType === 'customer' && selectedCustomer) {
        const updated = {
          ...selectedCustomer,
          totalRepaid: selectedCustomer.totalRepaid + payAmount,
          currentDue: Math.max(0, selectedCustomer.currentDue - payAmount),
          updatedAt: now,
        };
        await db.customers.put(updated);
        await enqueueSync('customer', updated.id, 'upsert', updated);

        const ltx = {
          id: `ltx-${Date.now()}`,
          partyType: 'customer' as const,
          partyId: updated.id,
          partyName: updated.name,
          txType: 'payment' as const,
          amount: payAmount,
          paymentMode: payMode,
          note: `Payment collected (${payMode})`,
          staffName: currentStaff.name,
          createdAt: now,
        };
        await db.ledger_transactions.put(ltx);
        await enqueueSync('ledger_tx', ltx.id, 'upsert', ltx);
      } else if (partyType === 'supplier' && selectedSupplier) {
        const updated = {
          ...selectedSupplier,
          totalPaid: selectedSupplier.totalPaid + payAmount,
          currentDue: Math.max(0, selectedSupplier.currentDue - payAmount),
          updatedAt: now,
        };
        await db.suppliers.put(updated);
        await enqueueSync('supplier', updated.id, 'upsert', updated);

        const ltx = {
          id: `ltx-${Date.now()}`,
          partyType: 'supplier' as const,
          partyId: updated.id,
          partyName: updated.company,
          txType: 'payment' as const,
          amount: payAmount,
          paymentMode: payMode,
          note: `Supplier due paid (${payMode})`,
          staffName: currentStaff.name,
          createdAt: now,
        };
        await db.ledger_transactions.put(ltx);
        await enqueueSync('ledger_tx', ltx.id, 'upsert', ltx);
      }
    });

    setPayModalOpen(false);
  };

  const sendWhatsAppReminder = () => {
    if (!selectedCustomer) return;
    const cleanPhone = selectedCustomer.phone.replace(/[^\d]/g, '');
    const msg = `Assalamu Alaikum ${selectedCustomer.name}, this is a gentle reminder from *${pharmacyName}*. Your current due (Baki) balance is *৳ ${selectedCustomer.currentDue.toLocaleString('en-IN')}*. Thank you!`;
    window.open(`https://wa.me/88${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  };

  return (
    <AppShell title="Customer Baki & Supplier Due Ledger" titleBn="বাকি খাতা ও মহাজন হিসাব">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <section className="lg:col-span-5 bg-surface-card border border-soft-border-purple rounded-lg p-4 shadow-sm flex flex-col gap-3">
          <div
            role="tablist"
            aria-label="Ledger type"
            className="grid grid-cols-2 p-1 rounded-md bg-pale-lavender border border-soft-border-purple gap-1"
          >
            <button
              type="button"
              role="tab"
              onClick={() => {
                setPartyType('customer');
                if (customers[0]) setSelectedId(customers[0].id);
              }}
              className={`min-h-[40px] rounded-sm font-label text-label-md ${
                partyType === 'customer' ? 'bg-primary text-on-primary' : 'text-muted-slate'
              }`}
            >
              Customer Baki
            </button>
            <button
              type="button"
              role="tab"
              onClick={() => {
                setPartyType('supplier');
                if (suppliers[0]) setSelectedId(suppliers[0].id);
              }}
              className={`min-h-[40px] rounded-sm font-label text-label-md ${
                partyType === 'supplier' ? 'bg-primary text-on-primary' : 'text-muted-slate'
              }`}
            >
              Supplier Dues
            </button>
          </div>

          <div className="relative flex items-center">
            <Search className="w-5 h-5 text-muted-slate absolute left-3" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or phone..."
              className="w-full min-h-[44px] pl-10 pr-3 rounded-md bg-surface border border-soft-border-purple text-body-md"
            />
          </div>

          <div className="flex flex-col gap-2">
            {partyType === 'customer'
              ? filteredCustomers.map((c) => {
                  const active = selectedCustomer?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={`p-3.5 rounded-md flex items-center justify-between text-left transition-colors ${
                        active
                          ? 'bg-pale-lavender border-2 border-primary'
                          : 'bg-surface border border-soft-border-purple hover:bg-pale-lavender'
                      }`}
                    >
                      <div>
                        <p className="font-title text-title-md text-on-surface">{c.name}</p>
                        <p className="font-body text-body-md text-muted-slate tabular-nums">{c.phone}</p>
                      </div>
                      <span className="font-title text-title-lg text-on-error-container tabular-nums">
                        ৳ {c.currentDue.toLocaleString('en-IN')}
                      </span>
                    </button>
                  );
                })
              : filteredSuppliers.map((s) => {
                  const active = selectedSupplier?.id === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedId(s.id)}
                      className={`p-3.5 rounded-md flex items-center justify-between text-left transition-colors ${
                        active
                          ? 'bg-pale-lavender border-2 border-primary'
                          : 'bg-surface border border-soft-border-purple hover:bg-pale-lavender'
                      }`}
                    >
                      <div>
                        <p className="font-title text-title-md text-on-surface">{s.company}</p>
                        <p className="font-body text-body-md text-muted-slate tabular-nums">
                          {s.name} • {s.phone}
                        </p>
                      </div>
                      <span className="font-title text-title-lg text-on-error-container tabular-nums">
                        ৳ {s.currentDue.toLocaleString('en-IN')}
                      </span>
                    </button>
                  );
                })}
          </div>
        </section>

        {/* Right Timeline */}
        <section className="lg:col-span-7 bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-5">
          {activeParty ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-soft-border-purple pb-4">
                <div>
                  <h2 className="font-headline text-headline-md text-on-surface">
                    {partyType === 'customer' ? selectedCustomer?.name : selectedSupplier?.company}
                  </h2>
                  <p className="font-body text-body-md text-muted-slate tabular-nums">
                    {activeParty.phone}{' '}
                    {partyType === 'customer' && selectedCustomer?.address ? `• ${selectedCustomer.address}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setPayAmount(Math.min(500, activeParty.currentDue || 500));
                      setPayModalOpen(true);
                    }}
                    className="min-h-[44px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-vibrant-violet inline-flex items-center gap-1.5"
                  >
                    <Banknote className="w-4 h-4" />
                    <span>{partyType === 'customer' ? 'Collect Payment' : 'Pay Supplier'}</span>
                  </button>
                  {partyType === 'customer' && (
                    <button
                      type="button"
                      onClick={sendWhatsAppReminder}
                      className="min-h-[44px] px-4 rounded-md bg-surface-card border border-soft-border-purple text-primary font-label text-label-md hover:bg-pale-lavender inline-flex items-center gap-1.5"
                    >
                      <Share2 className="w-4 h-4" />
                      <span>WhatsApp Reminder</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="p-3.5 rounded-md bg-pale-lavender border border-soft-border-purple">
                  <p className="font-label text-label-md text-primary">
                    {partyType === 'customer' ? 'Total Credit' : 'Total Billed'}
                  </p>
                  <p className="font-headline text-headline-md tabular-nums">
                    ৳{' '}
                    {(partyType === 'customer'
                      ? selectedCustomer?.totalCredit || 0
                      : selectedSupplier?.totalBilled || 0
                    ).toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="p-3.5 rounded-md bg-success-container text-on-success-container">
                  <p className="font-label text-label-md">Total Repaid</p>
                  <p className="font-headline text-headline-md tabular-nums">
                    ৳{' '}
                    {(partyType === 'customer'
                      ? selectedCustomer?.totalRepaid || 0
                      : selectedSupplier?.totalPaid || 0
                    ).toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="p-3.5 rounded-md bg-error-container text-on-error-container">
                  <p className="font-label text-label-md">Current Due</p>
                  <p className="font-headline text-headline-md tabular-nums">
                    ৳ {activeParty.currentDue.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <h3 className="font-title text-title-md text-on-surface">Transaction Timeline</h3>
                {partyHistory.length === 0 ? (
                  <p className="text-muted-slate">No transactions recorded yet.</p>
                ) : (
                  partyHistory.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-3.5 rounded-md bg-surface border border-soft-border-purple flex items-center justify-between"
                    >
                      <div>
                        <p className="font-title text-title-md">
                          {tx.txType === 'credit'
                            ? `Credit ${tx.referenceNo ? `#${tx.referenceNo}` : ''}`
                            : `Payment (${tx.paymentMode})`}
                        </p>
                        <p className="font-body text-body-md text-muted-slate">
                          {new Date(tx.createdAt).toLocaleDateString()} • {tx.note || tx.staffName}
                        </p>
                      </div>
                      <span
                        className={`font-title text-title-md tabular-nums ${
                          tx.txType === 'credit' ? 'text-on-error-container' : 'text-on-success-container'
                        }`}
                      >
                        {tx.txType === 'credit' ? '+' : '-'}৳ {tx.amount.toLocaleString('en-IN')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <p className="text-muted-slate">Select a party to view ledger details.</p>
          )}
        </section>
      </div>

      {/* Collect / Pay Modal */}
      {payModalOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCollectOrPay}
            className="w-full max-w-sm bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-title text-title-lg">
                {partyType === 'customer' ? 'Collect Baki Payment' : 'Pay Supplier Due'}
              </h3>
              <button type="button" onClick={() => setPayModalOpen(false)}>
                <X className="w-5 h-5 text-muted-slate" />
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Amount (৳)</span>
              <input
                type="number"
                min={1}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple font-title tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Method</span>
              <select
                value={payMode}
                onChange={(e) => setPayMode(e.target.value)}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              >
                <option value="Cash">Cash</option>
                <option value="bKash">bKash</option>
                <option value="Nagad">Nagad</option>
                <option value="Bank">Bank Transfer</option>
              </select>
            </label>
            <button
              type="submit"
              className="min-h-[48px] rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet"
            >
              Confirm Payment
            </button>
          </form>
        </div>
      )}
    </AppShell>
  );
}
