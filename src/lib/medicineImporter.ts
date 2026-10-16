import { db, makeCompositeKey } from '../db/localDb';
import { enqueueSync } from './syncEngine';
import type { Medicine } from '../types/models';

export interface MergeSummary {
  added: number;
  duplicatesMerged: number;
  pricesUpdated: number;
}

interface RawRow {
  brand_name?: string;
  brandName?: string;
  name?: string;
  generic_name?: string;
  genericName?: string;
  generic?: string;
  strength?: string;
  dosage_form?: string;
  dosageForm?: string;
  form?: string;
  manufacturer?: string;
  manufacturer_name?: string;
  manufacturerName?: string;
  company?: string;
  pack_size?: string;
  packSize?: string;
  unit_mrp?: string | number;
  mrp?: string | number;
  mrp_per_strip?: string | number;
  price?: string | number;
  barcode?: string;
  rack_location?: string;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseRows(fileName: string, content: string): RawRow[] {
  if (fileName.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? parsed : [];
  }
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const rows: RawRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseCsvLine(lines[i]);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    rows.push(obj as unknown as RawRow);
  }
  return rows;
}

function parsePack(pack: string): { stripsPerBox: number; piecesPerStrip: number } {
  const m = pack.match(/(\d+)\s*[xX*]\s*(\d+)/);
  if (m) return { stripsPerBox: Math.max(1, Number(m[1])), piecesPerStrip: Math.max(1, Number(m[2])) };
  return { stripsPerBox: 10, piecesPerStrip: 10 };
}

export async function mergeMedicineDataset(fileName: string, content: string): Promise<MergeSummary> {
  const rows = parseRows(fileName, content);
  const existingAll = await db.medicines.toArray();
  const byKey = new Map<string, Medicine>(existingAll.map((m) => [m.compositeKey, m]));

  let added = 0;
  let duplicatesMerged = 0;
  let pricesUpdated = 0;
  const now = new Date().toISOString();
  const toSave: Medicine[] = [];

  for (const row of rows) {
    const brandName = (row.brand_name || row.brandName || row.name || '').trim();
    if (!brandName) continue;
    const genericName = (row.generic_name || row.genericName || row.generic || 'Unknown Generic').trim();
    const strength = (row.strength || '').trim();
    const dosageForm = (row.dosage_form || row.dosageForm || row.form || 'Tablet').trim();
    const manufacturerName = (row.manufacturer || row.manufacturer_name || row.manufacturerName || row.company || 'Unknown').trim();
    const packSize = (row.pack_size || row.packSize || '10x10').trim();
    const { stripsPerBox, piecesPerStrip } = parsePack(packSize);

    const stripPriceRaw = Number(String(row.mrp_per_strip ?? '').replace(/[^\d.]/g, ''));
    const unitPriceRaw = Number(String(row.unit_mrp ?? row.mrp ?? row.price ?? '0').replace(/[^\d.]/g, ''));
    const mrpPerStrip = stripPriceRaw > 0 ? stripPriceRaw : Number((unitPriceRaw * piecesPerStrip).toFixed(2));
    const mrpPerPiece = Number((mrpPerStrip / piecesPerStrip).toFixed(2));
    const tpPerStrip = Number((mrpPerStrip * 0.85).toFixed(2));

    const key = makeCompositeKey(brandName, strength, dosageForm, manufacturerName);
    const existing = byKey.get(key);

    if (existing) {
      duplicatesMerged++;
      if (mrpPerStrip > existing.mrpPerStrip) {
        const updated: Medicine = {
          ...existing,
          mrpPerStrip,
          mrpPerPiece,
          tpPerStrip,
          updatedAt: now,
        };
        byKey.set(key, updated);
        toSave.push(updated);
        pricesUpdated++;
      }
    } else {
      const created: Medicine = {
        id: `med-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        compositeKey: key,
        brandName,
        genericName,
        strength,
        dosageForm,
        manufacturerName,
        packSize,
        piecesPerStrip,
        stripsPerBox,
        mrpPerStrip,
        mrpPerPiece,
        tpPerStrip,
        barcode: (row.barcode || '').trim(),
        rackLocation: (row.rack_location || '').trim(),
        reorderLevelStrips: 5,
        updatedAt: now,
      };
      byKey.set(key, created);
      toSave.push(created);
      added++;
    }
  }

  if (toSave.length > 0) {
    await db.medicines.bulkPut(toSave);
    for (const m of toSave.slice(0, 100)) {
      await enqueueSync('medicine', m.id, 'upsert', m);
    }
  }

  return { added, duplicatesMerged, pricesUpdated };
}
