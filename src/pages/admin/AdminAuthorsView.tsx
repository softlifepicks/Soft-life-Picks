import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  BookOpen,
  Check,
  FileText,
  Globe,
  ImagePlus,
  MapPin,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { isProductReviewArticle } from '../../lib/articleKind';
import {
  assignAuthorToArticles,
  deletePublicAuthorById,
  makeId,
  saveMediaItem,
  savePublicAuthor,
  syncAuthorInfoAcrossArticles,
} from '../../lib/cmsService';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import { isSafeHttpUrl } from '../../lib/seo';
import type { Article, MediaItem, PublicAuthor } from '../../types/cms';
import { EditorialImage } from '../../components/EditorialImage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { AuthorPerformanceTab } from '../../components/admin/AuthorPerformanceTab';

interface AdminAuthorsViewProps {
  authors: PublicAuthor[];
  articles: Article[];
  mediaItems: MediaItem[];
  onRefresh: () => Promise<void>;
}

const emptyAuthor = (): Omit<PublicAuthor, 'updatedAt'> => ({
  id: makeId('author'),
  displayName: '',
  roleLabel: 'Editorial Contributor',
  expertise: '',
  location: '',
  bio: '',
  avatarUrl: '',
  coverImageUrl: '',
  websiteUrl: '',
  socialInstagram: '',
  socialPinterest: '',
  socialLinkedin: '',
});

