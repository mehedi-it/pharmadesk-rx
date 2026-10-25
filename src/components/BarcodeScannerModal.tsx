import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}

export function BarcodeScannerModal({ open, onClose, onDetected }: BarcodeScannerModalProps) {
  const [error, setError] = useState<string>('');
  const [manualCode, setManualCode] = useState('');
  const scannerRef = useRef<Html5Qrcode | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const regionId = 'pharmadesk-qr-reader';

    const startScanner = async () => {
      try {
        setError('');
        const qr = new Html5Qrcode(regionId);
        scannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 250, height: 150 } },
          (decodedText) => {
            if (!active) return;
            onDetected(decodedText);
            onClose();
          },
          () => {
            // ignore frame decode misses
          }
        );
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? `Camera unavailable: ${err.message}. Enter barcode manually below.`
              : 'Camera unavailable. Enter barcode manually below.'
          );
        }
      }
    };

    const timer = setTimeout(startScanner, 120);

    return () => {
      active = false;
      clearTimeout(timer);
      const qr = scannerRef.current;
      if (qr) {
        qr.stop().catch(() => undefined);
        scannerRef.current = null;
      }
    };
  }, [open, onClose, onDetected]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-surface-card border border-soft-border-purple rounded-xl p-6 shadow-xl flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-md bg-pale-lavender text-primary flex items-center justify-center">
              <Camera className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-title text-title-lg text-on-surface">Scan Medicine Barcode</h2>
              <p className="font-bengali text-bengali-sm text-muted-slate">বারকোড স্ক্যান করুন</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-md hover:bg-pale-lavender flex items-center justify-center text-muted-slate"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          id="pharmadesk-qr-reader"
          className="w-full min-h-[220px] rounded-lg overflow-hidden bg-surface border border-soft-border-purple"
        />

        {error && (
          <p className="text-body-md text-on-warning-container bg-warning-container rounded-md p-3">
            {error}
          </p>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualCode.trim()) {
              onDetected(manualCode.trim());
              setManualCode('');
              onClose();
            }
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Or type barcode (e.g. 8901234500011)..."
            className="flex-1 min-h-[44px] px-3 rounded-md bg-surface border border-soft-border-purple text-body-md focus:outline-none focus:border-primary"
          />
          <button
            type="submit"
            className="min-h-[44px] px-4 rounded-md bg-primary text-on-primary font-label text-label-md hover:bg-vibrant-violet"
          >
            Lookup
          </button>
        </form>
      </div>
    </div>
  );
}
