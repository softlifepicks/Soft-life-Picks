import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ImagePlus,
  Monitor,
  Save,
  Smartphone,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { AdCreativeRenderer } from '../../components/ads/AdSlot';
import { useSiteData } from '../../context/SiteDataContext';
import {
  HUB_PLACEMENTS,
  NON_SUBCATEGORY_PLACEMENTS,
  saveAdCampaign,
} from '../../lib/adService';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import { makeId } from '../../lib/cmsService';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import {
  AD_FORMATS,
  AD_PLACEMENTS,
  type AdCampaign,
  type AdCampaignStatus,
  type AdCreative,
  type AdDeviceTargeting,
  type AdFormat,
  type AdPlacementGroup,
  type AdPlacementId,
} from '../../types/ads';

interface AdCampaignEditorProps {
  initialCampaign: AdCampaign | null;
  creatives: AdCreative[];
  defaultBadgeLabel: string;
  disabledPlacements?: AdPlacementId[];
  currentUserId: string;
  onSaved: (campaign: AdCampaign) => Promise<void>;
  onCancel: () => void;
}

const PLACEMENT_GROUPS: AdPlacementGroup[] = [
  'Homepage',
  'Categories',
  'Product Reviews',
  'Blog',
  'Authors & Global',
];

function createEmptyCampaign(uid: string): AdCampaign {
  return {
    id: makeId('adc'),
    name: '',
    advertiserName: '',
    status: 'draft',
    ownerApproved: true,
    format: 'banner',
    placements: ['home-top'],
    targetSubcategories: [],
    destinationUrl: '',
    ctaText: 'Learn More',
    headline: '',
    description: '',
    badgeLabel: '',
    desktopCreativeId: '',
    mobileCreativeId: '',
    desktopImageUrl: '',
    mobileImageUrl: '',
    imageAlt: '',
    deviceTargeting: 'all',
    priority: 50,
    rotationWeight: 1,
    startDate: '',
    endDate: '',
    notes: '',
    createdBy: uid,
  };
}

