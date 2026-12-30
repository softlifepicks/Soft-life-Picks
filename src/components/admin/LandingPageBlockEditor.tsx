import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  GripVertical,
  HelpCircle,
  Image as ImageIcon,
  LayoutTemplate,
  Link2,
  Minus,
  MousePointerClick,
  Package,
  Plus,
  Quote,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react';
import { makeBlockId } from '../../lib/landingPageService';
import type { AffiliateLink, MediaItem, Product } from '../../types/cms';
import type {
  LandingBlockType,
  LandingCtaButton,
  LandingPageBlock,
  LandingProductCardItem,
} from '../../types/landingPage';
import { LandingPageImageInput } from './LandingPageImageInput';
import { RichTextEditor } from './RichTextEditor';

export const BLOCK_META: Record<
  LandingBlockType,
  { label: string; description: string; icon: React.ComponentType<{ className?: string }> }
> = {
  hero: {
    label: 'Hero Banner',
    description: 'Headline, subcopy, visual, and primary CTA',
    icon: LayoutTemplate,
  },
  text: {
    label: 'Text Section',
    description: 'Editorial copy, story, or campaign overview',
    icon: Type,
  },
  'article-body': {
    label: 'Article Body',
    description: 'Rich editor with headings, images, tables & links',
    icon: FileText,
  },
  image: {
    label: 'Feature Image',
    description: 'Full-width or framed photo with caption',
    icon: ImageIcon,
  },
  'product-grid': {
    label: 'Product & Affiliate Grid',
    description: 'Curated cards imported from your catalog',
    icon: Package,
  },
  features: {
    label: 'Benefits / Highlights',
    description: 'Scannable checklist or icon highlights',
    icon: Sparkles,
  },
  testimonial: {
    label: 'Testimonial Quote',
    description: 'Featured reader review or social proof',
    icon: Quote,
  },
  faq: {
    label: 'FAQ Accordion',
    description: 'Expandable answers to buyer questions',
    icon: HelpCircle,
  },
  cta: {
    label: 'CTA Callout Box',
    description: 'High-contrast conversion banner & button',
    icon: MousePointerClick,
  },
  divider: {
    label: 'Divider / Spacer',
    description: 'Subtle line or vertical breathing room',
    icon: Minus,
  },
};

