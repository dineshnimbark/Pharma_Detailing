import React, { useState } from 'react';
import { ArrowLeft, FileText, Play, SlidersHorizontal } from 'lucide-react';
import { SPECIALTIES } from '../types/pharma';
import type { ProductRecord, SlideRecord } from '../types/pharma';
import { BlobImage } from './BlobImage';
import { PrescribingInfoDrawer } from './PrescribingInfoDrawer';

interface ProductDetailViewProps {
  isAdmin: boolean;
  product: ProductRecord;
  slides: SlideRecord[];
  onBack: () => void;
  onStartPresentation: (startIndex: number) => void;
  onEditInAdmin: () => void;
}

const SOURCE_TYPE_TEXT: Record<SlideRecord['sourceType'], string> = {
  image: 'Image',
  'pdf-page': 'PDF Page',
  'pptx-slide': 'PPTX Slide',
  'clinical-deck': 'Visual Aid',
};

export const ProductDetailView: React.FC<ProductDetailViewProps> = ({
  isAdmin,
  product,
  slides,
  onBack,
  onStartPresentation,
  onEditInAdmin,
}) => {
  const [piOpen, setPiOpen] = useState(false);
  const orderedSlides = [...slides].sort((a, b) => a.sortOrder - b.sortOrder);
  const coverSlide = orderedSlides[0] ?? null;

  const assignedSpecialtyNames = product.specialtyIds.map((code) => {
    const def = SPECIALTIES.find((s) => s.code === code);
    return def ? `${def.shortLabel} (${def.fullName})` : code;
  });

  return (
    <div className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6 lg:px-8">
      {/* Top Breadcrumb Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] pb-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#064e3b] hover:text-[#003527]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Specialties
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={onEditInAdmin}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#e2e8f0] bg-white px-4 text-sm font-semibold text-[#404944] hover:bg-[#f2f4f6]"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#0d9488]" />
            Manage Slides in Admin
          </button>
        )}
      </div>

      {/* Product Overview Hero Split (Tablet md+ side-by-side) */}
      <div className="mt-6 grid grid-cols-1 items-stretch gap-6 md:grid-cols-12 lg:gap-8">
        {/* Left: Cover Presentation Preview */}
        <div className="md:col-span-6">
          <button
            type="button"
            onClick={() => orderedSlides.length > 0 && onStartPresentation(0)}
            disabled={orderedSlides.length === 0}
            className="group relative block aspect-[16/10] w-full overflow-hidden rounded-2xl border border-[#e2e8f0] bg-[#f2f4f6] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d9488]"
          >
            <BlobImage
              blob={coverSlide?.imageBlob ?? coverSlide?.thumbnailBlob}
              alt={`${product.name} first presentation slide`}
              fallbackTitle={product.name}
              className="h-full w-full object-contain"
            />
            {orderedSlides.length > 0 && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-5 py-4">
                <span className="text-xs font-semibold text-white">
                  Tap slide to open full-screen presentation
                </span>
              </div>
            )}
          </button>
        </div>

        {/* Right: Product Identity & Detailing Controls */}
        <div className="flex flex-col justify-between rounded-2xl border border-[#e2e8f0] bg-white p-5 sm:p-6 md:col-span-6 lg:p-8">
          <div>
            <p className="text-xs font-semibold text-[#0d9488]">{product.therapeuticClass}</p>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-[#0f172a]">
              {product.name}
            </h1>
            <p className="mt-1.5 text-base font-medium text-[#404944]">{product.molecule}</p>

            <div className="mt-5 border-t border-[#e2e8f0] pt-5">
              <h2 className="text-xs font-semibold text-[#64748b]">Assigned Specialties</h2>
              <p className="mt-1 text-sm font-medium text-[#0f172a]">
                {assignedSpecialtyNames.length > 0
                  ? assignedSpecialtyNames.join(' · ')
                  : 'Unassigned'}
              </p>
            </div>

            <div className="mt-5 border-t border-[#e2e8f0] pt-5">
              <h2 className="text-xs font-semibold text-[#64748b]">Clinical Summary</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#404944]">{product.summary}</p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3 pt-4 border-t border-[#e2e8f0]">
            <button
              type="button"
              onClick={() => onStartPresentation(0)}
              disabled={orderedSlides.length === 0}
              className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-2.5 rounded-lg bg-[#064e3b] px-6 text-base font-semibold text-white transition-colors hover:bg-[#003527] disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="h-5 w-5 fill-current" />
              Start Presentation ({orderedSlides.length}{' '}
              {orderedSlides.length === 1 ? 'Slide' : 'Slides'})
            </button>
            <button
              type="button"
              onClick={() => setPiOpen(true)}
              className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-lg border-[1.5px] border-[#0d9488] bg-transparent px-5 text-sm font-semibold text-[#0d9488] transition-colors hover:bg-[#0d9488]/8 whitespace-nowrap"
            >
              <FileText className="h-4 w-4" />
              Prescribing Info
            </button>
          </div>
        </div>
      </div>

      {/* Ordered Presentation Slide Sequence */}
      <section className="mt-10">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-[#e2e8f0]">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0f172a]">
              Presentation Sequence
            </h2>
            <p className="mt-0.5 text-sm text-[#64748b]">
              Strict admin-defined slide order — tap any slide to begin detailing from that point
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#404944] tabular-nums">
            {orderedSlides.length} ordered items
          </span>
        </div>

        {orderedSlides.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-[#e2e8f0] bg-white p-10 text-center">
            <p className="text-sm font-semibold text-[#0f172a]">
              No presentation files have been imported for {product.name}.
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={onEditInAdmin}
                className="mt-4 min-h-[48px] rounded-lg bg-[#064e3b] px-5 text-sm font-semibold text-white hover:bg-[#003527]"
              >
                Import JPG, PDF, or PPTX Files
              </button>
            )}
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {orderedSlides.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => onStartPresentation(idx)}
                className="group flex flex-col overflow-hidden rounded-xl border border-[#e2e8f0] bg-white text-left transition-colors hover:border-[#0d9488]"
              >
                <div className="aspect-[16/10] w-full overflow-hidden border-b border-[#e2e8f0] bg-[#f2f4f6]">
                  <BlobImage
                    blob={slide.thumbnailBlob}
                    alt={`Slide ${idx + 1}: ${slide.title}`}
                    fallbackTitle={slide.title}
                    className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                  />
                </div>
                <div className="p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#64748b]">
                    <span className="font-mono font-bold text-[#064e3b] tabular-nums">
                      Slide {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span>{SOURCE_TYPE_TEXT[slide.sourceType]}</span>
                  </div>
                  <p className="mt-1 truncate text-sm font-semibold text-[#0f172a]">
                    {slide.title}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <PrescribingInfoDrawer product={product} isOpen={piOpen} onClose={() => setPiOpen(false)} />
    </div>
  );
};
