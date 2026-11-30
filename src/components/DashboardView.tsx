import React, { useMemo, useState } from 'react';
import { ChevronRight, Layers, Play, Search, X } from 'lucide-react';
import { SPECIALTIES } from '../types/pharma';
import type {
  LibraryMetadata,
  ProductRecord,
  SlideRecord,
  SpecialtyCode,
} from '../types/pharma';
import { BlobImage } from './BlobImage';

interface DashboardViewProps {
  companyName: string;
  isAdmin: boolean;
  products: ProductRecord[];
  slidesByProduct: Map<string, SlideRecord[]>;
  selectedSpecialty: SpecialtyCode;
  onSelectSpecialty: (code: SpecialtyCode) => void;
  onSelectProduct: (productId: string) => void;
  onStartPresentation: (productId: string, startIndex?: number) => void;
  libraryMeta: LibraryMetadata;
  onGoToAdmin: () => void;
  cloudUpdateVersion?: string | null;
  pendingDownloadCount?: number;
  onOpenCloudSync?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  companyName,
  isAdmin,
  products,
  slidesByProduct,
  selectedSpecialty,
  onSelectSpecialty,
  onSelectProduct,
  onStartPresentation,
  libraryMeta,
  onGoToAdmin,
  cloudUpdateVersion,
  pendingDownloadCount = 0,
  onOpenCloudSync,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const specialtyCounts = useMemo(() => {
    const counts = new Map<SpecialtyCode, number>();
    for (const spec of SPECIALTIES) {
      if (spec.code === 'ALL') {
        counts.set('ALL', products.length);
      } else {
        counts.set(
          spec.code,
          products.filter((p) => p.specialtyIds.includes(spec.code as Exclude<SpecialtyCode, 'ALL'>)).length,
        );
      }
    }
    return counts;
  }, [products]);

