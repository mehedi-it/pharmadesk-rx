import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, Printer } from 'lucide-react';
import { db } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { enqueueSync } from '../lib/syncEngine';
import { AppShell } from '../components/AppShell';
import CancelApprovalQueue from '../components/CancelApprovalQueue';
import { QUICK_CANCEL_REASONS, requestSaleCancel } from '../lib/cancelService';
import type { Sale } from '../types/models';

export function ReportsPage() {
  const { currentStaff, demoMode, showDemoDisabledToast } = useApp();
  const [category, setCategory] = useState('Tea / Snacks');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState<string>('');
  const [cancelTarget, setCancelTarget] = useState<Sale | null>(null);
  const [cancelReason, setCancelReason] = useState(QUICK_CANCEL_REASONS[0]);
  const [cancelNote, setCancelNote] = useState('');

  const sales = useLiveQuery(() => db.sales.toArray(), [], []);
  const saleItems = useLiveQuery(() => db.sale_items.toArray(), [], []);
  const expenses = useLiveQuery(() => db.expenses.toArray(), [], []);
  const ledgerTx = useLiveQuery(() => db.ledger_transactions.toArray(), [], []);
  const settings = useLiveQuery(() => db.settings.toArray(), [], []);

  const openingCash = Number(settings.find((s) => s.key === 'openingCash')?.value || 5000);
  const todayPrefix = new Date().toISOString().slice(0, 10);

  const cashSales = sales
    .filter((s) => s.createdAt.startsWith(todayPrefix) && s.paymentMode === 'Cash' && s.status !== 'cancelled')
    .reduce((a, b) => a + b.paidAmount, 0);

  const bakiCollected = ledgerTx
    .filter(
      (t) =>
        t.createdAt.startsWith(todayPrefix) &&
        t.partyType === 'customer' &&
        t.txType === 'payment' &&
        t.paymentMode === 'Cash'
    )
    .reduce((a, b) => a + b.amount, 0);

  const totalExpenses = expenses
    .filter((e) => e.createdAt.startsWith(todayPrefix))
    .reduce((a, b) => a + b.amount, 0);

  const expectedDrawer = openingCash + cashSales + bakiCollected - totalExpenses;

  const topMedicines = useMemo(() => {
    const map = new Map<string, number>();
    for (const si of saleItems) {
      map.set(si.medicineName, (map.get(si.medicineName) || 0) + si.stripsDeducted);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [saleItems]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!amt || amt <= 0 || !currentStaff) return;
    const exp = {
      id: `exp-${Date.now()}`,
      category,
      note: note.trim() || category,
      amount: amt,
      staffName: currentStaff.name,
      createdAt: new Date().toISOString(),
    };
    await db.expenses.put(exp);
    await enqueueSync('expense', exp.id, 'upsert', exp);
    setNote('');
    setAmount('');
  };

  const exportCsv = () => {
    if (demoMode) {
      showDemoDisabledToast();
      return;
    }
    const rows = [
      ['Invoice', 'Date', 'Customer', 'Staff', 'Payment Mode', 'Grand Total', 'Profit'],
      ...sales.map((s) => [
        s.invoiceNo,
        s.createdAt,
        s.customerName,
        s.staffName,
        s.paymentMode,
        String(s.grandTotal),
        String(s.profit),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pharmadesk-sales-${todayPrefix}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AppShell title="Daily Cash Book, Expenses & Reports" titleBn="দৈনিক ক্যাশ ও রিপোর্ট">
      {/* Top 5 Summary Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <article className="bg-surface-card border border-soft-border-purple rounded-lg p-4">
          <p className="font-label text-label-md text-muted-slate">Opening Cash</p>
          <p className="font-headline text-headline-md tabular-nums mt-1">৳ {openingCash.toLocaleString('en-IN')}</p>
        </article>
        <article className="bg-surface-card border border-soft-border-purple rounded-lg p-4">
          <p className="font-label text-label-md text-muted-slate">Cash Sales</p>
          <p className="font-headline text-headline-md text-on-success-container tabular-nums mt-1">
            +৳ {cashSales.toLocaleString('en-IN')}
          </p>
        </article>
        <article className="bg-surface-card border border-soft-border-purple rounded-lg p-4">
          <p className="font-label text-label-md text-muted-slate">Baki Collected</p>
          <p className="font-headline text-headline-md text-on-success-container tabular-nums mt-1">
            +৳ {bakiCollected.toLocaleString('en-IN')}
          </p>
        </article>
        <article className="bg-surface-card border border-soft-border-purple rounded-lg p-4">
          <p className="font-label text-label-md text-muted-slate">Total Expenses</p>
          <p className="font-headline text-headline-md text-on-error-container tabular-nums mt-1">
            -৳ {totalExpenses.toLocaleString('en-IN')}
          </p>
        </article>
        <article className="col-span-2 lg:col-span-1 bg-pale-lavender border border-primary rounded-lg p-4">
          <p className="font-label text-label-md text-primary">Expected Drawer</p>
          <p className="font-headline text-headline-md text-primary tabular-nums mt-1">
            ৳ {expectedDrawer.toLocaleString('en-IN')}
          </p>
        </article>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Petty Expenses */}
        <article className="lg:col-span-6 bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <h2 className="font-title text-title-lg text-on-surface">Daily Petty Expenses</h2>
          <form onSubmit={handleAddExpense} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="min-h-[44px] px-2.5 rounded-md bg-surface border border-soft-border-purple"
            >
              <option>Tea / Snacks</option>
              <option>Electricity</option>
              <option>Staff</option>
              <option>Transport</option>
              <option>Other</option>
            </select>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note..."
              className="min-h-[44px] px-2.5 rounded-md bg-surface border border-soft-border-purple"
            />
            <input
              type="number"
              min={1}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Amount ৳"
              className="min-h-[44px] px-2.5 rounded-md bg-surface border border-soft-border-purple tabular-nums"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-vibrant-violet"
            >
              Add Expense
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-pale-lavender border-b border-soft-border-purple">
                <tr>
                  <th className="px-3 py-2 font-label text-label-md text-primary">Category</th>
                  <th className="px-3 py-2 font-label text-label-md text-primary">Note</th>
                  <th className="px-3 py-2 font-label text-label-md text-primary text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-soft-border-purple">
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-3 py-2.5 font-label">{ex.category}</td>
                    <td className="px-3 py-2.5 text-muted-slate">{ex.note}</td>
                    <td className="px-3 py-2.5 text-right text-on-error-container tabular-nums">
                      ৳ {ex.amount.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>

        {/* Right: Top Medicines & Export */}
        <article className="lg:col-span-6 bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-title text-title-lg text-on-surface">Sales Summary & Export</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => (demoMode ? showDemoDisabledToast() : window.print())}
                className="min-h-[38px] px-3 rounded-md bg-pale-lavender text-primary font-label text-label-md inline-flex items-center gap-1"
              >
                <Printer className="w-4 h-4" />
                <span>Print PDF</span>
              </button>
              <button
                type="button"
                onClick={exportCsv}
                className="min-h-[38px] px-3 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1"
              >
                <Download className="w-4 h-4" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="font-title text-title-md text-on-surface">Top Selling Medicines</h3>
            {topMedicines.length === 0 ? (
              <p className="text-muted-slate">No sales recorded yet.</p>
            ) : (
              topMedicines.map(([name, strips]) => (
                <div
                  key={name}
                  className="p-3 rounded-md bg-surface border border-soft-border-purple flex justify-between"
                >
                  <span className="font-body text-body-md">{name}</span>
                  <span className="font-label text-primary tabular-nums">{strips} Strips</span>
                </div>
              ))
            )}
          </div>
        </article>
      </section>

      <CancelApprovalQueue currentUser={currentStaff} />

      <section className="bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-3">
        <h3 className="font-title text-title-lg text-on-surface">Recent Invoices & Cancel Requests</h3>
        <div className="divide-y divide-soft-border-purple/50">
          {sales
            .slice()
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 15)
            .map((s) => (
              <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-primary">{s.invoiceNo}</span>
                  <span className="ml-2 text-sm text-muted-slate">{s.customerName} • {s.staffName}</span>
                  {s.status === 'cancel_pending' && (
                    <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                      Cancel Pending ({s.cancelReason})
                    </span>
                  )}
                  {s.status === 'cancelled' && (
                    <span className="ml-2 rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                      Cancelled
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold tabular-nums">৳{s.grandTotal.toFixed(2)}</span>
                  {(!s.status || s.status === 'completed') && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelTarget(s);
                        setCancelReason(QUICK_CANCEL_REASONS[0]);
                        setCancelNote('');
                      }}
                      className="rounded-md border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      Request Cancel
                    </button>
                  )}
                </div>
              </div>
            ))}
        </div>
      </section>

      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Request Cancel: {cancelTarget.invoiceNo} (৳{cancelTarget.grandTotal.toFixed(2)})
            </h3>
            <p className="text-xs text-slate-500">
              Stock and cash remain unchanged until approved by Owner/Manager.
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_CANCEL_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setCancelReason(r)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold border ${
                    cancelReason === r
                      ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                      : 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={cancelNote}
              onChange={(e) => setCancelNote(e.target.value)}
              placeholder="Optional note..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#6D28D9]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
              >
                Close
              </button>
              <button
                type="button"
                onClick={async () => {
                  await requestSaleCancel({
                    saleId: cancelTarget.id,
                    reason: cancelNote.trim() ? `${cancelReason} — ${cancelNote.trim()}` : cancelReason,
                    staffId: currentStaff?.id || 'staff-sales',
                  });
                  setCancelTarget(null);
                }}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
              >
                Submit Cancel Request
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