function CtaFields({
  title,
  value,
  affiliateLinks,
  onChange,
}: {
  title: string;
  value: LandingCtaButton;
  affiliateLinks: AffiliateLink[];
  onChange: (next: LandingCtaButton) => void;
}) {
  return (
    <div className="p-3 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] space-y-2.5">
      <div className="text-[11px] font-semibold text-[#34312F]">{title}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] text-[#7B736C] mb-1">Button Text</label>
          <input
            type="text"
            value={value.text}
            onChange={(e) => onChange({ ...value, text: e.target.value })}
            placeholder="Shop Now"
            maxLength={80}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
          />
        </div>
        <div>
          <label className="block text-[10px] text-[#7B736C] mb-1">
            Quick-Fill Affiliate Link
          </label>
          <select
            value={value.affiliateLinkId || ''}
            onChange={(e) => {
              const id = e.target.value;
              const match = affiliateLinks.find((l) => l.id === id);
              if (match) {
                onChange({
                  ...value,
                  affiliateLinkId: match.id,
                  url: match.destinationUrl,
                  isAffiliate: true,
                  openInNewTab: true,
                });
              } else {
                onChange({ ...value, affiliateLinkId: '' });
              }
            }}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
          >
            <option value="">Custom URL</option>
            {affiliateLinks.map((link) => (
              <option key={link.id} value={link.id}>
                {link.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="block text-[10px] text-[#7B736C] mb-1">Destination URL</label>
        <input
          type="text"
          value={value.url}
          onChange={(e) => onChange({ ...value, url: e.target.value })}
          placeholder="https://... or #featured-picks"
          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
        />
      </div>
      <div className="flex flex-wrap items-center gap-4 pt-0.5">
        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5E5751] cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(value.isAffiliate)}
            onChange={(e) => onChange({ ...value, isAffiliate: e.target.checked })}
            className="accent-[#A56572]"
          />
          Track as affiliate link
        </label>
        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5E5751] cursor-pointer">
          <input
            type="checkbox"
            checked={value.openInNewTab !== false}
            onChange={(e) => onChange({ ...value, openInNewTab: e.target.checked })}
            className="accent-[#A56572]"
          />
          Open in new tab
        </label>
      </div>
    </div>
  );
}

interface LandingPageBlockEditorProps {
  block: LandingPageBlock;
  index: number;
  total: number;
  mediaItems: MediaItem[];
  products: Product[];
  affiliateLinks: AffiliateLink[];
  expanded?: boolean;
  onToggleExpand?: () => void;
  isSelected?: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onSelect?: () => void;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragOver?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  onChange: (next: LandingPageBlock) => void;
  onMove: (direction: 'up' | 'down') => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMediaUploaded?: () => void;
}

export function LandingPageBlockEditor({
  block,
  index,
  total,
  mediaItems,
  products,
  affiliateLinks,
  expanded: controlledExpanded,
  onToggleExpand,
  isSelected = false,
  isDragging = false,
  isDragOver = false,
  onSelect,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onChange,
  onMove,
  onDuplicate,
  onDelete,
  onMediaUploaded,
}: LandingPageBlockEditorProps) {
  const [internalExpanded, setInternalExpanded] = useState(index === 0);
  const expanded = controlledExpanded ?? internalExpanded;
  const toggleExpand = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setInternalExpanded((v) => !v);
    }
    onSelect?.();
  };
  const [importProdId, setImportProdId] = useState('');
  const meta = BLOCK_META[block.type];
  const Icon = meta.icon;
  const sectionNumber = String(index + 1).padStart(2, '0');
  const canDrag = Boolean(onDragStart && onDrop);

  const summary = (() => {
    switch (block.type) {
      case 'hero':
        return block.headline || 'Untitled hero';
      case 'text':
        return block.heading || block.body.slice(0, 48) || 'Text section';
      case 'article-body': {
        const plain = (block.content || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const words = plain ? plain.split(' ').length : 0;
        return block.heading
          ? `${block.heading} · ${words} word${words === 1 ? '' : 's'}`
          : words > 0
            ? `${words} word${words === 1 ? '' : 's'} of rich content`
            : 'Rich article body';
      }
      case 'image':
        return block.caption || (block.imageUrl ? 'Image added' : 'No image yet');
      case 'product-grid':
        return `${block.heading || 'Product grid'} · ${block.items.length} item${
          block.items.length === 1 ? '' : 's'
        }`;
      case 'features':
        return `${block.heading || 'Highlights'} · ${block.items.length} items`;
      case 'testimonial':
        return block.author || 'Quote';
      case 'faq':
        return `${block.heading || 'FAQ'} · ${block.items.length} questions`;
      case 'cta':
        return block.heading || 'Call to action';
      case 'divider':
        return block.variant === 'space' ? 'Extra spacing' : 'Hairline divider';
    }
  })();

  const handleImportProduct = (productId: string) => {
    if (block.type !== 'product-grid') return;
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    const linked = prod.affiliateLinkId
      ? affiliateLinks.find((l) => l.id === prod.affiliateLinkId)
      : undefined;
    const newCard: LandingProductCardItem = {
      id: makeBlockId('card'),
      productId: prod.id,
      title: prod.name,
      description: (prod.description || '').slice(0, 220),
      imageUrl: prod.image || '',
      imageAlt: prod.imageAlt || prod.name,
      price: prod.price || '',
      badge: prod.editorsFavorite ? "Editor's Pick" : prod.featured ? 'Featured' : '',
      buttonText: 'Check Price',
      url: linked?.destinationUrl || prod.amazonUrl || '',
      affiliateLinkId: linked?.id || prod.affiliateLinkId || '',
      isAffiliate: true,
    };
    onChange({
      ...block,
      items: [...block.items, newCard].slice(0, 12),
    });
    setImportProdId('');
  };

  return (
    <div
      onMouseDown={() => onSelect?.()}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`bg-white border rounded-2xl overflow-hidden transition-all ${
        isDragOver
          ? 'border-[#A56572] border-dashed ring-2 ring-[#A56572]/25 bg-[#FAF0F2]/30'
          : isSelected
            ? 'border-[#A56572] ring-1 ring-[#A56572]/20 shadow-sm'
            : 'border-[#EAE1D8] hover:border-[#D7CBC0]'
      } ${isDragging ? 'opacity-50 scale-[0.99]' : ''}`}
    >
      <div className="px-3 py-2.5 flex items-center justify-between gap-2 bg-[#FCF9F6]">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {canDrag && (
            <div
              draggable
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              title="Drag to reorder section"
              aria-label="Drag to reorder section"
              className="p-1 -ml-1 rounded-md text-[#B3A89E] hover:text-[#5E5751] hover:bg-[#EAE1D8]/50 cursor-grab active:cursor-grabbing shrink-0"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </div>
          )}
          <span className="text-[10px] font-mono font-semibold text-[#9A8F85] tabular-nums w-4 shrink-0">
            {sectionNumber}
          </span>
          <button
            type="button"
            onClick={toggleExpand}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
          >
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                isSelected ? 'bg-[#A56572] text-white' : 'bg-[#F4E8E5] text-[#A56572]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#34312F]">{meta.label}</div>
              <div className="text-[11px] text-[#7B736C] truncate">{summary}</div>
            </div>
            {expanded ? (
              <ChevronUp className="w-4 h-4 text-[#7B736C] ml-auto shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#7B736C] ml-auto shrink-0" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove('up')}
            title="Move up"
            aria-label="Move section up"
            className="p-1.5 rounded-lg text-[#7B736C] hover:bg-[#EAE1D8]/60 hover:text-[#34312F] disabled:opacity-30 cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove('down')}
            title="Move down"
            aria-label="Move section down"
            className="p-1.5 rounded-lg text-[#7B736C] hover:bg-[#EAE1D8]/60 hover:text-[#34312F] disabled:opacity-30 cursor-pointer"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDuplicate}
            title="Duplicate section"
            aria-label="Duplicate section"
            className="p-1.5 rounded-lg text-[#7B736C] hover:bg-[#EAE1D8]/60 hover:text-[#34312F] cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Delete section"
            aria-label="Delete section"
            className="p-1.5 rounded-lg text-[#9E3535] hover:bg-[#FDF2F2] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-4 border-t border-[#EAE1D8] space-y-3.5">
          {block.type === 'hero' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Layout Style
                  </label>
                  <select
                    value={block.layout}
                    onChange={(e) =>
                      onChange({
                        ...block,
                        layout: e.target.value as typeof block.layout,
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  >
                    <option value="split-right">Split (Image Right)</option>
                    <option value="split-left">Split (Image Left)</option>
                    <option value="centered">Centered Stack</option>
                    <option value="cover">Full-Bleed Cover Banner</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Eyebrow Label
                  </label>
                  <input
                    type="text"
                    value={block.eyebrow}
                    onChange={(e) => onChange({ ...block, eyebrow: e.target.value })}
                    placeholder="Limited Edition Edit"
                    maxLength={120}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Headline
                </label>
                <input
                  type="text"
                  value={block.headline}
                  onChange={(e) => onChange({ ...block, headline: e.target.value })}
                  maxLength={220}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Subheadline
                </label>
                <textarea
                  rows={2}
                  value={block.subheadline}
                  onChange={(e) => onChange({ ...block, subheadline: e.target.value })}
                  maxLength={600}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <LandingPageImageInput
                label="Hero Image"
                imageUrl={block.imageUrl}
                imageAlt={block.imageAlt}
                mediaItems={mediaItems}
                onChangeUrl={(url) => onChange({ ...block, imageUrl: url })}
                onChangeAlt={(alt) => onChange({ ...block, imageAlt: alt })}
                onMediaUploaded={onMediaUploaded}
              />
              <CtaFields
                title="Primary Button"
                value={block.primaryCta}
                affiliateLinks={affiliateLinks}
                onChange={(primaryCta) => onChange({ ...block, primaryCta })}
              />
              <CtaFields
                title="Secondary Button (optional)"
                value={block.secondaryCta || { text: '', url: '', openInNewTab: false }}
                affiliateLinks={affiliateLinks}
                onChange={(secondaryCta) => onChange({ ...block, secondaryCta })}
              />
            </>
          )}

          {block.type === 'text' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Section Heading
                  </label>
                  <input
                    type="text"
                    value={block.heading}
                    onChange={(e) => onChange({ ...block, heading: e.target.value })}
                    maxLength={200}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Alignment
                  </label>
                  <select
                    value={block.align}
                    onChange={(e) =>
                      onChange({
                        ...block,
                        align: e.target.value === 'left' ? 'left' : 'center',
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  >
                    <option value="center">Centered</option>
                    <option value="left">Left aligned</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Body Copy
                </label>
                <textarea
                  rows={4}
                  value={block.body}
                  onChange={(e) => onChange({ ...block, body: e.target.value })}
                  maxLength={4000}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                />
              </div>
              <LandingPageImageInput
                label="Section Image (optional)"
                imageUrl={block.imageUrl || ''}
                imageAlt={block.imageAlt || ''}
                mediaItems={mediaItems}
                onChangeUrl={(url) => onChange({ ...block, imageUrl: url })}
                onChangeAlt={(alt) => onChange({ ...block, imageAlt: alt })}
                onMediaUploaded={onMediaUploaded}
              />
            </>
          )}

          {block.type === 'article-body' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Optional Section Heading
                  </label>
                  <input
                    type="text"
                    value={block.heading}
                    onChange={(e) => onChange({ ...block, heading: e.target.value })}
                    placeholder="Leave blank to start right with article body"
                    maxLength={200}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Content Width
                  </label>
                  <select
                    value={block.width}
                    onChange={(e) =>
                      onChange({
                        ...block,
                        width:
                          e.target.value === 'standard' || e.target.value === 'wide'
                            ? e.target.value
                            : 'narrow',
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  >
                    <option value="narrow">Reading (Narrow)</option>
                    <option value="standard">Standard</option>
                    <option value="wide">Wide</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#7B736C] mb-1.5">
                  Article Body
                </label>
                <RichTextEditor
                  key={block.id}
                  value={block.content}
                  onChange={(content) => onChange({ ...block, content })}
                  mediaItems={mediaItems}
                  onMediaUploaded={
                    onMediaUploaded
                      ? async () => {
                          await onMediaUploaded();
                        }
                      : undefined
                  }
                />
                <p className="mt-2 text-[11px] text-[#7B736C]">
                  Supports headings, bold/italic, lists, quotes, images, comparison tables, affiliate links, and HTML source editing.
                </p>
              </div>
            </>
          )}

          {block.type === 'image' && (
            <>
              <LandingPageImageInput
                label="Image"
                imageUrl={block.imageUrl}
                imageAlt={block.imageAlt}
                mediaItems={mediaItems}
                onChangeUrl={(url) => onChange({ ...block, imageUrl: url })}
                onChangeAlt={(alt) => onChange({ ...block, imageAlt: alt })}
                onMediaUploaded={onMediaUploaded}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Width
                  </label>
                  <select
                    value={block.width}
                    onChange={(e) =>
                      onChange({
                        ...block,
                        width: e.target.value === 'full' ? 'full' : 'contained',
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  >
                    <option value="contained">Contained</option>
                    <option value="full">Full Width</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Caption (optional)
                  </label>
                  <input
                    type="text"
                    value={block.caption}
                    onChange={(e) => onChange({ ...block, caption: e.target.value })}
                    maxLength={300}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Optional Click-Through URL
                  </label>
                  <input
                    type="text"
                    value={block.linkUrl || ''}
                    onChange={(e) => onChange({ ...block, linkUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-[#5E5751] pb-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(block.isAffiliate)}
                    onChange={(e) => onChange({ ...block, isAffiliate: e.target.checked })}
                    className="accent-[#A56572]"
                  />
                  Mark as affiliate link
                </label>
              </div>
            </>
          )}

          {block.type === 'product-grid' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Grid Heading
                  </label>
                  <input
                    type="text"
                    value={block.heading}
                    onChange={(e) => onChange({ ...block, heading: e.target.value })}
                    maxLength={200}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Columns
                  </label>
                  <select
                    value={block.columns}
                    onChange={(e) =>
                      onChange({
                        ...block,
                        columns: Number(e.target.value) === 2 ? 2 : 3,
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  >
                    <option value={3}>3 Columns</option>
                    <option value={2}>2 Columns</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Subheading
                </label>
                <input
                  type="text"
                  value={block.subheading}
                  onChange={(e) => onChange({ ...block, subheading: e.target.value })}
                  maxLength={400}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                />
              </div>

              <div className="p-3 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] flex flex-wrap items-center gap-2">
                <select
                  value={importProdId}
                  onChange={(e) => setImportProdId(e.target.value)}
                  className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                >
                  <option value="">Import from CMS Products...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.price ? `(${p.price})` : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!importProdId || block.items.length >= 12}
                  onClick={() => handleImportProduct(importProdId)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#34312F] text-white text-xs font-medium hover:bg-[#4B4643] disabled:opacity-40 cursor-pointer"
                >
                  <Link2 className="w-3 h-3" />
                  Import
                </button>
                <button
                  type="button"
                  disabled={block.items.length >= 12}
                  onClick={() =>
                    onChange({
                      ...block,
                      items: [
                        ...block.items,
                        {
                          id: makeBlockId('card'),
                          title: 'New Product Pick',
                          description: '',
                          imageUrl: '',
                          imageAlt: '',
                          price: '',
                          badge: '',
                          buttonText: 'Check Price',
                          url: '',
                          isAffiliate: true,
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#DFD5CA] bg-white text-xs font-medium text-[#34312F] hover:bg-[#F5EFE9] disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Blank Card
                </button>
              </div>

              <div className="space-y-3">
                {block.items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl border border-[#EAE1D8] bg-[#FFFDFB] space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#5E5751]">
                        Card #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...block,
                            items: block.items.filter((i) => i.id !== item.id),
                          })
                        }
                        className="text-[11px] text-[#9E3535] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) =>
                          onChange({
                            ...block,
                            items: block.items.map((c) =>
                              c.id === item.id ? { ...c, title: e.target.value } : c
                            ),
                          })
                        }
                        placeholder="Product name"
                        className="sm:col-span-2 px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                      />
                      <input
                        type="text"
                        value={item.price}
                        onChange={(e) =>
                          onChange({
                            ...block,
                            items: block.items.map((c) =>
                              c.id === item.id ? { ...c, price: e.target.value } : c
                            ),
                          })
                        }
                        placeholder="$48"
                        className="px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={item.description}
                      onChange={(e) =>
                        onChange({
                          ...block,
                          items: block.items.map((c) =>
                            c.id === item.id ? { ...c, description: e.target.value } : c
                          ),
                        })
                      }
                      placeholder="Short highlight description"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    />
                    <LandingPageImageInput
                      label="Card Image"
                      imageUrl={item.imageUrl}
                      imageAlt={item.imageAlt}
                      mediaItems={mediaItems}
                      onChangeUrl={(url) =>
                        onChange({
                          ...block,
                          items: block.items.map((c) =>
                            c.id === item.id ? { ...c, imageUrl: url } : c
                          ),
                        })
                      }
                      onChangeAlt={(alt) =>
                        onChange({
                          ...block,
                          items: block.items.map((c) =>
                            c.id === item.id ? { ...c, imageAlt: alt } : c
                          ),
                        })
                      }
                      onMediaUploaded={onMediaUploaded}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={item.badge}
                        onChange={(e) =>
                          onChange({
                            ...block,
                            items: block.items.map((c) =>
                              c.id === item.id ? { ...c, badge: e.target.value } : c
                            ),
                          })
                        }
                        placeholder="Badge (e.g. Best Seller)"
                        className="px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                      />
                      <input
                        type="text"
                        value={item.buttonText}
                        onChange={(e) =>
                          onChange({
                            ...block,
                            items: block.items.map((c) =>
                              c.id === item.id ? { ...c, buttonText: e.target.value } : c
                            ),
                          })
                        }
                        placeholder="Check Price"
                        className="px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                      />
                      <select
                        value={item.affiliateLinkId || ''}
                        onChange={(e) => {
                          const match = affiliateLinks.find((l) => l.id === e.target.value);
                          onChange({
                            ...block,
                            items: block.items.map((c) =>
                              c.id === item.id
                                ? {
                                    ...c,
                                    affiliateLinkId: match?.id || '',
                                    url: match?.destinationUrl || c.url,
                                    isAffiliate: Boolean(match) || c.isAffiliate,
                                  }
                                : c
                            ),
                          });
                        }}
                        className="px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                      >
                        <option value="">Custom affiliate URL</option>
                        {affiliateLinks.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      type="text"
                      value={item.url}
                      onChange={(e) =>
                        onChange({
                          ...block,
                          items: block.items.map((c) =>
                            c.id === item.id ? { ...c, url: e.target.value } : c
                          ),
                        })
                      }
                      placeholder="Affiliate / destination URL (https://...)"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {block.type === 'features' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={block.heading}
                  onChange={(e) => onChange({ ...block, heading: e.target.value })}
                  placeholder="Section heading"
                  className="px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                />
                <input
                  type="text"
                  value={block.subheading}
                  onChange={(e) => onChange({ ...block, subheading: e.target.value })}
                  placeholder="Optional subheading"
                  className="px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                />
              </div>
              <div className="space-y-2.5">
                {block.items.map((item, idx) => (
                  <div key={item.id} className="p-3 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-[#7B736C]">
                        Highlight #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...block,
                            items: block.items.filter((i) => i.id !== item.id),
                          })
                        }
                        className="text-[10px] text-[#9E3535] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) =>
                        onChange({
                          ...block,
                          items: block.items.map((i) =>
                            i.id === item.id ? { ...i, title: e.target.value } : i
                          ),
                        })
                      }
                      placeholder="Title"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    />
                    <input
                      type="text"
                      value={item.description}
                      onChange={(e) =>
                        onChange({
                          ...block,
                          items: block.items.map((i) =>
                            i.id === item.id ? { ...i, description: e.target.value } : i
                          ),
                        })
                      }
                      placeholder="Short description"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    />
                    <LandingPageImageInput
                      label="Highlight Image (optional)"
                      imageUrl={item.imageUrl || ''}
                      imageAlt={item.imageAlt || ''}
                      mediaItems={mediaItems}
                      onChangeUrl={(url) =>
                        onChange({
                          ...block,
                          items: block.items.map((i) =>
                            i.id === item.id ? { ...i, imageUrl: url } : i
                          ),
                        })
                      }
                      onChangeAlt={(alt) =>
                        onChange({
                          ...block,
                          items: block.items.map((i) =>
                            i.id === item.id ? { ...i, imageAlt: alt } : i
                          ),
                        })
                      }
                      onMediaUploaded={onMediaUploaded}
                    />
                  </div>
                ))}
                {block.items.length < 9 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...block,
                        items: [
                          ...block.items,
                          { id: makeBlockId('fi'), title: 'New Benefit', description: '' },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#DFD5CA] text-xs font-medium text-[#5E5751] hover:bg-[#FAF7F4] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add Highlight
                  </button>
                )}
              </div>
            </>
          )}

          {block.type === 'testimonial' && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Quote
                </label>
                <textarea
                  rows={3}
                  value={block.quote}
                  onChange={(e) => onChange({ ...block, quote: e.target.value })}
                  maxLength={1000}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={block.author}
                  onChange={(e) => onChange({ ...block, author: e.target.value })}
                  placeholder="Author name"
                  className="px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                />
                <input
                  type="text"
                  value={block.role}
                  onChange={(e) => onChange({ ...block, role: e.target.value })}
                  placeholder="Role or label"
                  className="px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                />
              </div>
              <LandingPageImageInput
                label="Avatar Image (optional)"
                imageUrl={block.avatarUrl || ''}
                mediaItems={mediaItems}
                showAlt={false}
                onChangeUrl={(url) => onChange({ ...block, avatarUrl: url })}
                onMediaUploaded={onMediaUploaded}
              />
            </>
          )}

          {block.type === 'faq' && (
            <>
              <input
                type="text"
                value={block.heading}
                onChange={(e) => onChange({ ...block, heading: e.target.value })}
                placeholder="FAQ section heading"
                className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
              />
              <div className="space-y-2.5">
                {block.items.map((item, idx) => (
                  <div key={item.id} className="p-3 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold text-[#7B736C]">
                        Question #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...block,
                            items: block.items.filter((i) => i.id !== item.id),
                          })
                        }
                        className="text-[10px] text-[#9E3535] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                    <input
                      type="text"
                      value={item.question}
                      onChange={(e) =>
                        onChange({
                          ...block,
                          items: block.items.map((i) =>
                            i.id === item.id ? { ...i, question: e.target.value } : i
                          ),
                        })
                      }
                      placeholder="Question"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    />
                    <textarea
                      rows={2}
                      value={item.answer}
                      onChange={(e) =>
                        onChange({
                          ...block,
                          items: block.items.map((i) =>
                            i.id === item.id ? { ...i, answer: e.target.value } : i
                          ),
                        })
                      }
                      placeholder="Answer"
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                    />
                  </div>
                ))}
                {block.items.length < 12 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...block,
                        items: [
                          ...block.items,
                          { id: makeBlockId('fq'), question: '', answer: '' },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#DFD5CA] text-xs font-medium text-[#5E5751] hover:bg-[#FAF7F4] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add Question
                  </button>
                )}
              </div>
            </>
          )}

          {block.type === 'cta' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Callout Heading
                  </label>
                  <input
                    type="text"
                    value={block.heading}
                    onChange={(e) => onChange({ ...block, heading: e.target.value })}
                    maxLength={200}
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Box Style
                  </label>
                  <select
                    value={block.style}
                    onChange={(e) =>
                      onChange({
                        ...block,
                        style: e.target.value as typeof block.style,
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                  >
                    <option value="accent">Accent Color</option>
                    <option value="dark">Deep Dark</option>
                    <option value="soft">Soft Surface</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                  Supporting Text
                </label>
                <textarea
                  rows={2}
                  value={block.body}
                  onChange={(e) => onChange({ ...block, body: e.target.value })}
                  maxLength={600}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
                />
              </div>
              <LandingPageImageInput
                label="Section Image (optional)"
                imageUrl={block.imageUrl || ''}
                imageAlt={block.imageAlt || ''}
                mediaItems={mediaItems}
                onChangeUrl={(url) => onChange({ ...block, imageUrl: url })}
                onChangeAlt={(alt) => onChange({ ...block, imageAlt: alt })}
                onMediaUploaded={onMediaUploaded}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                    Image Display Style
                  </label>
                  <select
                    value={block.imageLayout === 'background' ? 'background' : 'top'}
                    onChange={(e) =>
                      onChange({
                        ...block,
                        imageLayout: e.target.value === 'background' ? 'background' : 'top',
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
                  >
                    <option value="top">Card Top (above heading)</option>
                    <option value="background">Full Background (behind text)</option>
                  </select>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-[#5E5751] pb-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      block.fullWidthButton ??
                      (Boolean(block.imageUrl) && block.imageLayout !== 'background')
                    }
                    onChange={(e) =>
                      onChange({ ...block, fullWidthButton: e.target.checked })
                    }
                    className="accent-[#A56572]"
                  />
                  Full-width CTA button
                </label>
              </div>
              <CtaFields
                title="CTA Button"
                value={block.button}
                affiliateLinks={affiliateLinks}
                onChange={(button) => onChange({ ...block, button })}
              />
            </>
          )}

          {block.type === 'divider' && (
            <div className="flex items-center gap-3">
              <label className="text-[11px] font-medium text-[#5E5751]">Style:</label>
              <select
                value={block.variant}
                onChange={(e) =>
                  onChange({
                    ...block,
                    variant: e.target.value === 'space' ? 'space' : 'line',
                  })
                }
                className="px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg"
              >
                <option value="line">Hairline Divider</option>
                <option value="space">Vertical Spacer</option>
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
