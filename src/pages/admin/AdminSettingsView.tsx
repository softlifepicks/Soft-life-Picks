import React, { useEffect, useState } from 'react';
import { RotateCcw, Upload } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { makeId, saveMediaItem, saveSiteSetting } from '../../lib/cmsService';
import { DEFAULT_GLOBAL_SETTINGS } from '../../lib/defaults';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import type { GlobalSettingsData, MediaItem } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminSettingsViewProps {
  settings: GlobalSettingsData;
  mediaItems?: MediaItem[];
  onRefresh: () => Promise<void>;
}

export function AdminSettingsView({ settings, mediaItems = [], onRefresh }: AdminSettingsViewProps) {
  const [form, setForm] = useState<GlobalSettingsData>(settings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploadingField, setUploadingField] = useState<'logoUrl' | 'faviconUrl' | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await saveSiteSetting('global', form);
      await onRefresh();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save website settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await saveSiteSetting('global', DEFAULT_GLOBAL_SETTINGS);
      setForm(DEFAULT_GLOBAL_SETTINGS);
      await onRefresh();
      setConfirmReset(false);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset website settings.');
      setConfirmReset(false);
    } finally {
      setSaving(false);
    }
  };

  const handleAssetUpload = async (
    field: 'logoUrl' | 'faviconUrl',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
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
    setUploadingField(field);
    try {
      const result = await uploadImageFile(file);
      await saveMediaItem(
        {
          id: makeId('media'),
          filename: result.filename || file.name,
          url: result.url,
          altText: field === 'logoUrl' ? `${form.brandName} logo` : `${form.brandName} favicon`,
          mimeType: result.mimeType || inferImageMimeType(result.filename || file.name, file.type),
          sizeBytes: result.sizeBytes || file.size,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      setForm((prev) => ({ ...prev, [field]: result.url! }));
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload image.');
    } finally {
      setUploadingField(null);
      e.target.value = '';
    }
  };

  return (
    <form onSubmit={handleSave} className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Website Settings</h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Update brand name, tagline, logo, favicon, social links, contact details, and footer copy.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-[#DFD5CA] text-[#5E5751] hover:text-[#34312F] text-sm font-medium rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}

      {saved && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
          Website settings updated across the live storefront.
        </div>
      )}

      <div className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <h2 className="font-serif text-xl font-semibold text-[#34312F]">Brand Identity</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Brand Name</label>
            <input
              type="text"
              value={form.brandName}
              onChange={(e) => setForm((prev) => ({ ...prev, brandName: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Tagline</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm((prev) => ({ ...prev, tagline: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-[#5E5751]">Logo Image URL (optional)</label>
              <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8C6A50] hover:underline cursor-pointer">
                <Upload className="w-3 h-3" />
                <span>{uploadingField === 'logoUrl' ? 'Uploading...' : 'Upload'}</span>
                <input
                  type="file"
                  accept={IMAGE_FILE_INPUT_ACCEPT}
                  onChange={(e) => handleAssetUpload('logoUrl', e)}
                  disabled={uploadingField !== null}
                  className="sr-only"
                />
              </label>
            </div>
            <input
              type="text"
              value={form.logoUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, logoUrl: e.target.value }))}
              placeholder="/uploads/... or https://..."
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
            {mediaItems.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setForm((prev) => ({ ...prev, logoUrl: e.target.value }));
                }}
                className="mt-1.5 w-full px-2.5 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="">Choose logo from Media Library...</option>
                {mediaItems.map((m) => (
                  <option key={m.id} value={m.url}>{m.filename}</option>
                ))}
              </select>
            )}
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-[#5E5751]">Favicon URL (optional)</label>
              <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8C6A50] hover:underline cursor-pointer">
                <Upload className="w-3 h-3" />
                <span>{uploadingField === 'faviconUrl' ? 'Uploading...' : 'Upload'}</span>
                <input
                  type="file"
                  accept={IMAGE_FILE_INPUT_ACCEPT}
                  onChange={(e) => handleAssetUpload('faviconUrl', e)}
                  disabled={uploadingField !== null}
                  className="sr-only"
                />
              </label>
            </div>
            <input
              type="text"
              value={form.faviconUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, faviconUrl: e.target.value }))}
              placeholder="/uploads/... or https://..."
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
            {mediaItems.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) setForm((prev) => ({ ...prev, faviconUrl: e.target.value }));
                }}
                className="mt-1.5 w-full px-2.5 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="">Choose favicon from Media Library...</option>
                {mediaItems.map((m) => (
                  <option key={m.id} value={m.url}>{m.filename}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <h2 className="font-serif text-xl font-semibold text-[#34312F]">Contact & Social Links</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Contact Email</label>
            <input
              type="email"
              value={form.contactEmail}
              onChange={(e) => setForm((prev) => ({ ...prev, contactEmail: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Editorial Location</label>
            <input
              type="text"
              value={form.contactLocation}
              onChange={(e) => setForm((prev) => ({ ...prev, contactLocation: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Instagram URL</label>
            <input
              type="url"
              value={form.socialInstagram}
              onChange={(e) => setForm((prev) => ({ ...prev, socialInstagram: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Pinterest URL</label>
            <input
              type="url"
              value={form.socialPinterest}
              onChange={(e) => setForm((prev) => ({ ...prev, socialPinterest: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">TikTok URL</label>
            <input
              type="url"
              value={form.socialTiktok}
              onChange={(e) => setForm((prev) => ({ ...prev, socialTiktok: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">YouTube URL</label>
            <input
              type="url"
              value={form.socialYoutube}
              onChange={(e) => setForm((prev) => ({ ...prev, socialYoutube: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <h2 className="font-serif text-xl font-semibold text-[#34312F]">Footer & Affiliate Notice</h2>
        <div>
          <label className="block text-xs font-medium text-[#5E5751] mb-1">Footer Brand Description</label>
          <textarea
            rows={2}
            value={form.footerDescription}
            onChange={(e) => setForm((prev) => ({ ...prev, footerDescription: e.target.value }))}
            className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#5E5751] mb-1">Short Affiliate Disclosure</label>
          <textarea
            rows={2}
            value={form.affiliateDisclosureShort}
            onChange={(e) => setForm((prev) => ({ ...prev, affiliateDisclosureShort: e.target.value }))}
            className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
          />
        </div>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Reset website settings?"
        description="Reset brand, contact, social, and affiliate disclosure settings back to defaults?"
        confirmLabel="Reset Defaults"
        destructive={false}
        busy={saving}
        onConfirm={handleResetDefaults}
        onCancel={() => setConfirmReset(false)}
      />
    </form>
  );
}
