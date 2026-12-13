import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Shield } from 'lucide-react';

export function SuperAdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('admin@mehediit.com');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/super-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !data.ok || !data.token) {
        setError(data.error || 'Login failed');
        return;
      }
      sessionStorage.setItem('pharmadesk_sa_token', data.token);
      navigate('/super-admin', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
      <form
        onSubmit={handleLogin}
        className="w-full max-w-md rounded-2xl border border-[#DDD6FE] bg-white p-6 shadow-md space-y-4"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#6D28D9] text-white">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">PharmaDesk Super-Admin</h1>
            <p className="text-xs text-slate-500">Mehedi IT Solution Platform Console</p>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Admin Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-[#DDD6FE] px-3 text-sm outline-none focus:border-[#6D28D9]"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full min-h-[44px] rounded-xl border border-[#DDD6FE] px-3 text-sm outline-none focus:border-[#6D28D9]"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full min-h-[46px] rounded-xl bg-[#6D28D9] text-sm font-bold text-white hover:bg-[#7C3AED] disabled:opacity-60"
        >
          {loading ? 'Signing in...' : 'Sign In to Platform Console'}
        </button>
      </form>
    </div>
  );
}