export function AdCampaignEditor({
  initialCampaign,
  creatives,
  defaultBadgeLabel,
  disabledPlacements = [],
  currentUserId,
  onSaved,
  onCancel,
}: AdCampaignEditorProps) {
  const { categories } = useSiteData();
  const isNew = !initialCampaign;
  const [{ initialForm, initialSnapshot }] = useState(() => {
    const base = initialCampaign
      ? { ...initialCampaign, targetSubcategories: initialCampaign.targetSubcategories || [] }
      : createEmptyCampaign(currentUserId);
    return { initialForm: base, initialSnapshot: JSON.stringify(base) };
  });
  const [form, setForm] = useState<AdCampaign>(initialForm);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [subcategoryScopeTab, setSubcategoryScopeTab] = useState<'all' | 'reviews' | 'blog'>('all');
  const [uploadingSlot, setUploadingSlot] = useState<'desktop' | 'mobile' | null>(null);
  const [libraryPickerSlot, setLibraryPickerSlot] = useState<'desktop' | 'mobile' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDirty = useMemo(() => JSON.stringify(form) !== initialSnapshot, [form, initialSnapshot]);
  useUnsavedChangesGuard(isDirty && !saving);

  const activeFormatMeta = useMemo(
    () => AD_FORMATS.find((f) => f.id === form.format) || AD_FORMATS[0],
    [form.format]
  );

  const subcategoryGroups = useMemo(() => {
    const childrenByParent = new Map<string, typeof categories>();
    for (const cat of categories) {
      if (!cat.parentSlug) continue;
      const list = childrenByParent.get(cat.parentSlug) || [];
      list.push(cat);
      childrenByParent.set(cat.parentSlug, list);
    }
    const parentBySlug = new Map(
      categories.filter((c) => !c.parentSlug).map((c) => [c.slug, c])
    );

    const resolveEffectiveScope = (
      subScope?: 'all' | 'reviews' | 'blog',
      parentScope?: 'all' | 'reviews' | 'blog'
    ): 'all' | 'reviews' | 'blog' => {
      const s = subScope || 'all';
      const p = parentScope || 'all';
      if (s !== 'all') return s;
      return p;
    };

    const parents = categories
      .filter((c) => !c.parentSlug && childrenByParent.has(c.slug))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const groups = parents.map((parent) => {
      const parentScope = parent.categoryType || 'all';
      return {
        parentSlug: parent.slug,
        parentName: parent.name,
        parentScope,
        items: (childrenByParent.get(parent.slug) || [])
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((sub) => ({
            key: `${parent.slug}/${sub.slug}`.toLowerCase(),
            name: sub.name,
            slug: sub.slug,
            scope: resolveEffectiveScope(sub.categoryType, parentScope),
          })),
      };
    });

    // Include any orphaned parentSlug groups just in case
    for (const [parentSlug, kids] of childrenByParent.entries()) {
      if (parentBySlug.has(parentSlug)) continue;
      groups.push({
        parentSlug,
        parentName: parentSlug
          .split('-')
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
          .join(' '),
        parentScope: 'all' as const,
        items: kids
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((sub) => ({
            key: `${parentSlug}/${sub.slug}`.toLowerCase(),
            name: sub.name,
            slug: sub.slug,
            scope: (sub.categoryType || 'all') as 'all' | 'reviews' | 'blog',
          })),
      });
    }
    return groups;
  }, [categories]);

  const filteredSubcategoryGroups = useMemo(() => {
    if (subcategoryScopeTab === 'all') return subcategoryGroups;
    return subcategoryGroups
      .map((group) => ({
        ...group,
        items: group.items.filter(
          (item) => item.scope === 'all' || item.scope === subcategoryScopeTab
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [subcategoryGroups, subcategoryScopeTab]);

  const parentsMissingSubcategories = useMemo(() => {
    if (subcategoryScopeTab === 'all') return [];
    const parentSlugsWithKidsInScope = new Set(
      filteredSubcategoryGroups.map((g) => g.parentSlug)
    );
    return categories.filter((c) => {
      if (c.parentSlug) return false;
      const scope = c.categoryType || 'all';
      if (scope !== subcategoryScopeTab) return false;
      return !parentSlugsWithKidsInScope.has(c.slug);
    });
  }, [categories, filteredSubcategoryGroups, subcategoryScopeTab]);

  const disabledPlacementSet = useMemo(
    () => new Set<AdPlacementId>(disabledPlacements),
    [disabledPlacements]
  );

  const selectedGlobalPlacements = useMemo(
    () => form.placements.filter((id) => NON_SUBCATEGORY_PLACEMENTS.has(id)),
    [form.placements]
  );

  const selectedDisabledPlacements = useMemo(
    () => form.placements.filter((id) => disabledPlacementSet.has(id)),
    [form.placements, disabledPlacementSet]
  );

  const knownSubcategoryKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const g of subcategoryGroups) {
      for (const item of g.items) keys.add(item.key);
    }
    return keys;
  }, [subcategoryGroups]);

  const staleSubcategoryKeys = useMemo(
    () => (form.targetSubcategories || []).filter((k) => !knownSubcategoryKeys.has(k)),
    [form.targetSubcategories, knownSubcategoryKeys]
  );

  const selectedScopeCounts = useMemo(() => {
    const selected = new Set(form.targetSubcategories || []);
    let reviews = 0;
    let blog = 0;
    for (const g of subcategoryGroups) {
      for (const item of g.items) {
        if (!selected.has(item.key)) continue;
        if (item.scope === 'all' || item.scope === 'reviews') reviews += 1;
        if (item.scope === 'all' || item.scope === 'blog') blog += 1;
      }
    }
    return { all: selected.size, reviews, blog };
  }, [form.targetSubcategories, subcategoryGroups]);

  const handleUploadImage = async (
    slot: 'desktop' | 'mobile',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const validationErr = validateImageFileForUpload(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);
    setUploadingSlot(slot);
    try {
      const uploaded = await uploadImageFile(file);
      setForm((prev) =>
        slot === 'desktop'
          ? {
              ...prev,
              desktopImageUrl: uploaded.url,
              desktopCreativeId: '',
              imageAlt: prev.imageAlt || prev.name || file.name.replace(/\.[^.]+$/, ''),
            }
          : {
              ...prev,
              mobileImageUrl: uploaded.url,
              mobileCreativeId: '',
            }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingSlot(null);
    }
  };

  const togglePlacement = (id: AdPlacementId) => {
    setForm((prev) => {
      const exists = prev.placements.includes(id);
      return {
        ...prev,
        placements: exists
          ? prev.placements.filter((p) => p !== id)
          : [...prev.placements, id],
      };
    });
  };

  const togglePlacementGroup = (group: AdPlacementGroup) => {
    const ids = AD_PLACEMENTS.filter((p) => p.group === group).map((p) => p.id);
    setForm((prev) => {
      const allSelected = ids.every((id) => prev.placements.includes(id));
      if (allSelected) {
        return { ...prev, placements: prev.placements.filter((p) => !ids.includes(p)) };
      }
      return { ...prev, placements: Array.from(new Set([...prev.placements, ...ids])) };
    });
  };

  const toggleSubcategory = (key: string) => {
    setForm((prev) => {
      const current = prev.targetSubcategories || [];
      const exists = current.includes(key);
      return {
        ...prev,
        targetSubcategories: exists
          ? current.filter((k) => k !== key)
          : [...current, key],
      };
    });
  };

  const toggleSubcategoryGroup = (keys: string[]) => {
    setForm((prev) => {
      const current = prev.targetSubcategories || [];
      const allSelected = keys.every((k) => current.includes(k));
      if (allSelected) {
        return {
          ...prev,
          targetSubcategories: current.filter((k) => !keys.includes(k)),
        };
      }
      return {
        ...prev,
        targetSubcategories: Array.from(new Set([...current, ...keys])),
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.name.trim()) {
      setError('Campaign name is required.');
      return;
    }
    if (!form.advertiserName.trim()) {
      setError('Advertiser name is required.');
      return;
    }
    if (!form.destinationUrl.trim()) {
      setError('Destination URL is required.');
      return;
    }
    if (!form.desktopImageUrl.trim() && !form.mobileImageUrl?.trim() && !form.headline?.trim()) {
      setError('Please upload at least one advertisement image or add a headline for text/native formats.');
      return;
    }
    if (form.placements.length === 0) {
      setError('Assign at least one website placement.');
      return;
    }
    if (form.startDate && form.endDate && form.endDate < form.startDate) {
      setError('End date cannot be earlier than start date.');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveAdCampaign(form, currentUserId, isNew);
      await onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save campaign.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-6xl space-y-6 pb-16">
      {/* Header Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#EAE0D6]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-2 text-sm text-[#5E5751] hover:text-[#34312F] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Campaigns</span>
          </button>
          <span aria-hidden="true" className="text-[#D4C7BB]">·</span>
          <h1 className="font-serif text-2xl font-semibold text-[#34312F]">
            {isNew ? 'New Ad Campaign' : 'Edit Campaign'}
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-full border border-[#DFD5CA] text-xs font-medium text-[#5E5751] hover:text-[#34312F] bg-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : isNew ? 'Create Campaign' : 'Save Changes'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-[#FDF2F2] border border-[#F1D5D5] text-xs text-[#9E3535]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Form Configuration */}
        <div className="lg:col-span-7 space-y-6">
          {/* Core Details */}
          <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">Campaign Details</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Campaign Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Spring Glow Serum Banner"
                  className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Advertiser Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.advertiserName}
                  onChange={(e) => setForm((p) => ({ ...p, advertiserName: e.target.value }))}
                  placeholder="Aethel Botanicals"
                  className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                Destination URL *
              </label>
              <input
                type="text"
                required
                value={form.destinationUrl}
                onChange={(e) => setForm((p) => ({ ...p, destinationUrl: e.target.value }))}
                placeholder="https://example.com/offer or /beauty/skincare"
                className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">Status</label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as AdCampaignStatus }))
                  }
                  className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] bg-white focus:outline-none focus:border-[#A56572]"
                >
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Sponsorship Label
                </label>
                <input
                  type="text"
                  value={form.badgeLabel || ''}
                  onChange={(e) => setForm((p) => ({ ...p, badgeLabel: e.target.value }))}
                  placeholder={defaultBadgeLabel || 'Sponsored'}
                  className="w-full px-3.5 py-2.5 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>

            <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-[#FAF6F1] border border-[#EAE1D6] cursor-pointer">
              <input
                type="checkbox"
                checked={form.ownerApproved}
                onChange={(e) => setForm((p) => ({ ...p, ownerApproved: e.target.checked }))}
                className="mt-0.5 accent-[#A56572]"
              />
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#34312F]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#A56572]" />
                  <span>Owner Approved for Live Delivery</span>
                </span>
                <p className="text-[11px] text-[#7B736C] mt-0.5">
                  Only campaigns marked Active and Owner Approved are displayed on the website.
                </p>
              </div>
            </label>
          </section>

          {/* Format & Copy */}
          <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">Format &amp; Editorial Copy</h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {AD_FORMATS.map((fmt) => {
                const active = form.format === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, format: fmt.id as AdFormat }))}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-[#F4E8E5] border-[#A56572] text-[#34312F]'
                        : 'bg-[#FAF7F4] border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F]'
                    }`}
                  >
                    <p className="text-xs font-semibold">{fmt.label}</p>
                    <p className="text-[10px] text-[#7B736C] mt-0.5">{fmt.recommendedDesktop}</p>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-[#7B736C]">{activeFormatMeta.description}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Headline <span className="text-[#9A9088]">(optional for image-only banners)</span>
                </label>
                <input
                  type="text"
                  value={form.headline || ''}
                  onChange={(e) => setForm((p) => ({ ...p, headline: e.target.value }))}
                  placeholder="Discover calmer morning skincare"
                  className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  CTA Button Label
                </label>
                <input
                  type="text"
                  value={form.ctaText || ''}
                  onChange={(e) => setForm((p) => ({ ...p, ctaText: e.target.value }))}
                  placeholder="Shop Now"
                  className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                Short Description
              </label>
              <textarea
                rows={2}
                value={form.description || ''}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Clean botanical formulas designed for daily rituals."
                className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>
          </section>

          {/* Creative Assets */}
          <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-5">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">Creative Assets</h2>

            {(['desktop', 'mobile'] as const).map((slot) => {
              const url = slot === 'desktop' ? form.desktopImageUrl : form.mobileImageUrl || '';
              const rec = slot === 'desktop' ? activeFormatMeta.recommendedDesktop : activeFormatMeta.recommendedMobile;
              return (
                <div key={slot} className="p-4 rounded-2xl bg-[#FAF7F4] border border-[#EAE1D8] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#34312F] flex items-center gap-1.5 capitalize">
                        {slot === 'desktop' ? <Monitor className="w-3.5 h-3.5 text-[#A56572]" /> : <Smartphone className="w-3.5 h-3.5 text-[#A56572]" />}
                        <span>{slot === 'desktop' ? 'Primary / Desktop Image' : 'Mobile Image (Optional)'}</span>
                      </p>
                      <p className="text-[11px] text-[#7B736C]">Recommended: {rec}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {creatives.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setLibraryPickerSlot(slot)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#34312F] hover:border-[#A56572] cursor-pointer"
                        >
                          <ImagePlus className="w-3 h-3" />
                          <span>Choose from Library</span>
                        </button>
                      )}
                      <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#34312F] hover:bg-[#4A4643] text-white text-[11px] font-medium cursor-pointer">
                        <Upload className="w-3 h-3" />
                        <span>{uploadingSlot === slot ? 'Uploading...' : 'Upload'}</span>
                        <input
                          type="file"
                          accept={IMAGE_FILE_INPUT_ACCEPT}
                          onChange={(e) => handleUploadImage(slot, e)}
                          disabled={uploadingSlot === slot}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={url}
                      onChange={(e) =>
                        setForm((p) =>
                          slot === 'desktop'
                            ? { ...p, desktopImageUrl: e.target.value, desktopCreativeId: '' }
                            : { ...p, mobileImageUrl: e.target.value, mobileCreativeId: '' }
                        )
                      }
                      placeholder="https://... or upload directly above"
                      className="flex-1 px-3 py-2 bg-white border border-[#E5DBD1] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                    />
                    {url && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((p) =>
                            slot === 'desktop'
                              ? { ...p, desktopImageUrl: '', desktopCreativeId: '' }
                              : { ...p, mobileImageUrl: '', mobileCreativeId: '' }
                          )
                        }
                        aria-label={`Remove ${slot} image`}
                        className="p-2 rounded-lg text-[#9E3535] hover:bg-[#FDF2F2] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                Image Alt Text (Accessibility)
              </label>
              <input
                type="text"
                value={form.imageAlt}
                onChange={(e) => setForm((p) => ({ ...p, imageAlt: e.target.value }))}
                placeholder="Describe the advertisement image"
                className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>
          </section>

          {/* Website Placements */}
          <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">Website Placements</h2>
              <span className="text-xs font-medium text-[#A56572] tabular-nums">
                {form.placements.length} selected
              </span>
            </div>

            {selectedDisabledPlacements.length > 0 && (
              <div className="rounded-2xl border border-[#E5C996] bg-[#FDF8EE] px-4 py-3 text-xs text-[#735116]">
                {selectedDisabledPlacements.length === 1
                  ? '1 selected placement is currently disabled globally in Ad Settings and will not display until re-enabled.'
                  : `${selectedDisabledPlacements.length} selected placements are currently disabled globally in Ad Settings and will not display until re-enabled.`}
              </div>
            )}

            <div className="space-y-4">
              {PLACEMENT_GROUPS.map((group) => {
                const items = AD_PLACEMENTS.filter((p) => p.group === group);
                const allSelected = items.every((p) => form.placements.includes(p.id));
                return (
                  <div key={group} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] uppercase tracking-[0.16em] font-semibold text-[#7B736C]">
                        {group}
                      </p>
                      <button
                        type="button"
                        onClick={() => togglePlacementGroup(group)}
                        className="text-[11px] text-[#A56572] hover:underline cursor-pointer"
                      >
                        {allSelected ? 'Clear group' : 'Select all'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {items.map((pl) => {
                        const checked = form.placements.includes(pl.id);
                        const isGloballyDisabled = disabledPlacementSet.has(pl.id);
                        const ignoresSubcategories = NON_SUBCATEGORY_PLACEMENTS.has(pl.id);
                        const isHubPlacement = HUB_PLACEMENTS.has(pl.id);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => togglePlacement(pl.id)}
                            className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                              checked
                                ? isGloballyDisabled
                                  ? 'bg-[#FDF8EE] border-[#D6A654] border-dashed'
                                  : 'bg-[#F4E8E5] border-[#A56572]'
                                : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#C9A98F]'
                            }`}
                          >
                            <span
                              className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                checked
                                  ? isGloballyDisabled
                                    ? 'bg-[#B98220] border-[#B98220] text-white'
                                    : 'bg-[#A56572] border-[#A56572] text-white'
                                  : 'bg-white border-[#D4C7BB]'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-medium text-[#34312F] truncate">{pl.label}</p>
                                {isGloballyDisabled && (
                                  <span className="text-[10px] font-medium text-[#8C6115] shrink-0">
                                    Disabled
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-[#7B736C]">
                                {pl.recommendedSize}
                                {ignoresSubcategories
                                  ? ' · Ignores subcategories'
                                  : isHubPlacement
                                  ? ' · Shows on unfiltered hub'
                                  : ''}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {subcategoryGroups.length > 0 && (
              <div className="pt-5 mt-2 border-t border-[#EFE8E1] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#34312F]">
                      Subcategory Targeting <span className="font-normal text-[#8A8078]">(Optional)</span>
                    </h3>
                    <p className="text-[11px] text-[#7B736C] mt-0.5">
                      Applies to category, review, and blog pages. Leave empty to show everywhere, or pick specific subcategories to narrow delivery.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {(form.targetSubcategories?.length || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, targetSubcategories: [] }))}
                        className="text-[11px] text-[#7B736C] hover:text-[#34312F] hover:underline cursor-pointer"
                      >
                        Clear all
                      </button>
                    )}
                    <span className="text-xs font-medium text-[#A56572] tabular-nums">
                      {(form.targetSubcategories?.length || 0) === 0
                        ? 'All subcategories'
                        : `${form.targetSubcategories?.length} selected`}
                    </span>
                  </div>
                </div>

                {(form.targetSubcategories?.length || 0) > 0 && selectedGlobalPlacements.length > 0 && (
                  <p className="text-[11px] text-[#735116] bg-[#FDF8EE] border border-[#E5C996] rounded-xl px-3.5 py-2.5">
                    Note: Selected global placements (
                    <span className="font-medium">
                      {selectedGlobalPlacements
                        .map((id) => AD_PLACEMENTS.find((p) => p.id === id)?.label || id)
                        .join(', ')}
                    </span>
                    ) always ignore subcategory targeting and display sitewide.
                  </p>
                )}

                {staleSubcategoryKeys.length > 0 && (
                  <div className="rounded-xl border border-[#E7C6C6] bg-[#FCF4F4] px-3.5 py-2.5 space-y-2">
                    <p className="text-[11px] text-[#7C3434]">
                      Saved subcategories no longer found in your catalog (click to remove):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {staleSubcategoryKeys.map((key) => (
                        <button
                          key={`stale-${key}`}
                          type="button"
                          onClick={() => toggleSubcategory(key)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#DFB9B9] text-[11px] font-medium text-[#7C3434] hover:bg-[#F9EAEA] cursor-pointer"
                        >
                          <span>{key}</span>
                          <X className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Scope filter tabs for Review Posts vs Blog Posts */}
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#FAF7F4] border border-[#E5DBD1]">
                    {([
                      { id: 'all' as const, label: 'All Subcategories', count: selectedScopeCounts.all },
                      { id: 'reviews' as const, label: 'Review Posts', count: selectedScopeCounts.reviews },
                      { id: 'blog' as const, label: 'Blog Posts', count: selectedScopeCounts.blog },
                    ]).map((t) => {
                      const active = subcategoryScopeTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSubcategoryScopeTab(t.id)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-[#34312F] shadow-xs'
                              : 'text-[#6B645E] hover:text-[#34312F]'
                          }`}
                        >
                          <span>{t.label}</span>
                          {t.count > 0 && (
                            <span className="text-[10px] font-semibold text-[#A56572] tabular-nums">
                              ({t.count})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {subcategoryScopeTab !== 'all' && (
                    <p className="text-[10px] text-[#7B736C] px-1">
                      This tab filters the checklist only. Subcategories marked <strong>Both</strong> apply to whichever Review or Blog placements you selected above.
                    </p>
                  )}
                </div>

                <div className="space-y-3.5">
                  {filteredSubcategoryGroups.map((group) => {
                    const selectedList = form.targetSubcategories || [];
                    const keys = group.items.map((item) => item.key);
                    const allSelected = keys.length > 0 && keys.every((k) => selectedList.includes(k));
                    return (
                      <div key={group.parentSlug} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <p className="text-[11px] uppercase tracking-[0.16em] font-semibold text-[#7B736C]">
                              {group.parentName} Subcategories
                            </p>
                            <span className="text-[10px] text-[#9A9088]">
                              {group.parentScope === 'blog'
                                ? 'Blog'
                                : group.parentScope === 'reviews'
                                ? 'Reviews'
                                : 'Reviews & Blog'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleSubcategoryGroup(keys)}
                            className="text-[11px] text-[#A56572] hover:underline cursor-pointer"
                          >
                            {allSelected ? 'Clear group' : 'Select all'}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {group.items.map((sub) => {
                            const checked = selectedList.includes(sub.key);
                            return (
                              <button
                                key={sub.key}
                                type="button"
                                onClick={() => toggleSubcategory(sub.key)}
                                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                                  checked
                                    ? 'bg-[#F4E8E5] border-[#A56572]'
                                    : 'bg-[#FAF7F4] border-[#EAE1D8] hover:border-[#C9A98F]'
                                }`}
                              >
                                <span className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                                      checked
                                        ? 'bg-[#A56572] border-[#A56572] text-white'
                                        : 'bg-white border-[#D4C7BB]'
                                    }`}
                                  >
                                    {checked && <Check className="w-3 h-3" />}
                                  </span>
                                  <span className="text-xs font-medium text-[#34312F] truncate">
                                    {sub.name}
                                  </span>
                                </span>
                                <span className="text-[10px] text-[#8A8078] shrink-0">
                                  {sub.scope === 'blog'
                                    ? 'Blog'
                                    : sub.scope === 'reviews'
                                    ? 'Reviews'
                                    : 'Both'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                  {parentsMissingSubcategories.length > 0 && (
                    <p className="text-[11px] text-[#7B736C] bg-[#FAF7F4] border border-dashed border-[#DFD5CA] rounded-xl px-3.5 py-2.5">
                      {subcategoryScopeTab === 'blog' ? 'Blog' : 'Review'} categories without subcategories yet:{' '}
                      <span className="font-medium text-[#4A4643]">
                        {parentsMissingSubcategories.map((c) => c.name).join(', ')}
                      </span>
                      . Add subcategories under{' '}
                      <span className="font-medium text-[#34312F]">
                        {subcategoryScopeTab === 'blog' ? 'Blog Categories' : 'Categories'}
                      </span>{' '}
                      to target them here.
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Scheduling, Targeting & Priority */}
          <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Scheduling, Targeting &amp; Priority
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Start Date (Optional)
                </label>
                <input
                  type="date"
                  value={form.startDate || ''}
                  onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))}
                  className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  End Date (Optional)
                </label>
                <input
                  type="date"
                  value={form.endDate || ''}
                  onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))}
                  className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Device Targeting
                </label>
                <select
                  value={form.deviceTargeting}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      deviceTargeting: e.target.value as AdDeviceTargeting,
                    }))
                  }
                  className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] bg-white focus:outline-none focus:border-[#A56572]"
                >
                  <option value="all">All Devices</option>
                  <option value="desktop">Desktop Only</option>
                  <option value="mobile">Mobile Only</option>
                  <option value="tablet">Tablet Only</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Priority (1–100)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.priority}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      priority: Math.max(1, Math.min(100, Number(e.target.value) || 50)),
                    }))
                  }
                  className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Rotation Weight (1–10)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={form.rotationWeight}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      rotationWeight: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                    }))
                  }
                  className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                Internal Owner Notes (Private)
              </label>
              <textarea
                rows={2}
                value={form.notes || ''}
                onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Deal terms, billing cycle, or advertiser contact reference..."
                className="w-full px-3.5 py-2 border border-[#E5DBD1] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>
          </section>
        </div>

        {/* Right: Live Sticky Preview */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 space-y-4">
          <div className="bg-white border border-[#E5DBD1] rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">Live Preview</h2>
              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#FAF7F4] border border-[#E5DBD1]">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                    previewDevice === 'desktop'
                      ? 'bg-white text-[#34312F] shadow-xs'
                      : 'text-[#7B736C]'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                    previewDevice === 'mobile'
                      ? 'bg-white text-[#34312F] shadow-xs'
                      : 'text-[#7B736C]'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  <span>Mobile</span>
                </button>
              </div>
            </div>

            <div
              className={`bg-[#FCF9F4] border border-[#EAE1D6] rounded-2xl p-4 mx-auto transition-all ${
                previewDevice === 'mobile' ? 'max-w-[340px]' : 'w-full'
              }`}
            >
              <AdCreativeRenderer
                campaign={{
                  ...form,
                  advertiserName: form.advertiserName || 'Advertiser Name',
                  headline: form.headline || (form.desktopImageUrl ? '' : 'Your Campaign Headline'),
                  description:
                    form.description ||
                    (form.desktopImageUrl ? '' : 'Upload an image or add copy to preview how this ad looks on your site.'),
                }}
                device={previewDevice}
                defaultBadgeLabel={defaultBadgeLabel}
                interactive={false}
              />
            </div>

            <p className="text-[11px] text-[#7B736C] leading-relaxed">
              This preview uses the exact live rendering engine shown to readers across SoftLifePicks.
            </p>
          </div>
        </aside>
      </div>

      {/* Creative Library Picker Modal */}
      {libraryPickerSlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1A17]/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Choose creative from library"
        >
          <div className="bg-white border border-[#E5DBD1] rounded-3xl max-w-3xl w-full max-h-[82vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-[#EFE8E1] flex items-center justify-between">
              <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                Select {libraryPickerSlot === 'desktop' ? 'Desktop' : 'Mobile'} Creative
              </h3>
              <button
                type="button"
                onClick={() => setLibraryPickerSlot(null)}
                className="p-2 rounded-full hover:bg-[#F8F4F0] text-[#5E5751] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-4">
              {creatives.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setForm((p) =>
                      libraryPickerSlot === 'desktop'
                        ? {
                            ...p,
                            desktopImageUrl: c.imageUrl,
                            desktopCreativeId: c.id,
                            imageAlt: p.imageAlt || c.altText || c.title,
                          }
                        : {
                            ...p,
                            mobileImageUrl: c.imageUrl,
                            mobileCreativeId: c.id,
                          }
                    );
                    setLibraryPickerSlot(null);
                  }}
                  className="group text-left bg-[#FAF7F4] border border-[#EAE1D8] hover:border-[#A56572] rounded-2xl overflow-hidden cursor-pointer"
                >
                  <div className="aspect-[16/10] bg-[#F2EAE2] overflow-hidden">
                    {(() => {
                      const imgAttrs = buildResponsiveImageAttrs(c.imageUrl, '(max-width: 640px) 50vw, 240px');
                      return (
                        <img
                          src={imgAttrs.src}
                          srcSet={imgAttrs.srcSet}
                          sizes={imgAttrs.sizes}
                          alt={c.altText || c.title}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      );
                    })()}
                  </div>
                  <div className="p-3">
                    <p className="text-xs font-medium text-[#34312F] truncate">{c.title}</p>
                    <p className="text-[10px] text-[#7B736C] capitalize mt-0.5">
                      {c.format} · {c.deviceType}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
