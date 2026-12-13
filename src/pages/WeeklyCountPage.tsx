import { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck } from 'lucide-react';
import { db } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { AppShell } from '../components/AppShell';
import { enqueueOp } from '../lib/syncEngine';

interface CountRow {
  batchId: string;
  medicineName: string;
  batchNo: string;
  systemStrips: number;
  valueTaka: number;
  countedStrips: string;
}

export function WeeklyCountPage() {
  const { currentStaff } = useApp();
  const [rows, setRows] = useState<CountRow[]>([]);
  const [doneMsg, setDoneMsg] = useState('');

  useEffect(() => {
    void (async () => {
      const [batches, meds] = await Promise.all([
        db.batches.filter((b) => !b.isWrittenOff && b.qtyStrips > 0).toArray(),
        db.medicines.toArray(),
      ]);
      const medMap = new Map(meds.map((m) => [m.id, m]));
      const ranked = batches
        .map((b) => {
          const m = medMap.get(b.medicineId);
          return {
            batchId: b.id,
            medicineName: m ? `${m.brandName} ${m.strength}` : b.medicineId,
            batchNo: b.batchNo,
            systemStrips: b.qtyStrips,
            valueTaka: b.qtyStrips * b.mrpPerStrip,
            countedStrips: String(b.qtyStrips),
          };
        })
        .sort((a, b) => b.valueTaka - a.valueTaka)
        .slice(0, 25); // Top 25 high-value items for a 10-minute weekly count
      setRows(ranked);
    })();
  }, []);

  const saveWeeklyCount = async () => {
    const now = new Date().toISOString();
    const staffId = currentStaff?.id || 'staff-owner';
    let adjusted = 0;

    for (const r of rows) {
      const physical = Number(r.countedStrips);
      if (Number.isNaN(physical) || physical === r.systemStrips) continue;
      const deltaStrips = Number((physical - r.systemStrips).toFixed(4));
      await db.batches.update(r.batchId, { qtyStrips: physical, updatedAt: now });
      await enqueueOp('stock_adjusted', staffId, {
        batchId: r.batchId,
        deltaStrips,
        reason: 'Weekly 10-Min Stock Count',
      });
      adjusted++;
    }

    setDoneMsg(`Weekly count saved! ${adjusted} item(s) adjusted via delta sync.`);
    setTimeout(() => setDoneMsg(''), 4000);
  };

  return (
    <AppShell title="Weekly 10-Min Stock Count" titleBn="সাপ্তাহিক স্টক গণনা">
      <div className="rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="h-6 w-6 text-[#6D28D9]" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">Top {rows.length} High-Value Items</h2>
              <p className="text-xs text-slate-500">
                Count physical strips on shelf; discrepancies sync as delta adjustments.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void saveWeeklyCount()}
            className="min-h-[44px] rounded-xl bg-[#6D28D9] px-5 text-sm font-bold text-white hover:bg-[#7C3AED]"
          >
            Save Weekly Count
          </button>
        </div>

        {doneMsg && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> {doneMsg}
          </div>
        )}

        <div className="divide-y divide-slate-100">
          {rows.map((r, idx) => (
            <div key={r.batchId} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-900">
                  {idx + 1}. {r.medicineName}
                </p>
                <p className="text-xs text-slate-500">
                  Batch: {r.batchNo} • System: {r.systemStrips} strips (৳{r.valueTaka.toFixed(0)})
                </p>
              </div>
              <input
                type="number"
                step="0.5"
                value={r.countedStrips}
                onChange={(e) => {
                  const val = e.target.value;
                  setRows((prev) => prev.map((x) => (x.batchId === r.batchId ? { ...x, countedStrips: val } : x)));
                }}
                className="w-24 min-h-[40px] rounded-lg border border-[#DDD6FE] px-2.5 text-center text-sm font-bold text-[#6D28D9] outline-none focus:border-[#6D28D9]"
              />
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