export function AdminAuthorsView({
  authors,
  articles,
  mediaItems,
  onRefresh,
}: AdminAuthorsViewProps) {
  const [activeTab, setActiveTab] = useState<'directory' | 'performance'>('directory');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Omit<PublicAuthor, 'updatedAt'> | null>(null);
  const [isNew, setIsNew] = useState(true);
  const [syncAssigned, setSyncAssigned] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<PublicAuthor | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Assign Posts modal state
  const [assigningAuthor, setAssigningAuthor] = useState<PublicAuthor | null>(null);
  const [selectedArticleIds, setSelectedArticleIds] = useState<Set<string>>(new Set());
  const [assignSearch, setAssignSearch] = useState('');
  const [assignFilter, setAssignFilter] = useState<'all' | 'blog' | 'reviews' | 'assigned'>('all');
  const [savingAssignments, setSavingAssignments] = useState(false);

  const sortedAuthors = useMemo(
    () => [...authors].sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [authors]
  );

  // Map authorId -> assigned articles
  const articlesByAuthorId = useMemo(() => {
    const map = new Map<string, Article[]>();
    for (const art of articles) {
      const list = map.get(art.authorId) || [];
      list.push(art);
      map.set(art.authorId, list);
    }
    return map;
  }, [articles]);

  // Identify article bylines whose authorId isn't yet in publicAuthors
  const unlinkedBylines = useMemo(() => {
    const knownIds = new Set(authors.map((a) => a.id));
    const map = new Map<
      string,
      { id: string; name: string; bio: string; avatarUrl: string; count: number }
    >();
    for (const art of articles) {
      if (!knownIds.has(art.authorId) && (art.authorName || '').trim()) {
        const existing = map.get(art.authorId);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(art.authorId, {
            id: art.authorId,
            name: art.authorName.trim(),
            bio: art.authorBio || '',
            avatarUrl: art.authorAvatar || '',
            count: 1,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [articles, authors]);

  const filteredAuthors = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sortedAuthors;
    return sortedAuthors.filter(
      (a) =>
        a.displayName.toLowerCase().includes(q) ||
        (a.roleLabel || '').toLowerCase().includes(q) ||
        (a.expertise || '').toLowerCase().includes(q) ||
        (a.location || '').toLowerCase().includes(q) ||
        (a.bio || '').toLowerCase().includes(q)
    );
  }, [search, sortedAuthors]);

  const totalBlogAssigned = useMemo(
    () =>
      articles.filter(
        (a) => !isProductReviewArticle(a) && authors.some((au) => au.id === a.authorId)
      ).length,
    [articles, authors]
  );

  const totalReviewAssigned = useMemo(
    () =>
      articles.filter(
        (a) => isProductReviewArticle(a) && authors.some((au) => au.id === a.authorId)
      ).length,
    [articles, authors]
  );

  const openCreate = () => {
    setError(null);
    setNotice(null);
    setIsNew(true);
    setSyncAssigned(true);
    setEditing(emptyAuthor());
  };

  const openImportByline = (byline: {
    id: string;
    name: string;
    bio: string;
    avatarUrl: string;
  }) => {
    setError(null);
    setNotice(null);
    setIsNew(true);
    setSyncAssigned(true);
    const safeBylineId = /^[a-zA-Z0-9_-]{1,128}$/.test((byline.id || '').trim())
      ? byline.id.trim()
      : byline.id
          .trim()
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 128) || makeId('author');
    setEditing({
      ...emptyAuthor(),
      id: safeBylineId,
      displayName: byline.name,
      bio: byline.bio,
      avatarUrl: byline.avatarUrl,
    });
  };

  const openEdit = (author: PublicAuthor) => {
    setError(null);
    setNotice(null);
    setIsNew(false);
    setSyncAssigned(true);
    setEditing({
      id: author.id,
      displayName: author.displayName || '',
      roleLabel: author.roleLabel || 'Editorial Contributor',
      expertise: author.expertise || '',
      location: author.location || '',
      bio: author.bio || '',
      avatarUrl: author.avatarUrl || '',
      coverImageUrl: author.coverImageUrl || '',
      websiteUrl: author.websiteUrl || '',
      socialInstagram: author.socialInstagram || '',
      socialPinterest: author.socialPinterest || '',
      socialLinkedin: author.socialLinkedin || '',
    });
  };

  const openAssignModal = (author: PublicAuthor) => {
    setError(null);
    setNotice(null);
    setAssignSearch('');
    setAssignFilter('all');
    const assigned = (articlesByAuthorId.get(author.id) || []).map((a) => a.id);
    setSelectedArticleIds(new Set(assigned));
    setAssigningAuthor(author);
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    if (!auth.currentUser) {
      setError('Please sign in again before uploading an image.');
      e.target.value = '';
      return;
    }
    setError(null);
    const validationErr = validateImageFileForUpload(file);
    if (validationErr) {
      setError(validationErr);
      e.target.value = '';
      return;
    }
    setUploadingAvatar(true);
    try {
      const data = await uploadImageFile(file);
      await saveMediaItem(
        {
          id: makeId('media'),
          filename: data.filename || file.name,
          url: data.url,
          altText: `${editing.displayName || 'Author'} profile photo`,
          mimeType: data.mimeType || inferImageMimeType(data.filename || file.name, file.type),
          sizeBytes: data.sizeBytes || file.size,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      setEditing((prev) => (prev ? { ...prev, avatarUrl: data.url } : prev));
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload avatar image.');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    if (!auth.currentUser) {
      setError('Please sign in again before uploading an image.');
      e.target.value = '';
      return;
    }
    setError(null);
    const validationErr = validateImageFileForUpload(file);
    if (validationErr) {
      setError(validationErr);
      e.target.value = '';
      return;
    }
    setUploadingCover(true);
    try {
      const data = await uploadImageFile(file);
      await saveMediaItem(
        {
          id: makeId('media'),
          filename: data.filename || file.name,
          url: data.url,
          altText: `${editing.displayName || 'Author'} cover banner`,
          mimeType: data.mimeType || inferImageMimeType(data.filename || file.name, file.type),
          sizeBytes: data.sizeBytes || file.size,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      setEditing((prev) => (prev ? { ...prev, coverImageUrl: data.url } : prev));
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload cover banner.');
    } finally {
      setUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const cleanName = editing.displayName.trim();
    if (!cleanName) {
      setError('Please enter the author name.');
      return;
    }

    // Validate any provided optional URLs before hitting Firestore
    const imageUrls: Array<[string, string | undefined]> = [
      ['Profile image URL', editing.avatarUrl],
      ['Cover banner URL', editing.coverImageUrl],
    ];
    for (const [label, value] of imageUrls) {
      const trimmed = (value || '').trim();
      const isRootRelative = trimmed.startsWith('/') && !trimmed.startsWith('//');
      if (trimmed && !isRootRelative && !isSafeHttpUrl(trimmed)) {
        setError(`${label} must start with https://, http://, or /`);
        return;
      }
    }

    const externalUrls: Array<[string, string | undefined]> = [
      ['Website URL', editing.websiteUrl],
      ['Instagram URL', editing.socialInstagram],
      ['Pinterest URL', editing.socialPinterest],
      ['LinkedIn URL', editing.socialLinkedin],
    ];
    for (const [label, value] of externalUrls) {
      const trimmed = (value || '').trim();
      if (trimmed && !isSafeHttpUrl(trimmed)) {
        setError(`${label} must start with https:// or http://`);
        return;
      }
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await savePublicAuthor(editing, isNew);
      let syncedCount = 0;
      if (!isNew && syncAssigned) {
        syncedCount = await syncAuthorInfoAcrossArticles(editing, articles);
      }
      await onRefresh();
      setEditing(null);
      setNotice(
        isNew
          ? `Added author "${cleanName}".`
          : syncedCount > 0
          ? `Updated "${cleanName}" and synced details across ${syncedCount} ${
              syncedCount === 1 ? 'post' : 'posts'
            }.`
          : `Updated author "${cleanName}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save author profile.');
    } finally {
      setSaving(false);
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await deletePublicAuthorById(pendingDelete);
      await onRefresh();
      setNotice(`Removed author profile "${pendingDelete.displayName}".`);
      setPendingDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete author profile.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveAssignments = async () => {
    if (!assigningAuthor) return;
    setSavingAssignments(true);
    setError(null);
    setNotice(null);
    try {
      const count = await assignAuthorToArticles(
        assigningAuthor,
        Array.from(selectedArticleIds),
        articles
      );
      await onRefresh();
      setAssigningAuthor(null);
      setNotice(
        count > 0
          ? `Assigned ${count} ${count === 1 ? 'post' : 'posts'} to ${assigningAuthor.displayName}.`
          : 'No assignment changes were needed.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign posts to this author.');
    } finally {
      setSavingAssignments(false);
    }
  };

  const assignableArticles = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return [...articles]
      .filter((art) => {
        const isReview = isProductReviewArticle(art);
        if (assignFilter === 'blog' && isReview) return false;
        if (assignFilter === 'reviews' && !isReview) return false;
        if (assignFilter === 'assigned' && !selectedArticleIds.has(art.id)) return false;
        if (!q) return true;
        return (
          art.title.toLowerCase().includes(q) ||
          (art.authorName || '').toLowerCase().includes(q) ||
          (art.categorySlug || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  }, [articles, assignFilter, assignSearch, selectedArticleIds]);

  const editingAssignedCount = editing
    ? (articlesByAuthorId.get(editing.id) || []).length
    : 0;

  return (
    <div className="max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1">
            Editorial Team
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F]">
            Authors
          </h1>
          <p className="text-sm text-[#5E5751] mt-1">
            Manage author bios, profile images, credentials, and post assignments from one central directory.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Author</span>
        </button>
      </div>

      {/* Notices */}
      {notice && (
        <div className="px-4 py-3 rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] text-xs text-[#2D5F36] flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="text-[#2D5F36] hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && !editing && !assigningAuthor && (
        <div className="px-4 py-3 rounded-xl bg-[#FDF2F2] border border-[#F1D5D5] text-xs text-[#9E3535] flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="text-[#9E3535] hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Summary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] mb-1">
            Total Authors
          </p>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {authors.length}
          </p>
        </div>
        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] mb-1">
            Blog Posts Linked
          </p>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {totalBlogAssigned}
          </p>
        </div>
        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] mb-1">
            Reviews Linked
          </p>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {totalReviewAssigned}
          </p>
        </div>
        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-2xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] mb-1">
            Unlinked Bylines
          </p>
          <p className="font-serif text-3xl font-semibold text-[#34312F] tabular-nums">
            {unlinkedBylines.length}
          </p>
        </div>
      </div>

      {/* Section Tabs */}
      <div
        className="inline-flex items-center p-1 rounded-full bg-[#F4ECE7] border border-[#E8DDD4]"
        role="tablist"
        aria-label="Authors dashboard views"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'directory'}
          onClick={() => setActiveTab('directory')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium transition-all cursor-pointer ${
            activeTab === 'directory'
              ? 'bg-[#FFFDFA] text-[#34312F] matte-shadow-xs'
              : 'text-[#6B645E] hover:text-[#34312F]'
          }`}
        >
          <Users className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
          <span>Directory</span>
          <span className="px-1.5 py-0.5 rounded-full bg-[#F4ECE7] text-[10px] font-semibold text-[#7B736C] tabular-nums">
            {authors.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'performance'}
          onClick={() => setActiveTab('performance')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium transition-all cursor-pointer ${
            activeTab === 'performance'
              ? 'bg-[#FFFDFA] text-[#34312F] matte-shadow-xs'
              : 'text-[#6B645E] hover:text-[#34312F]'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5 text-[#A56572]" aria-hidden="true" />
          <span>Performance Overview</span>
        </button>
      </div>

      {activeTab === 'performance' ? (
        <AuthorPerformanceTab
          authors={authors}
          articles={articles}
          onEditAuthor={openEdit}
          onAssignPosts={openAssignModal}
        />
      ) : (
        <div className="space-y-6">

      {/* Legacy / Unlinked Bylines Banner */}
      {unlinkedBylines.length > 0 && (
        <div className="bg-[#FAF2EE] border border-[#E2C9C2] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-3">
            <Sparkles className="w-4 h-4 text-[#A56572] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#34312F]">
                Found {unlinkedBylines.length}{' '}
                {unlinkedBylines.length === 1 ? 'byline' : 'bylines'} used in posts without a saved author profile
              </p>
              <p className="text-xs text-[#5E5751] mt-0.5">
                Import them below to manage their photos, bios, and assignments centrally.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {unlinkedBylines.map((byline) => (
              <button
                key={byline.id}
                type="button"
                onClick={() => openImportByline(byline)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] text-xs font-medium text-[#34312F] transition-colors cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5 text-[#A56572]" />
                <span>{byline.name}</span>
                <span className="text-[#8A8078] tabular-nums">({byline.count})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#7B736C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search authors by name, role, or expertise..."
          className="w-full pl-11 pr-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
        />
      </div>

      {/* Authors Grid */}
      {filteredAuthors.length === 0 ? (
        <div className="bg-[#FFFDFA] border border-[#EAE1D8] rounded-3xl p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-[#F4E8E5] text-[#A56572] flex items-center justify-center mx-auto">
            <Users className="w-5 h-5" />
          </div>
          <h2 className="font-serif text-2xl font-semibold text-[#34312F]">
            {authors.length === 0 ? 'No author profiles yet' : 'No matching authors found'}
          </h2>
          <p className="text-sm text-[#5E5751] max-w-md mx-auto">
            {authors.length === 0
              ? 'Add your first editorial author profile to display rich bios on blog posts and product reviews.'
              : 'Try clearing your search query or add a new author profile.'}
          </p>
          {authors.length === 0 && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Author</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredAuthors.map((author) => {
            const assigned = articlesByAuthorId.get(author.id) || [];
            const blogCount = assigned.filter((a) => !isProductReviewArticle(a)).length;
            const reviewCount = assigned.length - blogCount;

            return (
              <article
                key={author.id}
                className="bg-[#FFFDFA] border border-[#EAE1D8] hover:border-[#C9A98F] rounded-2xl p-5 flex flex-col gap-4 transition-colors"
              >
                <div className="flex items-start gap-4">
                  <div className="w-16 h-16 rounded-full overflow-hidden border border-[#E7DFD7] bg-[#F4E8E5] shrink-0 flex items-center justify-center font-serif text-2xl font-semibold text-[#A56572]">
                    {author.avatarUrl ? (
                      <EditorialImage
                        src={author.avatarUrl}
                        alt={author.displayName}
                        fallbackTitle={author.displayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{author.displayName.charAt(0).toUpperCase()}</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-[11px] uppercase tracking-wider font-medium text-[#A56572] truncate">
                      {author.roleLabel || 'Editorial Contributor'}
                    </p>
                    <h2 className="font-serif text-xl font-semibold text-[#34312F] truncate">
                      {author.displayName}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#7B736C]">
                      {author.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[#A56572]" />
                          <span>{author.location}</span>
                        </span>
                      )}
                      {author.expertise && (
                        <span className="truncate max-w-[240px]">{author.expertise}</span>
                      )}
                    </div>
                  </div>
                </div>

                <p className="text-sm text-[#5E5751] leading-relaxed line-clamp-2 flex-1">
                  {author.bio || 'No biography added yet. Click Edit to add credentials and background.'}
                </p>

                {/* Social Links + Assigned Counts */}
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-3 border-t border-[#F3ECE6]">
                  <div className="flex flex-wrap items-center gap-3 text-[#5E5751] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="w-3.5 h-3.5 text-[#A56572]" />
                      <span>{blogCount} blog</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5 text-[#8C715B]" />
                      <span>{reviewCount} reviews</span>
                    </span>
                    {isSafeHttpUrl(author.websiteUrl) && (
                      <a
                        href={author.websiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Website"
                        className="inline-flex items-center gap-1 text-[#7B736C] hover:text-[#A56572]"
                      >
                        <Globe className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {isSafeHttpUrl(author.socialInstagram) && (
                      <a
                        href={author.socialInstagram}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Instagram"
                        className="text-[#7B736C] hover:text-[#A56572]"
                      >
                        IG
                      </a>
                    )}
                    {isSafeHttpUrl(author.socialPinterest) && (
                      <a
                        href={author.socialPinterest}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Pinterest"
                        className="text-[#7B736C] hover:text-[#A56572]"
                      >
                        Pin
                      </a>
                    )}
                    {isSafeHttpUrl(author.socialLinkedin) && (
                      <a
                        href={author.socialLinkedin}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="LinkedIn"
                        className="text-[#7B736C] hover:text-[#A56572]"
                      >
                        in
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openAssignModal(author)}
                      className="px-3 py-1.5 rounded-full bg-[#F8F4F0] border border-[#E7DFD7] hover:border-[#A56572] hover:text-[#A56572] text-xs font-medium text-[#34312F] transition-colors cursor-pointer"
                    >
                      Assign Posts
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(author)}
                      aria-label={`Edit ${author.displayName}`}
                      title="Edit profile"
                      className="p-2 rounded-full border border-[#E7DFD7] text-[#5E5751] hover:border-[#A56572] hover:text-[#A56572] transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(author)}
                      aria-label={`Delete ${author.displayName}`}
                      title="Delete profile"
                      className="p-2 rounded-full border border-[#F1D5D5] text-[#B84A4A] hover:bg-[#FDF2F2] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
        </div>
      )}

      {/* Add / Edit Author Modal (portaled cleanly above viewport) */}
      {editing &&
        createPortal(
          <div
            className="modal-backdrop-transition fixed inset-0 z-[70] bg-[#312D2A]/40 backdrop-blur-[2px] flex items-start sm:items-center justify-center p-4 pt-12 sm:pt-16 pb-6 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="author-modal-title"
          >
            <form
              onSubmit={handleSave}
              className="modal-panel-transition bg-[#FFFDFA] border border-[#EAE1D6] rounded-3xl matte-shadow-md w-full max-w-2xl max-h-[84vh] flex flex-col overflow-hidden my-auto"
            >
              {/* Modal Header */}
              <div className="px-6 sm:px-8 pt-6 pb-4 border-b border-[#F3ECE6] bg-white flex items-start justify-between gap-4 shrink-0">
                <div>
                  <h2
                    id="author-modal-title"
                    className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]"
                  >
                    {isNew ? 'Add author profile' : 'Edit author profile'}
                  </h2>
                  <p className="text-xs text-[#7B736C] mt-1">
                    Public editorial profile shown on assigned blog posts and product reviews. Private emails are never stored here.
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

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto overflow-x-hidden px-6 sm:px-8 py-5 space-y-5">
                {error && (
                  <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl text-xs text-[#9E3535]">
                    {error}
                  </div>
                )}

                {/* Cover Banner Image */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-[#34312F]">
                      Profile cover banner (optional)
                    </label>
                    <span className="text-[11px] text-[#8A8078]">
                      Recommended: wide 16:5 ratio
                    </span>
                  </div>
                  <label className="block h-28 sm:h-32 w-full rounded-2xl border border-dashed border-[#DFD5CA] bg-[#F4ECE7] overflow-hidden cursor-pointer hover:border-[#A56572] transition-colors relative">
                    {editing.coverImageUrl ? (
                      <EditorialImage
                        src={editing.coverImageUrl}
                        alt={`${editing.displayName || 'Author'} cover preview`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-xs text-[#8C715B] gap-1.5 text-center px-4">
                        <ImagePlus className="w-5 h-5" />
                        <span>{uploadingCover ? 'Uploading cover...' : 'Upload cover banner image'}</span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept={IMAGE_FILE_INPUT_ACCEPT}
                      onChange={handleCoverUpload}
                      disabled={uploadingCover}
                      className="sr-only"
                    />
                  </label>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <input
                        type="text"
                        value={editing.coverImageUrl || ''}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, coverImageUrl: e.target.value } : prev
                          )
                        }
                        placeholder="https://... or /uploads/... cover image URL"
                        className="flex-1 min-w-0 px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                      {editing.coverImageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditing((prev) => (prev ? { ...prev, coverImageUrl: '' } : prev))
                          }
                          aria-label="Remove cover banner"
                          className="p-1.5 text-[#5E5751] hover:text-red-700 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {mediaItems.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            setEditing((prev) =>
                              prev ? { ...prev, coverImageUrl: e.target.value } : prev
                            );
                          }
                        }}
                        className="sm:w-52 px-3 py-1.5 bg-[#FAF7F4] border border-[#E7DFD7] rounded-full text-xs text-[#5E5751]"
                      >
                        <option value="">Choose from Media Library...</option>
                        {mediaItems.map((m) => (
                          <option key={m.id} value={m.url}>
                            {m.filename}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {/* Avatar Upload + Name/Role */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-start">
                  <div className="sm:col-span-4 space-y-2.5 min-w-0">
                    <label className="block text-xs font-medium text-[#34312F]">
                      Profile image
                    </label>
                    <label className="block aspect-square max-w-[160px] rounded-full border border-dashed border-[#DFD5CA] bg-[#FFFDFC] overflow-hidden cursor-pointer hover:border-[#A56572] transition-colors relative mx-auto sm:mx-0">
                      {editing.avatarUrl ? (
                        <EditorialImage
                          src={editing.avatarUrl}
                          alt={editing.displayName || 'Author avatar'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-xs text-[#8C715B] gap-1.5 text-center px-3">
                          <ImagePlus className="w-5 h-5" />
                          <span>{uploadingAvatar ? 'Uploading...' : 'Upload photo'}</span>
                        </div>
                      )}
                      <input
                        type="file"
                        accept={IMAGE_FILE_INPUT_ACCEPT}
                        onChange={handleAvatarUpload}
                        disabled={uploadingAvatar}
                        className="sr-only"
                      />
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={editing.avatarUrl || ''}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, avatarUrl: e.target.value } : prev
                          )
                        }
                        placeholder="https://... or /uploads/..."
                        className="flex-1 min-w-0 px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                      {editing.avatarUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditing((prev) => (prev ? { ...prev, avatarUrl: '' } : prev))
                          }
                          aria-label="Remove avatar"
                          className="p-1.5 text-[#5E5751] hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {mediaItems.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            setEditing((prev) =>
                              prev ? { ...prev, avatarUrl: e.target.value } : prev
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
                  </div>

                  <div className="sm:col-span-8 space-y-3.5 min-w-0">
                    <div>
                      <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                        Display Name
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={editing.displayName}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, displayName: e.target.value } : prev
                          )
                        }
                        placeholder="e.g., Clara Beaumont"
                        className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="min-w-0">
                        <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                          Role / Editorial Title
                        </label>
                        <input
                          type="text"
                          maxLength={80}
                          value={editing.roleLabel || ''}
                          onChange={(e) =>
                            setEditing((prev) =>
                              prev ? { ...prev, roleLabel: e.target.value } : prev
                            )
                          }
                          placeholder="Senior Beauty Editor"
                          className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                          Location (optional)
                        </label>
                        <input
                          type="text"
                          maxLength={100}
                          value={editing.location || ''}
                          onChange={(e) =>
                            setEditing((prev) =>
                              prev ? { ...prev, location: e.target.value } : prev
                            )
                          }
                          placeholder="New York, NY"
                          className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#34312F] mb-1.5">
                        Areas of Expertise (optional)
                      </label>
                      <input
                        type="text"
                        maxLength={160}
                        value={editing.expertise || ''}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, expertise: e.target.value } : prev
                          )
                        }
                        placeholder="Clean skincare, capsule wardrobes, slow home living"
                        className="w-full px-4 py-2.5 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    </div>
                  </div>
                </div>

                {/* Bio */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-[#34312F]">
                      Short Biography
                    </label>
                    <span className="text-[11px] text-[#8A8078] tabular-nums">
                      {(editing.bio || '').length}/600
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    maxLength={600}
                    value={editing.bio || ''}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, bio: e.target.value } : prev))
                    }
                    placeholder="Share their background, testing philosophy, and what they love writing about..."
                    className="w-full px-4 py-3 bg-white border border-[#DFD5CA] rounded-2xl text-sm text-[#34312F] leading-relaxed focus:outline-none focus:border-[#A56572]"
                  />
                </div>

                {/* Website & Social Links */}
                <div className="pt-2 border-t border-[#EFE8E1] space-y-3">
                  <p className="text-xs font-medium text-[#34312F]">
                    Website &amp; Social Profiles (optional)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#7B736C] mb-1">
                        Website / Portfolio URL
                      </label>
                      <input
                        type="url"
                        value={editing.websiteUrl || ''}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, websiteUrl: e.target.value } : prev
                          )
                        }
                        placeholder="https://example.com"
                        className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#7B736C] mb-1">
                        Instagram URL
                      </label>
                      <input
                        type="url"
                        value={editing.socialInstagram || ''}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, socialInstagram: e.target.value } : prev
                          )
                        }
                        placeholder="https://instagram.com/..."
                        className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#7B736C] mb-1">
                        Pinterest URL
                      </label>
                      <input
                        type="url"
                        value={editing.socialPinterest || ''}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, socialPinterest: e.target.value } : prev
                          )
                        }
                        placeholder="https://pinterest.com/..."
                        className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#7B736C] mb-1">
                        LinkedIn URL
                      </label>
                      <input
                        type="url"
                        value={editing.socialLinkedin || ''}
                        onChange={(e) =>
                          setEditing((prev) =>
                            prev ? { ...prev, socialLinkedin: e.target.value } : prev
                          )
                        }
                        placeholder="https://linkedin.com/in/..."
                        className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    </div>
                  </div>
                </div>

                {/* Sync Checkbox when editing an existing author with posts */}
                {!isNew && editingAssignedCount > 0 && (
                  <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FAF7F4] border border-[#EAE1D8] text-xs text-[#4A4643] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncAssigned}
                      onChange={(e) => setSyncAssigned(e.target.checked)}
                      className="mt-0.5 accent-[#A56572]"
                    />
                    <span>
                      Also update display name, bio, and profile image across all{' '}
                      <strong className="text-[#34312F] tabular-nums">
                        {editingAssignedCount}
                      </strong>{' '}
                      assigned {editingAssignedCount === 1 ? 'post' : 'posts'}.
                    </span>
                  </label>
                )}
              </div>

              {/* Footer */}
              <div className="px-6 sm:px-8 py-4 border-t border-[#F3ECE6] bg-white flex items-center justify-between gap-4 shrink-0">
                {!isNew ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = authors.find((a) => a.id === editing.id);
                      if (target) {
                        setEditing(null);
                        setPendingDelete(target);
                      }
                    }}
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
                    disabled={saving || uploadingAvatar || uploadingCover}
                    className="px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? 'Saving...' : isNew ? 'Add author' : 'Save changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Assign Posts Modal */}
      {assigningAuthor &&
        createPortal(
          <div
            className="modal-backdrop-transition fixed inset-0 z-[70] bg-[#312D2A]/40 backdrop-blur-[2px] flex items-start sm:items-center justify-center p-4 pt-12 sm:pt-16 pb-6 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-posts-title"
          >
            <div className="modal-panel-transition bg-[#FFFDFA] border border-[#EAE1D6] rounded-3xl matte-shadow-md w-full max-w-2xl max-h-[84vh] flex flex-col overflow-hidden my-auto">
              <div className="px-6 sm:px-8 pt-6 pb-4 border-b border-[#F3ECE6] bg-white flex items-start justify-between gap-4 shrink-0">
                <div>
                  <h2
                    id="assign-posts-title"
                    className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]"
                  >
                    Assign posts to {assigningAuthor.displayName}
                  </h2>
                  <p className="text-xs text-[#7B736C] mt-1">
                    Select blog posts or product reviews to assign this author profile and sync their bio and photo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAssigningAuthor(null)}
                  aria-label="Close modal"
                  className="p-2 rounded-full text-[#6B645E] hover:bg-[#F8F4F0] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-6 sm:px-8 py-4 border-b border-[#EFE8E1] bg-[#FCF9F4] space-y-3 shrink-0">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#7B736C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={assignSearch}
                    onChange={(e) => setAssignSearch(e.target.value)}
                    placeholder="Filter posts by title, category, or current author..."
                    className="w-full pl-10 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: 'all', label: `All (${articles.length})` },
                        {
                          key: 'blog',
                          label: `Blog (${articles.filter((a) => !isProductReviewArticle(a)).length})`,
                        },
                        {
                          key: 'reviews',
                          label: `Reviews (${articles.filter((a) => isProductReviewArticle(a)).length})`,
                        },
                        {
                          key: 'assigned',
                          label: `Selected (${selectedArticleIds.size})`,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setAssignFilter(tab.key)}
                        className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                          assignFilter === tab.key
                            ? 'bg-[#A56572] text-white'
                            : 'bg-white border border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto overflow-x-hidden px-6 sm:px-8 py-4">
                {error && (
                  <div className="mb-3 p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl text-xs text-[#9E3535]">
                    {error}
                  </div>
                )}

                {assignableArticles.length === 0 ? (
                  <p className="py-10 text-center text-sm text-[#7B736C]">
                    No posts match your filter.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {assignableArticles.map((art) => {
                      const checked = selectedArticleIds.has(art.id);
                      const isReview = isProductReviewArticle(art);
                      const isCurrentlyThisAuthor = art.authorId === assigningAuthor.id;
                      return (
                        <li key={art.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedArticleIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(art.id)) {
                                  next.delete(art.id);
                                } else {
                                  next.add(art.id);
                                }
                                return next;
                              });
                            }}
                            className={`w-full flex items-center gap-3 p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                              checked
                                ? 'bg-[#F4E8E5]/60 border-[#A56572]'
                                : 'bg-white border-[#EAE1D8] hover:border-[#C9A98F]'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                checked
                                  ? 'bg-[#A56572] border-[#A56572] text-white'
                                  : 'bg-[#FFFDFA] border-[#DFD5CA]'
                              }`}
                            >
                              {checked && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-[#34312F] truncate">
                                {art.title}
                              </p>
                              <p className="text-[11px] text-[#7B736C] flex flex-wrap items-center gap-1.5 mt-0.5">
                                <span className="font-medium text-[#A56572]">
                                  {isReview ? 'Review' : 'Blog'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="capitalize">
                                  {art.categorySlug.replace(/-/g, ' ')}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {isCurrentlyThisAuthor
                                    ? 'Already assigned here'
                                    : `Current: ${art.authorName || 'Unassigned'}`}
                                </span>
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="px-6 sm:px-8 py-4 border-t border-[#F3ECE6] bg-white flex items-center justify-between gap-4 shrink-0">
                <p className="text-xs text-[#7B736C] tabular-nums">
                  {selectedArticleIds.size} selected
                </p>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setAssigningAuthor(null)}
                    className="px-4 py-2 text-sm font-medium text-[#5E5751] hover:text-[#34312F] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={savingAssignments}
                    onClick={handleSaveAssignments}
                    className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <span>{savingAssignments ? 'Saving...' : 'Save Assignments'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete author profile?"
        description={
          pendingDelete
            ? (() => {
                const count = (articlesByAuthorId.get(pendingDelete.id) || []).length;
                return count > 0
                  ? `Remove "${pendingDelete.displayName}" from the Authors directory? Their ${count} existing ${
                      count === 1 ? 'post keeps' : 'posts keep'
                    } their byline snapshot, and you can reassign them anytime.`
                  : `Remove "${pendingDelete.displayName}" from the Authors directory? This action cannot be undone.`;
              })()
            : ''
        }
        confirmLabel="Delete author"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
