import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Search, CloudDownload, Upload, X, Check, ChevronLeft, ChevronRight, PackagePlus, RefreshCw, Plus, AlertTriangle } from 'lucide-react';
import { db, makeCompositeKey } from '../db/localDb';
import { useApp } from '../context/AppContext';
import { enqueueSync } from '../lib/syncEngine';
import { refreshFastIndex, searchFast } from '../lib/fastSearch';
import { checkDuplicateMedicine } from '../lib/duplicateGuard';
import { mergeMedicineDataset, type MergeSummary } from '../lib/medicineImporter';
import { AppShell } from '../components/AppShell';
import type { Medicine } from '../types/models';

const PAGE_SIZE = 50;

function mapD1MedicineRow(r: Record<string, unknown>): Medicine {
  const piecesPerStrip = Number(r.pieces_per_strip ?? 10) || 10;
  const stripsPerBox = Number(r.strips_per_box ?? 10) || 10;
  const mrpPerStrip = Number(r.mrp_per_strip ?? 0) || 0;
  const mrpPerPiece = Number(r.mrp_per_piece ?? 0) || Number((mrpPerStrip / piecesPerStrip).toFixed(2));
  const tpPerStrip = Number(r.tp_per_strip ?? 0) || Number((mrpPerStrip * 0.85).toFixed(2));
  return {
    id: String(r.id ?? ''),
    compositeKey: String(r.composite_key ?? r.id ?? ''),
    brandName: String(r.brand_name ?? ''),
    genericName: String(r.generic_name ?? ''),
    strength: String(r.strength ?? ''),
    dosageForm: String(r.dosage_form ?? 'Tablet'),
    manufacturerName: String(r.manufacturer_name ?? ''),
    packSize: String(r.pack_size ?? '10x10'),
    piecesPerStrip,
    stripsPerBox,
    mrpPerStrip,
    mrpPerPiece,
    tpPerStrip,
    barcode: String(r.barcode ?? ''),
    rackLocation: String(r.rack_location ?? ''),
    reorderLevelStrips: Number(r.reorder_level_strips ?? 5),
    updatedAt: String(r.updated_at ?? new Date().toISOString()),
  };
}

