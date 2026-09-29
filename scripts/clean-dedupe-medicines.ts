/**
 * Full Medicine Database Deduplication & Spelling/Unit Normalization Audit
 * Usage: npx tsx scripts/clean-dedupe-medicines.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  cleanSpaces,
  makeCanonicalKey,
  normalizeBrandAndStrength,
  normalizeStrength,
} from '../src/lib/normalizer';

interface CleanMedicine {
  id: string;
  compositeKey: string;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  manufacturerName: string;
  packSize: string;
  piecesPerStrip: number;
  stripsPerBox: number;
  mrpPerStrip: number;
  mrpPerPiece: number;
  tpPerStrip: number;
}

const GENERIC_TYPO_MAP: [RegExp, string][] = [
  [/\bparacet[ao]m[oa]l\b/gi, 'Paracetamol'],
  [/\bomeprazol\b/gi, 'Omeprazole'],
  [/\besomeprazol\b/gi, 'Esomeprazole'],
  [/\bpantoprazol\b/gi, 'Pantoprazole'],
  [/\brabeprazol\b/gi, 'Rabeprazole'],
  [/\blansoprazol\b/gi, 'Lansoprazole'],
  [/\bazithrom[iy]c[iy]n\b/gi, 'Azithromycin'],
  [/\bcefixim\b/gi, 'Cefixime'],
  [/\bmontelukust\b/gi, 'Montelukast'],
  [/\bmetform[iy]n\b/gi, 'Metformin'],
  [/\batorvastatin\b/gi, 'Atorvastatin'],
  [/\bciprofloxacin\b/gi, 'Ciprofloxacin'],
];

const KNOWN_BD_BRAND_GENERICS: Record<string, string> = {
  napa: 'Paracetamol',
  'napa extend': 'Paracetamol',
  'napa one': 'Paracetamol',
  'napa extra': 'Paracetamol + Caffeine',
  ace: 'Paracetamol',
  'ace plus': 'Paracetamol + Caffeine',
  renova: 'Paracetamol',
  fast: 'Paracetamol',
  seclo: 'Omeprazole',
  sergel: 'Esomeprazole',
  maxpro: 'Esomeprazole',
  pantonix: 'Pantoprazole',
  monas: 'Montelukast',
};

const FORM_CANONICAL_MAP: [RegExp, string][] = [
  [/^tab\.?$/i, 'Tablet'],
  [/^tablets?$/i, 'Tablet'],
  [/^cap\.?$/i, 'Capsule'],
  [/^capsules?$/i, 'Capsule'],
  [/^syp\.?$/i, 'Syrup'],
  [/^syrups?$/i, 'Syrup'],
  [/^inj\.?$/i, 'Injection'],
  [/^injections?$/i, 'Injection'],
  [/^susp\.?$/i, 'Suspension'],
  [/^suspensions?$/i, 'Suspension'],
  [/^oral suspension$/i, 'Oral Suspension'],
  [/^pediatric drops?$/i, 'Pediatric Drops'],
  [/^eye drops?$/i, 'Eye Drops'],
  [/^chewable tablet$/i, 'Chewable Tablet'],
];

function toTitleCaseSmart(s: string): string {
  return cleanSpaces(s)
    .split(' ')
    .map((w) => {
      if (!w) return w;
      if (/^(SR|XR|ER|DS|IV|IM|MUPS|CV|DT|BD|HCl|USP|BP|\+)$/i.test(w)) return w.toUpperCase();
      if (w.length <= 2 && /^[A-Z]+$/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

function normalizeDosageForm(raw: string): { value: string; changed: boolean } {
  const s = cleanSpaces(raw) || 'Tablet';
  for (const [rx, canon] of FORM_CANONICAL_MAP) {
    if (rx.test(s)) return { value: canon, changed: s !== canon };
  }
  const titled = toTitleCaseSmart(s);
  return { value: titled, changed: titled !== s };
}

function normalizeGeneric(raw: string, brandName: string): { value: string; changed: boolean } {
  let s = cleanSpaces(raw);
  const before = s;

  for (const [rx, fixed] of GENERIC_TYPO_MAP) {
    s = s.replace(rx, fixed);
  }

  const brandKey = brandName.toLowerCase().trim();
  if (KNOWN_BD_BRAND_GENERICS[brandKey] && (!s || s === 'Unknown' || s.toLowerCase().includes('paracet'))) {
    s = KNOWN_BD_BRAND_GENERICS[brandKey];
  }

  if (!s) s = 'Unknown';
  return { value: s, changed: s !== before };
}

function escapeSql(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

function main() {
  const seedPath = path.resolve('public/data/medicines_seed.json');
  const raw = JSON.parse(fs.readFileSync(seedPath, 'utf-8')) as unknown[];

  const map = new Map<string, CleanMedicine>();
  let duplicatesRemoved = 0;
  let strengthNormalizedCount = 0;
  let formNormalizedCount = 0;
  let genericFixedCount = 0;
  let priceReplacedCount = 0;

  for (const row of raw) {
    const [
      id,
      rawBrand,
      rawGeneric,
      rawStrength,
      rawForm,
      rawMfg,
      packSize,
      piecesPerStrip,
      stripsPerBox,
      mrpPerStrip,
      mrpPerPiece,
      tpPerStrip,
    ] = row as [string, string, string, string, string, string, string, number, number, number, number, number];

    const { brandName: splitBrand, strength: splitStrength } = normalizeBrandAndStrength(
      rawBrand || '',
      rawStrength || ''
    );
    const brandName = toTitleCaseSmart(splitBrand);
    if (!brandName) continue;

    const normStrength = normalizeStrength(splitStrength);
    if (normStrength !== cleanSpaces(rawStrength || '')) strengthNormalizedCount++;

    const formNorm = normalizeDosageForm(rawForm || 'Tablet');
    if (formNorm.changed) formNormalizedCount++;

    const genNorm = normalizeGeneric(rawGeneric || '', brandName);
    if (genNorm.changed) genericFixedCount++;

    const manufacturerName = cleanSpaces(rawMfg || 'Unknown');
    const key = makeCanonicalKey(brandName, normStrength, formNorm.value, manufacturerName);

    const existing = map.get(key);
    if (existing) {
      duplicatesRemoved++;
      const newUnit = Number(mrpPerPiece) || 0;
      const newStrip = Number(mrpPerStrip) || 0;
      if (newUnit > existing.mrpPerPiece && newUnit < 10000) {
        existing.mrpPerPiece = newUnit;
        existing.mrpPerStrip = newStrip > 0 ? newStrip : Number((newUnit * existing.piecesPerStrip).toFixed(2));
        existing.tpPerStrip = Number(tpPerStrip) || Number((existing.mrpPerStrip * 0.85).toFixed(2));
        priceReplacedCount++;
      }
      if ((existing.genericName === 'Unknown' || existing.genericName.length < genNorm.value.length) && genNorm.value !== 'Unknown') {
        existing.genericName = genNorm.value;
      }
      if (manufacturerName.length > existing.manufacturerName.length) {
        existing.manufacturerName = manufacturerName;
      }
    } else {
      map.set(key, {
        id,
        compositeKey: key,
        brandName,
        genericName: genNorm.value,
        strength: normStrength,
        dosageForm: formNorm.value,
        manufacturerName,
        packSize: packSize || '10x10',
        piecesPerStrip: Number(piecesPerStrip) || 10,
        stripsPerBox: Number(stripsPerBox) || 10,
        mrpPerStrip: Number(mrpPerStrip) || 0,
        mrpPerPiece: Number(mrpPerPiece) || 0,
        tpPerStrip: Number(tpPerStrip) || 0,
      });
    }
  }

  const cleaned = Array.from(map.values());
  const slimTuples = cleaned.map((m) => [
    m.id,
    m.brandName,
    m.genericName,
    m.strength,
    m.dosageForm,
    m.manufacturerName,
    m.packSize,
    m.piecesPerStrip,
    m.stripsPerBox,
    m.mrpPerStrip,
    m.mrpPerPiece,
    m.tpPerStrip,
  ]);
  fs.writeFileSync(seedPath, JSON.stringify(slimTuples));

  // Regenerate chunked SQL files
  const now = new Date().toISOString();
  fs.mkdirSync(path.resolve('seed/chunks'), { recursive: true });
  for (const f of fs.readdirSync(path.resolve('seed/chunks'))) {
    fs.unlinkSync(path.resolve('seed/chunks', f));
  }

  const BATCH_SIZE = 100;
  const CHUNK_STATEMENTS = 10;
  const statements: string[] = [];

  for (let i = 0; i < cleaned.length; i += BATCH_SIZE) {
    const slice = cleaned.slice(i, i + BATCH_SIZE);
    const values = slice.map(
      (m) =>
        `(${escapeSql(m.id)}, ${escapeSql(m.compositeKey)}, ${escapeSql(m.brandName)}, ${escapeSql(m.genericName)}, ${escapeSql(m.strength)}, ${escapeSql(m.dosageForm)}, ${escapeSql(m.manufacturerName)}, ${escapeSql(m.packSize)}, ${m.piecesPerStrip}, ${m.stripsPerBox}, ${m.mrpPerStrip}, ${m.mrpPerPiece}, ${m.tpPerStrip}, '', '', 5, ${escapeSql(now)})`
    );
    statements.push(
      'INSERT OR REPLACE INTO medicines (id, composite_key, brand_name, generic_name, strength, dosage_form, manufacturer_name, pack_size, pieces_per_strip, strips_per_box, mrp_per_strip, mrp_per_piece, tp_per_strip, barcode, rack_location, reorder_level_strips, updated_at) VALUES\n' +
        values.join(',\n') +
        ';'
    );
  }

  fs.writeFileSync(path.resolve('seed/medicines_merged.sql'), statements.join('\n\n'));
  let chunkIdx = 1;
  for (let i = 0; i < statements.length; i += CHUNK_STATEMENTS) {
    const chunkName = `chunk_${String(chunkIdx).padStart(2, '0')}.sql`;
    fs.writeFileSync(path.resolve('seed/chunks', chunkName), statements.slice(i, i + CHUNK_STATEMENTS).join('\n\n'));
    chunkIdx++;
  }

  // Write docs/dedupe_audit_report.md
  fs.mkdirSync(path.resolve('docs'), { recursive: true });
  const report = [
    '# Medicine Database Deduplication & Normalization Audit Report',
    '',
    `- **Generated:** ${now}`,
    `- **Input Records:** ${raw.length.toLocaleString()}`,
    `- **Clean Unique Records:** ${cleaned.length.toLocaleString()}`,
    `- **Exact / Canonical Duplicates Removed:** ${duplicatesRemoved.toLocaleString()}`,
    `- **Strengths Normalized:** ${strengthNormalizedCount.toLocaleString()}`,
    `- **Dosage Forms Normalized:** ${formNormalizedCount.toLocaleString()}`,
    `- **Generic Spellings Fixed:** ${genericFixedCount.toLocaleString()}`,
    `- **Prices Upgraded During Merge:** ${priceReplacedCount.toLocaleString()}`,
    `- **SQL Chunks Generated:** ${chunkIdx - 1}`,
    '',
  ].join('\n');
  fs.writeFileSync(path.resolve('docs/dedupe_audit_report.md'), report);

  console.log(
    JSON.stringify({
      input: raw.length,
      cleanUnique: cleaned.length,
      duplicatesRemoved,
      strengthNormalizedCount,
      formNormalizedCount,
      genericFixedCount,
      sqlChunks: chunkIdx - 1,
    })
  );
}

main();
