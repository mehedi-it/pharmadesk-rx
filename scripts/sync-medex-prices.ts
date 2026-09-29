/**
 * Polite MedEx Price Sync & Multi-Source GitHub BD Medicine Dataset Merger
 * Properly extracts unit_price (per tablet/capsule/bottle), strip_price, and box_price.
 * Usage: npx tsx scripts/sync-medex-prices.ts
 */
import fs from 'node:fs';
import path from 'node:path';

interface UnifiedMedicine {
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

function normalizeStrength(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

function makeCompositeKey(brand: string, strength: string, form: string, mfg: string): string {
  return [
    brand.trim().toLowerCase(),
    normalizeStrength(strength).replace(/\s+(mg|ml|mcg|gm|g|iu|%)/gi, '$1'),
    form.trim().toLowerCase(),
    mfg.trim().toLowerCase().replace(/\.$/, ''),
  ].join('|');
}

function isLiquidOrSingleUnit(form: string): boolean {
  return /syrup|suspension|drop|injection|infusion|cream|ointment|gel|inhaler|spray|solution|lotion|powder|bottle|vial|ampoule|shampoo/i.test(
    form
  );
}

function parseCsvRows(content: string): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  let headers: string[] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const pushRow = () => {
    currentRow.push(currentField.trim());
    currentField = '';
    if (currentRow.length === 1 && currentRow[0] === '') {
      currentRow = [];
      return;
    }
    if (headers.length === 0) {
      headers = currentRow.map((h) => h.toLowerCase().trim());
    } else {
      const obj: Record<string, string> = {};
      for (let i = 0; i < headers.length; i++) {
        obj[headers[i]] = currentRow[i] ?? '';
      }
      rows.push(obj);
    }
    currentRow = [];
  };

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (ch === '"') {
      if (inQuotes && content[i + 1] === '"') {
        currentField += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && content[i + 1] === '\n') i++;
      pushRow();
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) pushRow();
  return rows;
}

/**
 * Extracts accurate unit_price from strings like:
 * - "Unit Price : ৳ 1.20" -> 1.20
 * - "(10 x 10's pack): ৳ 120.00" -> 120 / 100 = 1.20
 * - "510's pack : ৳ 612.00" -> 612 / 510 = 1.20
 * - "100 ml bottle: ৳ 40.12" -> 40.12
 */
function parsePriceAndPack(
  rawPrice: string,
  rawPack: string,
  form: string
): { unitPrice: number; piecesPerStrip: number; stripsPerBox: number; packSize: string } {
  const singleUnit = isLiquidOrSingleUnit(form);
  let piecesPerStrip = singleUnit ? 1 : 10;
  let stripsPerBox = singleUnit ? 1 : 10;
  let packSize = singleUnit ? '1x1' : '10x10';

  const combined = `${rawPack} ${rawPrice}`;
  const gridMatch = combined.match(/(\d+)\s*[xX*]\s*(\d+)/);
  if (gridMatch && !singleUnit) {
    stripsPerBox = Math.min(50, Math.max(1, Number(gridMatch[1])));
    piecesPerStrip = Math.min(30, Math.max(1, Number(gridMatch[2])));
    packSize = `${stripsPerBox}x${piecesPerStrip}`;
  }

  // Extract the last numeric price (after ৳ or :)
  const priceMatch = rawPrice.match(/(?:৳|:)\s*(\d+(?:\.\d+)?)/) || rawPrice.match(/(\d+(?:\.\d+)?)\s*$/);
  const numericPrice = priceMatch ? Number(priceMatch[1]) : 0;
  if (!numericPrice || numericPrice <= 0) {
    return { unitPrice: 0, piecesPerStrip, stripsPerBox, packSize };
  }

  // If rawPrice explicitly says "Unit Price", it is already per piece/bottle
  if (/unit\s*price/i.test(rawPrice)) {
    return { unitPrice: Number(numericPrice.toFixed(2)), piecesPerStrip, stripsPerBox, packSize };
  }

  // If rawPrice/rawPack has "(A x B's pack)" -> divide by A * B
  if (gridMatch && !singleUnit) {
    const totalPcs = Number(gridMatch[1]) * Number(gridMatch[2]);
    if (totalPcs > 0) {
      return {
        unitPrice: Number((numericPrice / totalPcs).toFixed(2)),
        piecesPerStrip,
        stripsPerBox,
        packSize,
      };
    }
  }

  // If rawPrice/rawPack has "N's pack" (e.g. "510's pack: ৳ 612.00" or "30's pack")
  const packCountMatch = combined.match(/(\d+)\s*'s\s*pack/i);
  if (packCountMatch && !singleUnit) {
    const totalPcs = Number(packCountMatch[1]);
    if (totalPcs > 0) {
      return {
        unitPrice: Number((numericPrice / totalPcs).toFixed(2)),
        piecesPerStrip,
        stripsPerBox,
        packSize,
      };
    }
  }

  // If rawPrice is a single bottle/vial price
  if (singleUnit) {
    return { unitPrice: Number(numericPrice.toFixed(2)), piecesPerStrip: 1, stripsPerBox: 1, packSize: '1x1' };
  }

  // Sanity cap: if a tablet/capsule unit price looks > 250 and no pack was detected, it's likely a box price
  if (numericPrice > 250 && piecesPerStrip * stripsPerBox > 1) {
    return {
      unitPrice: Number((numericPrice / (piecesPerStrip * stripsPerBox)).toFixed(2)),
      piecesPerStrip,
      stripsPerBox,
      packSize,
    };
  }

  return { unitPrice: Number(numericPrice.toFixed(2)), piecesPerStrip, stripsPerBox, packSize };
}

function escapeSql(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

async function main() {
  const tmpDir = path.resolve('.tmp_med_datasets');
  const now = new Date().toISOString();
  const map = new Map<string, UnifiedMedicine>();
  let totalParsed = 0;
  let duplicatesMerged = 0;

  const upsert = (entry: Omit<UnifiedMedicine, 'id' | 'compositeKey'>) => {
    if (!entry.brandName) return;
    totalParsed++;
    const key = makeCompositeKey(entry.brandName, entry.strength, entry.dosageForm, entry.manufacturerName);
    const existing = map.get(key);
    if (existing) {
      duplicatesMerged++;
      // Prefer valid non-zero reasonable price (or higher if both are reasonable)
      if (entry.mrpPerPiece > 0 && (existing.mrpPerPiece <= 0 || entry.mrpPerPiece > existing.mrpPerPiece)) {
        existing.mrpPerPiece = entry.mrpPerPiece;
        existing.mrpPerStrip = entry.mrpPerStrip;
        existing.tpPerStrip = entry.tpPerStrip;
      }
      if ((!existing.genericName || existing.genericName === 'Unknown') && entry.genericName) {
        existing.genericName = entry.genericName;
      }
    } else {
      map.set(key, {
        id: `med-${map.size + 1}`,
        compositeKey: key,
        ...entry,
      });
    }
  };

  // 1. mahfuj_medicine.csv
  const mahfujPath = path.join(tmpDir, 'mahfuj_medicine.csv');
  if (fs.existsSync(mahfujPath)) {
    for (const r of parseCsvRows(fs.readFileSync(mahfujPath, 'utf-8'))) {
      const form = r['type'] || 'Tablet';
      const { unitPrice, piecesPerStrip, stripsPerBox, packSize } = parsePriceAndPack(r['price'] || '', '', form);
      const mrpPerStrip = Number((unitPrice * piecesPerStrip).toFixed(2));
      upsert({
        brandName: r['name'] || '',
        genericName: r['generic name'] || '',
        strength: r['mg'] || '',
        dosageForm: form,
        manufacturerName: r['company name'] || '',
        packSize,
        piecesPerStrip,
        stripsPerBox,
        mrpPerStrip,
        mrpPerPiece: unitPrice,
        tpPerStrip: Number((mrpPerStrip * 0.85).toFixed(2)),
      });
    }
  }

  // 2. WSAyan
  const wsBrandsPath = path.join(tmpDir, 'wsayan_brands.csv');
  const wsGenericsPath = path.join(tmpDir, 'wsayan_generics.csv');
  const wsCompaniesPath = path.join(tmpDir, 'wsayan_companies.csv');
  if (fs.existsSync(wsBrandsPath)) {
    const genMap = new Map<string, string>();
    if (fs.existsSync(wsGenericsPath)) {
      for (const g of parseCsvRows(fs.readFileSync(wsGenericsPath, 'utf-8'))) {
        genMap.set(g['generic_id'], g['generic_name']);
      }
    }
    const compMap = new Map<string, string>();
    if (fs.existsSync(wsCompaniesPath)) {
      for (const c of parseCsvRows(fs.readFileSync(wsCompaniesPath, 'utf-8'))) {
        compMap.set(c['company_id'], c['company_name']);
      }
    }
    for (const b of parseCsvRows(fs.readFileSync(wsBrandsPath, 'utf-8'))) {
      const form = b['form'] || 'Tablet';
      const { unitPrice, piecesPerStrip, stripsPerBox, packSize } = parsePriceAndPack(
        b['price'] || '',
        b['packsize'] || '',
        form
      );
      const mrpPerStrip = Number((unitPrice * piecesPerStrip).toFixed(2));
      upsert({
        brandName: b['brand_name'] || '',
        genericName: genMap.get(b['generic_id']) || 'Unknown',
        strength: b['strength'] || '',
        dosageForm: form,
        manufacturerName: compMap.get(b['company_id']) || 'Unknown',
        packSize,
        piecesPerStrip,
        stripsPerBox,
        mrpPerStrip,
        mrpPerPiece: unitPrice,
        tpPerStrip: Number((mrpPerStrip * 0.85).toFixed(2)),
      });
    }
  }

  // 3. masum_medicine.csv
  const masumPath = path.join(tmpDir, 'masum_medicine.csv');
  if (fs.existsSync(masumPath)) {
    for (const r of parseCsvRows(fs.readFileSync(masumPath, 'utf-8'))) {
      const form = r['dosage form'] || 'Tablet';
      const rawPrice = r['package size'] || r['package container'] || '';
      const rawPack = r['package container'] || '';
      const { unitPrice, piecesPerStrip, stripsPerBox, packSize } = parsePriceAndPack(rawPrice, rawPack, form);
      const mrpPerStrip = Number((unitPrice * piecesPerStrip).toFixed(2));
      upsert({
        brandName: r['brand name'] || '',
        genericName: r['generic'] || '',
        strength: r['strength'] || '',
        dosageForm: form,
        manufacturerName: r['manufacturer'] || '',
        packSize,
        piecesPerStrip,
        stripsPerBox,
        mrpPerStrip,
        mrpPerPiece: unitPrice,
        tpPerStrip: Number((mrpPerStrip * 0.85).toFixed(2)),
      });
    }
  }

  const allMerged = Array.from(map.values());

  // Slim compact JSON format: array of tuples [id, brandName, genericName, strength, dosageForm, manufacturerName, packSize, piecesPerStrip, stripsPerBox, mrpPerStrip, mrpPerPiece, tpPerStrip]
  const slimTuples = allMerged.map((m) => [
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

  fs.mkdirSync(path.resolve('public/data'), { recursive: true });
  fs.writeFileSync(path.resolve('public/data/medicines_seed.json'), JSON.stringify(slimTuples));

  // Write chunked SQL files in seed/chunks/
  fs.mkdirSync(path.resolve('seed/chunks'), { recursive: true });
  const BATCH_SIZE = 100;
  const CHUNK_STATEMENTS = 10;

  const buildInsert = (slice: UnifiedMedicine[]) => {
    const values = slice.map(
      (m) =>
        `(${escapeSql(m.id)}, ${escapeSql(m.compositeKey)}, ${escapeSql(m.brandName)}, ${escapeSql(m.genericName)}, ${escapeSql(m.strength)}, ${escapeSql(m.dosageForm)}, ${escapeSql(m.manufacturerName)}, ${escapeSql(m.packSize)}, ${m.piecesPerStrip}, ${m.stripsPerBox}, ${m.mrpPerStrip}, ${m.mrpPerPiece}, ${m.tpPerStrip}, '', '', 5, ${escapeSql(now)})`
    );
    return (
      'INSERT OR REPLACE INTO medicines (id, composite_key, brand_name, generic_name, strength, dosage_form, manufacturer_name, pack_size, pieces_per_strip, strips_per_box, mrp_per_strip, mrp_per_piece, tp_per_strip, barcode, rack_location, reorder_level_strips, updated_at) VALUES\n' +
      values.join(',\n') +
      ';'
    );
  };

  const statements: string[] = [];
  for (let i = 0; i < allMerged.length; i += BATCH_SIZE) {
    statements.push(buildInsert(allMerged.slice(i, i + BATCH_SIZE)));
  }

  fs.writeFileSync(path.resolve('seed/medicines_merged.sql'), statements.join('\n\n'));

  let chunkIdx = 1;
  for (let i = 0; i < statements.length; i += CHUNK_STATEMENTS) {
    const chunkName = `chunk_${String(chunkIdx).padStart(2, '0')}.sql`;
    fs.writeFileSync(path.resolve('seed/chunks', chunkName), statements.slice(i, i + CHUNK_STATEMENTS).join('\n\n'));
    chunkIdx++;
  }

  const sizeBytes = fs.statSync(path.resolve('public/data/medicines_seed.json')).size;
  console.log(
    JSON.stringify({
      totalParsed,
      uniqueMedicines: allMerged.length,
      duplicatesMerged,
      seedJsonMB: Number((sizeBytes / (1024 * 1024)).toFixed(2)),
      sqlChunks: chunkIdx - 1,
    })
  );
}

main();
