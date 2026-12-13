import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Download,
  Upload,
  RefreshCw,
  Smartphone,
  CheckCircle2,
  UserPlus,
  Trash2,
  KeyRound,
  ShieldCheck,
  Printer,
  X,
} from 'lucide-react';
import { db } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { enqueueSync, exportFullBackupJson, restoreFullBackupJson } from '../lib/syncEngine';
import { AppShell } from '../components/AppShell';
import type { StaffMember } from '../types/models';

function generateRecoveryKey(): string {
  const seg = () => String(Math.floor(1000 + Math.random() * 9000));
  return `RX-${seg()}-${seg()}-${seg()}`;
}

export function SettingsPage() {
  const {
    currentStaff,
    pharmacyName,
    address,
    phone,
    dgdaLicense,
    receiptWidth,
    lang,
    toggleLang,
    syncStatus,
    pendingCount,
    triggerSync,
    canInstallPwa,
    installPwa,
    shopPlan,
    setShopPlan,
    syncIntervalMinutes,
    setSyncIntervalMinutes,
    demoMode,
    showDemoDisabledToast,
  } = useApp();

  const isOwner = currentStaff?.role === 'owner';
  const staffList = useLiveQuery(() => db.staff.toArray(), [], []);
  const settingsRows = useLiveQuery(() => db.settings.toArray(), [], []);

  const [nameInput, setNameInput] = useState(pharmacyName);
  const [addressInput, setAddressInput] = useState(address);
  const [phoneInput, setPhoneInput] = useState(phone);
  const [dgdaInput, setDgdaInput] = useState(dgdaLicense);
  const [widthInput, setWidthInput] = useState<'58mm' | '80mm'>(receiptWidth);
  const [savedMsg, setSavedMsg] = useState('');

  // Add / Edit User Modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<StaffMember | null>(null);
  const [uName, setUName] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uJobTitle, setUJobTitle] = useState<'Manager' | 'Salesman'>('Salesman');
  const [uPin, setUPin] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uCanEditMrp, setUCanEditMrp] = useState(false);
  const [uCanGiveDiscount, setUCanGiveDiscount] = useState(true);
  const [uCanViewProfit, setUCanViewProfit] = useState(false);
  const [uCanDeleteInvoice, setUCanDeleteInvoice] = useState(false);

  // Admin Security & Recovery
  const settingsMap = new Map(settingsRows.map((s) => [s.key, s.value]));
  const [recoveryKey, setRecoveryKey] = useState(settingsMap.get('recovery_key') || 'RX-8492-5107-3394');
  const [ownerMobile, setOwnerMobile] = useState(settingsMap.get('owner_mobile') || '01788326333');
  const [secQuestion, setSecQuestion] = useState(settingsMap.get('security_question') || 'What is your pharmacy city?');
  const [secAnswer, setSecAnswer] = useState(settingsMap.get('security_answer') || 'Dhaka');
  const [printSlipOpen, setPrintSlipOpen] = useState(false);

  useEffect(() => {
    setNameInput(pharmacyName);
    setAddressInput(address);
    setPhoneInput(phone);
    setDgdaInput(dgdaLicense);
    setWidthInput(receiptWidth);
  }, [pharmacyName, address, phone, dgdaLicense, receiptWidth]);

  useEffect(() => {
    if (settingsRows.length > 0) {
      setRecoveryKey(settingsRows.find((s) => s.key === 'recovery_key')?.value || 'RX-8492-5107-3394');
      setOwnerMobile(settingsRows.find((s) => s.key === 'owner_mobile')?.value || '01788326333');
      setSecQuestion(settingsRows.find((s) => s.key === 'security_question')?.value || 'What is your pharmacy city?');
      setSecAnswer(settingsRows.find((s) => s.key === 'security_answer')?.value || 'Dhaka');
    }
  }, [settingsRows]);

  const showToast = (msg: string) => {
    setSavedMsg(msg);
    setTimeout(() => setSavedMsg(''), 3000);
  };

  const openAddUserModal = () => {
    setEditingUser(null);
    setUName('');
    setUPhone('');
    setUJobTitle('Salesman');
    setUPin(String(Math.floor(1000 + Math.random() * 9000)));
    setUPassword('123456');
    setUCanEditMrp(false);
    setUCanGiveDiscount(true);
    setUCanViewProfit(false);
    setUCanDeleteInvoice(false);
    setUserModalOpen(true);
  };

  const openEditUserModal = (st: StaffMember) => {
    setEditingUser(st);
    setUName(st.name);
    setUPhone(st.phone || '');
    setUJobTitle(st.jobTitle === 'Manager' ? 'Manager' : 'Salesman');
    setUPin(st.pin);
    setUPassword(st.password || '123456');
    setUCanEditMrp(st.canEditMrp);
    setUCanGiveDiscount(st.canGiveDiscount ?? true);
    setUCanViewProfit(st.canViewProfit);
    setUCanDeleteInvoice(st.canDeleteInvoice);
    setUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || !uName.trim() || !/^\d{4}$/.test(uPin)) return;
    const now = new Date().toISOString();
    const member: StaffMember = editingUser
      ? {
          ...editingUser,
          name: uName.trim(),
          phone: uPhone.trim(),
          jobTitle: editingUser.role === 'owner' ? 'Owner' : uJobTitle,
          pin: uPin,
          password: uPassword || editingUser.password || '123456',
          canEditMrp: uCanEditMrp,
          canGiveDiscount: uCanGiveDiscount,
          canViewProfit: uCanViewProfit,
          canDeleteInvoice: uCanDeleteInvoice,
          updatedAt: now,
        }
      : {
          id: `staff-${Date.now()}`,
          name: uName.trim(),
          phone: uPhone.trim(),
          role: 'salesperson',
          jobTitle: uJobTitle,
          pin: uPin,
          password: uPassword || '123456',
          shift: uJobTitle === 'Manager' ? 'Shift Manager' : 'Counter Sales',
          canEditMrp: uCanEditMrp,
          canGiveDiscount: uCanGiveDiscount,
          canViewProfit: uCanViewProfit,
          canDeleteInvoice: uCanDeleteInvoice,
          isActive: true,
          updatedAt: now,
        };

    await db.staff.put(member);
    await enqueueSync('staff', member.id, 'upsert', member);
    setUserModalOpen(false);
    showToast(`${member.name} saved and queued for D1 sync.`);
  };

  const toggleActive = async (st: StaffMember) => {
    if (!isOwner) return;
    const activeOwners = staffList.filter((s) => s.role === 'owner' && s.isActive);
    if (st.role === 'owner' && st.isActive && activeOwners.length <= 1) {
      showToast('Cannot deactivate the last active Owner account.');
      return;
    }
    const updated = { ...st, isActive: !st.isActive, updatedAt: new Date().toISOString() };
    await db.staff.put(updated);
    await enqueueSync('staff', updated.id, 'upsert', updated);
  };

  const resetPinAndPassword = async (st: StaffMember) => {
    if (!isOwner) return;
    const newPin = window.prompt(`Enter new 4-digit PIN for ${st.name}:`, st.pin);
    if (!newPin || !/^\d{4}$/.test(newPin)) return;
    const newPass = window.prompt(`Enter new login password for ${st.name} (leave as-is to keep):`, st.password || '123456');
    const updated = {
      ...st,
      pin: newPin,
      password: newPass || st.password || '123456',
      updatedAt: new Date().toISOString(),
    };
    await db.staff.put(updated);
    await enqueueSync('staff', updated.id, 'upsert', updated);
    showToast(`PIN & Password updated for ${st.name}.`);
  };

  const removeUser = async (st: StaffMember) => {
    if (!isOwner) return;
    const activeOwners = staffList.filter((s) => s.role === 'owner' && s.isActive);
    if (st.role === 'owner' && activeOwners.length <= 1) {
      showToast('Cannot delete the last active Owner account.');
      return;
    }
    if (!window.confirm(`Remove user "${st.name}"? Past sales invoices will remain intact.`)) return;
    await db.staff.delete(st.id);
    await enqueueSync('staff', st.id, 'delete', { id: st.id });
    showToast(`User "${st.name}" removed.`);
  };

  const saveSecuritySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    const now = new Date().toISOString();
    const entries = [
      { key: 'recovery_key', value: recoveryKey, updatedAt: now },
      { key: 'owner_mobile', value: ownerMobile, updatedAt: now },
      { key: 'security_question', value: secQuestion, updatedAt: now },
      { key: 'security_answer', value: secAnswer, updatedAt: now },
    ];
    await db.settings.bulkPut(entries);
    for (const item of entries) await enqueueSync('setting', item.key, 'upsert', item);
    showToast('Admin Security & Recovery settings saved.');
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const entries = [
      { key: 'pharmacyName', value: nameInput, updatedAt: now },
      { key: 'address', value: addressInput, updatedAt: now },
      { key: 'phone', value: phoneInput, updatedAt: now },
      { key: 'dgdaLicense', value: dgdaInput, updatedAt: now },
      { key: 'receiptWidth', value: widthInput, updatedAt: now },
    ];
    await db.settings.bulkPut(entries);
    for (const item of entries) await enqueueSync('setting', item.key, 'upsert', item);
    showToast('Pharmacy profile & thermal receipt settings saved.');
  };

  const handleDownloadBackup = async () => {
    if (demoMode) {
      showDemoDisabledToast();
      return;
    }
    const json = await exportFullBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pharmadesk-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (demoMode) {
      showDemoDisabledToast();
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await restoreFullBackupJson(text);
    showToast('Local database restored from backup!');
  };

  return (
    <AppShell title="Staff Management, Security & Settings" titleBn="স্টাফ ও সেটিংস">
      {savedMsg && (
        <div className="p-3.5 rounded-lg bg-success-container text-on-success-container font-label text-label-md flex items-center gap-2 no-print">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start no-print">
        {/* Left: Staff & Role Management + Admin Security */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          <section className="bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-title text-title-lg text-on-surface">Staff & Role Management</h2>
                <p className="text-body-md text-muted-slate">Add, edit permissions, reset PINs, or deactivate staff.</p>
              </div>
              {isOwner ? (
                <button
                  type="button"
                  onClick={openAddUserModal}
                  className="min-h-[42px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1.5 hover:bg-vibrant-violet"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>+ Add New User</span>
                </button>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-md">
                  Owner Only
                </span>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              {staffList.map((st) => (
                <div
                  key={st.id}
                  className={`p-3.5 rounded-lg border flex flex-col gap-2.5 ${
                    st.isActive
                      ? 'bg-surface border-soft-border-purple'
                      : 'bg-surface/50 border-soft-border-purple/60 opacity-70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-title text-title-md text-on-surface">{st.name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-pale-lavender text-primary font-label text-[12px]">
                          {st.jobTitle || (st.role === 'owner' ? 'Owner' : 'Salesman')}
                        </span>
                        {!st.isActive && (
                          <span className="px-2 py-0.5 rounded-full bg-error-container text-on-error-container font-label text-[12px]">
                            Inactive
                          </span>
                        )}
                      </div>
                      <p className="text-body-md text-muted-slate tabular-nums">
                        PIN: {isOwner ? st.pin : '••••'} {st.phone ? `• ${st.phone}` : ''}
                      </p>
                    </div>

                    {isOwner && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditUserModal(st)}
                          className="min-h-[34px] px-2.5 rounded-sm bg-surface-card border border-soft-border-purple text-primary font-label text-label-md hover:bg-pale-lavender"
                        >
                          Edit Role
                        </button>
                        <button
                          type="button"
                          onClick={() => void resetPinAndPassword(st)}
                          className="min-h-[34px] px-2.5 rounded-sm bg-pale-lavender text-primary font-label text-label-md inline-flex items-center gap-1"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Reset PIN</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleActive(st)}
                          className="min-h-[34px] px-2.5 rounded-sm bg-surface-card border border-soft-border-purple font-label text-label-md"
                        >
                          {st.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        {st.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => void removeUser(st)}
                            aria-label={`Remove ${st.name}`}
                            className="min-h-[34px] px-2 rounded-sm text-on-error-container hover:bg-error-container"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Admin Security & Recovery */}
          <form
            onSubmit={saveSecuritySettings}
            className="bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-primary" />
                <h2 className="font-title text-title-lg text-on-surface">Admin Security & Offline Recovery</h2>
              </div>
              <button
                type="button"
                onClick={() => setPrintSlipOpen(true)}
                className="min-h-[36px] px-3 rounded-md bg-pale-lavender text-primary font-label text-label-md inline-flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>Print Key Slip</span>
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">12-Character Master Recovery Key</span>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={recoveryKey}
                  className="flex-1 min-h-[44px] px-3 rounded-md bg-pale-lavender border border-soft-border-purple font-mono text-primary font-bold"
                />
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => setRecoveryKey(generateRecoveryKey())}
                    className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple font-label text-label-md hover:bg-pale-lavender"
                  >
                    Regenerate
                  </button>
                )}
              </div>
              <p className="text-[12px] text-muted-slate">
                Fallback factory code if unconfigured: <code className="font-mono">MEHEDI-RX-2026</code>
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Owner Registered Mobile</span>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={ownerMobile}
                  onChange={(e) => setOwnerMobile(e.target.value)}
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Security Question</span>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={secQuestion}
                  onChange={(e) => setSecQuestion(e.target.value)}
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className="flex-1 min-w-[180px] flex flex-col gap-1">
                <span className="font-label text-label-md">Security Answer</span>
                <input
                  type="text"
                  disabled={!isOwner}
                  value={secAnswer}
                  onChange={(e) => setSecAnswer(e.target.value)}
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                />
              </label>
              {isOwner && (
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-vibrant-violet"
                >
                  Save Security
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Right: Pharmacy Profile, Offline Sync & Backup, Mehedi IT Solution */}
        <div className="lg:col-span-6 flex flex-col gap-5">
          <form
            onSubmit={saveProfile}
            className="bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-3.5"
          >
            <h2 className="font-title text-title-lg text-on-surface">Pharmacy Profile & Receipt Setup</h2>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Pharmacy Name</span>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Address</span>
              <input
                type="text"
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Phone</span>
                <input
                  type="text"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">DGDA Drug License No.</span>
                <input
                  type="text"
                  value={dgdaInput}
                  onChange={(e) => setDgdaInput(e.target.value)}
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <span className="font-label text-label-md text-muted-slate">Thermal Printer:</span>
                {(['58mm', '80mm'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWidthInput(w)}
                    className={`min-h-[36px] px-4 rounded-full font-label text-label-md border ${
                      widthInput === w
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface border-soft-border-purple'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-vibrant-violet"
              >
                Save Profile
              </button>
            </div>
          </form>

          {/* Offline Sync, Backup & PWA Install */}
          <section className="bg-surface-card border border-soft-border-purple rounded-lg p-5 shadow-sm flex flex-col gap-3">
            <h2 className="font-title text-title-lg text-on-surface">Offline Sync, Backup & App Install</h2>
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-md bg-surface border border-soft-border-purple">
              <div>
                <p className="font-label text-label-lg">
                  Status: {syncStatus === 'offline' ? 'Offline Mode' : syncStatus === 'syncing' ? 'Syncing...' : 'Online & Synced'}
                </p>
                <p className="font-body text-body-md text-muted-slate tabular-nums">
                  {pendingCount} pending records in local sync queue
                </p>
              </div>
              <button
                type="button"
                onClick={() => void triggerSync()}
                className="min-h-[40px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Sync Now</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-md bg-[#F5F3FF] border border-[#DDD6FE]">
              <div>
                <label className="block font-label text-label-md text-slate-700 mb-1">Shop Plan / UI Mode</label>
                <select
                  value={shopPlan}
                  onChange={(e) => void setShopPlan(e.target.value as 'lite' | 'standard' | 'pro')}
                  className="w-full min-h-[40px] rounded-md border border-[#DDD6FE] bg-white px-3 text-sm font-semibold"
                >
                  <option value="lite">Lite Mode (Simple 4-Tab + Guest Sell)</option>
                  <option value="standard">Standard (Full + Baki & Reports)</option>
                  <option value="pro">Pro (Multi-Branch & Advanced)</option>
                </select>
              </div>
              <div>
                <label className="block font-label text-label-md text-slate-700 mb-1">Auto-Sync Interval</label>
                <select
                  value={syncIntervalMinutes}
                  onChange={(e) => void setSyncIntervalMinutes(Number(e.target.value) as 15 | 30 | 60)}
                  className="w-full min-h-[40px] rounded-md border border-[#DDD6FE] bg-white px-3 text-sm font-semibold"
                >
                  <option value={15}>Every 15 Minutes</option>
                  <option value={30}>Every 30 Minutes</option>
                  <option value={60}>Every 60 Minutes (Free-Tier Optimal)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link
                to="/weekly-count"
                className="min-h-[38px] px-3 rounded-md bg-pale-lavender text-primary font-label text-label-md inline-flex items-center"
              >
                Weekly 10-Min Stock Count
              </Link>
              <Link
                to="/cash-out"
                className="min-h-[38px] px-3 rounded-md bg-pale-lavender text-primary font-label text-label-md inline-flex items-center"
              >
                3-Tap Cash-Out
              </Link>
              <Link
                to="/dead-letters"
                className="min-h-[38px] px-3 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-label text-label-md inline-flex items-center"
              >
                Dead-Letter Ops
              </Link>
              <Link
                to="/super-admin/login"
                className="min-h-[38px] px-3 rounded-md bg-slate-100 text-slate-700 font-label text-label-md inline-flex items-center"
              >
                Super-Admin Portal
              </Link>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadBackup()}
                className="min-h-[42px] px-4 rounded-md bg-pale-lavender text-primary font-label text-label-md inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>Download JSON Backup</span>
              </button>
              <label className="min-h-[42px] px-4 rounded-md bg-surface border border-soft-border-purple text-on-surface font-label text-label-md inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Restore Backup</span>
                <input type="file" accept=".json" onChange={handleRestoreBackup} className="hidden" />
              </label>
              <button
                type="button"
                onClick={toggleLang}
                className="min-h-[42px] px-4 rounded-md bg-surface border border-soft-border-purple font-label text-label-md"
              >
                Language: {lang === 'en' ? 'English' : 'বাংলা'}
              </button>
              {canInstallPwa && (
                <button
                  type="button"
                  onClick={() => void installPwa()}
                  className="min-h-[42px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1.5"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>Install App</span>
                </button>
              )}
            </div>
          </section>

          {/* Mehedi IT Solution Support Card */}
          <section className="bg-pale-lavender border border-soft-border-purple rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-title text-title-lg text-primary">Developed by Mehedi IT Solution</h2>
              <p className="font-body text-body-md text-muted-slate tabular-nums">mehediit.com • 01788326333</p>
            </div>
            <div className="flex gap-2">
              <a
                href="https://mehediit.com"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center"
              >
                Visit Website
              </a>
              <a
                href="https://wa.me/8801788326333"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-md bg-surface-card border border-soft-border-purple text-primary font-label text-label-md inline-flex items-center"
              >
                WhatsApp Support
              </a>
            </div>
          </section>
        </div>
      </div>

      {/* Add / Edit User Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={handleSaveUser}
            className="w-full max-w-md bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-3.5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-title text-title-lg">{editingUser ? `Edit ${editingUser.name}` : 'Add New Staff User'}</h3>
              <button type="button" onClick={() => setUserModalOpen(false)}>
                <X className="w-5 h-5 text-muted-slate" />
              </button>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">Full Name</span>
              <input
                type="text"
                required
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                placeholder="e.g. Tariq"
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Mobile Number</span>
                <input
                  type="text"
                  value={uPhone}
                  onChange={(e) => setUPhone(e.target.value)}
                  placeholder="017XX-XXXXXX"
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Role</span>
                <select
                  disabled={editingUser?.role === 'owner'}
                  value={uJobTitle}
                  onChange={(e) => setUJobTitle(e.target.value as 'Manager' | 'Salesman')}
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                >
                  <option value="Salesman">Salesman</option>
                  <option value="Manager">Manager</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">4-Digit Quick PIN</span>
                <input
                  type="text"
                  required
                  maxLength={4}
                  pattern="\d{4}"
                  value={uPin}
                  onChange={(e) => setUPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Login Password</span>
                <input
                  type="text"
                  value={uPassword}
                  onChange={(e) => setUPassword(e.target.value)}
                  className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
                />
              </label>
            </div>

            <div className="border-t border-soft-border-purple pt-3 flex flex-col gap-2">
              <span className="font-label text-label-md text-primary">Permissions</span>
              <label className="flex items-center justify-between">
                <span className="text-body-md">Can Edit MRP</span>
                <input type="checkbox" checked={uCanEditMrp} onChange={(e) => setUCanEditMrp(e.target.checked)} className="w-5 h-5 text-primary rounded-sm" />
              </label>
              <label className="flex items-center justify-between">
                <span className="text-body-md">Can Give Discount</span>
                <input type="checkbox" checked={uCanGiveDiscount} onChange={(e) => setUCanGiveDiscount(e.target.checked)} className="w-5 h-5 text-primary rounded-sm" />
              </label>
              <label className="flex items-center justify-between">
                <span className="text-body-md">Can View Purchase Cost / Profit</span>
                <input type="checkbox" checked={uCanViewProfit} onChange={(e) => setUCanViewProfit(e.target.checked)} className="w-5 h-5 text-primary rounded-sm" />
              </label>
              <label className="flex items-center justify-between">
                <span className="text-body-md">Can Delete Invoice</span>
                <input type="checkbox" checked={uCanDeleteInvoice} onChange={(e) => setUCanDeleteInvoice(e.target.checked)} className="w-5 h-5 text-primary rounded-sm" />
              </label>
            </div>

            <button
              type="submit"
              className="min-h-[48px] rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet"
            >
              {editingUser ? 'Update User' : 'Create User'}
            </button>
          </form>
        </div>
      )}

      {/* Printable Recovery Key Slip Modal */}
      {printSlipOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-4">
            <div className="flex items-center justify-between no-print">
              <span className="font-title text-title-md">Recovery Key Slip ({receiptWidth})</span>
              <button type="button" onClick={() => setPrintSlipOpen(false)}>
                <X className="w-5 h-5 text-muted-slate" />
              </button>
            </div>
            <div
              id="thermal-receipt-print"
              style={{ '--receipt-width': receiptWidth } as React.CSSProperties}
              className="bg-surface border border-soft-border-purple rounded-md p-4 text-center flex flex-col gap-1.5"
            >
              <p className="font-title text-title-md uppercase">{pharmacyName}</p>
              <p className="font-label text-label-md">OWNER MASTER RECOVERY KEY</p>
              <hr className="border-soft-border-purple my-1" />
              <p className="font-mono text-title-lg font-bold tracking-wider">{recoveryKey}</p>
              <p className="text-body-md text-muted-slate">Mobile: {ownerMobile}</p>
              <p className="text-body-md text-muted-slate">Q: {secQuestion}</p>
              <p className="text-[11px] text-muted-slate mt-2">
                Keep this slip safe. Mehedi IT Solution • 01788326333
              </p>
            </div>
            <button
              type="button"
              onClick={() => (demoMode ? showDemoDisabledToast() : window.print())}
              className="min-h-[44px] rounded-md bg-primary text-on-primary font-label text-label-lg inline-flex items-center justify-center gap-1.5 no-print"
            >
              <Printer className="w-4 h-4" />
              <span>Print Recovery Slip</span>
            </button>
          </div>
        </div>
      )}
    </AppShell>
  );
}
