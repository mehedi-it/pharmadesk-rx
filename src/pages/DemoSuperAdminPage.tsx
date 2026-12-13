import { useEffect } from 'react';
import { Activity, AlertTriangle, Shield } from 'lucide-react';
import { enableDemoMode } from '../lib/demoMode';

const FAKE_SHOPS = [
  { id: 'demo-1', code: 'DEMO-DHAKA', name: 'Demo Pharmacy Dhaka', plan: 'standard', status: 'active', devices: 2, writes: 412 },
  { id: 'demo-2', code: 'DEMO-MIRPUR', name: 'Sample Care Pharma', plan: 'lite', status: 'active', devices: 1, writes: 185 },
  { id: 'demo-3', code: 'DEMO-UTTARA', name: 'Test Health Store', plan: 'pro', status: 'grace', devices: 3, writes: 690 },
  { id: 'demo-4', code: 'DEMO-BANANI', name: 'Preview Meds Point', plan: 'lite', status: 'suspended', devices: 1, writes: 0 },
];

export function DemoSuperAdminPage() {
  useEffect(() => {
    enableDemoMode();
    let meta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
    }
    meta.content = 'noindex, nofollow';
  }, []);

  const totalWrites = FAKE_SHOPS.reduce((a, b) => a + b.writes, 0);
  const pct = Number(((totalWrites / 100_000) * 100).toFixed(2));

  return (
    <div className="min-h-screen bg-[#F8FAFC] p-4 lg:p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="rounded-xl bg-[#6D28D9] px-4 py-2.5 text-white text-xs font-bold flex flex-wrap items-center justify-between gap-2">
          <span>Demo Super-Admin (Read-Only) — Hard-coded sample data, zero connection to real shops</span>
          <a href="/demo" className="rounded-md bg-white text-[#6D28D9] px-3 py-1 font-bold">
            Open Demo POS
          </a>
        </div>

        <header className="flex items-center gap-3 rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#6D28D9] text-white">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">PharmaDesk Super-Admin (Demo Preview)</h1>
            <p className="text-xs text-slate-500">Read-only multi-tenant overview with sample pharmacy data</p>
          </div>
        </header>

        <section className="rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-[#6D28D9]" />
              <h2 className="text-base font-bold text-slate-900">Sample D1 Daily Write Meter</h2>
            </div>
            <span className="font-mono text-sm font-bold text-[#6D28D9]">
              {totalWrites.toLocaleString()} / 100,000 ({pct}%)
            </span>
          </div>
          <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-[#F5F3FF]">
            <div className="h-full rounded-full bg-[#6D28D9]" style={{ width: `${Math.max(3, pct)}%` }} />
          </div>
        </section>

        <section className="rounded-2xl border border-[#DDD6FE] bg-white p-5 shadow-sm overflow-x-auto">
          <h2 className="mb-3 text-base font-bold text-slate-900">Sample Pharmacies ({FAKE_SHOPS.length})</h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2 pr-3">Pharmacy</th>
                <th className="py-2 pr-3">Plan</th>
                <th className="py-2 pr-3">Billing</th>
                <th className="py-2 pr-3">Devices</th>
                <th className="py-2">Daily Writes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {FAKE_SHOPS.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-bold text-slate-900">{s.name}</div>
                    <div className="font-mono text-xs text-slate-500">{s.code}</div>
                  </td>
                  <td className="py-2.5 pr-3 capitalize">{s.plan}</td>
                  <td className="py-2.5 pr-3 capitalize">{s.status}</td>
                  <td className="py-2.5 pr-3 font-mono text-xs">{s.devices}</td>
                  <td className="py-2.5 font-mono text-xs">{s.writes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm flex items-center gap-2 text-xs text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Demo Super-Admin is strictly read-only. Mutations and real shop records are disabled.</span>
        </section>
      </div>
    </div>
  );
}
