/**
 * Complete Bangladeshi Pharmaceutical Company Audit & MedEx Harvester
 * Usage: npx tsx scripts/audit-and-sync-all-bd-pharma.ts [--audit-only] [--max-brands=3000]
 */
import fs from 'node:fs';
import path from 'node:path';

interface CompanyInfo {
  id: string;
  slug: string;
  name: string;
  expectedBrands: number;
}

interface HarvestedBrand {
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
  url: string;
}

interface HarvestState {
  companies?: CompanyInfo[];
  completedUrls: Record<string, HarvestedBrand>;
  failedUrls: string[];
}

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
};

function normalizeCompany(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(pharmaceuticals?|pharma|laboratories|laboratory|limited|ltd|plc|inc|co|pvt)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeStrength(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\s+(mg|ml|mcg|gm|g|iu|%)/gi, '$1');
}

function makeCompositeKey(brand: string, strength: string, form: string, mfg: string): string {
  return [
    brand.trim().toLowerCase(),
    normalizeStrength(strength),
    form.trim().toLowerCase(),
    normalizeCompany(mfg),
  ].join('|');
}

function isLiquidOrSingleUnit(form: string): boolean {
  return /syrup|suspension|drop|injection|infusion|cream|ointment|gel|inhaler|spray|solution|lotion|powder|bottle|vial|ampoule|shampoo/i.test(
    form
  );
}

async function fetchWithRetry(url: string, retries = 3): Promise<string | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(url, { headers: HEADERS, signal: controller.signal });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      if (!res.ok) return null;
      return await res.text();
    } catch {
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  return null;
}

async function fetchAllMedexCompanies(): Promise<CompanyInfo[]> {
  const companies: CompanyInfo[] = [];
  const seen = new Set<string>();

  const firstHtml = await fetchWithRetry('https://medex.com.bd/companies?page=1');
  if (!firstHtml) throw new Error('Failed to fetch MedEx companies directory');

  const pageNums = [...firstHtml.matchAll(/companies\?page=(\d+)/g)].map((m) => Number(m[1]));
  const maxPage = pageNums.length ? Math.max(...pageNums) : 1;

  const parsePage = (html: string) => {
    const regex =
      /<a[^>]+href="https:\/\/medex\.com\.bd\/companies\/(\d+)\/([^"\/]+)(?:\/brands)?"[^>]*>([\s\S]*?)<\/a>[\s\S]{0,250}?(\d+)\s+brand\s+names?/gi;
    for (const m of html.matchAll(regex)) {
      const id = m[1];
      if (seen.has(id)) continue;
      seen.add(id);
      companies.push({
        id,
        slug: m[2],
        name: m[3].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        expectedBrands: Number(m[4]) || 0,
      });
    }
  };

  parsePage(firstHtml);
  for (let p = 2; p <= maxPage; p++) {
    await new Promise((r) => setTimeout(r, 200));
    const html = await fetchWithRetry(`https://medex.com.bd/companies?page=${p}`);
    if (html) parsePage(html);
  }

  return companies;
}

async function fetchCompanyBrandUrls(comp: CompanyInfo): Promise<{ url: string; previewText: string }[]> {
  const base = `https://medex.com.bd/companies/${comp.id}/${comp.slug}/brands`;
  const firstHtml = await fetchWithRetry(`${base}?page=1`);
  if (!firstHtml) return [];

  const pageNums = [...firstHtml.matchAll(/brands\?page=(\d+)/g)].map((m) => Number(m[1]));
  const maxPage = pageNums.length ? Math.max(...pageNums) : 1;

  const urls = new Map<string, string>();
  const extract = (html: string) => {
    const rx = /href="(https:\/\/medex\.com\.bd\/brands\/\d+\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    for (const m of html.matchAll(rx)) {
      const url = m[1];
      if (!urls.has(url)) {
        urls.set(url, m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      }
    }
  };

  extract(firstHtml);
  for (let p = 2; p <= maxPage; p++) {
    await new Promise((r) => setTimeout(r, 150));
    const html = await fetchWithRetry(`${base}?page=${p}`);
    if (html) extract(html);
  }

  return Array.from(urls.entries()).map(([url, previewText]) => ({ url, previewText }));
}

