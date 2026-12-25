import { ChevronDown, Tag, X } from 'lucide-react';
import type { Article, Product } from '../types/cms';

export interface BrandOption {
  name: string;
  count: number;
}

export interface ProductLookupMap {
  byId: Map<string, Product>;
  bySlug: Map<string, Product>;
}

export function buildProductLookupMap(products: Product[]): ProductLookupMap {
  const byId = new Map<string, Product>();
  const bySlug = new Map<string, Product>();
  products.forEach((p) => {
    byId.set(p.id, p);
    if (p.relatedArticleSlug) {
      bySlug.set(p.relatedArticleSlug, p);
    }
  });
  return { byId, bySlug };
}

export function getProductForArticle(
  article: Article,
  lookup: ProductLookupMap
): Product | undefined {
  return (
    (article.productId ? lookup.byId.get(article.productId) : undefined) ||
    lookup.bySlug.get(article.slug)
  );
}

export function buildBrandOptions(items: Array<Product | undefined>): BrandOption[] {
  const counts = new Map<string, number>();
  items.forEach((prod) => {
    const brand = prod?.brand?.trim();
    if (!brand || brand.toLowerCase() === 'soft life picks') return;
    counts.set(brand, (counts.get(brand) || 0) + 1);
  });
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function matchesBrandFilter(
  product: Product | undefined,
  selectedBrand: string
): boolean {
  if (!selectedBrand || selectedBrand === 'all') return true;
  const prodBrand = (product?.brand || '').trim().toLowerCase();
  return prodBrand === selectedBrand.trim().toLowerCase();
}

interface ProductFilterBarProps {
  selectedBrand: string;
  brandOptions: BrandOption[];
  onSelectBrand: (value: string) => void;
  ariaScope?: string;
  className?: string;
  showResetWhenActive?: boolean;
  onReset?: () => void;
}

export function ProductFilterBar({
  selectedBrand,
  brandOptions,
  onSelectBrand,
  ariaScope = 'items',
  className = '',
  showResetWhenActive = false,
  onReset,
}: ProductFilterBarProps) {
  const isFiltered = selectedBrand !== 'all';

  if (brandOptions.length === 0 && !isFiltered) {
    return null;
  }

  return (
    <div className={`flex flex-wrap items-center gap-2.5 ${className}`}>
      <span className="text-[11px] uppercase tracking-wider font-medium text-[#7B736C] mr-1">
        Refine by
      </span>

      <div className="relative">
        <Tag className="w-3.5 h-3.5 text-[#A56572] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <select
          value={selectedBrand}
          onChange={(e) => onSelectBrand(e.target.value)}
          aria-label={`Filter ${ariaScope} by brand`}
          className="appearance-none pl-9 pr-8 py-1.5 bg-white border border-[#DFD5CA] hover:border-[#C9A98F] rounded-full text-xs font-medium text-[#34312F] focus:outline-none focus:border-[#A56572] cursor-pointer max-w-[220px]"
        >
          <option value="all">All Brands</option>
          {brandOptions.map((b) => (
            <option key={b.name} value={b.name}>
              {b.name} ({b.count})
            </option>
          ))}
        </select>
        <ChevronDown className="w-3.5 h-3.5 text-[#7B736C] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      </div>

      {showResetWhenActive && isFiltered && onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#A56572] hover:text-[#7D4652] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Reset</span>
        </button>
      )}
    </div>
  );
}

interface ActiveProductFilterChipsProps {
  selectedBrand: string;
  onClearBrand: () => void;
}

export function ActiveProductFilterChips({
  selectedBrand,
  onClearBrand,
}: ActiveProductFilterChipsProps) {
  if (selectedBrand === 'all') return null;

  return (
    <button
      type="button"
      onClick={onClearBrand}
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F4E8E5] text-xs font-medium text-[#A56572] hover:bg-[#ECDAD5] transition-colors cursor-pointer"
    >
      <span>Brand: {selectedBrand}</span>
      <X className="w-3 h-3" aria-hidden="true" />
    </button>
  );
}
