import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Wallet } from 'lucide-react';
import { db } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { AppShell } from '../components/AppShell';
import { enqueueOp, enqueueSync } from '../lib/syncEngine';

type CashOutType = 'company' | 'expense' | 'withdrawal';

export function CashOutPage() {
  const { currentStaff } = useApp();
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], []);
  const [outType, setOutType] = useState<CashOutType>('company');
  const [supplierId, setSupplierId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!num || num <= 0) return;
    const now = new Date().toISOString();
    const staffId = currentStaff?.id || 'staff-owner';
    const staffName = currentStaff?.name || 'Owner';

    if (outType === 'company') {
      const sup = suppliers.find((s) => s.id === supplierId) || suppliers[0];
      if (sup) {
        const nextPaid = sup.totalPaid + num;
        const nextDue = Math.max(0, sup.currentDue - num);
        await db.suppliers.update(sup.id, { totalPaid: nextPaid, currentDue: nextDue, updatedAt: now });
        const tx = {
          id: `ltx-${Date.now()}`,
          partyType: 'supplier' as const,
          partyId: sup.id,
          partyName: sup.company || sup.name,
          txType: 'payment' as const,
          amount: num,
          paymentMode: 'Cash',
          note: note.trim() || 'Paid to Company (Cash-Out)',
          staffName,
          createdAt: now,
        };
        await db.ledger_transactions.put(tx);
        await enqueueSync('ledger_tx', tx.id, 'upsert', tx);
      }
    } else {
      const exp = {
        id: `exp-${Date.now()}`,
        category: outType === 'withdrawal' ? 'Owner Withdrawal' : 'Shop Expense',
        note: note.trim() || (outType === 'withdrawal' ? 'Owner Cash Withdrawal' : 'Daily Expense'),
        amount: num,
        staffName,
        createdAt: now,
      };
      await db.expenses.put(exp);
      await enqueueOp('expense_added', staffId, exp);
    }

    setAmount('');
    setNote('');
    setSavedMsg(`Saved ৳${num.toLocaleString('en-IN')}`);
    setTimeout(() => setSavedMsg(''), 2500);
  };

  return (
    <AppShell title="3-Tap Cash-Out" titleBn="ক্যাশ আউট">
      <div className="mx-auto max-w-xl rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5F3FF] text-[#6D28D9]">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Quick Cash-Out (3 Taps)</h2>
            <p className="text-xs text-slate-500">Record supplier payment, shop expense, or owner withdrawal</p>
          </div>
        </div>

        {/* Tap 1: Select Type */}
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'company', label: 'Paid to Company' },
              { id: 'expense', label: 'Expense' },
              { id: 'withdrawal', label: 'Owner Withdrawal' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setOutType(t.id)}
              className={`min-h-[48px] rounded-xl border px-2 py-2 text-xs font-bold transition-colors ${
                outType === t.id
                  ? 'border-[#6D28D9] bg-[#6D28D9] text-white'
                  : 'border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {outType === 'company' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Supplier / Company</label>
              <select
                value={supplierId || suppliers[0]?.id || ''}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full min-h-[46px] rounded-xl border border-[#DDD6FE] px-3 text-sm outline-none focus:border-[#6D28D9]"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.company || s.name} (Due: ৳{s.currentDue.toFixed(0)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Tap 2: Amount */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Amount (৳)</label>
            <input
              type="number"
              required
              min="1"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 2500"
              className="w-full min-h-[52px] rounded-xl border border-[#DDD6FE] px-4 text-xl font-bold text-[#6D28D9] outline-none focus:border-[#6D28D9]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Short Note (Optional)</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional reference or bill no..."
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-[#6D28D9]"
            />
          </div>

          {/* Tap 3: Confirm */}
          <button
            type="submit"
            className="w-full min-h-[52px] rounded-xl bg-[#6D28D9] text-base font-bold text-white hover:bg-[#7C3AED]"
          >
            Save Cash-Out
          </button>

          {savedMsg && (
            <div className="flex items-center justify-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> {savedMsg}
            </div>
          )}
        </form>
      </div>
    </AppShell>
  );
}
