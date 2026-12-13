import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, PackagePlus, Wallet, Banknote, QrCode, Receipt, TrendingUp, Clock, AlertTriangle } from 'lucide-react';
import { db } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { AppShell } from '../components/AppShell';
import CancelApprovalQueue from '../components/CancelApprovalQueue';
import StaffCancelCard from '../components/StaffCancelCard';

export function DashboardPage() {
  const { currentStaff, lang } = useApp();
  const canViewProfit = currentStaff?.role === 'owner' || currentStaff?.canViewProfit;

  const sales = useLiveQuery(() => db.sales.toArray(), [], []);
  const batches = useLiveQuery(() => db.batches.filter((b) => !b.isWrittenOff && b.qtyStrips > 0).toArray(), [], []);
  const medicines = useLiveQuery(() => db.medicines.toArray(), [], []);
  const staffList = useLiveQuery(() => db.staff.toArray(), [], []);

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const todaySales = sales.filter((s) => s.createdAt.startsWith(todayPrefix) && s.status !== 'cancelled');
  const totalSalesAmt = todaySales.reduce((acc, s) => acc + s.grandTotal, 0);
  const cashAmt = todaySales.filter((s) => s.paymentMode === 'Cash').reduce((acc, s) => acc + s.paidAmount, 0);
  const bkashAmt = todaySales.filter((s) => s.paymentMode === 'bKash').reduce((acc, s) => acc + s.paidAmount, 0);
  const nagadAmt = todaySales.filter((s) => s.paymentMode === 'Nagad').reduce((acc, s) => acc + s.paidAmount, 0);
  const bakiAmt = todaySales.reduce((acc, s) => acc + s.dueAmount, 0);
  const bakiCount = todaySales.filter((s) => s.dueAmount > 0).length;
  const totalProfit = todaySales.reduce((acc, s) => acc + s.profit, 0);

  // Salesperson breakdown
  const salesByStaff = staffList.map((st) => {
    const sum = todaySales.filter((s) => s.staffId === st.id || s.staffName === st.name).reduce((a, b) => a + b.grandTotal, 0);
    const pct = totalSalesAmt > 0 ? Math.round((sum / totalSalesAmt) * 100) : 0;
    return { ...st, sum, pct };
  });

  // Expiring within 60 days
  const medById = new Map(medicines.map((m) => [m.id, m]));
  const nowMs = Date.now();
  const expiringSoon = batches
    .map((b) => {
      const daysLeft = Math.ceil((new Date(b.expiryDate).getTime() - nowMs) / (1000 * 60 * 60 * 24));
      return { ...b, daysLeft, med: medById.get(b.medicineId) };
    })
    .filter((b) => b.daysLeft <= 60)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 5);

  // Low stock grouped by company
  const stockByMed = new Map<string, number>();
  for (const b of batches) {
    stockByMed.set(b.medicineId, (stockByMed.get(b.medicineId) || 0) + b.qtyStrips);
  }
  const lowByCompany = new Map<string, string[]>();
  for (const m of medicines) {
    const qty = stockByMed.get(m.id) || 0;
    if (qty > 0 && qty <= m.reorderLevelStrips) {
      const list = lowByCompany.get(m.manufacturerName) || [];
      list.push(m.brandName);
      lowByCompany.set(m.manufacturerName, list);
    }
  }

  return (
    <AppShell
      title={lang === 'bn' ? 'দৈনিক ড্যাশবোর্ড' : 'Home / Daily Dashboard'}
      titleBn="দৈনিক ড্যাশবোর্ড"
    >
      {/* Hero Banner */}
      <section className="bg-gradient-to-r from-primary to-vibrant-violet text-on-primary rounded-xl p-6 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="font-label text-label-md text-primary-90">
            {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })} •{' '}
            {currentStaff?.shift || 'Counter Shift'}
          </p>
          <h2 className="font-headline text-display-lg-mobile lg:text-display-lg text-on-primary mt-1">
            Assalamu Alaikum, {currentStaff?.name || 'Mehedi'}
          </h2>
          <p className="font-bengali text-bengali-md text-primary-90 mt-1">আজকের বিক্রয়, বকেয়া ও স্টক সতর্কতা</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/pos"
            className="min-h-[44px] px-4 rounded-md bg-surface-card text-primary font-label text-label-lg inline-flex items-center gap-1.5 hover:bg-pale-lavender"
          >
            <Plus className="w-4 h-4" />
            <span>Open POS</span>
          </Link>
          <Link
            to="/purchase"
            className="min-h-[44px] px-4 rounded-md bg-primary-30 text-on-primary border border-soft-border-purple/40 font-label text-label-lg inline-flex items-center gap-1.5 hover:bg-primary-20"
          >
            <PackagePlus className="w-4 h-4" />
            <span>+ Stock-In</span>
          </Link>
          <Link
            to="/ledgers"
            className="min-h-[44px] px-4 rounded-md bg-primary-30 text-on-primary border border-soft-border-purple/40 font-label text-label-lg inline-flex items-center gap-1.5 hover:bg-primary-20"
          >
            <Wallet className="w-4 h-4" />
            <span>Collect Baki</span>
          </Link>
        </div>
      </section>

      {/* 4-Column KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <article className="bg-surface-card border border-soft-border-purple rounded-lg p-4 shadow-sm flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-muted-slate">Today's Sales</span>
            <span className="w-9 h-9 rounded-md bg-pale-lavender text-primary flex items-center justify-center">
              <Banknote className="w-5 h-5" />
            </span>
          </div>
          <div>
            <p className="font-headline text-headline-lg text-on-surface tabular-nums">
              ৳ {totalSalesAmt.toLocaleString('en-IN')}
            </p>
            <p className="font-body text-body-md text-on-success-container mt-0.5">
              {todaySales.length} invoices today
            </p>
          </div>
        </article>

        <article className="bg-surface-card border border-soft-border-purple rounded-lg p-4 shadow-sm flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-muted-slate">Cash vs. MFS</span>
            <span className="w-9 h-9 rounded-md bg-pale-lavender text-primary flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </span>
          </div>
          <div>
            <p className="font-title text-title-md text-on-surface tabular-nums">
              Cash: ৳ {cashAmt.toLocaleString('en-IN')}
            </p>
            <div className="flex flex-wrap gap-1 mt-1">
              <span className="px-1.5 py-0.5 rounded-sm bg-bkash text-on-bkash font-label text-label-md tabular-nums">
                bKash ৳{bkashAmt.toLocaleString('en-IN')}
              </span>
              <span className="px-1.5 py-0.5 rounded-sm bg-nagad text-on-nagad font-label text-label-md tabular-nums">
                Nagad ৳{nagadAmt.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </article>

        <article className="bg-surface-card border border-soft-border-purple rounded-lg p-4 shadow-sm flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-muted-slate">Today's Baki (Due)</span>
            <span className="w-9 h-9 rounded-md bg-error-container text-on-error-container flex items-center justify-center">
              <Receipt className="w-5 h-5" />
            </span>
          </div>
          <div>
            <p className="font-headline text-headline-lg text-on-error-container tabular-nums">
              ৳ {bakiAmt.toLocaleString('en-IN')}
            </p>
            <p className="font-body text-body-md text-muted-slate mt-0.5">{bakiCount} credit invoices</p>
          </div>
        </article>

        {canViewProfit ? (
          <article className="bg-surface-card border border-soft-border-purple rounded-lg p-4 shadow-sm flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-muted-slate">Net Profit (Owner)</span>
              <span className="w-9 h-9 rounded-md bg-success-container text-on-success-container flex items-center justify-center">
                <TrendingUp className="w-5 h-5" />
              </span>
            </div>
            <div>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums">
                ৳ {totalProfit.toLocaleString('en-IN')}
              </p>
              <p className="font-body text-body-md text-muted-slate mt-0.5">
                {totalSalesAmt > 0 ? `${((totalProfit / totalSalesAmt) * 100).toFixed(1)}% avg margin` : '0% margin'}
              </p>
            </div>
          </article>
        ) : (
          <article className="bg-pale-lavender border border-soft-border-purple rounded-lg p-4 shadow-sm flex flex-col justify-between gap-2">
            <span className="font-label text-label-md text-primary">Counter Mode</span>
            <p className="font-body text-body-md text-muted-slate">
              Profit & TP metrics are restricted to Owner PIN.
            </p>
          </article>
        )}
      </section>

      {/* Senior Cancel Approvals Queue */}
      <CancelApprovalQueue currentUser={currentStaff} />

      {/* 2-Column Main Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 flex flex-col gap-6">
          {/* Salesperson Progress */}
          <article className="bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-4">
            <h3 className="font-title text-title-lg text-on-surface">Salesperson-wise Daily Sales</h3>
            <div className="flex flex-col gap-3">
              {salesByStaff.map((st, idx) => (
                <div key={st.id} className="flex flex-col gap-1">
                  <div className="flex justify-between font-label text-label-lg">
                    <span>
                      {st.name} ({st.shift})
                    </span>
                    <span className="text-primary tabular-nums">
                      ৳ {st.sum.toLocaleString('en-IN')} ({st.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-3 rounded-full bg-pale-lavender overflow-hidden">
                    <div
                      className={`h-full rounded-full ${idx === 0 ? 'bg-primary' : idx === 1 ? 'bg-vibrant-violet' : 'bg-primary-80'}`}
                      style={{ width: `${Math.max(4, st.pct)}%` }}
                    />
                  </div>
                  <StaffCancelCard staffId={st.id} staffName={st.name} compact />
                </div>
              ))}
            </div>
          </article>

          {/* Low Stock by Company */}
          <article className="bg-surface-card border border-soft-border-purple rounded-lg shadow-sm overflow-hidden">
            <div className="p-4 border-b border-soft-border-purple flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-error" />
                <h3 className="font-title text-title-lg text-on-surface">Low Stock by Company</h3>
              </div>
              <Link to="/alerts" className="font-label text-label-md text-primary hover:underline">
                Open Reorder Hub
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-pale-lavender border-b border-soft-border-purple">
                  <tr>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary">Pharmaceutical Company</th>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary">Low Items</th>
                    <th className="px-4 py-2.5 font-label text-label-md text-primary text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-soft-border-purple">
                  {Array.from(lowByCompany.entries()).length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-muted-slate">
                        All stocked items are above reorder threshold.
                      </td>
                    </tr>
                  ) : (
                    Array.from(lowByCompany.entries()).map(([company, names]) => (
                      <tr key={company}>
                        <td className="px-4 py-3 font-title text-title-md">{company}</td>
                        <td className="px-4 py-3 font-body text-body-md text-muted-slate">
                          {names.slice(0, 3).join(', ')} ({names.length})
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            to="/alerts"
                            className="inline-flex items-center min-h-[36px] px-3 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-vibrant-violet"
                          >
                            Create Order
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </article>
        </div>

        {/* Right 35%: Expiring Within 60 Days */}
        <article className="lg:col-span-4 bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-warning" />
              <h3 className="font-title text-title-lg text-on-surface">Expiring Within 60 Days</h3>
            </div>
            <Link to="/alerts" className="font-label text-label-md text-primary hover:underline">
              View All
            </Link>
          </div>
          <div className="flex flex-col gap-2.5">
            {expiringSoon.length === 0 ? (
              <p className="text-body-md text-muted-slate">No batches expiring within 60 days.</p>
            ) : (
              expiringSoon.map((b) => (
                <div
                  key={b.id}
                  className="p-3 rounded-md bg-surface border border-soft-border-purple flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-title text-title-md">
                      {b.med?.brandName} {b.med?.strength}
                    </p>
                    <p className="font-body text-body-md text-muted-slate tabular-nums">
                      Batch {b.batchNo} • {b.qtyStrips} Strips
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full font-label text-label-md tabular-nums shrink-0 ${
                      b.daysLeft <= 0
                        ? 'bg-error-container text-on-error-container'
                        : 'bg-warning-container text-on-warning-container'
                    }`}
                  >
                    {b.daysLeft <= 0 ? 'Expired' : `${b.daysLeft} Days`}
                  </span>
                </div>
              ))
            )}
          </div>
        </article>
      </section>
    </AppShell>
  );
}
