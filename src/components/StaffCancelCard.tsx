import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { getStaffCancelStats, type StaffCancelStats } from '../lib/cancelService';

interface Props {
  staffId: string;
  staffName: string;
  compact?: boolean;
}

export default function StaffCancelCard({ staffId, staffName, compact = false }: Props) {
  const [stats, setStats] = useState<StaffCancelStats | null>(null);

  useEffect(() => {
    void getStaffCancelStats(staffId).then(setStats);
  }, [staffId]);

  if (!stats) return null;

  const badgeColor =
    stats.cancelRatePct >= 10
      ? 'bg-rose-100 text-rose-700'
      : stats.cancelRatePct >= 4
        ? 'bg-amber-100 text-amber-700'
        : 'bg-emerald-100 text-emerald-700';

  return (
    <div className="rounded-xl border border-[#DDD6FE] bg-white p-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <AlertCircle className="h-4 w-4 text-[#6D28D9]" />
          <span className="text-xs font-bold text-slate-800">
            {compact ? `${staffName} — Cancel Requests` : 'Cancel Requests'}
          </span>
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${badgeColor}`}>
          Rate: {stats.cancelRatePct}%
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
        <div className="rounded-lg bg-[#F5F3FF] px-2.5 py-1.5">
          <span className="font-semibold text-slate-500">Today:</span>{' '}
          <span className="font-bold text-amber-700">{stats.today.pending}P</span> /{' '}
          <span className="font-bold text-emerald-700">{stats.today.approved}A</span> /{' '}
          <span className="font-bold text-rose-600">{stats.today.rejected}R</span>
        </div>
        <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
          <span className="font-semibold text-slate-500">Month:</span>{' '}
          <span className="font-bold text-amber-700">{stats.month.pending}P</span> /{' '}
          <span className="font-bold text-emerald-700">{stats.month.approved}A</span> /{' '}
          <span className="font-bold text-rose-600">{stats.month.rejected}R</span>
        </div>
      </div>

      {stats.recent5.length > 0 && (
        <div className="mt-2 divide-y divide-slate-100 border-t border-slate-100 pt-1">
          {stats.recent5.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 py-1 text-[11px]">
              <span className="font-mono font-semibold text-slate-700">{s.invoiceNo}</span>
              <span className="truncate text-slate-500">{s.cancelReason || '—'}</span>
              <span className="shrink-0 font-bold text-slate-800">৳{s.grandTotal.toFixed(0)}</span>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  s.status === 'cancel_pending'
                    ? 'bg-amber-100 text-amber-800'
                    : s.status === 'cancelled'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {s.status === 'cancel_pending' ? 'Pending' : s.status === 'cancelled' ? 'Approved' : 'Rejected'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
