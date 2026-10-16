/**
 * Canonical pharmaceutical normalizer shared across ETL, IndexedDB, FastSearch, and DuplicateGuard.
 */

export function cleanSpaces(s: string): string {
  return s.replace(/\s+/g, ' ').trim().replace(/[,;]+$/, '').trim();
}

/**
 * Enforces single space between numbers and units:
 * "500mg" -> "500 mg", "120mg/5ml" -> "120 mg/5 ml", "80mg/ml" -> "80 mg/ml",
 * "500mcg" -> "500 mcg", "1gm" -> "1 gm", "20000iu" -> "20000 IU", "0.5 %" -> "0.5%"
 */
export function normalizeStrength(raw: string): string {
  let s = cleanSpaces(raw);
  if (!s) return '';
  s = s.replace(/(\d)\s*(mg|ml|mcg|gm|g|iu)\b/gi, (_, d: string, u: string) => {
    const unit = u.toLowerCase() === 'iu' ? 'IU' : u.toLowerCase();
    return `${d} ${unit}`;
  });
  s = s.replace(/\s*\/\s*/g, '/');
  s = s.replace(/(\d)\s+%/g, '$1%');
  s = s.replace(/\s*\+\s*/g, '+');
  return cleanSpaces(s);
}

/**
 * Strips trailing strength if accidentally appended to brand_name:
 * ("Napa 500mg", "") -> { brandName: "Napa", strength: "500 mg" }
 */
export function normalizeBrandAndStrength(
  rawBrand: string,
  rawStrength: string
): { brandName: string; strength: string } {
  let brand = cleanSpaces(rawBrand);
  let strength = normalizeStrength(rawStrength);

  if (!strength) {
    const m = brand.match(/^(.*?)\s+(\d+(?:\.\d+)?\s*(?:mg|ml|mcg|gm|g|iu|%)(?:\/\d*\s*(?:mg|ml|mcg|gm|g))?)$/i);
    if (m && m[1].trim()) {
      brand = cleanSpaces(m[1]);
      strength = normalizeStrength(m[2]);
    }
  }

  return { brandName: brand, strength };
}

export function normalizeManufacturerKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.,'"]/g, ' ')
    .replace(
      /\b(the|pharmaceuticals?|pharma|laboratories|laboratory|lab|limited|ltd|plc|inc|corp|pvt|private|co|company|bangladesh|bd)\b/g,
      ' '
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function makeCanonicalKey(
  brandName: string,
  strength: string,
  dosageForm: string,
  manufacturerName: string
): string {
  const { brandName: b, strength: s } = normalizeBrandAndStrength(brandName, strength);
  return [
    slugify(b),
    slugify(s),
    slugify(cleanSpaces(dosageForm || 'Tablet')),
    slugify(normalizeManufacturerKey(manufacturerName)),
  ].join('|');
}
