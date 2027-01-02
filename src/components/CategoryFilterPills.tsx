import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Category } from '../types/cms';

interface CategoryFilterPillsProps {
  categories: Category[];
  subcategoriesByParent?: Map<string, Category[]>;
  selectedCategory: string;
  selectedSubcategory?: string;
  totalCount: number;
  categoryCounts: Map<string, number>;
  subcategoryCounts?: Map<string, number>;
  allLabel?: string;
  ariaLabel?: string;
  compact?: boolean;
  singleRow?: boolean;
  showSubcategoryPills?: boolean;
  onSelectCategory: (categorySlug: string) => void;
  onSelectSubcategory?: (categorySlug: string, subcategorySlug: string) => void;
}

export function CategoryFilterPills({
  categories,
  subcategoriesByParent,
  selectedCategory,
  selectedSubcategory = 'all',
  totalCount,
  categoryCounts,
  subcategoryCounts,
  allLabel = 'All Categories',
  ariaLabel = 'Filter by category',
  compact = false,
  singleRow = false,
  showSubcategoryPills = false,
  onSelectCategory,
  onSelectSubcategory,
}: CategoryFilterPillsProps) {
  const [openDropdownSlug, setOpenDropdownSlug] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openDropdownSlug) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenDropdownSlug(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDropdownSlug(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openDropdownSlug]);

  const activeCategoryObj =
    selectedCategory !== 'all'
      ? categories.find((c) => c.slug === selectedCategory)
      : undefined;
  const activeSubcategories =
    showSubcategoryPills && activeCategoryObj && subcategoriesByParent
      ? subcategoriesByParent.get(activeCategoryObj.slug) || []
      : [];

  const pillPadding = compact ? 'px-3.5 py-1.5 text-xs' : 'px-4 py-2 text-xs';
  const countClasses = (active: boolean) =>
    `inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded-full text-[10px] leading-none font-semibold tabular-nums transition-colors ${
      active
        ? 'bg-white/15 text-white'
        : 'bg-[#F4ECE7] text-[#7B736C]'
    }`;

  return (
    <div ref={containerRef} className="space-y-2.5">
      <div
        className={`flex items-center gap-2 py-1 ${
          singleRow
            ? 'flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap sm:overflow-visible'
            : 'flex-wrap'
        }`}
        role="group"
        aria-label={ariaLabel}
      >
        <div className="pill-slide-slot shrink-0">
          <button
            type="button"
            aria-pressed={selectedCategory === 'all'}
            onClick={() => {
              setOpenDropdownSlug(null);
              onSelectCategory('all');
            }}
            className={`pill-hover-bounce inline-flex items-center gap-2 ${pillPadding} rounded-full border font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-[#A56572] border-[#A56572] text-white matte-shadow-xs'
                : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:text-[#34312F] hover:border-[#C9A98F] hover:bg-[#FAF7F4]'
            }`}
          >
            <span>{allLabel}</span>
            <span className={countClasses(selectedCategory === 'all')}>
              {totalCount}
            </span>
          </button>
        </div>

        {categories.map((cat) => {
          const subs = subcategoriesByParent?.get(cat.slug) || [];
          const hasDropdown = subs.length > 0 && Boolean(onSelectSubcategory);
          const isCatActive = selectedCategory === cat.slug;
          const isOpen = openDropdownSlug === cat.slug;
          const activeSub =
            isCatActive && selectedSubcategory !== 'all'
              ? subs.find((s) => s.slug === selectedSubcategory)
              : undefined;
          const catCount = categoryCounts.get(cat.slug) || 0;
          const isMuted = !isCatActive && catCount === 0;

          return (
            <div key={cat.id} className={`pill-slide-slot relative shrink-0 ${isOpen ? 'z-20' : 'z-0'}`}>
              <button
                type="button"
                aria-pressed={isCatActive}
                aria-expanded={hasDropdown ? isOpen : undefined}
                aria-haspopup={hasDropdown ? 'menu' : undefined}
                onClick={() => {
                  if (hasDropdown) {
                    if (!isCatActive) {
                      onSelectCategory(cat.slug);
                      setOpenDropdownSlug(cat.slug);
                    } else {
                      setOpenDropdownSlug((prev) =>
                        prev === cat.slug ? null : cat.slug
                      );
                    }
                  } else {
                    setOpenDropdownSlug(null);
                    onSelectCategory(cat.slug);
                  }
                }}
                className={`pill-hover-bounce inline-flex items-center gap-1.5 ${pillPadding} rounded-full border font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  isCatActive
                    ? 'bg-[#A56572] border-[#A56572] text-white matte-shadow-xs'
                    : isMuted
                    ? 'bg-[#FFFDFA] border-[#EAE1D8] text-[#9A9087] hover:text-[#5E5751] hover:border-[#C9A98F]'
                    : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:text-[#34312F] hover:border-[#C9A98F] hover:bg-[#FAF7F4]'
                }`}
              >
                <span>{cat.name}</span>
                {activeSub && !showSubcategoryPills && (
                  <span className="opacity-90 font-normal">· {activeSub.name}</span>
                )}
                <span className={countClasses(isCatActive)}>{catCount}</span>
                {hasDropdown && (
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-85 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                )}
              </button>

              {hasDropdown && isOpen && onSelectSubcategory && (
                <div
                  role="menu"
                  aria-label={`${cat.name} subcategories`}
                  className="dropdown-panel-transition absolute left-0 top-full mt-2 z-30 min-w-[220px] bg-[#FFFDFA] border border-[#E8DDD4] rounded-2xl matte-shadow-md py-1.5"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenDropdownSlug(null);
                      onSelectSubcategory(cat.slug, 'all');
                    }}
                    className={`w-full flex items-center justify-between gap-3 text-left px-4 py-2 text-xs transition-colors cursor-pointer ${
                      isCatActive && selectedSubcategory === 'all'
                        ? 'bg-[#F4E8E5] text-[#A56572] font-semibold'
                        : 'text-[#34312F] hover:bg-[#FAF7F4]'
                    }`}
                  >
                    <span>All {cat.name}</span>
                    <span className="text-[11px] tabular-nums opacity-75">
                      {catCount}
                    </span>
                  </button>
                  {subs.map((sub) => {
                    const count =
                      subcategoryCounts?.get(`${cat.slug}:${sub.slug}`) ?? 0;
                    const isSubActive =
                      isCatActive && selectedSubcategory === sub.slug;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenDropdownSlug(null);
                          onSelectSubcategory(cat.slug, sub.slug);
                        }}
                        className={`w-full flex items-center justify-between gap-3 text-left px-4 py-2 text-xs transition-colors cursor-pointer ${
                          isSubActive
                            ? 'bg-[#F4E8E5] text-[#A56572] font-semibold'
                            : count > 0
                            ? 'text-[#5E5751] hover:bg-[#FAF7F4] hover:text-[#34312F]'
                            : 'text-[#9A9087] hover:bg-[#FAF7F4] hover:text-[#5E5751]'
                        }`}
                      >
                        <span>{sub.name}</span>
                        {subcategoryCounts && (
                          <span className="text-[11px] tabular-nums opacity-75">
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {activeCategoryObj &&
        activeSubcategories.length > 0 &&
        onSelectSubcategory && (
          <div
            key={activeCategoryObj.slug}
            role="group"
            aria-label={`${activeCategoryObj.name} subcategory filter pills`}
            className="pill-sub-slide-in flex flex-wrap items-center gap-1.5 py-0.5"
          >
            <span className="text-[11px] uppercase tracking-wider text-[#7B736C] mr-1">
              {activeCategoryObj.name}:
            </span>
            <button
              type="button"
              aria-pressed={selectedSubcategory === 'all'}
              onClick={() =>
                onSelectSubcategory(activeCategoryObj.slug, 'all')
              }
              className={`pill-hover-bounce inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-medium cursor-pointer ${
                selectedSubcategory === 'all'
                  ? 'bg-[#34312F] border-[#34312F] text-white'
                  : 'bg-[#FFFDFA] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
              }`}
            >
              <span>All</span>
              <span className="tabular-nums opacity-80">
                {categoryCounts.get(activeCategoryObj.slug) || 0}
              </span>
            </button>
            {activeSubcategories.map((sub) => {
              const count =
                subcategoryCounts?.get(`${activeCategoryObj.slug}:${sub.slug}`) ?? 0;
              const isSubActive = selectedSubcategory === sub.slug;
              return (
                <button
                  key={sub.id}
                  type="button"
                  aria-pressed={isSubActive}
                  onClick={() =>
                    onSelectSubcategory(activeCategoryObj.slug, sub.slug)
                  }
                  className={`pill-hover-bounce inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-medium cursor-pointer ${
                    isSubActive
                      ? 'bg-[#34312F] border-[#34312F] text-white'
                      : count > 0
                      ? 'bg-[#FFFDFA] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
                      : 'bg-[#FFFDFA] border-[#EAE1D8] text-[#9A9087] hover:text-[#5E5751] hover:border-[#C9A98F]'
                  }`}
                >
                  <span>{sub.name}</span>
                  {subcategoryCounts && (
                    <span className="tabular-nums opacity-80">{count}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
    </div>
  );
}
