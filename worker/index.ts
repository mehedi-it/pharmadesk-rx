import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { registerSyncAndAuthRoutes, type WorkerEnv } from './syncOps';

export type Env = WorkerEnv;

interface SyncItemPayload {
  id: string;
  entityType: string;
  entityId: string;
  action: 'upsert' | 'delete';
  payload: string;
  createdAt: string;
}

const app = new Hono<{ Bindings: Env }>();

app.use('/api/*', cors());
app.use('/api/*', async (c, next) => {
  if (c.req.header('x-demo-mode') === 'true' || c.req.query('demo') === '1') {
    return c.json({ ok: false, error: 'Demo mode cannot access server endpoints' }, 403);
  }
  return next();
});
registerSyncAndAuthRoutes(app);

app.get('/api/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT 1').first();
    return c.json({ ok: true, service: 'PharmaDesk Rx API', d1: 'connected' });
  } catch (err) {
    return c.json({ ok: true, service: 'PharmaDesk Rx API', d1: 'uninitialized', detail: String(err) });
  }
});

app.get('/api/medicines', async (c) => {
  const q = (c.req.query('q') || '').trim().toLowerCase();
  const limit = Math.min(Number(c.req.query('limit') || 100), 500);
  try {
    if (!q) {
      const res = await c.env.DB.prepare('SELECT * FROM medicines ORDER BY brand_name ASC LIMIT ?').bind(limit).all();
      return c.json({ items: res.results });
    }
    const like = `%${q}%`;
    const res = await c.env.DB.prepare(
      `SELECT * FROM medicines
       WHERE lower(brand_name) LIKE ? OR lower(generic_name) LIKE ? OR barcode = ? OR lower(rack_location) LIKE ?
       ORDER BY brand_name ASC LIMIT ?`
    )
      .bind(like, like, q, like, limit)
      .all();
    return c.json({ items: res.results });
  } catch (err) {
    return c.json({ error: String(err) }, 500);
  }
});

