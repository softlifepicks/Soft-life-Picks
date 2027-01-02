import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { makeId, saveMediaItem } from '../../lib/cmsService';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';

export interface UnsplashPhotoResult {
  id: string;
  width: number;
  height: number;
  alt: string;
  thumbUrl: string;
  previewUrl: string;
  rawBaseUrl: string;
  insertUrl: string;
  authorName: string;
  authorUrl: string;
  unsplashUrl: string;
  downloadLocation: string;
}

interface UnsplashImagePickerModalProps {
  open: boolean;
  onClose: () => void;
  onInsert: (payload: { url: string; alt: string; caption?: string }) => void;
  onSavedToLibrary?: () => Promise<void>;
}

const QUICK_TOPICS = [
  'Skincare aesthetic',
  'Minimalist home',
  'Silk bedding',
  'Cozy bedroom',
  'Neutral fashion',
  'Morning coffee',
  'Ceramic decor',
];

type OrientationFilter = 'all' | 'landscape' | 'portrait' | 'squarish';
type SizePreset = 960 | 1200 | 1600;

function buildUnsplashWidthUrl(rawBase: string, fallbackUrl: string, width: SizePreset): string {
  const source = rawBase || fallbackUrl;
  try {
    const parsed = new URL(source);
    if (!parsed.hostname.includes('unsplash.com')) return source;
    parsed.searchParams.set('auto', 'format');
    parsed.searchParams.set('fm', 'webp');
    parsed.searchParams.set('q', '82');
    parsed.searchParams.set('w', String(width));
    return parsed.toString();
  } catch {
    return fallbackUrl;
  }
}

