import { useRef, useState } from 'react';
import { Image as ImageIcon, Loader2, Trash2, Upload, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { makeId, saveMediaItem } from '../../lib/cmsService';
import { uploadImageFile } from '../../lib/mediaUpload';
import { isSafeHttpUrl } from '../../lib/seo';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import type { MediaItem } from '../../types/cms';

interface LandingPageImageInputProps {
  label: string;
  imageUrl: string;
  imageAlt?: string;
  mediaItems: MediaItem[];
  onChangeUrl: (url: string) => void;
  onChangeAlt?: (alt: string) => void;
  onMediaUploaded?: () => void;
  showAlt?: boolean;
}

export function LandingPageImageInput({
  label,
  imageUrl,
  imageAlt = '',
  mediaItems,
  onChangeUrl,
  onChangeAlt,
  onMediaUploaded,
  showAlt = true,
}: LandingPageImageInputProps) {
  const { cmsUser } = useAuth();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');

  const handleUpload = async (file: File) => {
    setUploadErr('');
    setUploading(true);
    try {
      const uploaded = await uploadImageFile(file);
      onChangeUrl(uploaded.url);
      if (cmsUser?.uid) {
        await saveMediaItem(
          {
            id: makeId('med'),
            filename: uploaded.filename,
            url: uploaded.url,
            altText: imageAlt || file.name.replace(/\.[^.]+$/, ''),
            mimeType: uploaded.mimeType,
            sizeBytes: uploaded.sizeBytes,
            uploadedBy: cmsUser.uid,
          },
          true
        ).catch(() => {});
        onMediaUploaded?.();
      }
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const filteredMedia = mediaItems.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.filename.toLowerCase().includes(q) ||
      (item.altText || '').toLowerCase().includes(q)
    );
  });

  const validPreview = Boolean(imageUrl && isSafeHttpUrl(imageUrl));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-[11px] font-medium text-[#5E5751]">{label}</label>
        <div className="flex items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f);
            }}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] hover:border-[#C5B8AC] cursor-pointer disabled:opacity-60"
          >
            {uploading ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Upload className="w-3 h-3" />
            )}
            {uploading ? 'Uploading...' : 'Upload'}
          </button>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#DFD5CA] bg-white text-[11px] font-medium text-[#5E5751] hover:text-[#34312F] hover:border-[#C5B8AC] cursor-pointer"
          >
            <ImageIcon className="w-3 h-3" />
            Library
          </button>
          {imageUrl && (
            <button
              type="button"
              onClick={() => onChangeUrl('')}
              aria-label="Remove image"
              className="p-1 rounded-full text-[#9E3535] hover:bg-[#FDF2F2] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-start gap-3">
        {validPreview && (() => {
          const imgAttrs = buildResponsiveImageAttrs(imageUrl, '64px', [128, 256]);
          return (
            <img
              src={imgAttrs.src}
              srcSet={imgAttrs.srcSet}
              sizes={imgAttrs.sizes}
              alt={imageAlt || label}
              loading="lazy"
              decoding="async"
              className="w-16 h-12 rounded-lg object-cover border border-[#EAE1D8] shrink-0 bg-[#FAF7F4]"
            />
          );
        })()}
        <div className="flex-1 space-y-1.5">
          <input
            type="text"
            value={imageUrl}
            onChange={(e) => onChangeUrl(e.target.value)}
            placeholder="https://... or /uploads/..."
            className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
          />
          {showAlt && onChangeAlt && (
            <input
              type="text"
              value={imageAlt}
              onChange={(e) => onChangeAlt(e.target.value)}
              placeholder="SEO / accessibility alt text"
              maxLength={240}
              className="w-full px-3 py-1.5 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
            />
          )}
        </div>
      </div>

      {uploadErr && <p className="text-[11px] text-[#9E3535]">{uploadErr}</p>}

      {pickerOpen && (
        <div
          className="fixed inset-0 z-[80] bg-[#312D2A]/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Select image from media library"
        >
          <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden shadow-lg">
            <div className="px-5 py-3.5 border-b border-[#EAE1D8] flex items-center justify-between">
              <h4 className="font-serif text-lg font-semibold text-[#34312F]">
                Media Library
              </h4>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="p-1.5 rounded-full text-[#7B736C] hover:bg-[#FAF7F4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 border-b border-[#EAE1D8]">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search images by filename or alt text..."
                className="w-full px-3 py-2 text-xs bg-white border border-[#DFD5CA] rounded-lg focus:outline-none focus:border-[#A56572]"
              />
            </div>
            <div className="p-4 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredMedia.length === 0 ? (
                <p className="col-span-full text-center text-xs text-[#7B736C] py-8">
                  No images match your search. Upload a new image instead.
                </p>
              ) : (
                filteredMedia.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onChangeUrl(item.url);
                      if (onChangeAlt && !imageAlt && item.altText) {
                        onChangeAlt(item.altText);
                      }
                      setPickerOpen(false);
                    }}
                    className="group text-left rounded-xl overflow-hidden border border-[#EAE1D8] hover:border-[#A56572] bg-white transition-colors cursor-pointer"
                  >
                    <div className="aspect-square bg-[#FAF7F4] overflow-hidden">
                      {(() => {
                        const imgAttrs = buildResponsiveImageAttrs(item.url, '(max-width: 640px) 50vw, 160px', [160, 320, 480]);
                        return (
                          <img
                            src={imgAttrs.src}
                            srcSet={imgAttrs.srcSet}
                            sizes={imgAttrs.sizes}
                            alt={item.altText || item.filename}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        );
                      })()}
                    </div>
                    <div className="px-2 py-1.5 text-[10px] text-[#5E5751] truncate">
                      {item.filename}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
