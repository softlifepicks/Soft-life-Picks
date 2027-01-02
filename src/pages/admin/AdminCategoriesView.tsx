import React, { useEffect, useMemo, useState } from 'react';
import { ImagePlus, Plus, Search, Trash2 } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { deleteCategoryById, makeId, saveCategory, saveMediaItem } from '../../lib/cmsService';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import { slugify } from '../../lib/seo';
import { isProductReviewArticle } from '../../lib/articleKind';
import type { Article, Category, CategoryScope, MediaItem } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminCategoriesViewProps {
  categories: Category[];
  mediaItems: MediaItem[];
  articles?: Article[];
  scope?: 'all' | 'blog';
  initialCreate?: boolean;
  onClearInitialCreate?: () => void;
  onRefresh: () => Promise<void>;
}

const SCOPE_LABELS: Record<CategoryScope, string> = {
  all: 'Shared (Both)',
  reviews: 'Reviews Only',
  blog: 'Blog Only',
};

const emptyCategory = (defaultType: CategoryScope = 'all'): Category => ({
  id: makeId('cat'),
  name: '',
  slug: '',
  description: '',
  bannerImage: '',
  bannerAlt: '',
  parentSlug: '',
  categoryType: defaultType,
  seoTitle: '',
  seoDescription: '',
  sortOrder: 40,
});

