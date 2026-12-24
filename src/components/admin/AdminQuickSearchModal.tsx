import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, BookOpen, FileText, FolderTree, Package, Search, X } from 'lucide-react';
import { isProductReviewArticle } from '../../lib/articleKind';
import type { Article, Category, Product, UserRole } from '../../types/cms';
import type { AdminSection } from '../../pages/admin/AdminShell';

export interface QuickSearchNavItem {
  id: AdminSection;
  label: string;
  roles: UserRole[];
}

interface AdminQuickSearchModalProps {
  open: boolean;
  onClose: () => void;
  navItems: QuickSearchNavItem[];
  articles: Article[];
  products: Product[];
  categories: Category[];
  role: UserRole;
  onSelectSection: (section: AdminSection) => void;
  onEditArticle: (articleId: string) => void;
}

interface ResultEntry {
  key: string;
  group: 'Sections' | 'Reviews' | 'Blog Articles' | 'Products' | 'Categories';
  title: string;
  subtitle: string;
  icon: 'section' | 'review' | 'blog' | 'product' | 'category';
  action: () => void;
}

export function AdminQuickSearchModal({
  open,
  onClose,
  navItems,
  articles,
  products,
  categories,
  role,
  onSelectSection,
  onEditArticle,
}: AdminQuickSearchModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  const results = useMemo<ResultEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: ResultEntry[] = [];

    const visibleNav = navItems.filter((item) => item.roles.includes(role));
    for (const item of visibleNav) {
      if (!q || item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q)) {
        list.push({
          key: `sec-${item.id}`,
          group: 'Sections',
          title: item.label,
          subtitle: 'Jump to section',
          icon: 'section',
          action: () => {
            onSelectSection(item.id);
            onClose();
          },
        });
      }
    }

    if (q) {
      for (const art of articles) {
        const hay = `${art.title} ${art.slug} ${art.categorySlug} ${art.authorName}`.toLowerCase();
        if (!hay.includes(q)) continue;
        const isReview = isProductReviewArticle(art);
        list.push({
          key: `art-${art.id}`,
          group: isReview ? 'Reviews' : 'Blog Articles',
          title: art.title,
          subtitle: `${art.status} · ${art.categorySlug}`,
          icon: isReview ? 'review' : 'blog',
          action: () => {
            onEditArticle(art.id);
            onClose();
          },
        });
        if (list.length >= 28) break;
      }

      if (role !== 'author') {
        for (const prod of products) {
          const hay = `${prod.name} ${prod.brand} ${prod.categorySlug}`.toLowerCase();
          if (!hay.includes(q)) continue;
          list.push({
            key: `prod-${prod.id}`,
            group: 'Products',
            title: prod.name,
            subtitle: `${prod.brand || 'Product'} · ${prod.categorySlug}`,
            icon: 'product',
            action: () => {
              onSelectSection('products');
              onClose();
            },
          });
          if (list.length >= 34) break;
        }

        for (const cat of categories) {
          const hay = `${cat.name} ${cat.slug} ${cat.parentSlug}`.toLowerCase();
          if (!hay.includes(q)) continue;
          list.push({
            key: `cat-${cat.id}`,
            group: 'Categories',
            title: cat.name,
            subtitle: cat.parentSlug ? `Subcategory of ${cat.parentSlug}` : 'Top-level category',
            icon: 'category',
            action: () => {
              onSelectSection('categories');
              onClose();
            },
          });
          if (list.length >= 40) break;
        }
      }
    }

    return list.slice(0, q ? 20 : 10);
  }, [query, navItems, role, articles, products, categories, onSelectSection, onEditArticle, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (results.length > 0 ? (idx + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) => (results.length > 0 ? (idx - 1 + results.length) % results.length : 0));
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        results[activeIndex].action();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, results, activeIndex, onClose]);

  if (!open) return null;

  const renderIcon = (kind: ResultEntry['icon']) => {
    switch (kind) {
      case 'review':
        return <FileText className="w-4 h-4 text-[#A56572] shrink-0" />;
      case 'blog':
        return <BookOpen className="w-4 h-4 text-[#8C715B] shrink-0" />;
      case 'product':
        return <Package className="w-4 h-4 text-[#8C715B] shrink-0" />;
      case 'category':
        return <FolderTree className="w-4 h-4 text-[#8C715B] shrink-0" />;
      default:
        return <ArrowRight className="w-4 h-4 text-[#8C715B] shrink-0" />;
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] bg-[#1F1A17]/45 backdrop-blur-[2px] flex items-start justify-center pt-[12vh] px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick admin search"
    >
      <div
        className="w-full max-w-xl bg-white border border-[#EAE1D8] rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3.5 border-b border-[#EFE8E1] flex items-center gap-3">
          <Search className="w-4 h-4 text-[#8C715B] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a section, review, blog post, product, or category..."
            className="flex-1 bg-transparent text-sm text-[#34312F] placeholder:text-[#999088] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick search"
            className="p-1 rounded-md text-[#8C715B] hover:bg-[#F8F4F0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#7B736C]">
              No matching sections or items for &ldquo;{query}&rdquo;.
            </p>
          ) : (
            <div className="space-y-0.5">
              {results.map((entry, index) => {
                const isSelected = index === activeIndex;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={entry.action}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#F4E8E5]' : 'hover:bg-[#FAF7F4]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {renderIcon(entry.icon)}
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#34312F] truncate">{entry.title}</p>
                        <p className="text-[11px] text-[#7B736C] truncate capitalize">{entry.subtitle}</p>
                      </div>
                    </div>
                    <span className="text-[10px] uppercase tracking-wider text-[#8C715B] shrink-0">
                      {entry.group}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 bg-[#FAF7F4] border-t border-[#EFE8E1] flex items-center justify-between text-[11px] text-[#7B736C]">
          <span>Use ↑↓ to navigate · Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