  const activeSpecialtyDef =
    SPECIALTIES.find((s) => s.code === selectedSpecialty) ?? SPECIALTIES[SPECIALTIES.length - 1];

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesSpec =
        selectedSpecialty === 'ALL' || p.specialtyIds.includes(selectedSpecialty);
      if (!matchesSpec) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.molecule.toLowerCase().includes(q) ||
        p.therapeuticClass.toLowerCase().includes(q) ||
        p.specialtyIds.some((code) => code.toLowerCase().includes(q))
      );
    });
  }, [products, selectedSpecialty, searchQuery]);

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col px-4 py-5 sm:px-6 lg:px-8">
      {/* Compact Horizontal Specialty Bar for Portrait Tablets (< 768px) */}
      <div className="mb-4 md:hidden">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
          {SPECIALTIES.map((spec) => {
            const isActive = spec.code === selectedSpecialty;
            const count = specialtyCounts.get(spec.code) ?? 0;
            return (
              <button
                key={spec.code}
                type="button"
                onClick={() => onSelectSpecialty(spec.code)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  isActive
                    ? 'border-[#064e3b] bg-[#064e3b] text-white'
                    : 'border-[#e2e8f0] bg-white text-[#191c1e]'
                }`}
              >
                <span>{spec.shortLabel}</span>
                <span className={isActive ? 'text-[#86f2e4]' : 'text-[#64748b]'}>({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 12-Column Tablet & Desktop Layout (activates at md: 768px+ for 10" Android Tablets) */}
      <div className="grid flex-1 grid-cols-1 gap-5 md:grid-cols-12 lg:gap-6">
        {/* Left Specialty Navigation Rail (md+) */}
        <aside className="hidden md:col-span-4 md:block lg:col-span-3" aria-label="Medical Specialties">
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl border border-[#e2e8f0] bg-white p-4">
            <div className="border-b border-[#e2e8f0] px-2 pb-3">
              <h2 className="font-display text-sm font-bold text-[#003527]">
                Therapeutic Specialties
              </h2>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Select specialty to filter detailing decks
              </p>
            </div>

            <div className="mt-3 space-y-1">
              {SPECIALTIES.map((spec) => {
                const isActive = spec.code === selectedSpecialty;
                const count = specialtyCounts.get(spec.code) ?? 0;
                return (
                  <button
                    key={spec.code}
                    type="button"
                    onClick={() => onSelectSpecialty(spec.code)}
                    className={`flex min-h-[50px] w-full items-center justify-between rounded-xl px-3.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d9488] ${
                      isActive
                        ? 'bg-[#064e3b] text-white'
                        : 'bg-transparent text-[#191c1e] hover:bg-[#f2f4f6]'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono text-xs font-bold tracking-wide ${
                            isActive ? 'text-[#86f2e4]' : 'text-[#0d9488]'
                          }`}
                        >
                          {spec.shortLabel}
                        </span>
                      </div>
                      <p
                        className={`truncate text-sm font-semibold ${
                          isActive ? 'text-white' : 'text-[#0f172a]'
                        }`}
                      >
                        {spec.fullName}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                        isActive ? 'text-white/85' : 'text-[#64748b]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right Columns: Search + Product Portfolio Grid */}
        <main className="flex flex-col md:col-span-8 lg:col-span-9">
          {/* Specialty Heading & Search Bar */}
          <div className="flex flex-col gap-4 pb-5 border-b border-[#e2e8f0] sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold text-[#0d9488]">
                {activeSpecialtyDef.shortLabel} · Offline Detailing Library
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#0f172a] lg:text-3xl">
                {activeSpecialtyDef.fullName}
              </h1>
              <p className="mt-1 text-sm text-[#404944]">{activeSpecialtyDef.description}</p>
            </div>

            <div className="relative w-full sm:w-80">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search product or molecule…"
                aria-label="Search pharmaceutical products"
                className="min-h-[48px] w-full rounded-xl border border-[#e2e8f0] bg-white pl-10 pr-10 text-sm text-[#0f172a] placeholder:text-[#64748b] focus:border-[#0d9488] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#f2f4f6]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Product Grid */}
          {filteredProducts.length === 0 ? (
            <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-[#e2e8f0] bg-white px-6 py-16 text-center">
              <Layers className="h-10 w-10 text-[#0d9488]" />
              <h3 className="mt-4 font-display text-lg font-bold text-[#0f172a]">
                No products match this filter
              </h3>
              <p className="mt-1 max-w-md text-sm text-[#64748b]">
                {searchQuery
                  ? `No products matched "${searchQuery}" under ${activeSpecialtyDef.fullName}.`
                  : `No products are currently assigned to ${activeSpecialtyDef.fullName}.`}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="min-h-[48px] rounded-lg border border-[#e2e8f0] bg-white px-5 text-sm font-semibold text-[#0f172a] hover:bg-[#f2f4f6]"
                  >
                    Clear Search
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={onGoToAdmin}
                    className="min-h-[48px] rounded-lg bg-[#064e3b] px-5 text-sm font-semibold text-white hover:bg-[#003527]"
                  >
                    Add Product in Admin
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:gap-5 xl:grid-cols-3">
              {filteredProducts.map((product) => {
                const slides = slidesByProduct.get(product.id) ?? [];
                const coverSlide = slides[0] ?? null;

                return (
                  <article
                    key={product.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white transition-colors hover:border-[#0d9488]/60"
                  >
                    {/* Landscape 16:10 Cover Thumbnail (aspect-locked, zero distortion) */}
                    <button
                      type="button"
                      onClick={() => onSelectProduct(product.id)}
                      className="relative aspect-[16/10] w-full overflow-hidden border-b border-[#e2e8f0] bg-[#f2f4f6] text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#0d9488]"
                    >
                      <BlobImage
                        blob={coverSlide?.thumbnailBlob}
                        alt={`${product.name} presentation cover`}
                        fallbackTitle={product.name}
                        className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.015]"
                      />
                    </button>

                    {/* Product Metadata & Touch Actions */}
                    <div className="flex flex-1 flex-col p-5">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(product.id)}
                          className="text-left focus-visible:outline-2 focus-visible:outline-[#0d9488]"
                        >
                          <h3 className="font-display text-lg font-bold text-[#0f172a] group-hover:text-[#064e3b] transition-colors">
                            {product.name}
                          </h3>
                        </button>
                        <span className="font-mono text-xs font-semibold text-[#64748b] tabular-nums shrink-0 pt-1">
                          {slides.length} {slides.length === 1 ? 'slide' : 'slides'}
                        </span>
                      </div>

                      <p className="mt-1 line-clamp-2 text-sm text-[#404944]">{product.molecule}</p>

                      {/* Clean Unboxed Metadata (Zero Pill Enclosures) */}
                      <p className="mt-3 text-xs font-medium text-[#64748b]">
                        {product.specialtyIds.join(' · ')}
                      </p>

                      <div className="mt-auto flex items-center gap-2.5 pt-5">
                        <button
                          type="button"
                          onClick={() => onStartPresentation(product.id, 0)}
                          disabled={slides.length === 0}
                          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#064e3b] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#003527] disabled:opacity-40 whitespace-nowrap"
                        >
                          <Play className="h-4 w-4 fill-current" />
                          Present
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectProduct(product.id)}
                          className="inline-flex min-h-[48px] items-center justify-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-3.5 text-sm font-semibold text-[#0f172a] transition-colors hover:bg-[#f2f4f6] whitespace-nowrap"
                        >
                          Details
                          <ChevronRight className="h-4 w-4 text-[#64748b]" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {/* Discreet Corporate Footer Attribution */}
      <footer className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-[#e2e8f0] pt-5 text-xs text-[#64748b] sm:flex-row">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#003527]">{companyName}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">Offline Library v{libraryMeta.packageVersion}</span>
          {cloudUpdateVersion && pendingDownloadCount > 0 && onOpenCloudSync ? (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenCloudSync}
                className="font-semibold text-[#0d9488] underline hover:text-[#064e3b]"
              >
                Update v{cloudUpdateVersion} ready ({pendingDownloadCount} changed)
              </button>
            </>
          ) : onOpenCloudSync ? (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenCloudSync}
                className="font-semibold text-[#0d9488] underline hover:text-[#064e3b]"
              >
                Sync Library Updates
              </button>
            </>
          ) : (
            <>
              <span aria-hidden="true">·</span>
              <span>Local Offline Detailing Ready</span>
            </>
          )}
        </div>
        <p className="font-medium text-[#404944]">Designed by MARVYN Media</p>
      </footer>
    </div>
  );
};
