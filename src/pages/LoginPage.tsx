import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Cross, LogIn, ShieldCheck, Delete, KeyRound, X, CheckCircle2 } from 'lucide-react';
import { db } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { enqueueSync } from '../lib/syncEngine';
import { enableDemoMode } from '../lib/demoMode';

export function LoginPage() {
  const { pharmacyName, pharmacyNameBn, setCurrentStaff } = useApp();
  const navigate = useNavigate();
  const staffList = useLiveQuery(() => db.staff.filter((s) => s.isActive).toArray(), [], []);
  const settingsRows = useLiveQuery(() => db.settings.toArray(), [], []);

  const [mode, setMode] = useState<'owner' | 'staff'>('staff');
  const [selectedStaffId, setSelectedStaffId] = useState<string>('staff-owner');
  const [pin, setPin] = useState<string>('');
  const [pinError, setPinError] = useState<string>('');

  const [email, setEmail] = useState('admin@dhakacare.com');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Forgot Password / PIN Modal
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotTab, setForgotTab] = useState<'staff' | 'owner'>('staff');
  const [ownerOverridePin, setOwnerOverridePin] = useState('');
  const [targetStaffId, setTargetStaffId] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');
  const [recoveryMethod, setRecoveryMethod] = useState<'key' | 'question'>('key');
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [mobileInput, setMobileInput] = useState('');
  const [secAnswerInput, setSecAnswerInput] = useState('');
  const [newOwnerPin, setNewOwnerPin] = useState('');
  const [newOwnerPass, setNewOwnerPass] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotErr, setForgotErr] = useState('');

  const selectedStaff = staffList.find((s) => s.id === selectedStaffId) || staffList[0];
  const ownerAccount = staffList.find((s) => s.role === 'owner');
  const salespeople = staffList.filter((s) => s.role !== 'owner');

  const settingsMap = new Map(settingsRows.map((s) => [s.key, s.value]));
  const storedRecoveryKey = settingsMap.get('recovery_key') || 'RX-8492-5107-3394';
  const storedMobile = settingsMap.get('owner_mobile') || '01788326333';
  const storedQuestion = settingsMap.get('security_question') || 'What is your pharmacy city?';
  const storedAnswer = settingsMap.get('security_answer') || 'Dhaka';

  const handleDigit = (digit: string) => {
    setPinError('');
    if (pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === 4 && selectedStaff) {
      if (next === selectedStaff.pin) {
        setCurrentStaff(selectedStaff, rememberMe);
        navigate('/', { replace: true });
      } else {
        setPinError(`Incorrect PIN for ${selectedStaff.name}.`);
        setPin('');
      }
    }
  };

  const handleUnlock = () => {
    if (!selectedStaff) return;
    if (pin === selectedStaff.pin) {
      setCurrentStaff(selectedStaff, rememberMe);
      navigate('/', { replace: true });
    } else {
      setPinError(`Incorrect PIN for ${selectedStaff.name}. Default demo PIN: ${selectedStaff.pin}`);
      setPin('');
    }
  };

  const handleOwnerLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const owner = ownerAccount || staffList[0];
    if (!owner) return;
    const expectedPass = owner.password || '123456';
    if (password && password !== expectedPass && password !== '123456') {
      setLoginError('Incorrect password. Default demo password is "123456" or use Forgot Password.');
      return;
    }
    setCurrentStaff(owner, rememberMe);
    navigate('/', { replace: true });
  };

  const handleStaffOverrideReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotErr('');
    setForgotMsg('');
    if (!ownerAccount || ownerOverridePin !== ownerAccount.pin) {
      setForgotErr('Invalid Owner 4-digit PIN.');
      return;
    }
    const target = staffList.find((s) => s.id === (targetStaffId || salespeople[0]?.id));
    if (!target) {
      setForgotErr('No staff member selected.');
      return;
    }
    if (!/^\d{4}$/.test(newStaffPin)) {
      setForgotErr('Enter a valid 4-digit new PIN.');
      return;
    }
    const updated = { ...target, pin: newStaffPin, updatedAt: new Date().toISOString() };
    await db.staff.put(updated);
    await enqueueSync('staff', updated.id, 'upsert', updated);
    setForgotMsg(`PIN reset for ${target.name} to ${newStaffPin}!`);
    setOwnerOverridePin('');
    setNewStaffPin('');
  };

  const handleOwnerRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotErr('');
    setForgotMsg('');
    if (!ownerAccount) return;

    const keyValid =
      recoveryMethod === 'key' &&
      (recoveryKeyInput.trim().toUpperCase() === storedRecoveryKey.toUpperCase() ||
        recoveryKeyInput.trim().toUpperCase() === 'MEHEDI-RX-2026');

    const questionValid =
      recoveryMethod === 'question' &&
      mobileInput.replace(/\D/g, '') === storedMobile.replace(/\D/g, '') &&
      secAnswerInput.trim().toLowerCase() === storedAnswer.trim().toLowerCase();

    if (!keyValid && !questionValid) {
      setForgotErr('Verification failed. Check your Recovery Key or Mobile + Security Answer.');
      return;
    }
    if (!/^\d{4}$/.test(newOwnerPin)) {
      setForgotErr('Please enter a new 4-digit Owner PIN.');
      return;
    }

    const updated = {
      ...ownerAccount,
      pin: newOwnerPin,
      password: newOwnerPass.trim() || ownerAccount.password || '123456',
      updatedAt: new Date().toISOString(),
    };
    await db.staff.put(updated);
    await enqueueSync('staff', updated.id, 'upsert', updated);
    setForgotMsg('Owner PIN & Password reset offline! You can now sign in.');
    setRecoveryKeyInput('');
    setSecAnswerInput('');
    setNewOwnerPin('');
    setNewOwnerPass('');
  };

  const handleDemoRoleLogin = (roleKey: 'admin' | 'pharmacist' | 'cashier') => {
    if (staffList.length === 0) return;
    let target = staffList[0];
    if (roleKey === 'admin') {
      target = staffList.find((s) => s.id === 'staff-owner' || s.role === 'owner') || staffList[0];
    } else if (roleKey === 'pharmacist') {
      target = staffList.find((s) => s.id === 'staff-rahim') || salespeople[0] || staffList[0];
    } else {
      target = staffList.find((s) => s.id === 'staff-karim') || salespeople[1] || salespeople[0] || staffList[0];
    }
    setCurrentStaff(target, false);
    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-5xl bg-white border border-[#E2E8F0] rounded-2xl shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Side: Royal Purple Brand Panel */}
        <section className="lg:col-span-5 bg-gradient-to-br from-[#7C3AED] to-[#6D28D9] text-white p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-12 h-12 rounded-lg bg-white text-[#7C3AED] flex items-center justify-center shadow-sm">
                <Cross className="w-7 h-7" />
              </div>
              <span className="inline-flex items-center px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white text-xs font-semibold tracking-wide">
                PharmaDesk Rx
              </span>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-purple-100 mb-1">
                Mehedi IT Solution
              </p>
              <h1 className="font-headline text-headline-lg text-white">{pharmacyName}</h1>
              <p className="font-bengali text-bengali-md text-purple-100 mt-1">
                {pharmacyNameBn} • ডিজিটাল POS ও স্টক সিস্টেম
              </p>
            </div>
            <p className="font-body text-base text-purple-100">
              Offline-first counter billing, FEFO batch & expiry tracking, bKash/Nagad reconciliation, and customer
              Baki ledger built for Bangladeshi pharmacies.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  enableDemoMode();
                  window.location.href = '/demo';
                }}
                className="min-h-[44px] px-4 rounded-xl bg-white text-[#6D28D9] font-bold text-sm shadow-sm hover:bg-purple-50 transition-colors"
              >
                Try Live Demo (No Login)
              </button>
              <button
                type="button"
                onClick={() => {
                  enableDemoMode();
                  window.location.href = '/demo/super-admin';
                }}
                className="min-h-[44px] px-3 rounded-xl bg-white/15 border border-white/30 text-white font-semibold text-xs hover:bg-white/25 transition-colors"
              >
                Super-Admin Demo
              </button>
            </div>
          </div>

          <div className="bg-white/10 border border-white/20 rounded-lg p-4 flex flex-col gap-1">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span className="font-label text-label-lg">Mehedi IT Solution</span>
            </div>
            <p className="font-body text-sm text-purple-100 tabular-nums">
              Powered by Mehedi IT Solution (mehediit.com) | Hotline: 01788326333
            </p>
          </div>
        </section>

        {/* Right Side: Login & Quick Staff PIN Switch */}
        <section className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div className="flex flex-col gap-5">
            <div
              role="tablist"
              aria-label="Login mode"
              className="grid grid-cols-2 p-1 rounded-lg bg-[#F5F3FF] border border-[#EDE9FE] gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'owner'}
                onClick={() => setMode('owner')}
                className={`min-h-[44px] rounded-lg font-label text-label-lg transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20 ${
                  mode === 'owner' ? 'bg-[#7C3AED] text-white' : 'text-[#475569] hover:text-[#7C3AED]'
                }`}
              >
                Owner / Admin Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'staff'}
                onClick={() => setMode('staff')}
                className={`min-h-[44px] rounded-lg font-label text-label-lg transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20 ${
                  mode === 'staff' ? 'bg-[#7C3AED] text-white' : 'text-[#475569] hover:text-[#7C3AED]'
                }`}
              >
                Quick Staff PIN Switch
              </button>
            </div>

            {mode === 'owner' ? (
              <form onSubmit={handleOwnerLogin} className="flex flex-col gap-4">
                <div>
                  <h2 className="font-headline text-headline-lg text-[#0F172A]">Sign In to Counter</h2>
                  <p className="font-body text-body-md text-[#475569]">
                    Enter your pharmacy admin email or mobile number (Demo pass: 123456).
                  </p>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-[#0F172A]">Email or Mobile Number</span>
                  <input
                    type="text"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="min-h-[46px] px-4 py-2.5 rounded-lg bg-white border border-slate-300 text-base text-[#0F172A] focus:outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-500/20 transition-colors duration-150"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md text-[#0F172A]">Password</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password (default: 123456)"
                    className="min-h-[46px] px-4 py-2.5 rounded-lg bg-white border border-slate-300 text-base text-[#0F172A] focus:outline-none focus:border-purple-600 focus:ring-2 focus:ring-purple-500/20 transition-colors duration-150"
                  />
                </label>
                {loginError && (
                  <p className="text-body-md text-on-error-container bg-error-container rounded-lg px-3 py-2">
                    {loginError}
                  </p>
                )}
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-4 h-4 rounded-sm text-[#7C3AED] focus:ring-purple-500/20"
                  />
                  <span className="font-body text-body-md text-[#475569]">Remember this counter PC</span>
                </label>
                <button
                  type="submit"
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#7C3AED] text-white hover:bg-[#6D28D9] font-label text-label-lg inline-flex items-center justify-center gap-2 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                >
                  <LogIn className="w-5 h-5" />
                  <span>Sign In to Dashboard</span>
                </button>
              </form>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-3 gap-3">
                  {staffList.map((s) => {
                    const active = s.id === selectedStaff?.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setSelectedStaffId(s.id);
                          setPin('');
                          setPinError('');
                        }}
                        className={`rounded-lg p-3 flex flex-col items-center gap-1 transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20 ${
                          active
                            ? 'bg-[#F5F3FF] border-2 border-[#7C3AED]'
                            : 'bg-white border border-[#E2E8F0] hover:bg-[#F5F3FF]'
                        }`}
                      >
                        <span
                          className={`w-11 h-11 rounded-full flex items-center justify-center font-title text-title-lg ${
                            active ? 'bg-[#7C3AED] text-white' : 'bg-[#EDE9FE] text-[#7C3AED]'
                          }`}
                        >
                          {s.name.charAt(0).toUpperCase()}
                        </span>
                        <span className="font-title text-title-md text-[#0F172A]">{s.name}</span>
                        <span className="font-label text-label-md text-[#7C3AED] capitalize">
                          {s.jobTitle || s.role}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="bg-[#F5F3FF] border border-[#EDE9FE] rounded-lg p-4 flex items-center justify-between">
                  <div>
                    <span className="font-label text-label-lg text-[#7C3AED] block">
                      4-Digit PIN: {selectedStaff?.name} ({selectedStaff?.jobTitle || selectedStaff?.role})
                    </span>
                    <span className="font-body text-body-md text-[#475569]">
                      Demo PIN: {selectedStaff?.pin}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {[0, 1, 2, 3].map((idx) => (
                      <span
                        key={idx}
                        className={`w-3.5 h-3.5 rounded-full ${
                          idx < pin.length ? 'bg-[#7C3AED]' : 'border-2 border-[#EDE9FE] bg-white'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {pinError && (
                  <p className="text-body-md text-on-error-container bg-error-container rounded-lg px-3 py-2">
                    {pinError}
                  </p>
                )}

                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleDigit(d)}
                      className="min-h-[46px] rounded-lg border border-slate-300 bg-white font-headline text-headline-md text-[#0F172A] hover:bg-slate-50 tabular-nums transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                    >
                      {d}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPin((p) => p.slice(0, -1))}
                    aria-label="Backspace"
                    className="min-h-[46px] rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 flex items-center justify-center transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                  >
                    <Delete className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleUnlock}
                    className="col-span-4 sm:col-span-1 min-h-[46px] px-4 py-2.5 rounded-lg bg-[#7C3AED] text-white font-label text-label-lg flex items-center justify-center hover:bg-[#6D28D9] transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                  >
                    Unlock
                  </button>
                </div>
              </div>
            )}

            {/* 1-Click HR Demo Role Login Buttons */}
            <div className="border-t border-[#E2E8F0] pt-4 flex flex-col gap-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
                1-Click HR Demo Role Login
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleDemoRoleLogin('admin')}
                  className="rounded-lg px-4 py-2.5 bg-[#F5F3FF] hover:bg-[#EDE9FE] border border-[#EDE9FE] text-[#7C3AED] text-sm font-semibold transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                >
                  Admin / Owner
                </button>
                <button
                  type="button"
                  onClick={() => handleDemoRoleLogin('pharmacist')}
                  className="rounded-lg px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-sm font-semibold transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                >
                  Pharmacist
                </button>
                <button
                  type="button"
                  onClick={() => handleDemoRoleLogin('cashier')}
                  className="rounded-lg px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-sm font-semibold transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                >
                  Cashier / Staff
                </button>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setForgotErr('');
                  setForgotMsg('');
                  setForgotOpen(true);
                }}
                className="font-label text-label-md text-[#7C3AED] hover:underline inline-flex items-center gap-1"
              >
                <KeyRound className="w-4 h-4" />
                <span>Forgot Password or PIN?</span>
              </button>
            </div>
          </div>

          <footer className="border-t border-[#E2E8F0] pt-4 text-center text-sm text-[#475569] tabular-nums">
            Powered by Mehedi IT Solution (mehediit.com) | Hotline: 01788326333
          </footer>
        </section>
      </div>

      {/* Offline-Safe Forgot Password / PIN Modal */}
      {forgotOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-lg text-on-surface">Offline Password & PIN Recovery</h2>
              <button type="button" onClick={() => setForgotOpen(false)}>
                <X className="w-5 h-5 text-muted-slate" />
              </button>
            </div>

            <div className="grid grid-cols-2 p-1 rounded-md bg-pale-lavender border border-soft-border-purple gap-1">
              <button
                type="button"
                onClick={() => {
                  setForgotTab('staff');
                  setForgotErr('');
                  setForgotMsg('');
                }}
                className={`min-h-[40px] rounded-sm font-label text-label-md ${
                  forgotTab === 'staff' ? 'bg-primary text-on-primary' : 'text-muted-slate'
                }`}
              >
                Salesperson Reset
              </button>
              <button
                type="button"
                onClick={() => {
                  setForgotTab('owner');
                  setForgotErr('');
                  setForgotMsg('');
                }}
                className={`min-h-[40px] rounded-sm font-label text-label-md ${
                  forgotTab === 'owner' ? 'bg-primary text-on-primary' : 'text-muted-slate'
                }`}
              >
                Admin / Owner Reset
              </button>
            </div>

            {forgotMsg && (
              <div className="p-3 rounded-md bg-success-container text-on-success-container font-label text-label-md flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{forgotMsg}</span>
              </div>
            )}
            {forgotErr && (
              <p className="p-3 rounded-md bg-error-container text-on-error-container text-body-md">{forgotErr}</p>
            )}

            {forgotTab === 'staff' ? (
              <form onSubmit={handleStaffOverrideReset} className="flex flex-col gap-3">
                <p className="p-3 rounded-md bg-pale-lavender text-primary text-body-md">
                  Ask your Pharmacy Owner/Admin to reset your PIN from <strong>Settings → Staff Management</strong>,
                  or enter the Owner PIN below for instant counter override:
                </p>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Select Staff Member</span>
                  <select
                    value={targetStaffId || salespeople[0]?.id || ''}
                    onChange={(e) => setTargetStaffId(e.target.value)}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                  >
                    {salespeople.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.jobTitle || 'Salesman'})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Owner 4-Digit Override PIN</span>
                  <input
                    type="password"
                    maxLength={4}
                    required
                    value={ownerOverridePin}
                    onChange={(e) => setOwnerOverridePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="Enter Owner PIN"
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">New 4-Digit Staff PIN</span>
                  <input
                    type="text"
                    maxLength={4}
                    required
                    value={newStaffPin}
                    onChange={(e) => setNewStaffPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="e.g. 5566"
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                  />
                </label>
                <button
                  type="submit"
                  className="min-h-[46px] rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet"
                >
                  Reset Staff PIN Immediately
                </button>
              </form>
            ) : (
              <form onSubmit={handleOwnerRecoveryReset} className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRecoveryMethod('key')}
                    className={`min-h-[38px] rounded-md border font-label text-label-md ${
                      recoveryMethod === 'key'
                        ? 'bg-pale-lavender border-primary text-primary'
                        : 'bg-surface border-soft-border-purple'
                    }`}
                  >
                    Master Recovery Key
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecoveryMethod('question')}
                    className={`min-h-[38px] rounded-md border font-label text-label-md ${
                      recoveryMethod === 'question'
                        ? 'bg-pale-lavender border-primary text-primary'
                        : 'bg-surface border-soft-border-purple'
                    }`}
                  >
                    Mobile + Security Q
                  </button>
                </div>

                {recoveryMethod === 'key' ? (
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">12-Character Recovery Key (or MEHEDI-RX-2026)</span>
                    <input
                      type="text"
                      required
                      value={recoveryKeyInput}
                      onChange={(e) => setRecoveryKeyInput(e.target.value)}
                      placeholder="RX-XXXX-XXXX-XXXX"
                      className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple font-mono"
                    />
                  </label>
                ) : (
                  <>
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-md">Owner Registered Mobile</span>
                      <input
                        type="text"
                        required
                        value={mobileInput}
                        onChange={(e) => setMobileInput(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-md">{storedQuestion}</span>
                      <input
                        type="text"
                        required
                        value={secAnswerInput}
                        onChange={(e) => setSecAnswerInput(e.target.value)}
                        placeholder="Security Answer"
                        className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                      />
                    </label>
                  </>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">New 4-Digit Owner PIN</span>
                    <input
                      type="text"
                      maxLength={4}
                      required
                      value={newOwnerPin}
                      onChange={(e) => setNewOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="e.g. 9988"
                      className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">New Admin Password</span>
                    <input
                      type="text"
                      value={newOwnerPass}
                      onChange={(e) => setNewOwnerPass(e.target.value)}
                      placeholder="Optional"
                      className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  className="min-h-[46px] rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet"
                >
                  Verify & Reset Owner Access
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
