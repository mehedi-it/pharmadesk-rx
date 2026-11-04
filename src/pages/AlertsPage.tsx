import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Share2, Trash2, RotateCcw } from 'lucide-react';
import { db } from '../db/localDb';
import { enqueueSync } from '../lib/syncEngine';
import { AppShell } from '../components/AppShell';
import type { Batch } from '../types/models';

export function AlertsPage() {
  const [tab, setTab] = useState<'expiring' | 'writeoff' | 'lowstock'>('expiring');
  const [windowDays, setWindowDays] = useState<30 | 60 | 90>(90);

  const medicines = useLiveQuery(() => db.medicines.toArray(), [], []);
  const batches = useLiveQuery(() => db.batches.toArray(), [], []);
  const manufacturers = useLiveQuery(() => db.manufacturers.toArray(), [], []);

  const medById = useMemo(() => new Map(medicines.map((m) => [m.id, m])), [medicines]);
  const nowMs = Date.now();

  const expiringBatches = useMemo(() => {
    return batches
      .filter((b) => !b.isWrittenOff && b.qtyStrips > 0)
      .map((b) => {
        const daysLeft = Math.ceil((new Date(b.expiryDate).getTime() - nowMs) / (1000 * 60 * 60 * 24));
        return { ...b, daysLeft, med: medById.get(b.medicineId) };
      })
      .filter((b) => b.daysLeft <= windowDays)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [batches, medById, nowMs, windowDays]);

  const writtenOffBatches = useMemo(
    () => batches.filter((b) => b.isWrittenOff).map((b) => ({ ...b, med: medById.get(b.medicineId) })),
    [batches, medById]
  );

  const lowStockByCompany = useMemo(() => {
    const stockMap = new Map<string, number>();
    for (const b of batches) {
      if (!b.isWrittenOff && b.qtyStrips > 0) {
        stockMap.set(b.medicineId, (stockMap.get(b.medicineId) || 0) + b.qtyStrips);
      }
    }
    const grouped = new Map<string, { brand: string; strength: string; current: number; reorder: number }[]>();
    for (const m of medicines) {
      const qty = stockMap.get(m.id) || 0;
      if (qty > 0 && qty <= m.reorderLevelStrips) {
        const arr = grouped.get(m.manufacturerName) || [];
        arr.push({ brand: m.brandName, strength: m.strength, current: qty, reorder: m.reorderLevelStrips });
        grouped.set(m.manufacturerName, arr);
      }
    }
    return Array.from(grouped.entries());
  }, [batches, medicines]);

  const handleWriteOff = async (batch: Batch, reason: string) => {
    const updated: Batch = {
      ...batch,
      isWrittenOff: true,
      writeOffReason: reason,
      updatedAt: new Date().toISOString(),
    };
    await db.batches.put(updated);
    await enqueueSync('batch', updated.id, 'upsert', updated);
  };

  const shareCompanyOrderOnWhatsApp = (
    company: string,
    items: { brand: string; strength: string; current: number; reorder: number }[]
  ) => {
    const mfg = manufacturers.find((m) => m.name === company);
    const lines = items
      .map((i) => `• ${i.brand} ${i.strength} (Stock: ${i.current} Strips — Order: 10 Box)`)
      .join('\n');
    const text = `*Purchase Order — ${company}*\n${lines}\n\nSent from PharmaDesk Rx`;
    const phone = mfg?.srPhone ? mfg.srPhone.replace(/[^\d]/g, '') : '';
    const url = phone
      ? `https://wa.me/88${phone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener');
  };

  return (
    <AppShell title="Inventory Alerts (Expiry & Low Stock)" titleBn="মেয়াদ ও স্বল্প স্টক">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Alert categories"
          className="grid grid-cols-3 p-1 rounded-md bg-pale-lavender border border-soft-border-purple gap-1 w-full max-w-3xl"
        >
          <button
            type="button"
            role="tab"
            onClick={() => setTab('expiring')}
            className={`min-h-[44px] px-3 rounded-sm font-label text-label-md ${
              tab === 'expiring' ? 'bg-primary text-on-primary' : 'text-muted-slate'
            }`}
          >
            Expiring Soon ({expiringBatches.length})
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setTab('writeoff')}
            className={`min-h-[44px] px-3 rounded-sm font-label text-label-md ${
              tab === 'writeoff' ? 'bg-primary text-on-primary' : 'text-muted-slate'
            }`}
          >
            Written-Off ({writtenOffBatches.length})
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setTab('lowstock')}
            className={`min-h-[44px] px-3 rounded-sm font-label text-label-md ${
              tab === 'lowstock' ? 'bg-primary text-on-primary' : 'text-muted-slate'
            }`}
          >
            Low Stock Reorder ({lowStockByCompany.length})
          </button>
        </div>

        {tab === 'expiring' && (
          <div className="flex gap-1">
            {([30, 60, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setWindowDays(d)}
                className={`min-h-[38px] px-3 rounded-full font-label text-label-md border ${
                  windowDays === d
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-card border-soft-border-purple text-muted-slate'
                }`}
              >
                {d} Days
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === 'expiring' && (
        <section className="bg-surface-card border border-soft-border-purple rounded-lg shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-pale-lavender border-b border-soft-border-purple">
                <tr>
                  <th className="px-4 py-2.5 font-label text-label-md text-primary">Medicine & Batch</th>
                  <th className="px-4 py-2.5 font-label text-label-md text-primary">Rack</th>
                  <th className="px-4 py-2.5 font-label text-label-md text-primary">Qty Remaining</th>
                  <th className="px-4 py-2.5 font-label text-label-md text-primary">Expiry Countdown</th>
                  <th className="px-4 py-2.5 font-label text-label-md text-primary text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-soft-border-purple">
                {expiringBatches.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted-slate">
                      No batches expiring within {windowDays} days.
                    </td>
                  </tr>
                ) : (
                  expiringBatches.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-3">
                        <p className="font-title text-title-md">
                          {b.med?.brandName} {b.med?.strength}
                        </p>
                        <p className="font-body text-body-md text-muted-slate tabular-nums">
                          Batch {b.batchNo} • {b.med?.manufacturerName}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        {b.med?.rackLocation && (
                          <span className="px-2 py-0.5 rounded-sm bg-pale-lavender text-primary font-label text-label-md">
                            {b.med.rackLocation}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">{b.qtyStrips} Strips</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-label text-label-md tabular-nums ${
                            b.daysLeft <= 0
                              ? 'bg-error-container text-on-error-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {b.daysLeft <= 0 ? 'Expired' : `${b.daysLeft} Days Left`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => void handleWriteOff(b, 'Returned to Supplier')}
                          className="min-h-[36px] px-3 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Return to Supplier</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleWriteOff(b, 'Expired / Damaged Write-Off')}
                          className="min-h-[36px] px-3 rounded-md bg-surface-card border border-soft-border-purple text-on-error-container font-label text-label-md inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Write-Off</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'writeoff' && (
        <section className="bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-3">
          {writtenOffBatches.length === 0 ? (
            <p className="text-muted-slate text-center py-6">No written-off or returned batches.</p>
          ) : (
            writtenOffBatches.map((b) => (
              <div
                key={b.id}
                className="p-3 rounded-md bg-surface border border-soft-border-purple flex items-center justify-between"
              >
                <div>
                  <p className="font-title text-title-md">
                    {b.med?.brandName} {b.med?.strength} (Batch {b.batchNo})
                  </p>
                  <p className="text-body-md text-muted-slate">
                    {b.writeOffReason} • {b.qtyStrips} Strips
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container font-label text-label-md">
                  Written Off
                </span>
              </div>
            ))
          )}
        </section>
      )}

      {tab === 'lowstock' && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {lowStockByCompany.length === 0 ? (
            <div className="col-span-2 bg-surface-card border border-soft-border-purple rounded-lg p-8 text-center text-muted-slate">
              All stocked items are above reorder levels.
            </div>
          ) : (
            lowStockByCompany.map(([company, items]) => (
              <article
                key={company}
                className="bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="font-title text-title-lg text-on-surface">{company}</h3>
                    <span className="px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container font-label text-label-md">
                      {items.length} Low
                    </span>
                  </div>
                  <ul className="mt-3 flex flex-col gap-1.5">
                    {items.map((item, i) => (
                      <li key={i} className="flex justify-between text-body-md">
                        <span>
                          {item.brand} {item.strength}
                        </span>
                        <span className="text-on-error-container font-label tabular-nums">{item.current} Strips</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => shareCompanyOrderOnWhatsApp(company, items)}
                  className="min-h-[44px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center justify-center gap-2 hover:bg-vibrant-violet"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Send Order to SR on WhatsApp</span>
                </button>
              </article>
            ))
          )}
        </section>
      )}
    </AppShell>
  );
}
