/**
 * Reusable ETL Script: GitHub Bangladesh Medicine Dataset Merger
 * Usage:
 *   npx tsx scripts/merge-bd-medicines.ts [input1.csv|json] [input2.csv|json] ...
 * If no input files are passed, generates a clean starter seed from built-in BD sample medicines.
 *
 * Outputs:
 *   1. seed/medicines_merged.sql (chunked for Cloudflare D1 import)
 *   2. public/data/medicines_seed.json (compressed seed loaded into IndexedDB on first launch)
 */
import fs from 'node:fs';
import path from 'node:path';

interface RawMedRow {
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
  price?: string | number;
  barcode?: string;
}

interface NormalizedMedicine {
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
  barcode: string;
  rackLocation: string;
  reorderLevelStrips: number;
  updatedAt: string;
}

function makeCompositeKey(brand: string, strength: string, form: string, mfg: string): string {
  return [
    brand.trim().toLowerCase(),
    strength.trim().toLowerCase(),
    form.trim().toLowerCase(),
    mfg.trim().toLowerCase(),
  ].join('|');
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

function parseCsv(content: string): RawMedRow[] {
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const rows: RawMedRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseCsvLine(lines[i]);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    rows.push(obj as unknown as RawMedRow);
  }
  return rows;
}

function parsePackSize(pack: string): { stripsPerBox: number; piecesPerStrip: number } {
  const match = pack.match(/(\d+)\s*[xX*]\s*(\d+)/);
  if (match) {
    return { stripsPerBox: Math.max(1, Number(match[1])), piecesPerStrip: Math.max(1, Number(match[2])) };
  }
  return { stripsPerBox: 10, piecesPerStrip: 10 };
}

