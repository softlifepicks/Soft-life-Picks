import React, { useEffect, useState } from 'react';
import { RotateCcw, Upload } from 'lucide-react';
import { auth } from '../../lib/firebase';
import { makeId, saveMediaItem, saveSiteSetting } from '../../lib/cmsService';
import { DEFAULT_HOMEPAGE_SETTINGS } from '../../lib/defaults';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import type { HomepageSettingsData, MediaItem } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminHomepageViewProps {
  settings: HomepageSettingsData;
  mediaItems: MediaItem[];
  onRefresh: () => Promise<void>;
}

export function AdminHomepageView({
  settings,
  mediaItems,
  onRefresh,
}: AdminHomepageViewProps) {
  const [form, setForm] = useState<HomepageSettingsData>(settings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);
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
      await saveSiteSetting('homepage', form);
      await onRefresh();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save homepage settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await saveSiteSetting('homepage', DEFAULT_HOMEPAGE_SETTINGS);
      setForm(DEFAULT_HOMEPAGE_SETTINGS);
      await onRefresh();
      setConfirmReset(false);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset homepage defaults.');
      setConfirmReset(false);
    } finally {
      setSaving(false);
    }
  };

  const handleHeroUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
    setUploadingHero(true);
    try {
      const result = await uploadImageFile(file);
      await saveMediaItem(
        {
          id: makeId('media'),
          filename: result.filename || file.name,
          url: result.url,
          altText: form.heroImageAlt || file.name.replace(/\.[^.]+$/, ''),
          mimeType: result.mimeType || inferImageMimeType(result.filename || file.name, file.type),
          sizeBytes: result.sizeBytes || file.size,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      setForm((prev) => ({
        ...prev,
        heroImage: result.url!,
        heroImageAlt: prev.heroImageAlt || file.name.replace(/\.[^.]+$/, ''),
      }));
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hero upload failed.');
    } finally {
      setUploadingHero(false);
      e.target.value = '';
    }
  };

  return (
    <form onSubmit={handleSave} className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Homepage Editor</h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Customize hero copy, imagery, section headings, promotional banner, and section visibility.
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
            {saving ? 'Saving...' : 'Save Homepage'}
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
          Homepage layout settings saved to Firestore.
        </div>
      )}

      <div className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <h2 className="font-serif text-xl font-semibold text-[#34312F]">Hero Section</h2>
        <div>
          <label className="block text-xs font-medium text-[#5E5751] mb-1">Hero Heading</label>
          <input
            type="text"
            value={form.heroHeading}
            onChange={(e) => setForm((prev) => ({ ...prev, heroHeading: e.target.value }))}
            className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#5E5751] mb-1">Hero Description</label>
          <textarea
            rows={2}
            value={form.heroDescription}
            onChange={(e) => setForm((prev) => ({ ...prev, heroDescription: e.target.value }))}
            className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Primary CTA Button</label>
            <input
              type="text"
              value={form.heroPrimaryCta}
              onChange={(e) => setForm((prev) => ({ ...prev, heroPrimaryCta: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Secondary CTA Button</label>
            <input
              type="text"
              value={form.heroSecondaryCta}
              onChange={(e) => setForm((prev) => ({ ...prev, heroSecondaryCta: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-[#5E5751]">Hero Image URL</label>
              <label className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8C6A50] hover:underline cursor-pointer">
                <Upload className="w-3 h-3" />
                <span>{uploadingHero ? 'Uploading...' : 'Upload Image'}</span>
                <input
                  type="file"
                  accept={IMAGE_FILE_INPUT_ACCEPT}
                  onChange={handleHeroUpload}
                  disabled={uploadingHero}
                  className="sr-only"
                />
              </label>
            </div>
            <input
              type="text"
              value={form.heroImage}
              onChange={(e) => setForm((prev) => ({ ...prev, heroImage: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
            {mediaItems.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  const m = mediaItems.find((x) => x.url === e.target.value);
                  if (m) setForm((prev) => ({ ...prev, heroImage: m.url, heroImageAlt: m.altText }));
                }}
                className="mt-1.5 w-full px-2.5 py-1.5 bg-[#FAF7F4] border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value="">Choose from Media Library...</option>
                {mediaItems.map((m) => (
                  <option key={m.id} value={m.url}>{m.filename}</option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Hero Image Alt Text</label>
            <input
              type="text"
              value={form.heroImageAlt}
              onChange={(e) => setForm((prev) => ({ ...prev, heroImageAlt: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <h2 className="font-serif text-xl font-semibold text-[#34312F]">Banners & Section Titles</h2>
        <label className="flex items-center gap-2 text-sm text-[#34312F]">
          <input
            type="checkbox"
            checked={form.promoBannerEnabled}
            onChange={(e) => setForm((prev) => ({ ...prev, promoBannerEnabled: e.target.checked }))}
          />
          <span>Show Announcement Bar Above Header</span>
        </label>
        <input
          type="text"
          value={form.promoBannerText}
          onChange={(e) => setForm((prev) => ({ ...prev, promoBannerText: e.target.value }))}
          placeholder="Top announcement text"
          className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Featured Picks Title</label>
            <input
              type="text"
              value={form.featuredTitle}
              onChange={(e) => setForm((prev) => ({ ...prev, featuredTitle: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Categories Title</label>
            <input
              type="text"
              value={form.categoriesTitle}
              onChange={(e) => setForm((prev) => ({ ...prev, categoriesTitle: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Latest Reviews Title</label>
            <input
              type="text"
              value={form.latestReviewsTitle}
              onChange={(e) => setForm((prev) => ({ ...prev, latestReviewsTitle: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Editor's Favorites Title</label>
            <input
              type="text"
              value={form.editorsFavoritesTitle}
              onChange={(e) => setForm((prev) => ({ ...prev, editorsFavoritesTitle: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Newsletter Heading</label>
            <input
              type="text"
              value={form.newsletterHeading}
              onChange={(e) => setForm((prev) => ({ ...prev, newsletterHeading: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Newsletter Subtitle</label>
            <input
              type="text"
              value={form.newsletterDescription}
              onChange={(e) => setForm((prev) => ({ ...prev, newsletterDescription: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-3">
        <h2 className="font-serif text-xl font-semibold text-[#34312F]">Section Visibility</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm text-[#34312F]">
          {[
            ['showHero', 'Hero Section'],
            ['showFeaturedPicks', 'Featured Picks'],
            ['showCategories', 'Shop by Category'],
            ['showLatestReviews', 'Latest Reviews'],
            ['showEditorsFavorites', "Editor's Favorites"],
            ['showNewsletter', 'Newsletter'],
          ].map(([key, label]) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(form[key as keyof HomepageSettingsData])}
                onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.checked }))}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Reset homepage layout?"
        description="Reset all homepage copy, imagery, and visibility toggles back to defaults?"
        confirmLabel="Reset Defaults"
        destructive={false}
        busy={saving}
        onConfirm={handleResetDefaults}
        onCancel={() => setConfirmReset(false)}
      />
    </form>
  );
}
