import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, ImagePlus, Pencil, Plus, Search, Star, Trash2, X } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { deleteProductById, makeId, saveMediaItem, saveProduct } from '../../lib/cmsService';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import type { AffiliateLink, Article, Category, MediaItem, Product } from '../../types/cms';
import { EditorialImage } from '../../components/EditorialImage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminProductsViewProps {
  products: Product[];
  categories: Category[];
  articles: Article[];
  affiliateLinks: AffiliateLink[];
  mediaItems: MediaItem[];
  initialCreate?: boolean;
  onClearInitialCreate?: () => void;
  onRefresh: () => Promise<void>;
}

const MARKETPLACES = [
  'Amazon US (amazon.com)',
  'Amazon UK (amazon.co.uk)',
  'Amazon Canada (amazon.ca)',
  'Amazon Germany (amazon.de)',
  'Amazon France (amazon.fr)',
  'CJ Affiliate',
];

const NETWORKS = ['Amazon', 'CJ Affiliate', 'LTK', 'ShopMy', 'Impact', 'Direct'];

function extractAsinFromUrl(url: string): string {
  const match = url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
  return match ? match[1].toUpperCase() : '';
}

const emptyProduct = (defaultCategorySlug = 'beauty'): Product => ({
  id: makeId('prod'),
  name: '',
  brand: '',
  image: '',
  imageAlt: '',
  morePhotos: [],
  description: '',
  categorySlug: defaultCategorySlug,
  subcategorySlug: '',
  price: '',
  priceNotePrivate: '',
  rating: 4.6,
  ratingVerified: true,
  marketplace: 'Amazon US (amazon.com)',
  asin: '',
  amazonUrl: '',
  network: 'Amazon',
  brandStorefrontUrl: '',
  pros: [],
  cons: [],
  affiliateLinkId: '',
  relatedArticleSlug: '',
  featured: false,
  editorsFavorite: false,
});