function escapeSql(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

function main() {
  const inputFiles = process.argv.slice(2);
  const allRows: RawMedRow[] = [];

  for (const file of inputFiles) {
    const abs = path.resolve(file);
    if (!fs.existsSync(abs)) {
      console.warn(`Skipping missing file: ${abs}`);
      continue;
    }
    const raw = fs.readFileSync(abs, 'utf-8');
    if (file.toLowerCase().endsWith('.json')) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) allRows.push(...parsed);
    } else {
      allRows.push(...parseCsv(raw));
    }
  }

  if (allRows.length === 0) {
    // Built-in Bangladeshi starter dataset
    allRows.push(
      { brand_name: 'Napa', generic_name: 'Paracetamol', strength: '500mg', dosage_form: 'Tablet', manufacturer: 'Beximco Pharmaceuticals', pack_size: '10x10', unit_mrp: 1.2 },
      { brand_name: 'Napa Extend', generic_name: 'Paracetamol', strength: '665mg', dosage_form: 'Tablet', manufacturer: 'Beximco Pharmaceuticals', pack_size: '10x10', unit_mrp: 2.0 },
      { brand_name: 'Ace Plus', generic_name: 'Paracetamol + Caffeine', strength: '500mg+65mg', dosage_form: 'Tablet', manufacturer: 'Square Pharmaceuticals', pack_size: '10x10', unit_mrp: 1.7 },
      { brand_name: 'Seclo', generic_name: 'Omeprazole', strength: '20mg', dosage_form: 'Capsule', manufacturer: 'Square Pharmaceuticals', pack_size: '10x10', unit_mrp: 6.0 },
      { brand_name: 'Sergel', generic_name: 'Esomeprazole', strength: '20mg', dosage_form: 'Capsule', manufacturer: 'Healthcare Pharmaceuticals', pack_size: '10x10', unit_mrp: 7.0 },
      { brand_name: 'Maxpro', generic_name: 'Esomeprazole', strength: '20mg', dosage_form: 'Tablet', manufacturer: 'Renata Limited', pack_size: '10x10', unit_mrp: 7.0 },
      { brand_name: 'Pantonix', generic_name: 'Pantoprazole', strength: '20mg', dosage_form: 'Tablet', manufacturer: 'Incepta Pharmaceuticals', pack_size: '10x10', unit_mrp: 7.0 },
      { brand_name: 'Monas', generic_name: 'Montelukast', strength: '10mg', dosage_form: 'Tablet', manufacturer: 'ACME Laboratories', pack_size: '3x10', unit_mrp: 17.5 },
      { brand_name: 'Tuska', generic_name: 'Dextromethorphan', strength: '100ml', dosage_form: 'Syrup', manufacturer: 'Square Pharmaceuticals', pack_size: '1x1', unit_mrp: 85.0 },
      { brand_name: 'Fexo', generic_name: 'Fexofenadine', strength: '120mg', dosage_form: 'Tablet', manufacturer: 'Square Pharmaceuticals', pack_size: '5x10', unit_mrp: 9.0 },
      { brand_name: 'Zimmax', generic_name: 'Azithromycin', strength: '500mg', dosage_form: 'Tablet', manufacturer: 'Square Pharmaceuticals', pack_size: '3x6', unit_mrp: 35.0 },
      { brand_name: 'Finix', generic_name: 'Rabeprazole', strength: '20mg', dosage_form: 'Tablet', manufacturer: 'Opsonin Pharma', pack_size: '10x10', unit_mrp: 7.0 }
    );
  }

  const map = new Map<string, NormalizedMedicine>();
  const now = new Date().toISOString();
  let duplicatesMerged = 0;

  for (const row of allRows) {
    const brandName = (row.brand_name || row.brandName || row.name || '').trim();
    if (!brandName) continue;
    const genericName = (row.generic_name || row.genericName || row.generic || 'Unknown Generic').trim();
    const strength = (row.strength || '').trim();
    const dosageForm = (row.dosage_form || row.dosageForm || row.form || 'Tablet').trim();
    const manufacturerName = (row.manufacturer || row.manufacturer_name || row.manufacturerName || row.company || 'Unknown').trim();
    const packSize = (row.pack_size || row.packSize || '10x10').trim();
    const { stripsPerBox, piecesPerStrip } = parsePackSize(packSize);

    const rawPrice = Number(String(row.unit_mrp ?? row.mrp ?? row.price ?? '0').replace(/[^\d.]/g, '')) || 0;
    const mrpPerPiece = rawPrice;
    const mrpPerStrip = Number((mrpPerPiece * piecesPerStrip).toFixed(2));
    const tpPerStrip = Number((mrpPerStrip * 0.85).toFixed(2));

    const key = makeCompositeKey(brandName, strength, dosageForm, manufacturerName);
    const existing = map.get(key);

    if (existing) {
      duplicatesMerged++;
      // Keep latest / highest MRP and preserve clinical generic info
      if (mrpPerStrip > existing.mrpPerStrip) {
        existing.mrpPerStrip = mrpPerStrip;
        existing.mrpPerPiece = mrpPerPiece;
        existing.tpPerStrip = tpPerStrip;
      }
      if (existing.genericName === 'Unknown Generic' && genericName !== 'Unknown Generic') {
        existing.genericName = genericName;
      }
    } else {
      const slug = `med-${brandName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${map.size + 1}`;
      map.set(key, {
        id: slug,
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
        rackLocation: '',
        reorderLevelStrips: 5,
        updatedAt: now,
      });
    }
  }

  const merged = Array.from(map.values());
  fs.mkdirSync(path.resolve('seed'), { recursive: true });
  fs.mkdirSync(path.resolve('public/data'), { recursive: true });

  // 1. Write public/data/medicines_seed.json
  fs.writeFileSync(path.resolve('public/data/medicines_seed.json'), JSON.stringify(merged));

  // 2. Write chunked seed/medicines_merged.sql
  const sqlLines: string[] = [
    '-- PharmaDesk Rx Merged Bangladesh Medicine Dataset',
    `-- Generated: ${now} | Total: ${merged.length} | Duplicates Merged: ${duplicatesMerged}`,
  ];
  const CHUNK = 50;
  for (let i = 0; i < merged.length; i += CHUNK) {
    const slice = merged.slice(i, i + CHUNK);
    sqlLines.push(
      'INSERT OR REPLACE INTO medicines (id, composite_key, brand_name, generic_name, strength, dosage_form, manufacturer_name, pack_size, pieces_per_strip, strips_per_box, mrp_per_strip, mrp_per_piece, tp_per_strip, barcode, rack_location, reorder_level_strips, updated_at) VALUES'
    );
    const values = slice.map(
      (m) =>
        `(${escapeSql(m.id)}, ${escapeSql(m.compositeKey)}, ${escapeSql(m.brandName)}, ${escapeSql(m.genericName)}, ${escapeSql(m.strength)}, ${escapeSql(m.dosageForm)}, ${escapeSql(m.manufacturerName)}, ${escapeSql(m.packSize)}, ${m.piecesPerStrip}, ${m.stripsPerBox}, ${m.mrpPerStrip}, ${m.mrpPerPiece}, ${m.tpPerStrip}, ${escapeSql(m.barcode)}, ${escapeSql(m.rackLocation)}, ${m.reorderLevelStrips}, ${escapeSql(m.updatedAt)})`
    );
    sqlLines.push(values.join(',\n') + ';');
  }
  fs.writeFileSync(path.resolve('seed/medicines_merged.sql'), sqlLines.join('\n\n'));

  console.log(`Merged ${merged.length} unique medicines (${duplicatesMerged} duplicates merged).`);
  console.log('Generated: seed/medicines_merged.sql & public/data/medicines_seed.json');
}

main();
