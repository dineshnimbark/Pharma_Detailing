import React from 'react';
import { X } from 'lucide-react';
import type { ProductRecord } from '../types/pharma';

interface PrescribingInfoDrawerProps {
  product: ProductRecord;
  isOpen: boolean;
  onClose: () => void;
}

export const PrescribingInfoDrawer: React.FC<PrescribingInfoDrawerProps> = ({
  product,
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  const pi = product.prescribingInfo;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-[#0f172a]/50"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Prescribing Information for ${product.name}`}
    >
      <div
        className="w-full max-w-[1440px] max-h-[58vh] overflow-hidden rounded-t-2xl border-t-2 border-[#0d9488] bg-white shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* High-contrast #064E3B Grab Handle Bar */}
        <div className="flex items-center justify-between border-b border-[#e2e8f0] px-6 py-4">
          <div className="flex items-center gap-4">
            <div className="h-1.5 w-12 rounded-full bg-[#064e3b]" aria-hidden="true" />
            <div>
              <h3 className="font-display text-base font-bold text-[#003527]">
                Prescribing Information — {product.name}
              </h3>
              <p className="text-xs text-[#64748b]">{product.molecule}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#e2e8f0] text-[#404944] hover:bg-[#f2f4f6] transition-colors"
            aria-label="Close Prescribing Information"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Dual-Column Scrollable Clinical Disclosures */}
        <div className="grid grid-cols-1 gap-6 overflow-y-auto px-6 py-5 md:grid-cols-2">
          <div className="space-y-4">
            <div>
              <h4 className="font-display text-xs font-bold tracking-wide text-[#064e3b]">
                Therapeutic Indications
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-[#191c1e]">{pi.indications}</p>
            </div>
            <div className="border-t border-[#e2e8f0] pt-4">
              <h4 className="font-display text-xs font-bold tracking-wide text-[#064e3b]">
                Dosage & Administration
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-[#191c1e]">{pi.dosage}</p>
            </div>
            <div className="border-t border-[#e2e8f0] pt-4">
              <h4 className="font-display text-xs font-bold tracking-wide text-[#064e3b]">
                Storage & Handling
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-[#404944]">{pi.storage}</p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <h4 className="font-display text-xs font-bold tracking-wide text-[#93000a]">
                Contraindications
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-[#191c1e]">{pi.contraindications}</p>
            </div>
            <div className="border-t border-[#e2e8f0] pt-4">
              <h4 className="font-display text-xs font-bold tracking-wide text-[#574100]">
                Adverse Reactions & Precautions
              </h4>
              <p className="mt-1.5 text-sm leading-relaxed text-[#191c1e]">{pi.adverseEvents}</p>
            </div>
            <div className="border-t border-[#e2e8f0] pt-4 text-xs text-[#64748b]">
              For the use of a Registered Medical Practitioner or Hospital only. Stored locally on device for offline detailing.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
