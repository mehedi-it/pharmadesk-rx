import { db } from '../db/localDb';
import type { Medicine, UnitType } from '../types/models';

export interface FastMedEntry {
  id: string;
  medicine: Medicine;
  brandLower: string;
  genericLower: string;
  strengthLower: string;
  manufacturerLower: string;
  combinedLower: string;
  genericCombinedLower: string;
  barcodeLower: string;
  rackLower: string;
  stockStrips: number;
  popularityBoost: number;
  matchedBy?: 'brand' | 'generic' | 'barcode' | 'rack';
}

const POPULAR_BRANDS = new Set([
  'napa',
  'napa extend',
  'napa extra',
  'ace',
  'ace plus',
  'seclo',
  'sergel',
  'maxpro',
  'pantonix',
  'monas',
  'fexo',
  'zimmax',
  'finix',
  'tuska',
]);

let indexCache: FastMedEntry[] = [];
let indexLoaded = false;

export async function refreshFastIndex(): Promise<number> {
  const [meds, batches] = await Promise.all([
    db.medicines.toArray(),
    db.batches.filter((b) => !b.isWrittenOff && b.qtyStrips > 0).toArray(),
  ]);

  const stockMap = new Map<string, number>();
  for (const b of batches) {
    stockMap.set(b.medicineId, (stockMap.get(b.medicineId) || 0) + b.qtyStrips);
  }

  indexCache = meds.map((m) => {
    const brandLower = m.brandName.toLowerCase();
    const genericLower = m.genericName.toLowerCase();
    const strengthLower = m.strength.toLowerCase();
    const manufacturerLower = m.manufacturerName.toLowerCase();
    return {
      id: m.id,
      medicine: m,
      brandLower,
      genericLower,
      strengthLower,
      manufacturerLower,
      combinedLower: `${brandLower} ${strengthLower} ${manufacturerLower}`,
      genericCombinedLower: `${genericLower} ${strengthLower}`,
      barcodeLower: (m.barcode || '').toLowerCase(),
      rackLower: (m.rackLocation || '').toLowerCase(),
      stockStrips: stockMap.get(m.id) || 0,
      popularityBoost: POPULAR_BRANDS.has(brandLower) ? 40 : 0,
    };
  });
  indexLoaded = true;
  return indexCache.length;
}

export function isFastIndexLoaded(): boolean {
  return indexLoaded;
}

export function getFastIndexSize(): number {
  return indexCache.length;
}

export function getAllFastEntries(): FastMedEntry[] {
  return indexCache;
}

/**
 * < 1ms synchronous prefix + multi-token + generic ranking across 33,000+ medicines in RAM.
 */
export function searchFast(rawQuery: string, limit = 12): FastMedEntry[] {
  if (indexCache.length === 0) return [];
  const q = rawQuery.trim().toLowerCase();
  if (!q) return indexCache.slice(0, limit);

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: { score: number; entry: FastMedEntry }[] = [];

  for (let i = 0; i < indexCache.length; i++) {
    const e = indexCache[i];
    let score = 0;
    let matchedBy: FastMedEntry['matchedBy'] = 'brand';

    if (e.barcodeLower && e.barcodeLower === q) {
      score = 1000;
      matchedBy = 'barcode';
    } else if (e.brandLower === q) {
      score = 950;
      matchedBy = 'brand';
    } else if (e.brandLower.startsWith(q)) {
      score = 850 - Math.min(50, e.brandLower.length - q.length);
      matchedBy = 'brand';
    } else if (e.genericLower === q || e.genericLower.startsWith(q)) {
      score = 790 - Math.min(40, e.genericLower.length - q.length);
      matchedBy = 'generic';
    } else if (tokens.length > 1 && tokens.every((t) => e.combinedLower.includes(t))) {
      score = e.brandLower.startsWith(tokens[0]) ? 760 : 680;
      matchedBy = 'brand';
    } else if (tokens.length > 1 && tokens.every((t) => e.genericCombinedLower.includes(t))) {
      score = 650;
      matchedBy = 'generic';
    } else if (e.brandLower.includes(q)) {
      score = 600;
      matchedBy = 'brand';
    } else if (e.genericLower.includes(q)) {
      score = 520;
      matchedBy = 'generic';
    } else if (e.manufacturerLower.includes(q)) {
      score = 400;
      matchedBy = 'brand';
    } else if (e.rackLower && e.rackLower.includes(q)) {
      score = 350;
      matchedBy = 'rack';
    }

    if (score > 0) {
      if (e.stockStrips > 0) score += 35;
      score += e.popularityBoost;
      scored.push({ score, entry: { ...e, matchedBy } });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.entry);
}

export type ParsedPosCommand =
  | { kind: 'empty' }
  | { kind: 'quick_amount'; amount: number }
  | { kind: 'med_qty'; searchQuery: string; qty: number; unitType: UnitType; explicitQty: boolean };

function numberMatchesStrength(numStr: string, strengthLower: string): boolean {
  if (!strengthLower) return false;
  // Matches standalone number token inside strength e.g. "500" in "500 mg", "10" in "10 mg", "20" in "20 mg"
  const rx = new RegExp(`(?:^|[^0-9.])${numStr.replace('.', '\\.')}(?:[^0-9.]|$)`);
  return rx.test(strengthLower);
}

/**
 * Resolves single-line POS command using the top search candidate so strength numbers
 * like "napa 500" or "monas 10" are NOT mistaken for quantities.
 */
export function resolvePosCommand(raw: string, topEntry?: FastMedEntry): ParsedPosCommand {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'empty' };

  if (/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    const amount = Number(trimmed);
    if (amount > 0) return { kind: 'quick_amount', amount };
  }

  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    const m = last.match(/^(\d+(?:\.\d+)?)(p|s|b)?$/i);
    if (m) {
      const numStr = m[1];
      const qty = Number(numStr);
      const suffix = (m[2] || '').toLowerCase();

      // 1. Explicit unit suffix (e.g. 2s, 1b, 10p) ALWAYS means quantity
      if (suffix) {
        const unitType: UnitType = suffix === 'b' ? 'Box' : suffix === 's' ? 'Strip' : 'Piece';
        if (qty > 0) {
          return {
            kind: 'med_qty',
            searchQuery: parts.slice(0, -1).join(' '),
            qty,
            unitType,
            explicitQty: true,
          };
        }
      }

      // 2. Bare number at the end: if only 2 tokens (e.g. "napa 500") and it matches topEntry's strength, treat as strength!
      if (parts.length === 2 && topEntry && numberMatchesStrength(numStr, topEntry.strengthLower)) {
        return {
          kind: 'med_qty',
          searchQuery: trimmed,
          qty: 1,
          unitType: 'Piece',
          explicitQty: false,
        };
      }

      // 3. Otherwise (e.g. "napa 20" or "napa 500 10"), treat last token as quantity in Pieces
      if (qty > 0) {
        return {
          kind: 'med_qty',
          searchQuery: parts.slice(0, -1).join(' '),
          qty,
          unitType: 'Piece',
          explicitQty: true,
        };
      }
    }
  }

  return {
    kind: 'med_qty',
    searchQuery: trimmed,
    qty: 1,
    unitType: 'Piece',
    explicitQty: false,
  };
}

export function parsePosCommand(raw: string): ParsedPosCommand {
  return resolvePosCommand(raw);
}
