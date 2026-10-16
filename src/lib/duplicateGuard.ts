import { getAllFastEntries } from './fastSearch';
import { normalizeManufacturerKey, normalizeStrength } from './normalizer';
import type { Medicine } from '../types/models';

function normalizeStrengthStr(s: string): string {
  return normalizeStrength(s).toLowerCase().replace(/\s+/g, '');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : Math.min(prev, dp[j], dp[j - 1]) + 1;
      prev = temp;
    }
  }
  return dp[b.length];
}

export type DuplicateCheckResult =
  | { status: 'ok' }
  | { status: 'exact'; match: Medicine }
  | { status: 'fuzzy'; suggestions: Medicine[] };

export function checkDuplicateMedicine(
  brandName: string,
  strength = '',
  dosageForm = '',
  manufacturerName = ''
): DuplicateCheckResult {
  const bClean = brandName.trim().toLowerCase();
  if (!bClean || bClean.length < 2) return { status: 'ok' };

  const sClean = normalizeStrengthStr(strength);
  const fClean = dosageForm.trim().toLowerCase();
  const cClean = normalizeManufacturerKey(manufacturerName);

  const entries = getAllFastEntries();
  const fuzzyMatches: { dist: number; med: Medicine }[] = [];

  for (let i = 0; i < entries.length; i++) {
    const m = entries[i].medicine;
    const mBrand = m.brandName.trim().toLowerCase();
    const mStrength = normalizeStrengthStr(m.strength);
    const mForm = m.dosageForm.trim().toLowerCase();
    const mComp = normalizeManufacturerKey(m.manufacturerName);

    // Exact normalized match
    if (
      mBrand === bClean &&
      (!sClean || mStrength === sClean) &&
      (!fClean || mForm === fClean) &&
      (!cClean || mComp === cClean)
    ) {
      return { status: 'exact', match: m };
    }

    // Close spelling match (Levenshtein <= 2 on brand name)
    if (Math.abs(mBrand.length - bClean.length) <= 2) {
      const dist = levenshtein(mBrand, bClean);
      if (dist > 0 && dist <= 2) {
        fuzzyMatches.push({ dist, med: m });
      }
    }
  }

  if (fuzzyMatches.length > 0) {
    fuzzyMatches.sort((a, b) => a.dist - b.dist);
    return { status: 'fuzzy', suggestions: fuzzyMatches.slice(0, 4).map((f) => f.med) };
  }

  return { status: 'ok' };
}