app.post('/api/sync', async (c) => {
  try {
    const body = (await c.req.json()) as { items?: SyncItemPayload[] };
    const items = body.items ?? [];
    if (!Array.isArray(items) || items.length === 0) {
      return c.json({ ok: true, processed: 0 });
    }

    const statements: D1PreparedStatement[] = [];

    for (const item of items) {
      const data = JSON.parse(item.payload || '{}') as Record<string, unknown>;
      const now = new Date().toISOString();

      switch (item.entityType) {
        case 'medicine':
          if (item.action === 'delete') {
            statements.push(c.env.DB.prepare('DELETE FROM medicines WHERE id = ?').bind(item.entityId));
          } else {
            statements.push(
              c.env.DB.prepare(
                `INSERT INTO medicines (
                  id, composite_key, brand_name, generic_name, strength, dosage_form,
                  manufacturer_name, pack_size, pieces_per_strip, strips_per_box,
                  mrp_per_strip, mrp_per_piece, tp_per_strip, barcode, rack_location, reorder_level_strips, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  pieces_per_strip = excluded.pieces_per_strip,
                  strips_per_box = excluded.strips_per_box,
                  mrp_per_strip = excluded.mrp_per_strip,
                  mrp_per_piece = excluded.mrp_per_piece,
                  tp_per_strip = excluded.tp_per_strip,
                  rack_location = excluded.rack_location,
                  updated_at = excluded.updated_at`
              ).bind(
                String(data.id ?? item.entityId),
                String(data.compositeKey ?? item.entityId),
                String(data.brandName ?? ''),
                String(data.genericName ?? ''),
                String(data.strength ?? ''),
                String(data.dosageForm ?? 'Tablet'),
                String(data.manufacturerName ?? ''),
                String(data.packSize ?? '10x10'),
                Number(data.piecesPerStrip ?? 10),
                Number(data.stripsPerBox ?? 10),
                Number(data.mrpPerStrip ?? 0),
                Number(data.mrpPerPiece ?? 0),
                Number(data.tpPerStrip ?? 0),
                String(data.barcode ?? ''),
                String(data.rackLocation ?? ''),
                Number(data.reorderLevelStrips ?? 5),
                now
              )
            );
          }
          break;

        case 'batch':
          statements.push(
            c.env.DB.prepare(
              `INSERT INTO batches (id, medicine_id, batch_no, expiry_date, qty_strips, tp_per_strip, mrp_per_strip, is_written_off, write_off_reason, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 expiry_date = excluded.expiry_date,
                 qty_strips = excluded.qty_strips,
                 tp_per_strip = excluded.tp_per_strip,
                 mrp_per_strip = excluded.mrp_per_strip,
                 is_written_off = excluded.is_written_off,
                 write_off_reason = excluded.write_off_reason,
                 updated_at = excluded.updated_at`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.medicineId ?? ''),
              String(data.batchNo ?? ''),
              String(data.expiryDate ?? ''),
              Number(data.qtyStrips ?? 0),
              Number(data.tpPerStrip ?? 0),
              Number(data.mrpPerStrip ?? 0),
              data.isWrittenOff ? 1 : 0,
              String(data.writeOffReason ?? ''),
              now
            )
          );
          break;

        case 'purchase':
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO purchases (id, invoice_no, supplier_id, supplier_name, purchase_date, payment_status, total_payable, paid_amount, due_amount, staff_id, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.invoiceNo ?? ''),
              data.supplierId ? String(data.supplierId) : null,
              String(data.supplierName ?? ''),
              String(data.purchaseDate ?? ''),
              String(data.paymentStatus ?? 'Paid (Cash)'),
              Number(data.totalPayable ?? 0),
              Number(data.paidAmount ?? 0),
              Number(data.dueAmount ?? 0),
              String(data.staffId ?? ''),
              String(data.createdAt ?? now)
            )
          );
          break;

        case 'purchase_item':
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO purchase_items (id, purchase_id, medicine_id, medicine_name, batch_no, expiry_date, box_qty, free_strips, tp_per_box, mrp_per_box, total_tp)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.purchaseId ?? ''),
              String(data.medicineId ?? ''),
              String(data.medicineName ?? ''),
              String(data.batchNo ?? ''),
              String(data.expiryDate ?? ''),
              Number(data.boxQty ?? 0),
              Number(data.freeStrips ?? 0),
              Number(data.tpPerBox ?? 0),
              Number(data.mrpPerBox ?? 0),
              Number(data.totalTp ?? 0)
            )
          );
          break;

        case 'sale':
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO sales (
                id, invoice_no, customer_id, customer_name, customer_phone, staff_id, staff_name,
                payment_mode, subtotal, discount, grand_total, paid_amount, due_amount, total_cost, profit, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.invoiceNo ?? ''),
              data.customerId ? String(data.customerId) : null,
              String(data.customerName ?? 'Walk-in Customer'),
              String(data.customerPhone ?? ''),
              String(data.staffId ?? ''),
              String(data.staffName ?? ''),
              String(data.paymentMode ?? 'Cash'),
              Number(data.subtotal ?? 0),
              Number(data.discount ?? 0),
              Number(data.grandTotal ?? 0),
              Number(data.paidAmount ?? 0),
              Number(data.dueAmount ?? 0),
              Number(data.totalCost ?? 0),
              Number(data.profit ?? 0),
              String(data.createdAt ?? now)
            )
          );
          break;

        case 'sale_item':
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO sale_items (id, sale_id, medicine_id, medicine_name, batch_id, unit_type, qty, strips_deducted, unit_price, subtotal, cost_total)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.saleId ?? ''),
              String(data.medicineId ?? ''),
              String(data.medicineName ?? ''),
              String(data.batchId ?? ''),
              String(data.unitType ?? 'Strip'),
              Number(data.qty ?? 0),
              Number(data.stripsDeducted ?? 0),
              Number(data.unitPrice ?? 0),
              Number(data.subtotal ?? 0),
              Number(data.costTotal ?? 0)
            )
          );
          break;

        case 'customer':
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO customers (id, name, phone, address, total_credit, total_repaid, current_due, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.name ?? ''),
              String(data.phone ?? ''),
              String(data.address ?? ''),
              Number(data.totalCredit ?? 0),
              Number(data.totalRepaid ?? 0),
              Number(data.currentDue ?? 0),
              now
            )
          );
          break;

        case 'supplier':
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO suppliers (id, name, company, phone, total_billed, total_paid, current_due, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.name ?? ''),
              String(data.company ?? ''),
              String(data.phone ?? ''),
              Number(data.totalBilled ?? 0),
              Number(data.totalPaid ?? 0),
              Number(data.currentDue ?? 0),
              now
            )
          );
          break;

        case 'ledger_tx':
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO ledger_transactions (id, party_type, party_id, party_name, tx_type, amount, payment_mode, reference_no, note, staff_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.partyType ?? 'customer'),
              String(data.partyId ?? ''),
              String(data.partyName ?? ''),
              String(data.txType ?? 'payment'),
              Number(data.amount ?? 0),
              String(data.paymentMode ?? 'Cash'),
              String(data.referenceNo ?? ''),
              String(data.note ?? ''),
              String(data.staffName ?? ''),
              String(data.createdAt ?? now)
            )
          );
          break;

        case 'expense':
          statements.push(
            c.env.DB.prepare(
              `INSERT OR REPLACE INTO expenses (id, category, note, amount, staff_name, created_at)
               VALUES (?, ?, ?, ?, ?, ?)`
            ).bind(
              String(data.id ?? item.entityId),
              String(data.category ?? ''),
              String(data.note ?? ''),
              Number(data.amount ?? 0),
              String(data.staffName ?? ''),
              String(data.createdAt ?? now)
            )
          );
          break;

        case 'staff':
          if (item.action === 'delete') {
            statements.push(c.env.DB.prepare('DELETE FROM staff WHERE id = ?').bind(item.entityId));
          } else {
            statements.push(
              c.env.DB.prepare(
                `INSERT OR REPLACE INTO staff (id, name, role, pin, shift, can_edit_mrp, can_view_profit, can_delete_invoice, is_active, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).bind(
                String(data.id ?? item.entityId),
                String(data.name ?? ''),
                String(data.role ?? 'salesperson'),
                String(data.pin ?? '0000'),
                String(data.shift ?? ''),
                data.canEditMrp ? 1 : 0,
                data.canViewProfit ? 1 : 0,
                data.canDeleteInvoice ? 1 : 0,
                data.isActive !== false ? 1 : 0,
                now
              )
            );
          }
          break;

        case 'setting':
          statements.push(
            c.env.DB.prepare(`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)`)
              .bind(String(data.key ?? item.entityId), String(data.value ?? ''), now)
          );
          break;
      }
    }

    if (statements.length > 0) {
      await c.env.DB.batch(statements);
    }

    return c.json({ ok: true, processed: items.length });
  } catch (err) {
    return c.json({ ok: false, error: String(err) }, 500);
  }
});

app.post('/api/admin/sync-company', async (c) => {
  try {
    const body = (await c.req.json()) as { query?: string };
    const raw = (body.query || '').trim();
    if (!raw) return c.json({ ok: false, error: 'Company URL or name is required' }, 400);

    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html',
    };

    let brandsBaseUrl = '';
    let companyName = raw;

    if (raw.startsWith('http')) {
      brandsBaseUrl = raw.replace(/\/$/, '');
      if (!brandsBaseUrl.endsWith('/brands')) brandsBaseUrl += '/brands';
    } else {
      // Search MedEx companies directory pages 1..8 for matching name
      const needle = raw.toLowerCase();
      for (let p = 1; p <= 8; p++) {
        const res = await fetch(`https://medex.com.bd/companies?page=${p}`, { headers });
        if (!res.ok) continue;
        const html = await res.text();
        const rx = /href="(https:\/\/medex\.com\.bd\/companies\/\d+\/[^"\/]+)(?:\/brands)?"[^>]*>([\s\S]*?)<\/a>/gi;
        for (const m of html.matchAll(rx)) {
          const name = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
          if (name.toLowerCase().includes(needle)) {
            brandsBaseUrl = `${m[1]}/brands`;
            companyName = name;
            break;
          }
        }
        if (brandsBaseUrl) break;
      }
    }

    if (!brandsBaseUrl) {
      return c.json({ ok: false, error: `Could not find MedEx company matching "${raw}"` }, 404);
    }

    // Fetch up to 5 pages of brands for this company
    const brandUrls = new Set<string>();
    for (let p = 1; p <= 5; p++) {
      const res = await fetch(`${brandsBaseUrl}?page=${p}`, { headers });
      if (!res.ok) break;
      const html = await res.text();
      let foundOnPage = 0;
      for (const m of html.matchAll(/href="(https:\/\/medex\.com\.bd\/brands\/\d+\/[^"]+)"/g)) {
        brandUrls.add(m[1]);
        foundOnPage++;
      }
      if (foundOnPage === 0 || !html.includes(`page=${p + 1}`)) break;
    }

    const now = new Date().toISOString();
    const syncedItems: Record<string, unknown>[] = [];
    const statements: D1PreparedStatement[] = [];

    for (const bUrl of Array.from(brandUrls).slice(0, 80)) {
      const res = await fetch(bUrl, { headers });
      if (!res.ok) continue;
      const html = await res.text();
      const h1 = html.match(/<h1[^>]*class="[^"]*page-heading-1-l[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
      if (!h1) continue;
      const formMatch = h1[1].match(/<small[^>]*title="Dosage Form"[^>]*>([\s\S]*?)<\/small>/i);
      const dosageForm = (formMatch ? formMatch[1] : 'Tablet').replace(/<[^>]+>/g, '').trim();
      const brandName = h1[1].replace(/<small[\s\S]*?<\/small>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const strength = (html.match(/title="Strength"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const genericName = (html.match(/href="https:\/\/medex\.com\.bd\/generics\/\d+\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i)?.[1] || 'Unknown').replace(/<[^>]+>/g, ' ').trim();
      const mfgName = (html.match(/href="https:\/\/medex\.com\.bd\/companies\/\d+\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i)?.[1] || companyName).replace(/<[^>]+>/g, ' ').trim();
      const unitMatch = html.match(/Unit Price:\s*<\/span>\s*<span>\s*৳\s*([\d,.]+)/i);
      const unitPrice = unitMatch ? Number(unitMatch[1].replace(/,/g, '')) || 0 : 0;
      const single = /syrup|suspension|drop|injection|cream|ointment|gel|inhaler|spray|solution/i.test(dosageForm);
      const piecesPerStrip = single ? 1 : 10;
      const stripsPerBox = single ? 1 : 10;
      const mrpPerStrip = Number((unitPrice * piecesPerStrip).toFixed(2));
      const tpPerStrip = Number((mrpPerStrip * 0.85).toFixed(2));
      const id = `med-sync-${bUrl.match(/brands\/(\d+)/)?.[1] || Date.now()}`;
      const compositeKey = [brandName.toLowerCase(), strength.toLowerCase(), dosageForm.toLowerCase(), mfgName.toLowerCase()].join('|');

      statements.push(
        c.env.DB.prepare(
          `INSERT OR REPLACE INTO medicines (id, composite_key, brand_name, generic_name, strength, dosage_form, manufacturer_name, pack_size, pieces_per_strip, strips_per_box, mrp_per_strip, mrp_per_piece, tp_per_strip, barcode, rack_location, reorder_level_strips, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 5, ?)`
        ).bind(id, compositeKey, brandName, genericName, strength, dosageForm, mfgName, `${stripsPerBox}x${piecesPerStrip}`, piecesPerStrip, stripsPerBox, mrpPerStrip, unitPrice, tpPerStrip, now)
      );

      syncedItems.push({
        id,
        compositeKey,
        brandName,
        genericName,
        strength,
        dosageForm,
        manufacturerName: mfgName,
        packSize: `${stripsPerBox}x${piecesPerStrip}`,
        piecesPerStrip,
        stripsPerBox,
        mrpPerStrip,
        mrpPerPiece: unitPrice,
        tpPerStrip,
        barcode: '',
        rackLocation: '',
        reorderLevelStrips: 5,
        updatedAt: now,
      });
    }

    if (statements.length > 0) {
      await c.env.DB.batch(statements);
    }

    return c.json({ ok: true, companyName, syncedCount: syncedItems.length, items: syncedItems });
  } catch (err) {
    return c.json({ ok: false, error: String(err) }, 500);
  }
});

// Serve /data/medicines_seed.json with 24h CDN Edge Cache so repeat loads use 0 Worker invocations
app.get('/data/medicines_seed.json', async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'public, max-age=86400');
  return new Response(res.body, { status: res.status, headers });
});

// Fallback to Cloudflare Workers Static Assets (SPA)
app.all('*', async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  const path = new URL(c.req.url).pathname;
  if (path === '/demo' || path.startsWith('/demo/') || path.startsWith('/super-admin')) {
    const headers = new Headers(res.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    return new Response(res.body, { status: res.status, headers });
  }
  return res;
});

export default app;