export function AdminCategoriesView({
  categories,
  mediaItems,
  articles = [],
  scope = 'all',
  initialCreate,
  onClearInitialCreate,
  onRefresh,
}: AdminCategoriesViewProps) {
  const isBlogScope = scope === 'blog';
  const defaultType: CategoryScope = isBlogScope ? 'blog' : 'all';

  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'default' | 'all' | 'blog' | 'reviews' | 'shared'>(() =>
    isBlogScope ? 'default' : 'all'
  );
  const [editing, setEditing] = useState<Category | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setScopeFilter(isBlogScope ? 'default' : 'all');
  }, [isBlogScope]);

  useEffect(() => {
    if (!initialCreate) return;
    setEditing(emptyCategory(defaultType));
    setIsNew(true);
    setError(null);
    onClearInitialCreate?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCreate, defaultType]);

  const blogArticles = useMemo(
    () => articles.filter((a) => !isProductReviewArticle(a)),
    [articles]
  );

  const blogCountBySlug = useMemo(() => {
    const map = new Map<string, number>();
    for (const art of blogArticles) {
      if (art.categorySlug) map.set(art.categorySlug, (map.get(art.categorySlug) || 0) + 1);
      if (art.subcategorySlug) map.set(art.subcategorySlug, (map.get(art.subcategorySlug) || 0) + 1);
    }
    return map;
  }, [blogArticles]);

  const scopedCategories = useMemo(() => {
    return categories.filter((c) => {
      const catType: CategoryScope = c.categoryType || 'all';
      if (scopeFilter === 'all') return true;
      if (scopeFilter === 'blog') return catType === 'blog';
      if (scopeFilter === 'reviews') return catType === 'reviews';
      if (scopeFilter === 'shared') return catType === 'all';
      // Default view per section
      return isBlogScope ? catType !== 'reviews' : catType !== 'blog';
    });
  }, [categories, isBlogScope, scopeFilter]);

  const topCategories = useMemo(
    () =>
      categories.filter((c) => {
        if (c.parentSlug) return false;
        const catType: CategoryScope = c.categoryType || 'all';
        const editingType: CategoryScope = editing?.categoryType || defaultType;
        if (editingType === 'blog') return catType !== 'reviews';
        if (editingType === 'reviews') return catType !== 'blog';
        return true;
      }),
    [categories, defaultType, editing?.categoryType]
  );

  const blogOnlyCount = useMemo(
    () => categories.filter((c) => c.categoryType === 'blog').length,
    [categories]
  );

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = !q
      ? scopedCategories
      : scopedCategories.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.slug.toLowerCase().includes(q) ||
            c.parentSlug.toLowerCase().includes(q)
        );
    return [...list].sort((a, b) => {
      const aBlog = a.categoryType === 'blog' ? 0 : 1;
      const bBlog = b.categoryType === 'blog' ? 0 : 1;
      if (isBlogScope && aBlog !== bBlog) return aBlog - bBlog;
      return a.sortOrder - b.sortOrder;
    });
  }, [isBlogScope, scopedCategories, search]);

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    if (!auth.currentUser) {
      setError('Please sign in again before uploading an image.');
      e.target.value = '';
      return;
    }
    const validationError = validateImageFileForUpload(file);
    if (validationError) {
      setError(validationError);
      e.target.value = '';
      return;
    }
    setError(null);
    setUploadingBanner(true);
    try {
      const result = await uploadImageFile(file);
      await saveMediaItem(
        {
          id: makeId('media'),
          filename: result.filename || file.name,
          url: result.url,
          altText: editing.bannerAlt || editing.name || file.name,
          mimeType: result.mimeType || inferImageMimeType(result.filename || file.name, file.type),
          sizeBytes: result.sizeBytes || file.size,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      await onRefresh();
      setEditing((prev) =>
        prev
          ? {
              ...prev,
              bannerImage: result.url!,
              bannerAlt: prev.bannerAlt || prev.name,
            }
          : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload banner image.');
    } finally {
      setUploadingBanner(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    setNotice(null);

    if (!editing.name.trim()) {
      setError('Category name is required.');
      return;
    }

    setSaving(true);
    try {
      await saveCategory(
        {
          ...editing,
          name: editing.name.trim(),
          slug: slugify(editing.slug || editing.name) || makeId('category'),
        },
        isNew
      );
      await onRefresh();
      setEditing(null);
      setNotice(`Category "${editing.name.trim()}" saved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save category.');
    } finally {
      setSaving(false);
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const cat = pendingDelete;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await deleteCategoryById(cat);
      if (editing?.id === cat.id) setEditing(null);
      await onRefresh();
      setPendingDelete(null);
      setNotice(`Category "${cat.name}" deleted.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete category.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">
            {isBlogScope ? 'Blog Categories' : 'Categories'}
          </h1>
          <p className="text-sm text-[#6B645E] mt-1">
            {isBlogScope
              ? `Organize dedicated blog post categories and subcategories (${blogOnlyCount} blog-only · ${blogArticles.length} blog posts).`
              : `Create, edit, organize, or remove top-level categories and subcategories (${categories.length} total).`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(emptyCategory(defaultType));
            setIsNew(true);
            setError(null);
            setNotice(null);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#34312F] hover:bg-[#4B4643] text-white text-sm font-medium rounded-lg cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{isBlogScope ? 'Add Blog Category' : 'Add Category'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-xl text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {editing && (
        <form onSubmit={handleSave} className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              {isNew ? 'New Category' : `Edit ${editing.name}`}
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 border border-[#DFD5CA] rounded-lg text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-[#34312F] hover:bg-[#4B4643] text-white text-sm font-medium rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Category'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Name *</label>
              <input
                type="text"
                required
                value={editing.name}
                onChange={(e) => {
                  const name = e.target.value;
                  setEditing((prev) =>
                    prev
                      ? {
                          ...prev,
                          name,
                          slug: isNew ? slugify(name) : prev.slug,
                        }
                      : prev
                  );
                }}
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Slug</label>
              <input
                type="text"
                value={editing.slug}
                onChange={(e) => {
                  const val = e.target.value
                    .toLowerCase()
                    .replace(/\s+/g, '-')
                    .replace(/[^a-z0-9-]+/g, '')
                    .replace(/--+/g, '-');
                  setEditing((prev) => (prev ? { ...prev, slug: val } : prev));
                }}
                onBlur={() =>
                  setEditing((prev) =>
                    prev ? { ...prev, slug: slugify(prev.slug) || prev.slug } : prev
                  )
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Parent Category</label>
              <select
                value={editing.parentSlug}
                onChange={(e) =>
                  setEditing((prev) => (prev ? { ...prev, parentSlug: e.target.value } : prev))
                }
                className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              >
                <option value="">Top-Level Category</option>
                {topCategories
                  .filter((c) => c.slug !== editing.slug)
                  .map((c) => (
                    <option key={c.id} value={c.slug}>{c.name}</option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Use For</label>
              <select
                value={editing.categoryType || 'all'}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, categoryType: e.target.value as CategoryScope } : prev
                  )
                }
                className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              >
                <option value="blog">Blog Posts Only</option>
                <option value="reviews">Product Reviews Only</option>
                <option value="all">Shared (Reviews &amp; Blog)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Introduction</label>
            <textarea
              rows={2}
              value={editing.description}
              onChange={(e) =>
                setEditing((prev) => (prev ? { ...prev, description: e.target.value } : prev))
              }
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#5E5751]">Banner Image URL</label>
                <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer">
                  <ImagePlus className="w-3 h-3" />
                  <span>{uploadingBanner ? 'Uploading...' : 'Upload'}</span>
                  <input
                    type="file"
                    accept={IMAGE_FILE_INPUT_ACCEPT}
                    onChange={handleBannerUpload}
                    disabled={uploadingBanner}
                    className="sr-only"
                  />
                </label>
              </div>
              <input
                type="text"
                value={editing.bannerImage || ''}
                onChange={(e) =>
                  setEditing((prev) => (prev ? { ...prev, bannerImage: e.target.value } : prev))
                }
                placeholder="/uploads/... or https://..."
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
              />
              {mediaItems.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const m = mediaItems.find((x) => x.url === e.target.value);
                    if (m) {
                      setEditing((prev) =>
                        prev ? { ...prev, bannerImage: m.url, bannerAlt: prev.bannerAlt || m.altText } : prev
                      );
                    }
                  }}
                  className="mt-1.5 w-full px-2.5 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
                >
                  <option value="">Pick from Media...</option>
                  {mediaItems.map((m) => (
                    <option key={m.id} value={m.url}>{m.filename}</option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Banner Alt Text</label>
              <input
                type="text"
                value={editing.bannerAlt || ''}
                onChange={(e) =>
                  setEditing((prev) => (prev ? { ...prev, bannerAlt: e.target.value } : prev))
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Sort Order</label>
              <input
                type="number"
                value={editing.sortOrder}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, sortOrder: Number(e.target.value) || 0 } : prev
                  )
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">SEO Title</label>
              <input
                type="text"
                value={editing.seoTitle || ''}
                onChange={(e) =>
                  setEditing((prev) => (prev ? { ...prev, seoTitle: e.target.value } : prev))
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">SEO Description</label>
              <input
                type="text"
                value={editing.seoDescription || ''}
                onChange={(e) =>
                  setEditing((prev) => (prev ? { ...prev, seoDescription: e.target.value } : prev))
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>
          </div>
        </form>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative max-w-sm flex-1">
          <Search className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isBlogScope ? 'Search blog categories...' : 'Search categories or slugs...'}
            className="w-full pl-10 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-sm"
          />
        </div>
        <div
          role="tablist"
          aria-label="Filter categories by scope"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F4EFEA] border border-[#E6DCD4] text-xs"
        >
          {(isBlogScope
            ? [
                { id: 'default', label: 'Blog & Shared' },
                { id: 'blog', label: 'Blog Only' },
                { id: 'shared', label: 'Shared' },
                { id: 'all', label: 'All' },
              ]
            : [
                { id: 'all', label: 'All' },
                { id: 'shared', label: 'Shared' },
                { id: 'reviews', label: 'Reviews Only' },
                { id: 'blog', label: 'Blog Only' },
              ]
          ).map((tab) => {
            const active = scopeFilter === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setScopeFilter(tab.id as typeof scopeFilter)}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#34312F] font-medium shadow-xs'
                    : 'text-[#6B645E] hover:text-[#34312F]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
            <tr>
              <th className="text-left px-5 py-3.5 font-medium">Category</th>
              <th className="text-left px-4 py-3.5 font-medium">Use For</th>
              <th className="text-left px-4 py-3.5 font-medium">Parent</th>
              <th className="text-left px-4 py-3.5 font-medium">Slug</th>
              {isBlogScope && (
                <th className="text-right px-4 py-3.5 font-medium">Blog Posts</th>
              )}
              <th className="text-right px-4 py-3.5 font-medium">Order</th>
              <th className="text-right px-5 py-3.5 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {filteredCategories.map((cat) => {
              const catType: CategoryScope = cat.categoryType || 'all';
              const postCount = blogCountBySlug.get(cat.slug) || 0;
              return (
                <tr key={cat.id} className="hover:bg-[#FAF7F4]/60">
                  <td className="px-5 py-3 font-medium text-[#34312F]">{cat.name}</td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    <span
                      className={
                        catType === 'blog'
                          ? 'text-[#A56572] font-medium'
                          : catType === 'reviews'
                          ? 'text-[#6B5444] font-medium'
                          : 'text-[#7B736C]'
                      }
                    >
                      {SCOPE_LABELS[catType]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#7B736C] capitalize">
                    {cat.parentSlug || 'Top-Level'}
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-[#8C715B]">/{cat.slug}</td>
                  {isBlogScope && (
                    <td className="px-4 py-3 text-right text-xs tabular-nums text-[#5E5751]">
                      {postCount}
                    </td>
                  )}
                  <td className="px-4 py-3 text-right text-xs tabular-nums">{cat.sortOrder}</td>
                  <td className="px-5 py-3 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing({ ...cat, categoryType: cat.categoryType || 'all' });
                        setIsNew(false);
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-xs font-medium text-[#34312F] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(cat)}
                      aria-label={`Delete ${cat.name}`}
                      className="text-xs text-red-700 hover:underline inline-flex items-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
            {filteredCategories.length === 0 && (
              <tr>
                <td
                  colSpan={isBlogScope ? 7 : 6}
                  className="px-5 py-10 text-center text-sm text-[#7B736C]"
                >
                  {isBlogScope
                    ? 'No blog categories match your filter yet.'
                    : 'No categories match your search.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete category?"
        description={`Remove "${pendingDelete?.name || ''}"? This cannot be undone.`}
        confirmLabel="Delete category"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