function parseBrandDetail(html: string, url: string, fallbackCompany: string): HarvestedBrand | null {
  const h1Match = html.match(/<h1[^>]*class="[^"]*page-heading-1-l[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
  if (!h1Match) return null;
  const h1Inner = h1Match[1];
  const formMatch = h1Inner.match(/<small[^>]*title="Dosage Form"[^>]*>([\s\S]*?)<\/small>/i);
  const dosageForm = (formMatch ? formMatch[1] : 'Tablet').replace(/<[^>]+>/g, '').trim();
  const brandName = h1Inner
    .replace(/<small[\s\S]*?<\/small>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!brandName) return null;

  const strengthMatch = html.match(/title="Strength"[^>]*>([\s\S]*?)<\/div>/i);
  const strength = strengthMatch ? strengthMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';

  const genMatch = html.match(/href="https:\/\/medex\.com\.bd\/generics\/\d+\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
  const genericName = genMatch ? genMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : 'Unknown';

  const compMatch = html.match(/href="https:\/\/medex\.com\.bd\/companies\/\d+\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
  const manufacturerName = compMatch
    ? compMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    : fallbackCompany;

  const singleUnit = isLiquidOrSingleUnit(dosageForm);
  let piecesPerStrip = singleUnit ? 1 : 10;
  let stripsPerBox = singleUnit ? 1 : 10;
  let packSize = singleUnit ? '1x1' : '10x10';

  const packInfoMatch = html.match(/class="pack-size-info"[^>]*>([\s\S]*?)<\/span>/i);
  if (packInfoMatch && !singleUnit) {
    const grid = packInfoMatch[1].match(/(\d+)\s*[xX*]\s*(\d+)/);
    if (grid) {
      stripsPerBox = Math.min(50, Math.max(1, Number(grid[1])));
      piecesPerStrip = Math.min(30, Math.max(1, Number(grid[2])));
      packSize = `${stripsPerBox}x${piecesPerStrip}`;
    }
  }

  let unitPrice = 0;
  const unitMatch = html.match(/Unit Price:\s*<\/span>\s*<span>\s*৳\s*([\d,.]+)/i);
  if (unitMatch) {
    unitPrice = Number(unitMatch[1].replace(/,/g, '')) || 0;
  } else {
    const anyPrice = html.match(/package-container[\s\S]{0,200}?৳\s*([\d,.]+)/i);
    if (anyPrice) unitPrice = Number(anyPrice[1].replace(/,/g, '')) || 0;
  }

  let mrpPerStrip = Number((unitPrice * piecesPerStrip).toFixed(2));
  const stripMatch = html.match(/Strip Price:\s*<\/span>\s*<span>\s*৳\s*([\d,.]+)/i);
  if (stripMatch && !singleUnit) {
    const sp = Number(stripMatch[1].replace(/,/g, '')) || 0;
    if (sp > 0) mrpPerStrip = sp;
  }

  return {
    brandName,
    genericName,
    strength,
    dosageForm,
    manufacturerName,
    packSize,
    piecesPerStrip,
    stripsPerBox,
    mrpPerStrip,
    mrpPerPiece: unitPrice,
    tpPerStrip: Number((mrpPerStrip * 0.85).toFixed(2)),
    url,
  };
}

function escapeSql(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

async function main() {
  const args = process.argv.slice(2);
  const auditOnly = args.includes('--audit-only');
  const maxBrandsArg = args.find((a) => a.startsWith('--max-brands='));
  const maxBrandsToFetch = maxBrandsArg ? Number(maxBrandsArg.split('=')[1]) : 4500;

  const seedPath = path.resolve('public/data/medicines_seed.json');
  const rawSeed = JSON.parse(fs.readFileSync(seedPath, 'utf-8')) as unknown[];

  // Load existing medicines into map
  const existingMap = new Map<string, HarvestedBrand & { id: string }>();
  const localCountByNormCompany = new Map<string, number>();

  for (const row of rawSeed) {
    const [
      id,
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
    ] = row as [string, string, string, string, string, string, string, number, number, number, number, number];

    const key = makeCompositeKey(brandName, strength, dosageForm, manufacturerName);
    existingMap.set(key, {
      id,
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
      url: '',
    });

    const normC = normalizeCompany(manufacturerName);
    localCountByNormCompany.set(normC, (localCountByNormCompany.get(normC) || 0) + 1);
  }

  // Load or initialize checkpoint state
  fs.mkdirSync(path.resolve('.tmp_med_datasets'), { recursive: true });
  const statePath = path.resolve('.tmp_med_datasets/harvest_state.json');
  const state: HarvestState = fs.existsSync(statePath)
    ? (JSON.parse(fs.readFileSync(statePath, 'utf-8')) as HarvestState)
    : { completedUrls: {}, failedUrls: [] };

  console.log('Fetching MedEx Bangladeshi pharmaceutical company directory...');
  const medexCompanies = state.companies && state.companies.length > 0 ? state.companies : await fetchAllMedexCompanies();
  state.companies = medexCompanies;
  fs.writeFileSync(statePath, JSON.stringify(state));

  const missingCompanies: (CompanyInfo & { localCount: number })[] = [];
  const partialCompanies: (CompanyInfo & { localCount: number })[] = [];
  const completeCompanies: (CompanyInfo & { localCount: number })[] = [];

  for (const c of medexCompanies) {
    const localCount = localCountByNormCompany.get(normalizeCompany(c.name)) || 0;
    if (localCount === 0 && c.expectedBrands > 0) {
      missingCompanies.push({ ...c, localCount });
    } else if (localCount < c.expectedBrands * 0.9) {
      partialCompanies.push({ ...c, localCount });
    } else {
      completeCompanies.push({ ...c, localCount });
    }
  }

  // Write docs/pharma_coverage_audit.md
  fs.mkdirSync(path.resolve('docs'), { recursive: true });
  const auditLines = [
    '# Bangladeshi Pharmaceutical Company Coverage Audit (MedEx)',
    '',
    `- **Generated:** ${new Date().toISOString()}`,
    `- **Total MedEx Manufacturers:** ${medexCompanies.length}`,
    `- **Local Seed Medicines (Pre-Harvest):** ${existingMap.size.toLocaleString()}`,
    `- **Completely Missing Companies (0 local brands):** ${missingCompanies.length}`,
    `- **Partially Missing Companies:** ${partialCompanies.length}`,
    `- **Complete Companies:** ${completeCompanies.length}`,
    '',
    '## Completely Missing Companies (0 Local Brands)',
    '',
    '| ID | Company Name | MedEx Brands | Local Brands |',
    '|---:|---|---:|---:|',
    ...missingCompanies.map((c) => `| ${c.id} | ${c.name} | ${c.expectedBrands} | 0 |`),
    '',
    '## Partially Missing Companies (Top 50 by Gap)',
    '',
    '| ID | Company Name | MedEx Brands | Local Brands | Gap |',
    '|---:|---|---:|---:|---:|',
    ...partialCompanies
      .sort((a, b) => b.expectedBrands - b.localCount - (a.expectedBrands - a.localCount))
      .slice(0, 50)
      .map((c) => `| ${c.id} | ${c.name} | ${c.expectedBrands} | ${c.localCount} | ${c.expectedBrands - c.localCount} |`),
    '',
  ];
  fs.writeFileSync(path.resolve('docs/pharma_coverage_audit.md'), auditLines.join('\n'));
  console.log(
    `Audit written to docs/pharma_coverage_audit.md | Missing: ${missingCompanies.length}, Partial: ${partialCompanies.length}, Complete: ${completeCompanies.length}`
  );

  if (auditOnly) return;

  // Prioritize Benham (107) first, then all completely missing companies, then partial companies
  const benham = medexCompanies.find((c) => c.id === '107');
  const orderedTargets = [
    ...(benham ? [benham] : []),
    ...missingCompanies.filter((c) => c.id !== '107'),
    ...partialCompanies.sort((a, b) => b.expectedBrands - b.localCount - (a.expectedBrands - a.localCount)),
  ];

  // Collect brand URLs to fetch (skipping already harvested in checkpoint)
  const queue: { url: string; companyName: string }[] = [];
  const queuedSet = new Set<string>(Object.keys(state.completedUrls));

  for (const comp of orderedTargets) {
    if (queue.length >= maxBrandsToFetch) break;
    const brandList = await fetchCompanyBrandUrls(comp);
    let addedForComp = 0;
    for (const b of brandList) {
      if (queuedSet.has(b.url)) continue;
      // If company already has partial coverage, still queue if preview brand isn't obviously in local DB
      queuedSet.add(b.url);
      queue.push({ url: b.url, companyName: comp.name });
      addedForComp++;
      if (queue.length >= maxBrandsToFetch) break;
    }
    if (addedForComp > 0) {
      console.log(`Queued ${addedForComp} brands from ${comp.name} (ID ${comp.id})`);
    }
  }

  console.log(`Total brand detail pages to harvest: ${queue.length} (Checkpoint already has ${Object.keys(state.completedUrls).length})`);

  // Fetch brand details with polite concurrency 4 & 200ms delay
  const CONCURRENCY = 4;
  let processed = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < queue.length) {
      const idx = cursor++;
      const item = queue[idx];
      const html = await fetchWithRetry(item.url);
      if (html) {
        const parsed = parseBrandDetail(html, item.url, item.companyName);
        if (parsed) {
          state.completedUrls[item.url] = parsed;
        }
      } else {
        state.failedUrls.push(item.url);
      }
      processed++;
      if (processed % 25 === 0 || processed === queue.length) {
        fs.writeFileSync(statePath, JSON.stringify(state));
        console.log(`Harvested ${processed} / ${queue.length} brands...`);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  fs.writeFileSync(statePath, JSON.stringify(state));

  // Merge all harvested brands into existingMap
  let newlyAdded = 0;
  let priceUpdated = 0;
  for (const hb of Object.values(state.completedUrls)) {
    const key = makeCompositeKey(hb.brandName, hb.strength, hb.dosageForm, hb.manufacturerName);
    const existing = existingMap.get(key);
    if (existing) {
      if (hb.mrpPerPiece > 0) {
        existing.mrpPerPiece = hb.mrpPerPiece;
        existing.mrpPerStrip = hb.mrpPerStrip;
        existing.tpPerStrip = hb.tpPerStrip;
        existing.packSize = hb.packSize;
        existing.piecesPerStrip = hb.piecesPerStrip;
        existing.stripsPerBox = hb.stripsPerBox;
        priceUpdated++;
      }
      if ((!existing.genericName || existing.genericName === 'Unknown') && hb.genericName !== 'Unknown') {
        existing.genericName = hb.genericName;
      }
    } else {
      existingMap.set(key, {
        ...hb,
        id: `med-${existingMap.size + 1}`,
      });
      newlyAdded++;
    }
  }

  const allMerged = Array.from(existingMap.values());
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
  fs.writeFileSync(seedPath, JSON.stringify(slimTuples));

  // Regenerate chunked SQL files
  const now = new Date().toISOString();
  fs.mkdirSync(path.resolve('seed/chunks'), { recursive: true });
  // Remove old chunks first
  for (const f of fs.readdirSync(path.resolve('seed/chunks'))) {
    fs.unlinkSync(path.resolve('seed/chunks', f));
  }

  const BATCH_SIZE = 100;
  const CHUNK_STATEMENTS = 10;
  const statements: string[] = [];

  for (let i = 0; i < allMerged.length; i += BATCH_SIZE) {
    const slice = allMerged.slice(i, i + BATCH_SIZE);
    const values = slice.map(
      (m) =>
        `(${escapeSql(m.id)}, ${escapeSql(makeCompositeKey(m.brandName, m.strength, m.dosageForm, m.manufacturerName))}, ${escapeSql(m.brandName)}, ${escapeSql(m.genericName)}, ${escapeSql(m.strength)}, ${escapeSql(m.dosageForm)}, ${escapeSql(m.manufacturerName)}, ${escapeSql(m.packSize)}, ${m.piecesPerStrip}, ${m.stripsPerBox}, ${m.mrpPerStrip}, ${m.mrpPerPiece}, ${m.tpPerStrip}, '', '', 5, ${escapeSql(now)})`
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

  console.log(
    JSON.stringify({
      totalMedicines: allMerged.length,
      newlyAdded,
      priceUpdated,
      sqlChunks: chunkIdx - 1,
    })
  );
}

main();
