import React from 'react';
import { Printer, Share2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Sale, SaleItem } from '../types/models';

interface ReceiptContentProps {
  sale: Sale;
  items: SaleItem[];
  changeAmount?: number;
  withPrintId?: boolean;
}

export function CompactThermalReceipt({ sale, items, changeAmount = 0, withPrintId = true }: ReceiptContentProps) {
  const { pharmacyName, phone, dgdaLicense, receiptWidth } = useApp();
  const timeStr = new Date(sale.createdAt).toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div
      id={withPrintId ? 'thermal-receipt-print' : undefined}
      style={{ '--receipt-width': receiptWidth } as React.CSSProperties}
      className="bg-surface border border-soft-border-purple rounded-md p-2 text-left font-mono text-[11px] leading-tight text-on-surface"
    >
      {/* Compact Header */}
      <div className="text-center">
        <p className="font-bold uppercase text-[12px] leading-tight">{pharmacyName}</p>
        <p className="text-[10px] text-muted-slate">
          {phone} • {dgdaLicense}
        </p>
        <p className="text-[10px] tabular-nums">
          #{sale.invoiceNo} • {timeStr} • {sale.staffName}
        </p>
      </div>

      <div className="border-t border-dashed border-muted-slate/50 my-1" />

      {/* Single-Line Item Rows */}
      <div className="flex flex-col gap-0.5">
        {items.map((item) => (
          <div key={item.id} className="flex justify-between gap-1 tabular-nums">
            <span className="truncate flex-1">{item.medicineName}</span>
            <span className="shrink-0">
              {item.qty}×{item.unitType.charAt(0)}
            </span>
            <span className="shrink-0 font-semibold w-14 text-right">৳{item.subtotal.toFixed(0)}</span>
          </div>
        ))}
      </div>

      <div className="border-t border-dashed border-muted-slate/50 my-1" />

      {/* Compact Totals */}
      {sale.discount > 0 && (
        <div className="flex justify-between text-[10px] tabular-nums">
          <span>
            Sub: ৳{sale.subtotal.toFixed(0)} | Disc: -৳{sale.discount.toFixed(0)}
          </span>
          <span></span>
        </div>
      )}
      <div className="flex justify-between font-bold text-[12px] tabular-nums">
        <span>TOTAL</span>
        <span>৳{sale.grandTotal.toFixed(0)}</span>
      </div>
      <div className="flex justify-between text-[10px] tabular-nums">
        <span>Paid: {sale.paymentMode}</span>
        <span>{changeAmount > 0 ? `Change: ৳${changeAmount.toFixed(0)}` : ''}</span>
      </div>

      {/* 1-Line Footer */}
      <p className="text-center text-[9.5px] text-muted-slate mt-1">
        Thank you! Software: Mehedi IT Solution (mehediit.com)
      </p>
    </div>
  );
}

interface ReceiptModalProps {
  sale: Sale;
  items: SaleItem[];
  changeAmount?: number;
  onClose: () => void;
}

export function ReceiptModal({ sale, items, changeAmount = 0, onClose }: ReceiptModalProps) {
  const { pharmacyName, receiptWidth, setReceiptWidth } = useApp();

  const shareReceiptOnWhatsApp = () => {
    const lines = items
      .map((i) => `• ${i.medicineName} (${i.qty} ${i.unitType}) = ৳${i.subtotal.toFixed(0)}`)
      .join('\n');
    const text = `*${pharmacyName}*\nInv: ${sale.invoiceNo}\n${lines}\n*Total: ৳${sale.grandTotal.toFixed(0)}* (${sale.paymentMode})\nThank you!`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-surface-card border border-soft-border-purple rounded-xl p-5 shadow-xl flex flex-col gap-3">
        <div className="flex items-center justify-between no-print">
          <div className="inline-flex items-center gap-1 bg-pale-lavender p-0.5 rounded-full border border-soft-border-purple">
            {(['58mm', '80mm'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => void setReceiptWidth(w)}
                className={`px-2.5 py-1 rounded-full font-label text-[12px] ${
                  receiptWidth === w ? 'bg-primary text-on-primary' : 'text-muted-slate'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} className="text-muted-slate">
            <X className="w-5 h-5" />
          </button>
        </div>

        <CompactThermalReceipt sale={sale} items={items} changeAmount={changeAmount} withPrintId />

        <div className="grid grid-cols-2 gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] rounded-md bg-primary text-on-primary font-label text-label-lg inline-flex items-center justify-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>Print [Enter]</span>
          </button>
          <button
            type="button"
            onClick={shareReceiptOnWhatsApp}
            className="min-h-[44px] rounded-md bg-surface-card border border-soft-border-purple text-primary font-label text-label-lg inline-flex items-center justify-center gap-1.5"
          >
            <Share2 className="w-4 h-4" />
            <span>WhatsApp</span>
          </button>
        </div>
      </div>
    </div>
  );
}
