import { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';
import { db } from '../db/localDb';
import type { DeadLetterOp } from '../types/models';

export default function DeadLettersPage() {
  const [items, setItems] = useState<DeadLetterOp[]>([]);

  const load = async () => {
    const rows = await db.dead_letters.orderBy('createdAt').reverse().toArray();
    setItems(rows);
  };

  useEffect(() => {
    void load();
  }, []);

  const retryOp = async (dl: DeadLetterOp) => {
    await db.op_log.put({
      opId: dl.opId,
      shopId: dl.shopId,
      deviceId: dl.deviceId,
      staffId: dl.staffId,
      opType: dl.opType as never,
      payload: dl.payload,
      createdAt: dl.createdAt,
    });
    await db.dead_letters.delete(dl.id);
    await load();
  };

  const discardOp = async (id: string) => {
    await db.dead_letters.delete(id);
    await load();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 lg:p-6">
      <div className="flex items-center justify-between rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Sync Dead-Letter Ops</h1>
            <p className="text-sm text-slate-500">
              Rejected or malformed offline operations preserved safely without losing local data.
            </p>
          </div>
        </div>
        <span className="rounded-full bg-[#F5F3FF] px-3 py-1 text-sm font-semibold text-[#6D28D9]">
          {items.length} Failed
        </span>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-[#DDD6FE] bg-white p-8 text-center text-slate-500">
          No failed or rejected sync operations on this device.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((dl) => (
            <div key={dl.id} className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
                    {dl.opType}
                  </span>
                  <span className="ml-2 font-mono text-xs text-slate-500">{dl.opId}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void retryOp(dl)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#6D28D9] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Retry Sync
                  </button>
                  <button
                    onClick={() => void discardOp(dl.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Discard
                  </button>
                </div>
              </div>
              <p className="mt-2 text-sm font-medium text-rose-700">Reason: {dl.errorReason}</p>
              <pre className="mt-2 max-h-32 overflow-auto rounded-lg bg-slate-50 p-2 text-xs text-slate-700">
                {dl.payload}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