export function AdminProductsView({
  products,
  categories,
  articles,
  affiliateLinks,
  mediaItems,
  initialCreate,
  onClearInitialCreate,
  onRefresh,
}: AdminProductsViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [editing, setEditing] = useState<Product | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingMain, setUploadingMain] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [prosText, setProsText] = useState('');
  const [consText, setConsText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  const mainCategories = categories.filter((c) => !c.parentSlug);
  const subCategories = (mainSlug: string) => categories.filter((c) => c.parentSlug === mainSlug);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.categorySlug !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        (p.asin || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter]);

  const openModal = (prod: Product, createMode: boolean) => {
    setEditing({
      ...prod,
      marketplace: prod.marketplace || 'Amazon US (amazon.com)',
      network: prod.network || 'Amazon',
      morePhotos: prod.morePhotos || [],
      asin: prod.asin || extractAsinFromUrl(prod.amazonUrl),
      priceNotePrivate: prod.priceNotePrivate ?? prod.price.replace(/^\$/, ''),
    });
    setProsText((prod.pros || []).join('\n'));
    setConsText((prod.cons || []).join('\n'));
    setGalleryUrlInput('');
    setIsNew(createMode);
    setError(null);
  };

  useEffect(() => {
    if (!initialCreate) return;
    openModal(emptyProduct(mainCategories[0]?.slug || 'beauty'), true);
    onClearInitialCreate?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCreate]);

  const uploadProductImage = async (file: File): Promise<string | null> => {
    const validationError = validateImageFileForUpload(file);
    if (validationError) {
      throw new Error(validationError);
    }
    if (!auth.currentUser) return null;
    const result = await uploadImageFile(file);
    await saveMediaItem(
      {
        id: makeId('media'),
        filename: result.filename || file.name,
        url: result.url,
        altText: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
        mimeType: result.mimeType || inferImageMimeType(result.filename || file.name, file.type),
        sizeBytes: result.sizeBytes || file.size,
        uploadedBy: auth.currentUser.uid,
      },
      true
    );
    return result.url;
  };

  const handleMainImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    setError(null);
    setUploadingMain(true);
    try {
      const url = await uploadProductImage(file);
      if (url) {
        setEditing((prev) =>
          prev ? { ...prev, image: url, imageAlt: prev.imageAlt || prev.name } : prev
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingMain(false);
      e.target.value = '';
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !editing) return;
    setError(null);
    setUploadingGallery(true);
    try {
      const uploadedUrls: string[] = [];
      for (const file of files.slice(0, 6)) {
        const url = await uploadProductImage(file);
        if (url) uploadedUrls.push(url);
      }
      setEditing((prev) =>
        prev
          ? {
              ...prev,
              morePhotos: [...(prev.morePhotos || []), ...uploadedUrls].slice(0, 12),
            }
          : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gallery upload failed.');
    } finally {
      setUploadingGallery(false);
      e.target.value = '';
    }
  };

  const handleAddGalleryUrl = (urlToAdd: string) => {
    const cleaned = urlToAdd.trim();
    if (!cleaned || !editing) return;
    setEditing((prev) =>
      prev
        ? {
            ...prev,
            morePhotos: [...(prev.morePhotos || []), cleaned].slice(0, 12),
          }
        : prev
    );
    setGalleryUrlInput('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    setListError(null);
    setNotice(null);

    if (!editing.name.trim() || !editing.brand.trim()) {
      setError('Product name and brand are required.');
      return;
    }

    const asinClean = (editing.asin || extractAsinFromUrl(editing.amazonUrl)).trim().toUpperCase();
    const rawNote = (editing.priceNotePrivate || '').trim().replace(/^\$/, '');
    const normalizedPrice = rawNote ? `$${rawNote}` : '';
    const defaultAmazonUrl = asinClean
      ? `https://www.amazon.com/dp/${asinClean}?tag=softlifepicks-20`
      : '';

    const payload: Product = {
      ...editing,
      asin: asinClean,
      price: normalizedPrice,
      description: editing.description.trim() || `${editing.brand} ${editing.name}`,
      amazonUrl: editing.amazonUrl.trim() || defaultAmazonUrl,
      pros: prosText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 15),
      cons: consText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 15),
      morePhotos: (editing.morePhotos || []).filter(Boolean).slice(0, 12),
    };

    setSaving(true);
    try {
      await saveProduct(payload, isNew);
      await onRefresh();
      setEditing(null);
      setNotice(isNew ? `Product "${payload.name}" created.` : `Product "${payload.name}" updated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (prod: Product) => {
    setListError(null);
    setNotice(null);
    const duplicate: Product = {
      ...prod,
      id: makeId('prod'),
      name: `${prod.name} (Copy)`,
      featured: false,
      editorsFavorite: false,
    };
    try {
      await saveProduct(duplicate, true);
      await onRefresh();
      setNotice(`Duplicated "${prod.name}".`);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Failed to duplicate product.');
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const p = pendingDelete;
    setDeleting(true);
    setListError(null);
    setError(null);
    setNotice(null);
    try {
      await deleteProductById(p);
      await onRefresh();
      if (editing?.id === p.id) {
        setEditing(null);
      }
      setPendingDelete(null);
      setNotice(`Deleted product "${p.name}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete product.';
      setListError(msg);
      setError(msg);
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Sticky Header & Search Bar */}
      <div className="sticky top-0 z-10 bg-[#FAF6F0] pt-2 pb-4 -mt-2 space-y-4 border-b border-[#EAE1D6]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Products</h1>
            <p className="text-sm text-[#6B645E] mt-1">
              Your reusable product cards across reviews and curated guides.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openModal(emptyProduct(mainCategories[0]?.slug || 'beauty'), true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add product</span>
          </button>
        </div>

        {/* Search & Category Filter */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#8C715B] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products, brands, or ASIN..."
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-[#E7DFD7] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#C9A98F]"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-4 py-2.5 bg-white border border-[#E7DFD7] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#C9A98F]"
          >
            <option value="all">All Categories</option>
            {mainCategories.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {listError && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-2xl text-xs text-[#9E3535]">
          {listError}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-2xl text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {/* Product Cards Grid matching reference background */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredProducts.map((prod) => (
          <div
            key={prod.id}
            className="bg-white border border-[#EAE1D8] rounded-2xl p-4 flex flex-col justify-between gap-3.5 hover:shadow-sm transition-shadow"
          >
            <div className="flex items-start gap-3.5">
              <button
                type="button"
                onClick={() => openModal(prod, false)}
                className="w-20 h-20 rounded-xl border border-[#EFE8E1] bg-[#FAF7F4] overflow-hidden shrink-0 cursor-pointer"
              >
                <EditorialImage
                  src={prod.image}
                  alt={prod.imageAlt || prod.name}
                  fallbackTitle={prod.name}
                  className="w-full h-full object-cover"
                />
              </button>

              <div className="min-w-0 flex-1">
                <p className="text-[11px] uppercase tracking-wider text-[#8C715B] font-medium truncate">
                  {prod.brand}
                </p>
                <button
                  type="button"
                  onClick={() => openModal(prod, false)}
                  className="font-serif text-lg font-semibold text-[#34312F] hover:text-[#A56572] text-left leading-snug line-clamp-2 mt-0.5 cursor-pointer"
                >
                  {prod.name}
                </button>
                <div className="mt-1.5 flex items-center gap-2 text-xs text-[#6B645E] tabular-nums">
                  <span className="inline-flex items-center gap-1 text-[#A56572] font-medium">
                    <Star className="w-3.5 h-3.5 fill-[#A56572]" />
                    {prod.rating.toFixed(1)}
                  </span>
                  {prod.price && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{prod.price}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#F3ECE6] flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2.5 py-1 rounded-full bg-[#F4E8E5] text-[#7A4450] font-medium whitespace-nowrap">
                  {prod.network || 'Amazon'}
                </span>
                {(prod.asin || extractAsinFromUrl(prod.amazonUrl)) && (
                  <span className="px-2.5 py-1 rounded-full bg-[#F8F4F0] text-[#6B645E] font-mono truncate">
                    {prod.asin || extractAsinFromUrl(prod.amazonUrl)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openModal(prod, false)}
                  aria-label={`Edit ${prod.name}`}
                  title="Edit product"
                  className="p-2 rounded-lg text-[#5E5751] hover:bg-[#F8F4F0] hover:text-[#34312F] cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDuplicate(prod)}
                  aria-label={`Duplicate ${prod.name}`}
                  title="Duplicate product"
                  className="p-2 rounded-lg text-[#5E5751] hover:bg-[#F8F4F0] hover:text-[#34312F] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDelete(prod)}
                  aria-label={`Delete ${prod.name}`}
                  title="Delete product"
                  className="p-2 rounded-lg text-red-700 hover:bg-[#F4E8E5] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
        {filteredProducts.length === 0 && (
          <div className="col-span-full bg-white border border-[#EAE1D8] rounded-2xl p-10 text-center text-sm text-[#7B736C]">
            No products match your search or filter.
          </div>
        )}
      </div>

      {/* Add / Edit Product Modal */}
      {editing &&
        createPortal(
          <div
            className="modal-backdrop-transition fixed inset-0 z-[70] bg-[#312D2A]/40 backdrop-blur-[2px] flex items-start sm:items-center justify-center p-4 pt-12 sm:pt-16 pb-6 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="modal-panel-transition bg-[#FFFDFA] border border-[#EAE1D6] rounded-3xl matte-shadow-md w-full max-w-2xl max-h-[84vh] flex flex-col overflow-hidden my-auto"
            >
            {/* Sticky Modal Header */}
            <div className="px-6 sm:px-8 pt-6 pb-4 border-b border-[#F3ECE6] bg-white flex items-start justify-between gap-4 shrink-0">
              <div>
                <h2 id="product-modal-title" className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]">
                  {isNew ? 'Add product' : 'Edit product'}
                </h2>
                <p className="text-xs text-[#7B736C] mt-1">
                  Products can be reused across any number of reviews.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close modal"
                className="p-2 rounded-full text-[#6B645E] hover:bg-[#F8F4F0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-hidden px-6 sm:px-8 py-5 space-y-5">
              {error && (
                <div className="p-3 bg-[#F4E8E5] border border-[#E2C9C2] rounded-xl text-xs text-[#7A3542]">
                  {error}
                </div>
              )}

              {/* Main Image + Top Fields */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              {/* Main image */}
              <div className="md:col-span-5 min-w-0 space-y-2.5">
                <label className="block text-xs font-medium text-[#34312F]">Main image</label>
                <label className="block aspect-square rounded-2xl border border-dashed border-[#DFD5CA] bg-[#FFFDFC] overflow-hidden cursor-pointer hover:border-[#A56572] transition-colors relative">
                  {editing.image ? (
                    <EditorialImage
                      src={editing.image}
                      alt={editing.imageAlt || editing.name || 'Product image'}
                      className="w-full h-full object-contain p-3 bg-white"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-xs text-[#8C715B] gap-1.5">
                      <ImagePlus className="w-5 h-5" />
                      <span>{uploadingMain ? 'Uploading...' : 'Upload main image'}</span>
                    </div>
                  )}
                  <input
                    type="file"
                    accept={IMAGE_FILE_INPUT_ACCEPT}
                    onChange={handleMainImageUpload}
                    disabled={uploadingMain}
                    className="sr-only"
                  />
                </label>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={editing.image}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, image: e.target.value } : prev))
                    }
                    placeholder="https://... or /uploads/..."
                    className="flex-1 min-w-0 px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEditing((prev) => (prev ? { ...prev, image: '' } : prev))
                    }
                    aria-label="Clear main image"
                    className="p-2 text-[#5E5751] hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {mediaItems.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      const picked = mediaItems.find((m) => m.url === e.target.value);
                      if (picked) {
                        setEditing((prev) =>
                          prev
                            ? {
                                ...prev,
                                image: picked.url,
                                imageAlt: prev.imageAlt || picked.altText,
                              }
                            : prev
                        );
                      }
                    }}
                    className="w-full px-3 py-1.5 bg-[#FAF7F4] border border-[#E7DFD7] rounded-full text-xs text-[#5E5751]"
                  >
                    <option value="">Choose from Media Library...</option>
                    {mediaItems.map((m) => (
                      <option key={m.id} value={m.url}>
                        {m.filename}
                      </option>
                    ))}
                  </select>
                )}

                <div className="space-y-1 pt-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="product-image-alt"
                      className="text-xs font-medium text-[#34312F]"
                    >
                      SEO image alt text
                    </label>
                    <div className="flex items-center gap-2">
                      {(editing.brand.trim() || editing.name.trim()) && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditing((prev) => {
                              if (!prev) return prev;
                              const suggested = [prev.brand.trim(), prev.name.trim()]
                                .filter(Boolean)
                                .join(' ');
                              return { ...prev, imageAlt: suggested.slice(0, 300) };
                            })
                          }
                          className="text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer"
                        >
                          Auto-fill
                        </button>
                      )}
                      <span
                        className={`text-[11px] tabular-nums ${
                          (editing.imageAlt || '').length > 125
                            ? 'text-[#8C5B1A]'
                            : (editing.imageAlt || '').trim().length >= 15
                            ? 'text-[#2D5F36]'
                            : 'text-[#8A8078]'
                        }`}
                      >
                        {(editing.imageAlt || '').length}/125
                      </span>
                    </div>
                  </div>
                  <input
                    id="product-image-alt"
                    type="text"
                    maxLength={300}
                    value={editing.imageAlt || ''}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, imageAlt: e.target.value } : prev
                      )
                    }
                    placeholder="Describe the product photo for SEO & accessibility"
                    className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  />
                </div>
              </div>

              {/* Right Column: Name, Brand, Price note, Rating, Category */}
              <div className="md:col-span-7 min-w-0 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#34312F] mb-1.5">Name</label>
                  <input
                    type="text"
                    required
                    value={editing.name}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                    }
                    placeholder="Product title"
                    className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-[#34312F] mb-1.5 leading-snug">
                      Brand
                    </label>
                    <input
                      type="text"
                      required
                      value={editing.brand}
                      onChange={(e) =>
                        setEditing((prev) => (prev ? { ...prev, brand: e.target.value } : prev))
                      }
                      className="w-full px-3.5 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                      Price note (private)
                    </label>
                    <input
                      type="text"
                      value={editing.priceNotePrivate || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        const cleaned = val.trim().replace(/^\$/, '');
                        setEditing((prev) =>
                          prev
                            ? {
                                ...prev,
                                priceNotePrivate: val,
                                price: cleaned ? `$${cleaned}` : '',
                              }
                            : prev
                        );
                      }}
                      placeholder="Optional"
                      className="w-full px-3.5 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm tabular-nums text-[#34312F] focus:outline-none focus:border-[#A56572]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                      Rating (private)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="5"
                      value={editing.rating}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev ? { ...prev, rating: Number(e.target.value) } : prev
                        )
                      }
                      className="w-full px-3.5 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm tabular-nums text-[#34312F] focus:outline-none focus:border-[#A56572]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-[#34312F] mb-1.5">Category</label>
                    <select
                      value={editing.categorySlug}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev
                            ? { ...prev, categorySlug: e.target.value, subcategorySlug: '' }
                            : prev
                        )
                      }
                      className="w-full px-3.5 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F]"
                    >
                      {editing.categorySlug &&
                        !mainCategories.some((c) => c.slug === editing.categorySlug) && (
                          <option value={editing.categorySlug}>
                            {editing.categorySlug} (current)
                          </option>
                        )}
                      {mainCategories.map((c) => (
                        <option key={c.id} value={c.slug}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#34312F] mb-1.5">Subcategory</label>
                    <select
                      value={editing.subcategorySlug || ''}
                      onChange={(e) =>
                        setEditing((prev) =>
                          prev ? { ...prev, subcategorySlug: e.target.value } : prev
                        )
                      }
                      className="w-full px-3.5 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F]"
                    >
                      <option value="">None</option>
                      {subCategories(editing.categorySlug).map((s) => (
                        <option key={s.id} value={s.slug}>{s.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#34312F] mb-1.5">Short description</label>
                  <textarea
                    rows={2}
                    value={editing.description}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, description: e.target.value } : prev
                      )
                    }
                    placeholder="Concise product highlight for storefront cards..."
                    className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-2xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  />
                </div>
              </div>
            </div>

            {/* Marketplace & ASIN */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <div>
                <label className="block text-xs font-medium text-[#34312F] mb-1.5">Marketplace</label>
                <select
                  value={editing.marketplace || 'Amazon US (amazon.com)'}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, marketplace: e.target.value } : prev
                    )
                  }
                  className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F]"
                >
                  {MARKETPLACES.map((mp) => (
                    <option key={mp} value={mp}>{mp}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#34312F] mb-1.5">ASIN (optional)</label>
                <input
                  type="text"
                  value={editing.asin || ''}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, asin: e.target.value.toUpperCase() } : prev
                    )
                  }
                  placeholder="B0D4SBLLRJ"
                  className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm font-mono text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
                <p className="mt-1.5 text-[11px] text-[#7B736C]">
                  Optional for CJ Affiliate, LTK, ShopMy, Impact, or Direct links. Auto-extracted from Amazon /dp/ URLs.
                </p>
              </div>
            </div>

            {/* More photos */}
            <div>
              <label className="block text-xs font-medium text-[#34312F] mb-2">More photos</label>
              <div className="flex flex-wrap items-center gap-3">
                {(editing.morePhotos || []).map((photoUrl, idx) => (
                  <div
                    key={`${photoUrl}-${idx}`}
                    className="relative w-20 h-20 rounded-2xl border border-[#E7DFD7] overflow-hidden bg-[#FAF7F4]"
                  >
                    <EditorialImage
                      src={photoUrl}
                      alt={`${editing.name} gallery ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditing((prev) =>
                          prev
                            ? {
                                ...prev,
                                morePhotos: (prev.morePhotos || []).filter((_, i) => i !== idx),
                              }
                            : prev
                        )
                      }
                      aria-label="Remove gallery photo"
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-white/90 text-[#34312F] flex items-center justify-center shadow-xs hover:text-red-700 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}

                <label className="w-20 h-20 rounded-2xl border border-dashed border-[#DFD5CA] bg-[#FFFDFC] hover:border-[#A56572] flex flex-col items-center justify-center gap-1 cursor-pointer text-xs text-[#6B645E]">
                  <ImagePlus className="w-4 h-4 text-[#8C715B]" />
                  <span>{uploadingGallery ? '...' : 'Add'}</span>
                  <input
                    type="file"
                    multiple
                    accept={IMAGE_FILE_INPUT_ACCEPT}
                    onChange={handleGalleryUpload}
                    disabled={uploadingGallery}
                    className="sr-only"
                  />
                </label>
              </div>
              <div className="mt-2.5 flex flex-col sm:flex-row gap-2">
                <div className="flex-1 flex gap-2">
                  <input
                    type="text"
                    value={galleryUrlInput}
                    onChange={(e) => setGalleryUrlInput(e.target.value)}
                    placeholder="Paste gallery image URL (/uploads/... or https://...)"
                    className="flex-1 px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddGalleryUrl(galleryUrlInput)}
                    disabled={!galleryUrlInput.trim()}
                    className="px-3.5 py-1.5 bg-[#FAF7F4] border border-[#E7DFD7] rounded-full text-xs font-medium text-[#34312F] hover:bg-[#F3ECE6] disabled:opacity-50 cursor-pointer"
                  >
                    Add URL
                  </button>
                </div>
                {mediaItems.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) handleAddGalleryUrl(e.target.value);
                    }}
                    className="px-3 py-1.5 bg-[#FAF7F4] border border-[#E7DFD7] rounded-full text-xs text-[#5E5751]"
                  >
                    <option value="">Add from Media Library...</option>
                    {mediaItems.map((m) => (
                      <option key={m.id} value={m.url}>
                        {m.filename}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Pros & Cons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                  Top 3 Highlights
                </label>
                <textarea
                  rows={4}
                  value={prosText}
                  onChange={(e) => setProsText(e.target.value)}
                  placeholder="Includes three complementary products.&#10;Adds smoothness and shine."
                  className="w-full px-4 py-3 bg-white border border-[#DFD5CA] rounded-2xl text-xs leading-relaxed text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                  Cons (one per line)
                </label>
                <textarea
                  rows={4}
                  value={consText}
                  onChange={(e) => setConsText(e.target.value)}
                  placeholder="More expensive than basic sets.&#10;Results vary by type."
                  className="w-full px-4 py-3 bg-white border border-[#DFD5CA] rounded-2xl text-xs leading-relaxed text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>

            {/* Affiliate link & Network */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
              <div className="sm:col-span-8">
                <label className="block text-xs font-medium text-[#34312F] mb-1.5">Affiliate link</label>
                <input
                  type="url"
                  value={editing.amazonUrl}
                  onChange={(e) => {
                    const url = e.target.value;
                    const foundAsin = extractAsinFromUrl(url);
                    setEditing((prev) =>
                      prev
                        ? {
                            ...prev,
                            amazonUrl: url,
                            asin: prev.asin || foundAsin,
                          }
                        : prev
                    );
                  }}
                  placeholder="https://link.amazon/..."
                  className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-[#34312F] mb-1.5">Network</label>
                <select
                  value={editing.network || 'Amazon'}
                  onChange={(e) =>
                    setEditing((prev) => (prev ? { ...prev, network: e.target.value } : prev))
                  }
                  className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F]"
                >
                  {NETWORKS.map((net) => (
                    <option key={net} value={net}>{net}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Brand storefront link */}
            <div>
              <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                Brand storefront link
              </label>
              <input
                type="url"
                value={editing.brandStorefrontUrl || ''}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, brandStorefrontUrl: e.target.value } : prev
                  )
                }
                placeholder="https://link.amazon/..."
                className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
              <p className="mt-1.5 text-[11px] text-[#7B736C]">
                Makes the brand name clickable on reviews. Clicks are tracked.
              </p>
            </div>

            {/* Related review & visibility toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                  Related review article
                </label>
                <select
                  value={editing.relatedArticleSlug || ''}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, relatedArticleSlug: e.target.value } : prev
                    )
                  }
                  className="w-full px-4 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F]"
                >
                  <option value="">None</option>
                  {articles.map((a) => (
                    <option key={a.id} value={a.slug}>{a.title}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                  Tracked affiliate record
                </label>
                <select
                  value={editing.affiliateLinkId || ''}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, affiliateLinkId: e.target.value } : prev
                    )
                  }
                  className="w-full px-4 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F]"
                >
                  <option value="">None</option>
                  {affiliateLinks.map((l) => (
                    <option key={l.id} value={l.id}>{l.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-5 pt-1 text-xs text-[#34312F]">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editing.featured}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, featured: e.target.checked } : prev
                    )
                  }
                />
                <span>Featured Pick</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editing.editorsFavorite}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, editorsFavorite: e.target.checked } : prev
                    )
                  }
                />
                <span>Editor's Favorite</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editing.ratingVerified}
                  onChange={(e) =>
                    setEditing((prev) =>
                      prev ? { ...prev, ratingVerified: e.target.checked } : prev
                    )
                  }
                />
                <span>Verified Rating</span>
              </label>
            </div>

            </div>
            {/* Sticky Footer Actions */}
            <div className="px-6 sm:px-8 py-4 border-t border-[#F3ECE6] bg-white flex items-center justify-between gap-4 shrink-0">
              {!isNew ? (
                <button
                  type="button"
                  onClick={() => setPendingDelete(editing)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#F1D5D5] text-xs font-medium text-[#B84A4A] hover:bg-[#FDF2F2] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-sm font-medium text-[#5E5751] hover:text-[#34312F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </div>
          </form>
        </div>,
        document.body
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete product?"
        description={`Remove "${pendingDelete?.name || ''}" from your product catalog? This action cannot be undone.`}
        confirmLabel="Delete product"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
