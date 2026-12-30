import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Info,
  Loader2,
  Pencil,
  Plus,
  Power,
  Tag,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildTagSnippetPreview,
  createSiteTag,
  deleteSiteTag,
  fetchSiteTagsAdmin,
  parsePastedTagSnippet,
  SITE_TAG_TYPE_OPTIONS,
  updateSiteTag,
  validateSiteTagInput,
  type SiteTag,
  type SiteTagType,
} from '../../lib/siteTags';
import { verifyGoogleTagLive } from '../SiteTagsInjector';
import { ConfirmDialog } from './ConfirmDialog';

interface SeoTagsManagerTabProps {
  canEditGlobal: boolean;
  onActiveTagsCountChange?: (count: number) => void;
}

const TYPE_BADGE_MAP: Record<SiteTagType, string> = {
  ga4: 'bg-[#EEF6F0] text-[#2D5F36] border-[#C6DEC9]',
  gtm: 'bg-[#EFF5FB] text-[#23527C] border-[#C7DAEC]',
  google_ads: 'bg-[#FFFBF2] text-[#6B4F1D] border-[#EAD7B1]',
  google_verify: 'bg-[#F8F1F3] text-[#7A3F4D] border-[#E4CBD1]',
  bing_verify: 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB]',
  pinterest_verify: 'bg-[#FDF2F2] text-[#9E3535] border-[#F1D5D5]',
  meta_pixel: 'bg-[#EFF5FB] text-[#23527C] border-[#C7DAEC]',
  custom_meta: 'bg-[#FAF7F4] text-[#5E5751] border-[#DFD5CA]',
};

function getTypeLabel(type: SiteTagType): string {
  return SITE_TAG_TYPE_OPTIONS.find((opt) => opt.type === type)?.shortLabel || type;
}