export function UnsplashImagePickerModal({
  open,
  onClose,
  onInsert,
  onSavedToLibrary,
}: UnsplashImagePickerModalProps) {
  const [query, setQuery] = useState('Minimalist home');
  const [submittedQuery, setSubmittedQuery] = useState('Minimalist home');
  const [orientation, setOrientation] = useState<OrientationFilter>('landscape');
  const [results, setResults] = useState<UnsplashPhotoResult[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [setupMessage, setSetupMessage] = useState<string | null>(null);

  // Selected preview state
  const [selected, setSelected] = useState<UnsplashPhotoResult | null>(null);
  const [editAlt, setEditAlt] = useState('');
  const [editCaption, setEditCaption] = useState('');
  const [sizePreset, setSizePreset] = useState<SizePreset>(1200);
  const [saveToLibrary, setSaveToLibrary] = useState(true);
  const [inserting, setInserting] = useState(false);

  const runSearch = useCallback(
    async (searchTerm: string, nextPage: number, nextOrientation: OrientationFilter, append: boolean) => {
      const clean = searchTerm.trim();
      if (!clean) return;
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      if (!token) {
        setError('Sign in as an editor or admin to search Unsplash photos.');
        return;
      }

      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      setSetupMessage(null);

      try {
        const params = new URLSearchParams({
          q: clean,
          page: String(nextPage),
          orientation: nextOrientation,
        });
        const resp = await fetch(`/api/media/unsplash/search?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const contentType = (resp.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('application/json')) {
          setConfigured(false);
          setResults([]);
          setError(
            'Live Unsplash search needs the app backend server, which is not active on this static hosting URL (.web.app). Open the admin panel from your AI Studio / full-stack server URL to search Unsplash.'
          );
          return;
        }
        const data = (await resp.json().catch(() => null)) as {
          configured?: boolean;
          message?: string;
          error?: string;
          page?: number;
          totalPages?: number;
          results?: UnsplashPhotoResult[];
        } | null;

        if (!data) {
          throw new Error(`Unsplash search returned an invalid response (HTTP ${resp.status}).`);
        }

        if (data.configured === false) {
          setConfigured(false);
          setSetupMessage(
            data.message ||
              'Add UNSPLASH_ACCESS_KEY in Settings > Secrets to enable live Unsplash search.'
          );
          setResults([]);
          return;
        }

        setConfigured(true);
        if (!resp.ok) {
          throw new Error(data.error || `Unsplash search failed (HTTP ${resp.status}).`);
        }

        const list = Array.isArray(data.results) ? data.results : [];
        setResults((prev) => (append ? [...prev, ...list] : list));
        setPage(data.page || nextPage);
        setTotalPages(data.totalPages || 1);
        setSubmittedQuery(clean);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to search Unsplash.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    void runSearch(submittedQuery, 1, orientation, false);
    // Run initial fetch when modal opens or orientation changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orientation]);

  const handleSelectPhoto = (photo: UnsplashPhotoResult) => {
    setSelected(photo);
    setEditAlt(photo.alt || submittedQuery);
    setEditCaption(`Photo by ${photo.authorName} on Unsplash`);
  };

  const handleInsertSelected = async (photo: UnsplashPhotoResult, altText: string, captionText: string) => {
    setInserting(true);
    const finalUrl = buildUnsplashWidthUrl(photo.rawBaseUrl, photo.insertUrl, sizePreset);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => null);
      if (token && photo.downloadLocation) {
        // Fire-and-forget attribution ping required by Unsplash API guidelines
        void fetch('/api/media/unsplash/track-download', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ downloadLocation: photo.downloadLocation }),
        }).catch(() => {});
      }

      if (saveToLibrary && auth.currentUser) {
        const slug = (photo.alt || photo.id)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40);
        await saveMediaItem(
          {
            id: makeId('media'),
            filename: `unsplash-${slug || photo.id}.webp`,
            url: finalUrl,
            altText: altText.trim() || photo.alt,
            mimeType: 'image/webp',
            sizeBytes: 0,
            uploadedBy: auth.currentUser.uid,
          },
          true
        ).catch(() => {});
        if (onSavedToLibrary) {
          void onSavedToLibrary();
        }
      }

      onInsert({
        url: finalUrl,
        alt: altText.trim() || photo.alt || 'Editorial photograph',
        caption: captionText.trim() || undefined,
      });
      onClose();
    } finally {
      setInserting(false);
    }
  };

  if (!open) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Search Unsplash images"
    >
      <div className="bg-white border border-[#EAE1D8] rounded-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#EFE8E1] flex items-center justify-between gap-4 bg-[#FAF7F4]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F4E8E5] text-[#A56572] flex items-center justify-center">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#34312F]">
                Insert from Unsplash
              </h2>
              <p className="text-xs text-[#6B645E]">
                Search, preview, and insert high-resolution WebP-optimized photography without leaving your post.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Unsplash image search"
            className="p-2 rounded-lg text-[#7B736C] hover:bg-white hover:text-[#34312F] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Filters */}
        <div className="px-6 py-3.5 border-b border-[#EFE8E1] space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelected(null);
                    void runSearch(query, 1, orientation, false);
                  }
                }}
                placeholder="Search Unsplash (e.g., linen bedding, warm kitchen, skincare serum)..."
                className="w-full pl-10 pr-4 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value as OrientationFilter)}
              aria-label="Photo orientation"
              className="px-3 py-2 bg-[#FAF7F4] border border-[#DFD5CA] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            >
              <option value="landscape">Landscape</option>
              <option value="portrait">Portrait</option>
              <option value="squarish">Square</option>
              <option value="all">Any orientation</option>
            </select>

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setSelected(null);
                void runSearch(query, 1, orientation, false);
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#34312F] text-white text-xs font-medium rounded-xl hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>Search</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_TOPICS.map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() => {
                  setQuery(topic);
                  setSelected(null);
                  void runSearch(topic, 1, orientation, false);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                  submittedQuery.toLowerCase() === topic.toLowerCase()
                    ? 'bg-[#F4E8E5] border-[#D9A7B2] text-[#34312F]'
                    : 'bg-white border-[#EAE1D8] text-[#6B645E] hover:border-[#C9A98F]'
                }`}
              >
                {topic}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {configured === false && setupMessage && (
            <div className="max-w-lg mx-auto my-8 bg-[#FAF7F4] border border-[#EAE1D8] rounded-2xl p-6 text-center space-y-2.5">
              <Sparkles className="w-6 h-6 text-[#A56572] mx-auto" />
              <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                Connect Live Unsplash Search
              </h3>
              <p className="text-xs text-[#6B645E] leading-relaxed">
                {setupMessage}
              </p>
              <p className="text-[11px] text-[#8C715B]">
                Until connected, you can still upload images or paste URLs right in the editor toolbar.
              </p>
            </div>
          )}

          {error && (
            <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl text-xs text-[#9E3535] mb-4">
              {error}
            </div>
          )}

          {/* Selected Large Preview View */}
          {selected ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-2">
                <div className="rounded-xl overflow-hidden bg-[#FAF7F4] border border-[#EAE1D8] aspect-[4/3]">
                  {(() => {
                    const imgAttrs = buildResponsiveImageAttrs(selected.previewUrl, '(max-width: 1024px) 100vw, 540px', [480, 760, 1080]);
                    return (
                      <img
                        src={imgAttrs.src}
                        srcSet={imgAttrs.srcSet}
                        sizes={imgAttrs.sizes}
                        alt={editAlt || selected.alt}
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    );
                  })()}
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#7B736C]">
                  <span>
                    Photo by{' '}
                    <a
                      href={selected.authorUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#A56572] hover:underline inline-flex items-center gap-0.5"
                    >
                      {selected.authorName}
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>{' '}
                    on Unsplash
                  </span>
                  <span className="tabular-nums">
                    {selected.width} &times; {selected.height}
                  </span>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-4">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="text-xs font-medium text-[#8C715B] hover:text-[#34312F] cursor-pointer"
                >
                  &larr; Back to search results
                </button>

                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1">
                    Alt Text (for SEO &amp; accessibility)
                  </label>
                  <input
                    type="text"
                    value={editAlt}
                    onChange={(e) => setEditAlt(e.target.value)}
                    className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-xl text-xs focus:outline-none focus:border-[#A56572]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1">
                    Caption (optional)
                  </label>
                  <input
                    type="text"
                    value={editCaption}
                    onChange={(e) => setEditCaption(e.target.value)}
                    className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-xl text-xs focus:outline-none focus:border-[#A56572]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1">
                    Delivered Image Width (auto WebP)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {([960, 1200, 1600] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setSizePreset(w)}
                        className={`py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                          sizePreset === w
                            ? 'bg-[#34312F] text-white border-[#34312F]'
                            : 'bg-[#FAF7F4] text-[#5E5751] border-[#DFD5CA]'
                        }`}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#5E5751] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveToLibrary}
                    onChange={(e) => setSaveToLibrary(e.target.checked)}
                    className="accent-[#A56572]"
                  />
                  <span>Also save reference to Media Library</span>
                </label>

                <button
                  type="button"
                  disabled={inserting}
                  onClick={() => void handleInsertSelected(selected, editAlt, editCaption)}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-xl disabled:opacity-60 cursor-pointer"
                >
                  {inserting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  <span>{inserting ? 'Inserting...' : 'Insert into Article'}</span>
                </button>
              </div>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 animate-pulse">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="aspect-[4/3] rounded-xl bg-[#EFE8E1]" />
              ))}
            </div>
          ) : configured === true && results.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <ImageIcon className="w-6 h-6 text-[#8C715B] mx-auto" />
              <p className="text-sm font-medium text-[#34312F]">
                No photos found for &ldquo;{submittedQuery}&rdquo;
              </p>
              <p className="text-xs text-[#7B736C]">
                Try a broader keyword or switch the orientation filter.
              </p>
            </div>
          ) : results.length > 0 ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {results.map((photo) => (
                  <div
                    key={photo.id}
                    className="group relative rounded-xl overflow-hidden border border-[#EAE1D8] bg-[#FAF7F4] aspect-[4/3] cursor-pointer"
                    onClick={() => handleSelectPhoto(photo)}
                  >
                    {(() => {
                      const imgAttrs = buildResponsiveImageAttrs(photo.thumbUrl, '(max-width: 640px) 50vw, 280px', [280, 480, 640]);
                      return (
                        <img
                          src={imgAttrs.src}
                          srcSet={imgAttrs.srcSet}
                          sizes={imgAttrs.sizes}
                          alt={photo.alt}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      );
                    })()}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-2.5">
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleInsertSelected(
                              photo,
                              photo.alt,
                              `Photo by ${photo.authorName} on Unsplash`
                            );
                          }}
                          className="px-2.5 py-1 bg-[#A56572] hover:bg-[#925562] text-white text-[11px] font-medium rounded-lg cursor-pointer shadow-sm"
                        >
                          Quick Insert
                        </button>
                      </div>
                      <p className="text-[11px] text-white truncate">
                        {photo.authorName}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {page < totalPages && (
                <div className="text-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void runSearch(submittedQuery, page + 1, orientation, true)}
                    className="inline-flex items-center gap-1.5 px-5 py-2 bg-white border border-[#DFD5CA] rounded-xl text-xs font-medium text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-60 cursor-pointer"
                  >
                    {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{loadingMore ? 'Loading more...' : 'Load More Photos'}</span>
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
