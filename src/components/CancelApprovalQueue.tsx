import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { db } from '../db/localDb';
import { approveSaleCancel, rejectSaleCancel, verifySeniorPinOffline } from '../lib/cancelService';
import type { Sale, StaffMember } from '../types/models';

interface Props {
  currentUser: StaffMember | null;
  onChanged?: () => void;
}

export default function CancelApprovalQueue({ currentUser, onChanged }: Props) {
  const [pending, setPending] = useState<Sale[]>([]);
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [writeOffById, setWriteOffById] = useState<Record<string, boolean>>({});
  const [pinOverride, setPinOverride] = useState('');
  const [pinError, setPinError] = useState('');

  const isSenior =
    currentUser?.role === 'owner' ||
    (currentUser?.jobTitle === 'Manager' && Boolean(currentUser?.canApproveCancel));

  const load = async () => {
    const rows = await db.sales.filter((s) => s.status === 'cancel_pending').toArray();
    rows.sort((a, b) => (b.cancelRequestedAt || b.createdAt).localeCompare(a.cancelRequestedAt || a.createdAt));
    setPending(rows);
  };

  useEffect(() => {
    void load();
  }, []);

  const resolveApprover = async (): Promise<StaffMember | null> => {
    if (isSenior && currentUser) return currentUser;
    if (!pinOverride.trim()) {
      setPinError('Enter Owner/Manager 4-digit PIN to approve offline.');
      return null;
    }
    const senior = await verifySeniorPinOffline(pinOverride.trim());
    if (!senior) {
      setPinError('Invalid Senior PIN or lacks cancel approval permission.');
      return null;
    }
    setPinError('');
    return senior;
  };

  const handleApprove = async (saleId: string) => {
    const approver = await resolveApprover();
    if (!approver) return;
    await approveSaleCancel({
      saleId,
      approverId: approver.id,
      note: noteById[saleId],
      writeOff: Boolean(writeOffById[saleId]),
    });
    setPinOverride('');
    await load();
    onChanged?.();
  };

  const handleReject = async (saleId: string) => {
    const approver = await resolveApprover();
    if (!approver) return;
    await rejectSaleCancel({
      saleId,
      approverId: approver.id,
      note: noteById[saleId],
    });
    setPinOverride('');
    await load();
    onChanged?.();
  };

  if (pending.length === 0) return null;

  return (
    <div className="rounded-2xl border border-amber-300 bg-amber-50/60 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-amber-700" />
          <h3 className="text-base font-bold text-slate-900">
            Cancel Approvals Queue
          </h3>
          <span className="rounded-full bg-amber-600 px-2.5 py-0.5 text-xs font-bold text-white">
            {pending.length}
          </span>
        </div>

        {!isSenior && (
          <div className="flex items-center gap-2">
            <input
              type="password"
              maxLength={4}
              value={pinOverride}
              onChange={(e) => setPinOverride(e.target.value.replace(/\D/g, ''))}
              placeholder="Senior 4-digit PIN"
              className="w-36 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold outline-none focus:border-[#6D28D9]"
            />
          </div>
        )}
      </div>

      {pinError && <p className="mt-1 text-xs font-semibold text-rose-600">{pinError}</p>}

      <div className="mt-3 space-y-2.5">
        {pending.map((sale) => (
          <div key={sale.id} className="rounded-xl border border-[#DDD6FE] bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-sm font-bold text-[#6D28D9]">{sale.invoiceNo}</span>
                <span className="ml-2 text-sm font-bold text-slate-900">৳{sale.grandTotal.toFixed(2)}</span>
                <span className="ml-2 text-xs text-slate-500">by {sale.staffName}</span>
              </div>
              <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                Reason: {sale.cancelReason || 'Not specified'}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={noteById[sale.id] || ''}
                onChange={(e) => setNoteById((p) => ({ ...p, [sale.id]: e.target.value }))}
                placeholder="Optional approval/rejection note..."
                className="min-w-[180px] flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
              />
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(writeOffById[sale.id])}
                  onChange={(e) => setWriteOffById((p) => ({ ...p, [sale.id]: e.target.checked }))}
                />
                Write-off Damaged/Expired
              </label>
              <button
                onClick={() => void handleApprove(sale.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Reverse
              </button>
              <button
                onClick={() => void handleReject(sale.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
              >
                <XCircle className="h-3.5 w-3.5" /> Reject
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