export function SeoTagsManagerTab({
  canEditGlobal,
  onActiveTagsCountChange,
}: SeoTagsManagerTabProps) {
  const [tags, setTags] = useState<SiteTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add/Edit form state
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [smartPaste, setSmartPaste] = useState('');
  const [tagType, setTagType] = useState<SiteTagType>('ga4');
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [metaName, setMetaName] = useState('');
  const [enabled, setEnabled] = useState(true);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedSnippetId, setExpandedSnippetId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { status: 'sent' | 'blocked' | 'invalid'; message: string }>
  >({});
  const [pendingDeleteTag, setPendingDeleteTag] = useState<SiteTag | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadTags = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await fetchSiteTagsAdmin();
      setTags(list);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load site tags.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTags();
  }, [loadTags]);

  const stats = useMemo(() => {
    const active = tags.filter((t) => t.enabled);
    const paused = tags.length - active.length;
    const ga4Connected = active.some((t) => t.type === 'ga4');
    const verifyCount = active.filter(
      (t) =>
        t.type === 'google_verify' ||
        t.type === 'bing_verify' ||
        t.type === 'pinterest_verify' ||
        t.type === 'custom_meta'
    ).length;
    return {
      total: tags.length,
      activeCount: active.length,
      pausedCount: paused,
      ga4Connected,
      verifyCount,
    };
  }, [tags]);

  useEffect(() => {
    onActiveTagsCountChange?.(stats.activeCount);
  }, [stats.activeCount, onActiveTagsCountChange]);

  const activeTypeMeta = useMemo(
    () => SITE_TAG_TYPE_OPTIONS.find((opt) => opt.type === tagType) || SITE_TAG_TYPE_OPTIONS[0],
    [tagType]
  );

  const hasGa4StreamAlready = useMemo(
    () => tags.some((t) => t.type === 'ga4' && t.value.toUpperCase() === 'G-1FSWHH77FX'),
    [tags]
  );

  const resetForm = () => {
    setEditingTagId(null);
    setSmartPaste('');
    setTagType('ga4');
    setLabel('');
    setValue('');
    setMetaName('');
    setEnabled(true);
    setFormError(null);
  };

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  const handleSmartPasteChange = (raw: string) => {
    setSmartPaste(raw);
    if (!raw.trim()) return;
    const parsed = parsePastedTagSnippet(raw);
    if (parsed.type) setTagType(parsed.type);
    if (parsed.value) setValue(parsed.value);
    if (parsed.metaName !== undefined) setMetaName(parsed.metaName);
    if (!label.trim() && parsed.type) {
      setLabel(
        parsed.type === 'ga4'
          ? 'Google Analytics 4'
          : parsed.type === 'gtm'
          ? 'Google Tag Manager'
          : parsed.type === 'google_ads'
          ? 'Google Ads Tag'
          : parsed.type === 'google_verify'
          ? 'Google Search Console'
          : parsed.type === 'bing_verify'
          ? 'Bing Webmaster'
          : parsed.type === 'pinterest_verify'
          ? 'Pinterest Verification'
          : parsed.type === 'meta_pixel'
          ? 'Meta Pixel'
          : 'Custom Meta Tag'
      );
    }
    setFormError(null);
  };

  const handleQuickFillGa4 = () => {
    setEditingTagId(null);
    setTagType('ga4');
    setLabel('Google Analytics 4 (SoftLifePicks)');
    setValue('G-1FSWHH77FX');
    setMetaName('');
    setEnabled(true);
    setSmartPaste('');
    setFormError(null);
  };

  const handleStartEdit = (tag: SiteTag) => {
    setEditingTagId(tag.id);
    setTagType(tag.type);
    setLabel(tag.label);
    setValue(tag.value);
    setMetaName(tag.metaName || '');
    setEnabled(tag.enabled);
    setSmartPaste('');
    setFormError(null);
    document.getElementById('seo-tags-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditGlobal) {
      setFormError('Only active editors or super admins can manage site tags.');
      return;
    }

    const validationError = validateSiteTagInput({
      label,
      type: tagType,
      value:
        tagType === 'ga4' || tagType === 'gtm' || tagType === 'google_ads'
          ? value.trim().toUpperCase()
          : value.trim(),
      metaName,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (editingTagId) {
        await updateSiteTag(editingTagId, {
          label,
          type: tagType,
          value,
          metaName,
          enabled,
        });
        flashNotice(`Updated tag "${label.trim()}".`);
      } else {
        await createSiteTag({
          label,
          type: tagType,
          value,
          metaName,
          enabled,
        });
        flashNotice(`Added tag "${label.trim()}" and activated it live in <head>.`);
      }
      resetForm();
      await loadTags();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save tracking tag.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (tag: SiteTag) => {
    if (!canEditGlobal || togglingId) return;
    setTogglingId(tag.id);
    setFormError(null);
    try {
      await updateSiteTag(tag.id, {
        label: tag.label,
        type: tag.type,
        value: tag.value,
        metaName: tag.metaName,
        enabled: !tag.enabled,
      });
      await loadTags();
      flashNotice(
        !tag.enabled
          ? `Enabled "${tag.label}" — now live in <head>.`
          : `Paused "${tag.label}" — removed from live <head>.`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to toggle tag.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteTag) return;
    setDeleting(true);
    setFormError(null);
    try {
      await deleteSiteTag(pendingDeleteTag.id);
      if (editingTagId === pendingDeleteTag.id) resetForm();
      await loadTags();
      flashNotice(`Removed tag "${pendingDeleteTag.label}".`);
      setPendingDeleteTag(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to remove tag.');
      setPendingDeleteTag(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyValue = async (tag: SiteTag) => {
    try {
      await navigator.clipboard.writeText(tag.value);
      setCopiedId(tag.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === tag.id ? null : cur)), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const handleTestTag = async (tag: SiteTag) => {
    if (testingId) return;
    if (tag.type !== 'ga4' && tag.type !== 'google_ads' && tag.type !== 'gtm') return;
    setTestingId(tag.id);
    try {
      const result = await verifyGoogleTagLive(tag.type, tag.value);
      setTestResults((prev) => ({ ...prev, [tag.id]: result }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#7B736C]">
            Active Tags
          </p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
            {stats.activeCount}
          </p>
          <p className="text-[11px] text-[#6B645E]">Live in site &lt;head&gt;</p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#7B736C]">
            GA4 Status
          </p>
          <p
            className={`font-serif text-2xl font-semibold ${
              stats.ga4Connected ? 'text-[#2D5F36]' : 'text-[#6B4F1D]'
            }`}
          >
            {stats.ga4Connected ? 'Connected' : 'Not Added'}
          </p>
          <p className="text-[11px] text-[#6B645E]">
            {stats.ga4Connected ? 'Sending page views' : 'Add your G- ID below'}
          </p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#7B736C]">
            Verification Tags
          </p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
            {stats.verifyCount}
          </p>
          <p className="text-[11px] text-[#6B645E]">Google, Bing, Pinterest &amp; more</p>
        </div>
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#7B736C]">
            Paused Tags
          </p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
            {stats.pausedCount}
          </p>
          <p className="text-[11px] text-[#6B645E]">Saved but not injected</p>
        </div>
      </div>

      {/* Add / Edit Tag Form */}
      <section
        id="seo-tags-form"
        className="bg-white border border-[#EAE1D8] rounded-2xl p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Tag className="w-5 h-5 text-[#A56572]" />
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                {editingTagId ? 'Edit Tracking or Verification Tag' : 'Add Tracking or Verification Tag'}
              </h2>
            </div>
            <p className="text-xs text-[#6B645E] mt-1">
              Easily add, pause, edit, or remove Google Analytics, Google Tag Manager, Google Ads, Meta Pixel, and search verification tags. Enabled tags load automatically across your live site.
            </p>
          </div>

          {!editingTagId && !hasGa4StreamAlready && canEditGlobal && (
            <button
              type="button"
              onClick={handleQuickFillGa4}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#C6DEC9] bg-[#EEF6F0] text-xs font-medium text-[#2D5F36] hover:bg-[#E2EFE5] cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Quick Fill GA4: G-1FSWHH77FX</span>
            </button>
          )}
        </div>

        {/* Smart Snippet Paste Box */}
        <div className="rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] p-4 space-y-2">
          <label
            htmlFor="seo-smart-paste-tag"
            className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B645E]"
          >
            Smart Paste (Optional)
          </label>
          <textarea
            id="seo-smart-paste-tag"
            rows={2}
            value={smartPaste}
            onChange={(e) => handleSmartPasteChange(e.target.value)}
            disabled={!canEditGlobal}
            placeholder='Paste a full <script> tag, <meta> tag, or Measurement ID (e.g. G-1FSWHH77FX) to auto-fill below...'
            className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono text-[#34312F] placeholder:text-[#9A9189] focus:outline-none focus:ring-2 focus:ring-[#A56572]/30 disabled:opacity-60"
          />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">
                Tag Type
              </label>
              <select
                value={tagType}
                onChange={(e) => {
                  setTagType(e.target.value as SiteTagType);
                  setFormError(null);
                }}
                disabled={!canEditGlobal}
                className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] disabled:opacity-60"
              >
                {SITE_TAG_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.type} value={opt.type}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">
                Tag Label
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                disabled={!canEditGlobal}
                placeholder="e.g., GA4 SoftLifePicks"
                maxLength={80}
                className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">
                {tagType === 'ga4'
                  ? 'Measurement ID'
                  : tagType === 'gtm'
                  ? 'Container ID'
                  : tagType === 'google_ads'
                  ? 'Tag ID'
                  : tagType === 'meta_pixel'
                  ? 'Pixel ID'
                  : 'Verification Token / Content'}
              </label>
              <input
                type="text"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                disabled={!canEditGlobal}
                placeholder={activeTypeMeta.placeholder}
                maxLength={200}
                className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono text-[#34312F] disabled:opacity-60"
              />
            </div>
          </div>

          {tagType === 'custom_meta' && (
            <div className="max-w-sm">
              <label className="block text-xs font-medium text-[#5E5751] mb-1">
                Meta Tag Name Attribute
              </label>
              <input
                type="text"
                value={metaName}
                onChange={(e) => setMetaName(e.target.value)}
                disabled={!canEditGlobal}
                placeholder="e.g., facebook-domain-verification"
                maxLength={64}
                className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono text-[#34312F] disabled:opacity-60"
              />
            </div>
          )}

          <p className="text-[11px] text-[#7B736C]">{activeTypeMeta.helper}</p>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#34312F] cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={!canEditGlobal}
              />
              <span>Enable immediately on live website (&lt;head&gt;)</span>
            </label>

            <div className="flex items-center gap-2">
              {editingTagId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-3.5 py-2 rounded-lg border border-[#DFD5CA] bg-white text-xs font-medium text-[#5E5751] hover:text-[#34312F] cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={saving || !canEditGlobal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#34312F] text-white text-xs font-medium hover:bg-[#4B4643] disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : editingTagId ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{saving ? 'Saving...' : editingTagId ? 'Save Changes' : 'Add Tag'}</span>
              </button>
            </div>
          </div>

          {formError && (
            <div className="rounded-xl border border-[#F1D5D5] bg-[#FDF2F2] px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs text-[#9E3535]">
              <div className="flex items-start gap-2">
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
              <button
                type="button"
                onClick={() => setFormError(null)}
                aria-label="Dismiss error"
                className="p-0.5 hover:bg-[#F5DFDF] rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-[#BFD8C4] bg-[#F2F8F3] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#2D5F36] font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
        </form>
      </section>

      {/* Installed Tags Table / List */}
      <section className="bg-white border border-[#EAE1D8] rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#F2EBE4] flex items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Installed Site Tags ({tags.length})
            </h3>
            <p className="text-xs text-[#6B645E]">
              Toggle any tag on or off instantaneously, inspect the injected code, or remove it permanently.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-[#6B645E]">
            <Loader2 className="w-4 h-4 animate-spin text-[#A56572]" />
            <span>Loading site tags...</span>
          </div>
        ) : loadError ? (
          <div className="p-6 text-xs text-[#9E3535] bg-[#FDF2F2]">{loadError}</div>
        ) : tags.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Tag className="w-7 h-7 text-[#C9A98F] mx-auto" />
            <p className="text-sm font-medium text-[#34312F]">No tracking or verification tags yet</p>
            <p className="text-xs text-[#6B645E] max-w-md mx-auto">
              Add your Google Analytics Measurement ID (like <span className="font-mono">G-1FSWHH77FX</span>) above to start collecting visitor data on SoftLifePicks.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#F2EBE4]">
            {tags.map((tag) => {
              const snippetOpen = expandedSnippetId === tag.id;
              return (
                <div key={tag.id} className="px-6 py-4 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[10.5px] font-semibold ${TYPE_BADGE_MAP[tag.type]}`}
                        >
                          {getTypeLabel(tag.type)}
                        </span>
                        <span className="text-sm font-semibold text-[#34312F] truncate">
                          {tag.label}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium ${
                            tag.enabled
                              ? 'bg-[#EEF6F0] text-[#2D5F36]'
                              : 'bg-[#F3ECE6] text-[#6B645E]'
                          }`}
                        >
                          {tag.enabled ? 'Active' : 'Paused'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#5E5751]">
                        <span className="font-mono bg-[#FAF7F4] border border-[#EAE1D8] px-2 py-0.5 rounded text-[11px] break-all">
                          {tag.value}
                        </span>
                        {tag.type === 'custom_meta' && tag.metaName && (
                          <span className="text-[11px] text-[#7B736C]">
                            meta name: <span className="font-mono">{tag.metaName}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {(tag.type === 'ga4' || tag.type === 'google_ads' || tag.type === 'gtm') &&
                        tag.enabled && (
                          <button
                            type="button"
                            onClick={() => void handleTestTag(tag)}
                            disabled={testingId === tag.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#C6DEC9] bg-[#EEF6F0] text-[11px] font-medium text-[#2D5F36] hover:bg-[#E2EFE5] cursor-pointer disabled:opacity-50"
                          >
                            {testingId === tag.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Activity className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {testingId === tag.id
                                ? 'Testing...'
                                : tag.type === 'ga4'
                                  ? 'Test Hit'
                                  : 'Test Tag'}
                            </span>
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={() => handleToggleEnabled(tag)}
                        disabled={!canEditGlobal || togglingId === tag.id}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                          tag.enabled
                            ? 'bg-white border-[#DFD5CA] text-[#6B4F1D] hover:bg-[#FFFBF2]'
                            : 'bg-[#EEF6F0] border-[#C6DEC9] text-[#2D5F36] hover:bg-[#E2EFE5]'
                        }`}
                      >
                        {togglingId === tag.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Power className="w-3.5 h-3.5" />
                        )}
                        <span>{tag.enabled ? 'Pause' : 'Enable'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyValue(tag)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                      >
                        {copiedId === tag.id ? (
                          <Check className="w-3.5 h-3.5 text-[#2D5F36]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedId === tag.id ? 'Copied' : 'Copy'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setExpandedSnippetId(snippetOpen ? null : tag.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        <span>{snippetOpen ? 'Hide Code' : 'View Code'}</span>
                      </button>

                      {canEditGlobal && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(tag)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteTag(tag)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F1D5D5] bg-[#FDF2F2] text-[11px] font-medium text-[#9E3535] hover:bg-[#FAE6E6] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {testResults[tag.id] && (
                    <div
                      className={`rounded-xl px-3.5 py-2.5 flex items-start gap-2 text-xs border ${
                        testResults[tag.id].status === 'sent'
                          ? 'bg-[#F2F8F3] border-[#BFD8C4] text-[#2D5F36]'
                          : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
                      }`}
                    >
                      {testResults[tag.id].status === 'sent' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span className="leading-relaxed">{testResults[tag.id].message}</span>
                    </div>
                  )}

                  {snippetOpen && (
                    <pre className="rounded-xl bg-[#23201E] text-[#F5EFE9] p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed">
                      {buildTagSnippetPreview(tag)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Helpful GA4 Data Collection Tip */}
      <div className="rounded-xl border border-[#EAD7B1] bg-[#FFFBF2] px-4 py-3.5 flex items-start gap-2.5 text-xs text-[#6B4F1D]">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Enabled tags are injected directly into your public site&rsquo;s{' '}
          <span className="font-mono">&lt;head&gt;</span> and also track page transitions automatically.
          Click <strong>Test Hit</strong> on your GA4 tag above (or open your published site), then check{' '}
          <strong>Google Analytics → Reports → Realtime</strong> to confirm hits within ~30 seconds.
        </p>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteTag)}
        title="Remove site tag?"
        description={
          pendingDeleteTag
            ? `Remove "${pendingDeleteTag.label}" (${pendingDeleteTag.value})? It will stop loading across your live website right away.`
            : ''
        }
        confirmLabel="Remove Tag"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDeleteTag(null)}
      />
    </div>
  );
}