export function MedicinesPage() {
  const navigate = useNavigate();
  const { currentStaff, hydrationProgress } = useApp();
  const canEditMrp = currentStaff?.role === 'owner' || currentStaff?.canEditMrp;

  const localMedicines = useLiveQuery(() => db.medicines.toArray(), [], []);
  const batches = useLiveQuery(() => db.batches.filter((b) => !b.isWrittenOff && b.qtyStrips > 0).toArray(), [], []);

  const [apiMedicines, setApiMedicines] = useState<Medicine[]>([]);
  const [query, setQuery] = useState('');
  const [companyFilter, setCompanyFilter] = useState('All');
  const [formFilter, setFormFilter] = useState('All');
  const [stockFilter, setStockFilter] = useState('All');
  const [page, setPage] = useState(1);

  const [editingMrp, setEditingMrp] = useState<Record<string, number>>({});
  const [savedId, setSavedId] = useState<string | null>(null);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeSummary, setMergeSummary] = useState<MergeSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const [selectedRowIdx, setSelectedRowIdx] = useState(0);
  const mrpRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [medexModalOpen, setMedexModalOpen] = useState(false);
  const [medexQuery, setMedexQuery] = useState('');
  const [medexSyncing, setMedexSyncing] = useState(false);
  const [medexResult, setMedexResult] = useState('');

  // + Add Medicine Modal with Duplicate Guard
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newBrand, setNewBrand] = useState('');
  const [newGeneric, setNewGeneric] = useState('');
  const [newStrength, setNewStrength] = useState('');
  const [newForm, setNewForm] = useState('Tablet');
  const [newMfg, setNewMfg] = useState('');
  const [newMrpPiece, setNewMrpPiece] = useState('1.20');

  const dupCheck = useMemo(
    () => checkDuplicateMedicine(newBrand, newStrength, newForm, newMfg),
    [newBrand, newStrength, newForm, newMfg]
  );

  // Instant API-first render if IndexedDB has < 100 medicines (frame-1 data before background hydration finishes)
  useEffect(() => {
    if (localMedicines.length >= 100) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/medicines?q=${encodeURIComponent(query.trim())}&limit=100`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { items?: Record<string, unknown>[] } | null) => {
          if (active && data?.items) {
            setApiMedicines(data.items.map(mapD1MedicineRow));
          }
        })
        .catch(() => undefined);
    }, 80);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [localMedicines.length, query]);

  const medicines = localMedicines.length >= 100 ? localMedicines : apiMedicines.length > 0 ? apiMedicines : localMedicines;

  const stockMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of batches) m.set(b.medicineId, (m.get(b.medicineId) || 0) + b.qtyStrips);
    return m;
  }, [batches]);

  const companies = useMemo(
    () => Array.from(new Set(medicines.map((m) => m.manufacturerName).filter(Boolean))).sort().slice(0, 120),
    [medicines]
  );
  const forms = useMemo(
    () => Array.from(new Set(medicines.map((m) => m.dosageForm).filter(Boolean))).sort(),
    [medicines]
  );

  const filtered = useMemo(() => {
    const q = query.trim();
    const baseList =
      q && localMedicines.length >= 100
        ? searchFast(q, 200).map((e) => e.medicine)
        : medicines;

    return baseList.filter((m) => {
      if (companyFilter !== 'All' && m.manufacturerName !== companyFilter) return false;
      if (formFilter !== 'All' && m.dosageForm !== formFilter) return false;
      const qty = stockMap.get(m.id) || 0;
      if (stockFilter === 'In Stock' && qty <= 0) return false;
      if (stockFilter === 'Low Stock' && (qty <= 0 || qty > m.reorderLevelStrips)) return false;
      if (!q || localMedicines.length >= 100) return true;
      const ql = q.toLowerCase();
      return (
        m.brandName.toLowerCase().includes(ql) ||
        m.genericName.toLowerCase().includes(ql) ||
        m.strength.toLowerCase().includes(ql) ||
        m.manufacturerName.toLowerCase().includes(ql) ||
        m.rackLocation.toLowerCase().includes(ql)
      );
    });
  }, [medicines, localMedicines.length, companyFilter, formFilter, stockFilter, query, stockMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  useEffect(() => {
    setPage(1);
    setSelectedRowIdx(0);
  }, [query, companyFilter, formFilter, stockFilter]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'SELECT');
      if (inInput) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedRowIdx((i) => Math.min(paginated.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedRowIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && paginated[selectedRowIdx] && canEditMrp) {
        e.preventDefault();
        const el = mrpRefs.current[paginated[selectedRowIdx].id];
        el?.focus();
        el?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paginated, selectedRowIdx, canEditMrp]);

  const saveMrp = async (med: Medicine) => {
    const nextMrp = editingMrp[med.id];
    if (nextMrp === undefined || Number.isNaN(nextMrp)) return;
    const updated: Medicine = {
      ...med,
      mrpPerStrip: nextMrp,
      mrpPerPiece: Number((nextMrp / Math.max(1, med.piecesPerStrip)).toFixed(2)),
      updatedAt: new Date().toISOString(),
    };
    await db.medicines.put(updated);
    await enqueueSync('medicine', updated.id, 'upsert', updated);
    setSavedId(med.id);
    setTimeout(() => setSavedId(null), 1500);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const summary = await mergeMedicineDataset(file.name, text);
      setMergeSummary(summary);
    } finally {
      setImporting(false);
    }
  };

  const handleCreateMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBrand.trim() || dupCheck.status === 'exact') return;
    const now = new Date().toISOString();
    const unitMrp = Number(newMrpPiece) || 0;
    const single = /syrup|suspension|drop|injection|cream|ointment|gel|inhaler|spray|solution/i.test(newForm);
    const pps = single ? 1 : 10;
    const spb = single ? 1 : 10;
    const stripMrp = Number((unitMrp * pps).toFixed(2));
    const med: Medicine = {
      id: `med-custom-${Date.now()}`,
      compositeKey: makeCompositeKey(newBrand, newStrength, newForm, newMfg || 'Custom'),
      brandName: newBrand.trim(),
      genericName: newGeneric.trim() || 'Unknown',
      strength: newStrength.trim(),
      dosageForm: newForm,
      manufacturerName: newMfg.trim() || 'Unknown',
      packSize: `${spb}x${pps}`,
      piecesPerStrip: pps,
      stripsPerBox: spb,
      mrpPerStrip: stripMrp,
      mrpPerPiece: unitMrp,
      tpPerStrip: Number((stripMrp * 0.85).toFixed(2)),
      barcode: '',
      rackLocation: '',
      reorderLevelStrips: 5,
      updatedAt: now,
    };
    await db.medicines.put(med);
    await enqueueSync('medicine', med.id, 'upsert', med);
    await refreshFastIndex();
    setAddModalOpen(false);
    setNewBrand('');
    setNewGeneric('');
    setNewStrength('');
    setNewMfg('');
  };

  const handleMedexCompanySync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!medexQuery.trim()) return;
    setMedexSyncing(true);
    setMedexResult('');
    try {
      const res = await fetch('/api/admin/sync-company', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: medexQuery.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; companyName?: string; syncedCount?: number; items?: Medicine[]; error?: string };
      if (!res.ok || !data.ok) {
        setMedexResult(data.error || 'Sync failed.');
      } else {
        if (Array.isArray(data.items) && data.items.length > 0) {
          await db.medicines.bulkPut(data.items);
          await refreshFastIndex();
        }
        setMedexResult(`Synced ${data.syncedCount ?? 0} brands for ${data.companyName} into D1 & IndexedDB!`);
      }
    } catch (err) {
      setMedexResult(err instanceof Error ? err.message : 'Network error');
    } finally {
      setMedexSyncing(false);
    }
  };

  return (
    <AppShell title="Medicine Master Catalog" titleBn="ওষুধের মাস্টার তালিকা">
      {/* Top Toolbar */}
      <section className="bg-surface-card border border-soft-border-purple rounded-lg p-4 shadow-sm flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] flex items-center">
          <Search className="w-5 h-5 text-muted-slate absolute left-3" />
          <input
            data-search-input="true"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Brand, Generic, Company, or Rack... [/ or Ctrl+K]"
            className="w-full min-h-[44px] pl-10 pr-3 rounded-md bg-surface border border-soft-border-purple text-body-md"
          />
        </div>
        <select
          value={companyFilter}
          onChange={(e) => setCompanyFilter(e.target.value)}
          className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple text-body-md max-w-[180px]"
        >
          <option value="All">All Companies</option>
          {companies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={formFilter}
          onChange={(e) => setFormFilter(e.target.value)}
          className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple text-body-md max-w-[150px]"
        >
          <option value="All">All Forms</option>
          {forms.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <select
          value={stockFilter}
          onChange={(e) => setStockFilter(e.target.value)}
          className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple text-body-md"
        >
          <option value="All">All Stock</option>
          <option value="In Stock">In Stock</option>
          <option value="Low Stock">Low Stock</option>
        </select>
        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="min-h-[44px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-vibrant-violet inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>Add Medicine</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMedexResult('');
            setMedexModalOpen(true);
          }}
          className="min-h-[44px] px-4 rounded-md bg-pale-lavender text-primary border border-soft-border-purple font-label text-label-md hover:bg-primary hover:text-on-primary inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Sync Company from MedEx</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMergeSummary(null);
            setMergeModalOpen(true);
          }}
          className="min-h-[44px] px-4 rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet inline-flex items-center gap-1.5"
        >
          <CloudDownload className="w-4 h-4" />
          <span>Import / Merge CSV</span>
        </button>
      </section>

      {/* Catalog Count & Pagination Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-body-md text-muted-slate px-1">
        <span className="tabular-nums">
          Showing <strong className="text-on-surface">{paginated.length}</strong> of{' '}
          <strong className="text-on-surface">{filtered.length.toLocaleString()}</strong> medicines
          {hydrationProgress
            ? ` (Hydrating offline DB: ${hydrationProgress.loaded.toLocaleString()}/${hydrationProgress.total.toLocaleString()})`
            : ''}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[36px] px-2.5 rounded-md bg-surface-card border border-soft-border-purple disabled:opacity-40 inline-flex items-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-label text-label-md text-on-surface tabular-nums px-2">
            Page {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-h-[36px] px-2.5 rounded-md bg-surface-card border border-soft-border-purple disabled:opacity-40 inline-flex items-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Data Table */}
      <section className="bg-surface-card border border-soft-border-purple rounded-lg shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-pale-lavender border-b border-soft-border-purple">
              <tr>
                <th className="px-4 py-2.5 font-label text-label-md text-primary">Brand & Strength</th>
                <th className="px-4 py-2.5 font-label text-label-md text-primary">Generic & Company</th>
                <th className="px-4 py-2.5 font-label text-label-md text-primary">Unit / Strip / Box</th>
                <th className="px-4 py-2.5 font-label text-label-md text-primary">Stock</th>
                <th className="px-4 py-2.5 font-label text-label-md text-primary">MRP / Strip</th>
                <th className="px-4 py-2.5 font-label text-label-md text-primary text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-soft-border-purple">
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted-slate">
                    No medicines found matching "{query}".
                  </td>
                </tr>
              ) : (
                paginated.map((m, rIdx) => {
                  const strips = stockMap.get(m.id) || 0;
                  const boxes = Math.floor(strips / Math.max(1, m.stripsPerBox));
                  const rem = Math.round(strips % Math.max(1, m.stripsPerBox));
                  const unitPrice = m.mrpPerPiece > 0 ? m.mrpPerPiece : Number((m.mrpPerStrip / Math.max(1, m.piecesPerStrip)).toFixed(2));
                  const stripPrice = m.mrpPerStrip > 0 ? m.mrpPerStrip : Number((unitPrice * Math.max(1, m.piecesPerStrip)).toFixed(2));
                  const boxPrice = Number((stripPrice * Math.max(1, m.stripsPerBox)).toFixed(2));
                  const mrpVal = editingMrp[m.id] ?? stripPrice;
                  const isRowSelected = rIdx === selectedRowIdx;

                  return (
                    <tr
                      key={m.id}
                      onClick={() => setSelectedRowIdx(rIdx)}
                      className={isRowSelected ? 'bg-pale-lavender/60' : 'hover:bg-pale-lavender/40'}
                    >
                      <td className="px-4 py-3">
                        <p className="font-title text-title-md text-on-surface">
                          {m.brandName} {m.strength}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-body-md text-muted-slate">{m.dosageForm}</span>
                          {m.rackLocation && (
                            <span className="px-1.5 py-0.5 rounded-sm bg-pale-lavender text-primary font-label text-[11px]">
                              {m.rackLocation}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-body text-body-md text-on-surface">{m.genericName}</p>
                        <p className="font-body text-body-md text-muted-slate">{m.manufacturerName}</p>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {unitPrice > 0 ? (
                          <div className="flex flex-col text-body-md">
                            <span className="font-label text-primary">Unit: ৳{unitPrice.toFixed(2)}</span>
                            <span className="text-muted-slate text-[13px]">
                              Strip: ৳{stripPrice.toFixed(2)} • Box: ৳{boxPrice.toFixed(0)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted-slate">Price on request</span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {strips <= m.reorderLevelStrips && strips > 0 ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-md">
                            {strips} Strips
                          </span>
                        ) : (
                          <span className="text-muted-slate">
                            {boxes} Box, {rem} Strip
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <input
                          ref={(el) => {
                            mrpRefs.current[m.id] = el;
                          }}
                          type="number"
                          step="0.5"
                          disabled={!canEditMrp}
                          value={mrpVal}
                          onChange={(e) => setEditingMrp((prev) => ({ ...prev, [m.id]: Number(e.target.value) }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void saveMrp(m);
                              (e.target as HTMLInputElement).blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="w-24 min-h-[36px] px-2 rounded-sm bg-surface border border-soft-border-purple font-title tabular-nums disabled:opacity-60"
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate(`/purchase?medicineId=${encodeURIComponent(m.id)}&mode=edit`)}
                            className="min-h-[36px] px-2.5 rounded-md bg-pale-lavender text-primary border border-soft-border-purple font-label text-label-md inline-flex items-center gap-1 hover:bg-primary hover:text-on-primary transition-colors"
                          >
                            <PackagePlus className="w-3.5 h-3.5" />
                            <span>Edit Stock</span>
                          </button>
                          {canEditMrp && (
                            <button
                              type="button"
                              onClick={() => void saveMrp(m)}
                              className="min-h-[36px] px-3 rounded-md bg-primary text-on-primary font-label text-label-md inline-flex items-center gap-1 hover:bg-vibrant-violet"
                            >
                              {savedId === m.id ? <Check className="w-4 h-4" /> : null}
                              <span>{savedId === m.id ? 'Saved' : 'Save'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add Medicine Modal with Fuzzy Duplicate Guard */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateMedicine}
            className="w-full max-w-md bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-3.5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-lg text-on-surface">Add New Medicine</h2>
              <button type="button" onClick={() => setAddModalOpen(false)} className="text-muted-slate">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Brand Name</span>
                <input
                  type="text"
                  required
                  value={newBrand}
                  onChange={(e) => setNewBrand(e.target.value)}
                  placeholder="e.g. Napa"
                  className="min-h-[42px] px-3 rounded-md bg-surface border border-soft-border-purple"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Strength</span>
                <input
                  type="text"
                  value={newStrength}
                  onChange={(e) => setNewStrength(e.target.value)}
                  placeholder="e.g. 500 mg"
                  className="min-h-[42px] px-3 rounded-md bg-surface border border-soft-border-purple"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Generic Name</span>
                <input
                  type="text"
                  value={newGeneric}
                  onChange={(e) => setNewGeneric(e.target.value)}
                  placeholder="e.g. Paracetamol"
                  className="min-h-[42px] px-3 rounded-md bg-surface border border-soft-border-purple"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Dosage Form</span>
                <select
                  value={newForm}
                  onChange={(e) => setNewForm(e.target.value)}
                  className="min-h-[42px] px-3 rounded-md bg-surface border border-soft-border-purple"
                >
                  <option>Tablet</option>
                  <option>Capsule</option>
                  <option>Syrup</option>
                  <option>Oral Suspension</option>
                  <option>Injection</option>
                  <option>Cream</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Manufacturer</span>
                <input
                  type="text"
                  value={newMfg}
                  onChange={(e) => setNewMfg(e.target.value)}
                  placeholder="e.g. Beximco"
                  className="min-h-[42px] px-3 rounded-md bg-surface border border-soft-border-purple"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Unit MRP (৳)</span>
                <input
                  type="number"
                  step="0.01"
                  value={newMrpPiece}
                  onChange={(e) => setNewMrpPiece(e.target.value)}
                  className="min-h-[42px] px-3 rounded-md bg-surface border border-soft-border-purple tabular-nums"
                />
              </label>
            </div>

            {dupCheck.status === 'exact' && (
              <div className="p-3 rounded-lg bg-pale-lavender border-2 border-primary text-primary flex flex-col gap-2">
                <p className="font-label text-label-md">
                  Already exists in catalog: {dupCheck.match.brandName} {dupCheck.match.strength} (
                  {dupCheck.match.manufacturerName})
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setAddModalOpen(false);
                    navigate(`/purchase?medicineId=${encodeURIComponent(dupCheck.match.id)}&mode=edit`);
                  }}
                  className="min-h-[36px] px-3 rounded-md bg-primary text-on-primary font-label text-label-md self-start"
                >
                  Click to Select & Update Stock/Price Instead
                </button>
              </div>
            )}

            {dupCheck.status === 'fuzzy' && (
              <div className="p-3 rounded-lg bg-warning-container text-on-warning-container flex flex-col gap-1.5">
                <p className="font-label text-label-md inline-flex items-center gap-1">
                  <AlertTriangle className="w-4 h-4" />
                  Did you mean one of these existing medicines?
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {dupCheck.suggestions.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setAddModalOpen(false);
                        navigate(`/purchase?medicineId=${encodeURIComponent(s.id)}&mode=edit`);
                      }}
                      className="px-2.5 py-1 rounded-md bg-surface-card border border-soft-border-purple font-label text-[12px] text-primary"
                    >
                      {s.brandName} {s.strength} ({s.manufacturerName})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={dupCheck.status === 'exact'}
              className="min-h-[46px] rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet disabled:opacity-40"
            >
              Save New Medicine
            </button>
          </form>
        </div>
      )}

      {/* Sync Company from MedEx Modal */}
      {medexModalOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleMedexCompanySync}
            className="w-full max-w-md bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-lg text-on-surface">Sync Company from MedEx</h2>
              <button type="button" onClick={() => setMedexModalOpen(false)} className="text-muted-slate">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">MedEx Company Name or /brands URL</span>
              <input
                type="text"
                required
                value={medexQuery}
                onChange={(e) => setMedexQuery(e.target.value)}
                placeholder="e.g. Benham or https://medex.com.bd/companies/107/benham-pharmaceuticals-ltd/brands"
                className="min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple"
              />
            </label>
            {medexResult && (
              <p className="p-3 rounded-md bg-pale-lavender text-primary font-label text-label-md">{medexResult}</p>
            )}
            <button
              type="submit"
              disabled={medexSyncing}
              className="min-h-[46px] rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet disabled:opacity-50"
            >
              {medexSyncing ? 'Fetching from MedEx...' : 'Sync Company Now'}
            </button>
          </form>
        </div>
      )}

      {/* GitHub Dataset Merge Modal */}
      {mergeModalOpen && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-title-lg text-on-surface">GitHub Medicine Dataset Merge</h2>
              <button type="button" onClick={() => setMergeModalOpen(false)} className="text-muted-slate">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="border-2 border-dashed border-soft-border-purple bg-pale-lavender rounded-lg p-6 text-center cursor-pointer hover:border-primary">
              <Upload className="w-8 h-8 text-primary mx-auto" />
              <p className="font-label text-label-lg text-primary mt-2">
                {importing ? 'Merging into IndexedDB...' : 'Select BD Medicine JSON / CSV File'}
              </p>
              <p className="font-body text-body-md text-muted-slate">
                Composite deduplication: Brand + Strength + Form + Company
              </p>
              <input type="file" accept=".csv,.json" onChange={handleFileUpload} className="hidden" />
            </label>
            {mergeSummary && (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-3 rounded-md bg-success-container text-on-success-container">
                  <p className="font-headline text-headline-md tabular-nums">+{mergeSummary.added}</p>
                  <p className="font-label text-label-md">New Added</p>
                </div>
                <div className="p-3 rounded-md bg-pale-lavender text-primary">
                  <p className="font-headline text-headline-md tabular-nums">{mergeSummary.duplicatesMerged}</p>
                  <p className="font-label text-label-md">Duplicates Merged</p>
                </div>
                <div className="p-3 rounded-md bg-warning-container text-on-warning-container">
                  <p className="font-headline text-headline-md tabular-nums">{mergeSummary.pricesUpdated}</p>
                  <p className="font-label text-label-md">Prices Updated</p>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => setMergeModalOpen(false)}
              className="w-full min-h-[48px] rounded-md bg-primary text-on-primary font-label text-label-lg hover:bg-vibrant-violet"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </AppShell>
  );
}
