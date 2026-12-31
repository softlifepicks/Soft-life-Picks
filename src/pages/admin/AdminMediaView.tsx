import React, { useMemo, useState } from 'react';
import { Copy, Link2, Pencil, Plus, Search, Trash2, Upload, X, Zap } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { deleteMediaItem, makeId, saveMediaItem } from '../../lib/cmsService';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { runImageSizeFormatAudit } from '../../lib/imageSizeAudit';
import { uploadImageFile } from '../../lib/mediaUpload';
import type { Article, MediaItem, Product } from '../../types/cms';
import { EditorialImage } from '../../components/EditorialImage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ImageSizeFormatAuditPanel } from '../../components/admin/ImageSizeFormatAuditPanel';

interface AdminMediaViewProps {
  mediaItems: MediaItem[];
  articles?: Article[];
  products?: Product[];
  onRefresh: () => Promise<void>;
}

export function AdminMediaView({
  mediaItems,
  articles = [],
  products = [],
  onRefresh,
}: AdminMediaViewProps) {
  const [activeTab, setActiveTab] = useState<'library' | 'audit'>('library');
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const quickAuditCount = useMemo(() => {
    const res = runImageSizeFormatAudit({
      mediaItems,
      articles,
      products,
      headerProbes: {},
    });
    return res.summary.needsWebpCount;
  }, [mediaItems, articles, products]);

  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [showUrlForm, setShowUrlForm] = useState(false);
  const [urlValue, setUrlValue] = useState('');
  const [urlFilename, setUrlFilename] = useState('');
  const [urlAlt, setUrlAlt] = useState('');
  const [savingUrl, setSavingUrl] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MediaItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = mediaItems.filter(
    (m) =>
      m.filename.toLowerCase().includes(search.trim().toLowerCase()) ||
      m.altText.toLowerCase().includes(search.trim().toLowerCase()) ||
      m.url.toLowerCase().includes(search.trim().toLowerCase())
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setError(null);
    setNotice(null);

    for (const file of files) {
      const validationError = validateImageFileForUpload(file);
      if (validationError) {
        setError(validationError);
        e.target.value = '';
        return;
      }
    }

    if (!auth.currentUser) {
      setError('Please sign in again before uploading images.');
      e.target.value = '';
      return;
    }
    setUploading(true);
    try {
      let uploadedCount = 0;
      let usedLocalFallback = false;

      for (const file of files.slice(0, 10)) {
        const result = await uploadImageFile(file);
        if (result.storageBackend === 'local') {
          usedLocalFallback = true;
        }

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
        uploadedCount += 1;
      }

      await onRefresh();
      setNotice(
        usedLocalFallback
          ? `Uploaded ${uploadedCount} image${uploadedCount === 1 ? '' : 's'} using local fallback storage. Publish storage.rules in Firebase Console so future uploads are stored permanently in the cloud.`
          : `Uploaded ${uploadedCount} image${uploadedCount === 1 ? '' : 's'} permanently to cloud storage.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAddByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlValue.trim() || !auth.currentUser) return;
    setError(null);
    setNotice(null);
    setSavingUrl(true);

    try {
      const cleanUrl = urlValue.trim();
      const guessedName =
        urlFilename.trim() ||
        cleanUrl.split('/').pop()?.split('?')[0] ||
        `external-image-${Date.now().toString(36)}.jpg`;

      await saveMediaItem(
        {
          id: makeId('media'),
          filename: guessedName,
          url: cleanUrl,
          altText: urlAlt.trim() || guessedName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
          mimeType: inferImageMimeType(cleanUrl || guessedName),
          sizeBytes: 0,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      setUrlValue('');
      setUrlFilename('');
      setUrlAlt('');
      setShowUrlForm(false);
      await onRefresh();
      setNotice(`Added "${guessedName}" to Media Library.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add image URL.');
    } finally {
      setSavingUrl(false);
    }
  };

  const handleCopy = (item: MediaItem) => {
    navigator.clipboard.writeText(item.url);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    setError(null);
    setNotice(null);
    setSavingEdit(true);
    try {
      await saveMediaItem(editingItem, false);
      setEditingItem(null);
      await onRefresh();
      setNotice(`Updated "${editingItem.filename}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update media details.');
    } finally {
      setSavingEdit(false);
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const item = pendingDelete;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await deleteMediaItem(item);
      if (editingItem?.id === item.id) {
        setEditingItem(null);
      }
      await onRefresh();
      setPendingDelete(null);
      setNotice(`Removed "${item.filename}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete media item.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Media Library</h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Upload JPG, JPEG, PNG, WebP, GIF, SVG, AVIF, BMP, ICO, TIFF, and other image formats, add external URLs, and edit filenames or SEO alt text.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowUrlForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-[#DFD5CA] text-[#34312F] text-sm font-medium rounded-lg hover:bg-[#FAF7F4] whitespace-nowrap cursor-pointer"
          >
            <Link2 className="w-4 h-4" />
            <span>Add by URL</span>
          </button>

          <label className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#34312F] text-white text-sm font-medium rounded-lg cursor-pointer hover:bg-[#4B4643] whitespace-nowrap">
            <Upload className="w-4 h-4" />
            <span>{uploading ? 'Uploading...' : 'Upload Images'}</span>
            <input
              type="file"
              multiple
              accept={IMAGE_FILE_INPUT_ACCEPT}
              onChange={handleFileChange}
              disabled={uploading}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      <div className="inline-flex rounded-xl border border-[#DFD5CA] bg-white p-1 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab('library')}
          className={`px-4 py-2 rounded-lg font-medium transition-colors cursor-pointer ${
            activeTab === 'library'
              ? 'bg-[#34312F] text-white'
              : 'text-[#5E5751] hover:bg-[#FAF7F4]'
          }`}
        >
          Media Library ({mediaItems.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium transition-colors cursor-pointer ${
            activeTab === 'audit'
              ? 'bg-[#34312F] text-white'
              : 'text-[#5E5751] hover:bg-[#FAF7F4]'
          }`}
        >
          <Zap className={`w-3.5 h-3.5 ${activeTab === 'audit' ? 'text-[#F4E8E5]' : 'text-[#A56572]'}`} />
          <span>Size &amp; Format Audit</span>
          {quickAuditCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums leading-none ${
                activeTab === 'audit'
                  ? 'bg-[#A56572] text-white'
                  : 'bg-[#FFFBF2] text-[#6B4F1D] border border-[#EBDCBA]'
              }`}
            >
              {quickAuditCount}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'audit' && (
        <ImageSizeFormatAuditPanel
          mediaItems={mediaItems}
          articles={articles}
          products={products}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'library' && (
        <>
      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {showUrlForm && (
        <form onSubmit={handleAddByUrl} className="bg-white border border-[#EAE1D8] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold text-[#34312F]">Add Image by URL</h2>
            <button
              type="button"
              onClick={() => setShowUrlForm(false)}
              className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
              aria-label="Close URL form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={urlValue}
              onChange={(e) => setUrlValue(e.target.value)}
              placeholder="https://... or /uploads/..."
              className="px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
            <input
              type="text"
              value={urlFilename}
              onChange={(e) => setUrlFilename(e.target.value)}
              placeholder="Display filename (optional)"
              className="px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
            <input
              type="text"
              value={urlAlt}
              onChange={(e) => setUrlAlt(e.target.value)}
              placeholder="SEO alt text (optional)"
              className="px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingUrl}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{savingUrl ? 'Saving...' : 'Save Image URL'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search images by filename, URL, or alt text..."
          className="w-full pl-10 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-sm"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((item) => (
          <div key={item.id} className="bg-white border border-[#EAE1D8] rounded-xl overflow-hidden flex flex-col">
            <div className="aspect-[4/3] bg-[#FAF7F4]">
              <EditorialImage
                src={item.url}
                alt={item.altText || item.filename}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
              {editingItem?.id === item.id ? (
                <form onSubmit={handleSaveEdit} className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#5E5751] mb-0.5">Filename</label>
                    <input
                      type="text"
                      required
                      value={editingItem.filename}
                      onChange={(e) =>
                        setEditingItem((prev) =>
                          prev ? { ...prev, filename: e.target.value } : prev
                        )
                      }
                      className="w-full px-2.5 py-1.5 border border-[#DFD5CA] rounded text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5E5751] mb-0.5">Alt Text</label>
                    <input
                      type="text"
                      value={editingItem.altText}
                      onChange={(e) =>
                        setEditingItem((prev) =>
                          prev ? { ...prev, altText: e.target.value } : prev
                        )
                      }
                      className="w-full px-2.5 py-1.5 border border-[#DFD5CA] rounded text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5E5751] mb-0.5">Image URL</label>
                    <input
                      type="text"
                      required
                      value={editingItem.url}
                      onChange={(e) =>
                        setEditingItem((prev) =>
                          prev ? { ...prev, url: e.target.value } : prev
                        )
                      }
                      className="w-full px-2.5 py-1.5 border border-[#DFD5CA] rounded text-xs"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingItem(null)}
                      className="px-2.5 py-1 border border-[#DFD5CA] rounded text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="px-3 py-1 bg-[#34312F] text-white rounded text-xs disabled:opacity-60 cursor-pointer"
                    >
                      {savingEdit ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </form>
              ) : (
                <div>
                  <p className="text-xs font-medium text-[#34312F] truncate">{item.filename}</p>
                  <p className="mt-1 text-xs text-[#7B736C] line-clamp-2">
                    Alt: {item.altText || 'No alt text'}
                  </p>
                </div>
              )}

              <div className="pt-2 border-t border-[#F3ECE6] flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => handleCopy(item)}
                  className="inline-flex items-center gap-1 text-[#34312F] hover:underline cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedId === item.id ? 'Copied URL' : 'Copy URL'}</span>
                </button>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setEditingItem({ ...item })}
                    className="inline-flex items-center gap-1 text-[#8C6A50] hover:underline cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(item)}
                    className="text-red-700 hover:underline inline-flex items-center cursor-pointer"
                    aria-label={`Delete ${item.filename}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="col-span-full bg-white border border-[#EAE1D8] rounded-xl p-10 text-center text-sm text-[#7B736C]">
            No media items match your search.
          </div>
        )}
      </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete media item?"
        description={`Remove "${pendingDelete?.filename || ''}" from the Media Library?`}
        confirmLabel="Delete image"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
