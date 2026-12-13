import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, Eye, LogOut, Plus, Shield } from 'lucide-react';

interface ShopRow {
  id: string;
  shop_code: string;
  name: string;
  owner_phone?: string;
  plan: 'lite' | 'standard' | 'pro';
  billing_status: 'active' | 'grace' | 'suspended';
  trial_ends_at?: string;
  last_sync_at?: string;
  daily_writes: number;
  device_count: number;
  shop_features: string;
}

export function SuperAdminPage() {
  const navigate = useNavigate();
  const token = sessionStorage.getItem('pharmadesk_sa_token');
  const [shops, setShops] = useState<ShopRow[]>([]);
  const [usage, setUsage] = useState({ totalDailyWrites: 0, d1WriteLimit: 100000, writePct: 0, warning70Pct: false });
  const [deadLetters, setDeadLetters] = useState<Array<Record<string, unknown>>>([]);
  const [supportView, setSupportView] = useState<Record<string, unknown> | null>(null);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newPlan, setNewPlan] = useState<'lite' | 'standard' | 'pro'>('lite');

  const loadAll = async () => {
    if (!token) {
      navigate('/super-admin/login', { replace: true });
      return;
    }
    const headers = { Authorization: `Bearer ${token}` };
    const [sRes, dRes] = await Promise.all([
      fetch('/api/super-admin/shops', { headers }),
      fetch('/api/super-admin/dead-letters', { headers }),
    ]);
    if (sRes.status === 401 || sRes.status === 403) {
      navigate('/super-admin/login', { replace: true });
      return;
    }
    const sJson = (await sRes.json()) as { shops?: ShopRow[]; usage?: typeof usage };
    const dJson = (await dRes.json()) as { items?: Array<Record<string, unknown>> };
    setShops(sJson.shops || []);
    if (sJson.usage) setUsage(sJson.usage);
    setDeadLetters(dJson.items || []);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const updateShop = async (id: string, patch: Record<string, unknown>) => {
    if (!token) return;
    await fetch(`/api/super-admin/shops/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(patch),
    });
    await loadAll();
  };

  const createShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !newName.trim() || !newCode.trim()) return;
    await fetch('/api/super-admin/shops', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: newName, shopCode: newCode, plan: newPlan }),
    });
    setNewName('');
    setNewCode('');
    await loadAll();
  };

  const openSupportView = async (id: string) => {
    if (!token) return;
    const res = await fetch(`/api/super-admin/shops/${id}/support-view`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as Record<string, unknown>;
    setSupportView(data);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] p-4 lg:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#6D28D9] text-white">
              <Shield className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">PharmaDesk Rx — Super-Admin Console</h1>
              <p className="text-xs text-slate-500">Multi-Tenant SaaS Control • Cloudflare Free-Tier Monitor</p>
            </div>
          </div>
          <button
            onClick={() => {
              sessionStorage.removeItem('pharmadesk_sa_token');
              navigate('/super-admin/login', { replace: true });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6FE] px-4 py-2 text-sm font-semibold text-[#6D28D9] hover:bg-[#F5F3FF]"
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </header>

        {/* Free-Tier Usage Meter */}
        <section
          className={`rounded-2xl border p-5 shadow-sm ${
            usage.warning70Pct ? 'border-rose-300 bg-rose-50' : 'border-[#DDD6FE] bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-[#6D28D9]" />
              <h2 className="text-base font-bold text-slate-900">Cloudflare D1 Free-Tier Daily Write Meter</h2>
            </div>
            <span className="font-mono text-sm font-bold text-[#6D28D9]">
              {usage.totalDailyWrites.toLocaleString()} / {usage.d1WriteLimit.toLocaleString()} ({usage.writePct}%)
            </span>
          </div>
          <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-[#F5F3FF]">
            <div
              className={`h-full rounded-full ${usage.warning70Pct ? 'bg-rose-600' : 'bg-[#6D28D9]'}`}
              style={{ width: `${Math.min(100, Math.max(2, usage.writePct))}%` }}
            />
          </div>
          {usage.warning70Pct && (
            <p className="mt-2 text-xs font-bold text-rose-700">
              WARNING: Daily D1 writes exceeded 70% of the Cloudflare Free-Tier limit!
            </p>
          )}
        </section>

        {/* Create New Shop */}
        <form onSubmit={createShop} className="rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Pharmacy Name</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Bismillah Pharmacy"
              className="w-full min-h-[40px] rounded-lg border border-slate-200 px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Shop Code</label>
            <input
              type="text"
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase())}
              placeholder="BISMILLAH-01"
              className="w-full min-h-[40px] rounded-lg border border-slate-200 px-3 text-sm font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Plan</label>
            <select
              value={newPlan}
              onChange={(e) => setNewPlan(e.target.value as 'lite' | 'standard' | 'pro')}
              className="w-full min-h-[40px] rounded-lg border border-slate-200 px-3 text-sm"
            >
              <option value="lite">Lite</option>
              <option value="standard">Standard</option>
              <option value="pro">Pro</option>
            </select>
          </div>
          <button
            type="submit"
            className="min-h-[40px] rounded-lg bg-[#6D28D9] px-4 text-sm font-bold text-white inline-flex items-center justify-center gap-1.5 hover:bg-[#7C3AED]"
          >
            <Plus className="h-4 w-4" /> Add Shop
          </button>
        </form>

        {/* Shops Table */}
        <section className="rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm overflow-x-auto">
          <h2 className="mb-3 text-base font-bold text-slate-900">Registered Pharmacies ({shops.length})</h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 pr-3">Shop</th>
                <th className="py-2 pr-3">Plan</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Devices</th>
                <th className="py-2 pr-3">Writes</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shops.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-bold text-slate-900">{s.name}</div>
                    <div className="font-mono text-xs text-slate-500">{s.shop_code}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <select
                      value={s.plan}
                      onChange={(e) => void updateShop(s.id, { plan: e.target.value })}
                      className="rounded border border-[#DDD6FE] px-2 py-1 text-xs font-semibold"
                    >
                      <option value="lite">Lite</option>
                      <option value="standard">Standard</option>
                      <option value="pro">Pro</option>
                    </select>
                  </td>
                  <td className="py-2.5 pr-3">
                    <select
                      value={s.billing_status}
                      onChange={(e) => void updateShop(s.id, { billing_status: e.target.value })}
                      className="rounded border border-[#DDD6FE] px-2 py-1 text-xs font-semibold"
                    >
                      <option value="active">Active</option>
                      <option value="grace">Grace (7d)</option>
                      <option value="suspended">Suspended (RO)</option>
                    </select>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-xs">{s.device_count}</td>
                  <td className="py-2.5 pr-3 font-mono text-xs">{s.daily_writes}</td>
                  <td className="py-2.5 flex flex-wrap gap-1.5">
                    <button
                      onClick={() => {
                        const next = new Date(Date.now() + 14 * 86400_000).toISOString();
                        void updateShop(s.id, { trial_ends_at: next });
                      }}
                      className="rounded bg-[#F5F3FF] px-2 py-1 text-xs font-semibold text-[#6D28D9]"
                    >
                      +14d Trial
                    </button>
                    <button
                      onClick={() => void openSupportView(s.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700"
                    >
                      <Eye className="h-3 w-3" /> Support View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Dead Letters */}
        {deadLetters.length > 0 && (
          <section className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">Platform Sync Dead-Letters ({deadLetters.length})</h2>
            </div>
            <div className="space-y-2 max-h-60 overflow-auto">
              {deadLetters.map((d, i) => (
                <div key={i} className="rounded-lg bg-amber-50 p-2.5 text-xs">
                  <span className="font-mono font-bold">{String(d.shop_id)}</span> • {String(d.op_type)} •{' '}
                  <span className="text-rose-700">{String(d.error_reason)}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {supportView && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl space-y-3">
              <h3 className="text-base font-bold text-slate-900">Read-Only Support View (Audited)</h3>
              <pre className="max-h-72 overflow-auto rounded-lg bg-slate-50 p-3 text-xs">
                {JSON.stringify(supportView, null, 2)}
              </pre>
              <button
                onClick={() => setSupportView(null)}
                className="rounded-lg bg-[#6D28D9] px-4 py-2 text-xs font-bold text-white"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
