import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildResponsiveImageAttrs } from '../../lib/responsiveImages';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Columns2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileEdit,
  Globe,
  History,
  ImagePlus,
  Layers,
  Link2,
  Monitor,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Save,
  Search,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  User,
  Wand2,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  bulkDeleteArticles,
  bulkUpdateArticlesStatus,
  deleteArticleById,
  deleteArticleTemplateById,
  fetchArticleRevisions,
  fetchArticleTemplates,
  formatArticleDateString,
  makeId,
  saveArticle,
  saveArticleTemplate,
  saveMediaItem,
  syncPublicAuthor,
} from '../../lib/cmsService';
import { DEFAULT_ARTICLE_TEMPLATES } from '../../lib/defaults';
import {
  IMAGE_FILE_INPUT_ACCEPT,
  inferImageMimeType,
  validateImageFileForUpload,
} from '../../lib/imageFormats';
import { uploadImageFile } from '../../lib/mediaUpload';
import { sanitizeEditorialHtml } from '../../lib/sanitizeHtml';
import { deriveImageAltFromUrl, getArticleUrl, resolveFeaturedImageAlt, slugify } from '../../lib/seo';
import { smoothScrollToTop } from '../../lib/smoothScroll';
import { ReadingTimeBadge } from '../../components/ReadingTimeBadge';
import type {
  Article,
  ArticleRevision,
  ArticleStatus,
  ArticleTemplate,
  Category,
  CmsUser,
  MediaItem,
  Product,
  PublicAuthor,
  UserRole,
} from '../../types/cms';
import { isProductReviewArticle } from '../../lib/articleKind';
import { RichTextEditor, type RichTextEditorHandle } from '../../components/admin/RichTextEditor';
import { LiveReviewPreviewPanel } from '../../components/admin/LiveReviewPreviewPanel';
import { EditorialImage } from '../../components/EditorialImage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminArticlesViewProps {
  mode?: 'reviews' | 'blog';
  articles: Article[];
  categories: Category[];
  products: Product[];
  mediaItems: MediaItem[];
  publicAuthors: PublicAuthor[];
  users?: CmsUser[];
  currentUserId: string;
  currentUserName: string;
  role: UserRole;
  initialArticleId?: string | null;
  onClearInitialArticle?: () => void;
  initialCreate?: boolean;
  onClearInitialCreate?: () => void;
  initialStatusFilter?: 'all' | ArticleStatus;
  onClearInitialStatusFilter?: () => void;
  onRefresh: () => Promise<void>;
}

interface AutosavePayload {
  savedAt: number;
  article: Article;
  tagsInput: string;
}

const AUTOSAVE_PREFIX = 'slp_autosave_';

function stripHtmlText(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatTimeHm(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatRevisionDate(createdAt: unknown): string {
  const ts = createdAt as { toDate?: () => Date } | undefined;
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return 'Recent snapshot';
}

const emptyArticle = (uid: string, name: string): Article => ({
  id: makeId('art'),
  title: '',
  slug: '',
  featuredImage: '',
  featuredImageAlt: '',
  shortDescription: '',
  content: '<p></p>',
  summary: '',
  productOverview: '',
  designQuality: '',
  performanceExperience: '',
  whoShouldBuy: '',
  whoMightSkip: '',
  finalVerdict: '',
  specs: [{ label: 'Material', value: '' }],
  pros: [],
  cons: [],
  faqs: [{ question: '', answer: '' }],
  authorId: uid,
  authorName: name || 'Soft Life Picks Edit',
  authorBio: '',
  authorAvatar: '',
  categorySlug: 'beauty',
  subcategorySlug: 'skincare',
  tags: [],
  status: 'draft',
  publishedAt: '',
  scheduledAt: '',
  productId: '',
  productName: '',
  productRating: 4.8,
  ratingVerified: true,
  amazonUrl: '',
  affiliateLinkId: '',
  seoTitle: '',
  metaDescription: '',
  focusKeywords: '',
  canonicalUrl: '',
  ogImage: '',
  noIndex: false,
  bestPick: false,
  featured: false,
  pinned: false,
});

export function AdminArticlesView({
  mode = 'reviews',
  articles,
  categories,
  products,
  mediaItems,
  publicAuthors,
  users = [],
  currentUserId,
  currentUserName,
  role,
  initialArticleId,
  onClearInitialArticle,
  initialCreate,
  onClearInitialCreate,
  initialStatusFilter,
  onClearInitialStatusFilter,
  onRefresh,
}: AdminArticlesViewProps) {
  const isReviewMode = mode === 'reviews';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ArticleStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  const [editing, setEditing] = useState<Article | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<string | null>(null);
  const [recoveryDraft, setRecoveryDraft] = useState<AutosavePayload | null>(null);
  const [confirmLeaveDirty, setConfirmLeaveDirty] = useState(false);

  const [saving, setSaving] = useState(false);
  const [uploadingFeatured, setUploadingFeatured] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingAuthorProfile, setSavingAuthorProfile] = useState(false);
  const [showAuthorEditor, setShowAuthorEditor] = useState(false);
  const [tagsInput, setTagsInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Article | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Preview, Revisions, Templates modals
  const [showPreview, setShowPreview] = useState(false);
  const [splitPreview, setSplitPreview] = useState(false);
  const [splitPreviewViewport, setSplitPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  const [showRevisions, setShowRevisions] = useState(false);
  const [revisions, setRevisions] = useState<ArticleRevision[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);
  const [showReadinessDetails, setShowReadinessDetails] = useState(false);

  const [templates, setTemplates] = useState<ArticleTemplate[]>(DEFAULT_ARTICLE_TEMPLATES);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDesc, setTemplateDesc] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);

  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [recentlyInsertedKey, setRecentlyInsertedKey] = useState<string | null>(null);
  const [internalLinkQuery, setInternalLinkQuery] = useState('');
  const [internalLinkFilter, setInternalLinkFilter] = useState<'all' | 'reviews' | 'products' | 'blog'>('all');
  const editorHandleRef = useRef<RichTextEditorHandle | null>(null);
  const performSaveRef = useRef<
    ((overrideStatus?: ArticleStatus, opts?: { createAnother?: boolean }) => Promise<void>) | null
  >(null);

  const mainCategories = useMemo(() => {
    const scoped = categories.filter((c) => {
      if (c.parentSlug) return false;
      const catType = c.categoryType || 'all';
      return isReviewMode ? catType !== 'blog' : catType !== 'reviews';
    });
    if (!isReviewMode) {
      return [...scoped].sort((a, b) => {
        const aBlog = a.categoryType === 'blog' ? 0 : 1;
        const bBlog = b.categoryType === 'blog' ? 0 : 1;
        if (aBlog !== bBlog) return aBlog - bBlog;
        return a.sortOrder - b.sortOrder;
      });
    }
    return scoped.sort((a, b) => a.sortOrder - b.sortOrder);
  }, [categories, isReviewMode]);

  const subCategoriesFor = (mainSlug: string) =>
    categories.filter((c) => {
      if (c.parentSlug !== mainSlug) return false;
      const catType = c.categoryType || 'all';
      return isReviewMode ? catType !== 'blog' : catType !== 'reviews';
    });

  useEffect(() => {
    fetchArticleTemplates().then((list) => setTemplates(list));
  }, []);

  const authorOptions = useMemo(() => {
    const map = new Map<
      string,
      { id: string; displayName: string; bio: string; avatarUrl: string }
    >();
    publicAuthors.forEach((a) => {
      map.set(a.id, {
        id: a.id,
        displayName: a.displayName,
        bio: a.bio || '',
        avatarUrl: a.avatarUrl || '',
      });
    });
    users.forEach((u) => {
      if (u.status === 'active') {
        const existing = map.get(u.uid);
        if (existing) {
          map.set(u.uid, {
            id: existing.id,
            displayName: existing.displayName || u.displayName,
            bio: existing.bio || u.bio || '',
            avatarUrl: existing.avatarUrl || u.avatarUrl || '',
          });
        } else {
          map.set(u.uid, {
            id: u.uid,
            displayName: u.displayName,
            bio: u.bio || '',
            avatarUrl: u.avatarUrl || '',
          });
        }
      }
    });
    if (!map.has(currentUserId)) {
      map.set(currentUserId, {
        id: currentUserId,
        displayName: currentUserName,
        bio: '',
        avatarUrl: '',
      });
    }
    return Array.from(map.values());
  }, [currentUserId, currentUserName, publicAuthors, users]);

  const scopedArticles = useMemo(
    () =>
      articles.filter((a) =>
        isReviewMode ? isProductReviewArticle(a) : !isProductReviewArticle(a)
      ),
    [articles, isReviewMode]
  );

  const statusCounts = useMemo(() => {
    const counts = { all: scopedArticles.length, published: 0, draft: 0, scheduled: 0, unpublished: 0 };
    scopedArticles.forEach((a) => {
      if (a.status in counts) {
        counts[a.status] += 1;
      }
    });
    return counts;
  }, [scopedArticles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedArticles.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && a.categorySlug !== categoryFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.authorName.toLowerCase().includes(q)
      );
    });
  }, [scopedArticles, categoryFilter, search, statusFilter]);

  const updateEditing = (updater: (prev: Article) => Article) => {
    setEditing((prev) => (prev ? updater(prev) : prev));
    setIsDirty(true);
  };

  // Debounced localStorage autosave
  useEffect(() => {
    if (!editing || !isDirty) return;
    setAutosaveStatus('Saving draft locally...');
    const timer = window.setTimeout(() => {
      try {
        const payload: AutosavePayload = {
          savedAt: Date.now(),
          article: editing,
          tagsInput,
        };
        window.localStorage.setItem(`${AUTOSAVE_PREFIX}${editing.id}`, JSON.stringify(payload));
        setAutosaveStatus(`Autosaved locally at ${formatTimeHm(payload.savedAt)}`);
      } catch {
        setAutosaveStatus(null);
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [editing, isDirty, tagsInput]);

  // Warn on tab close / refresh if unsaved edits exist
  useEffect(() => {
    if (!editing || !isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [editing, isDirty]);

  const checkRecoveryDraft = (art: Article) => {
    try {
      const raw = window.localStorage.getItem(`${AUTOSAVE_PREFIX}${art.id}`);
      if (!raw) {
        setRecoveryDraft(null);
        return;
      }
      const parsed = JSON.parse(raw) as AutosavePayload;
      if (
        parsed?.article &&
        (parsed.article.content !== art.content ||
          parsed.article.title !== art.title ||
          (parsed.article.summary || '') !== (art.summary || ''))
      ) {
        setRecoveryDraft(parsed);
      } else {
        setRecoveryDraft(null);
      }
    } catch {
      setRecoveryDraft(null);
    }
  };

  const startCreate = (template?: ArticleTemplate) => {
    const defaultCat = template?.categorySlug || mainCategories[0]?.slug || 'beauty';
    const defaultSub = subCategoriesFor(defaultCat)[0]?.slug || '';
    const me = authorOptions.find((a) => a.id === currentUserId);
    const blank: Article = {
      ...emptyArticle(currentUserId, currentUserName),
      authorBio: me?.bio || '',
      authorAvatar: me?.avatarUrl || '',
      categorySlug: defaultCat,
      subcategorySlug: defaultSub,
      summary: template?.summaryTemplate || '',
      content: template?.contentTemplate || '<p></p>',
      specs:
        template?.specs && template.specs.length > 0
          ? template.specs.map((s) => ({ ...s }))
          : isReviewMode
          ? [{ label: 'Material', value: '' }]
          : [],
      productRating: isReviewMode ? 4.8 : 0,
      ratingVerified: isReviewMode,
      faqs:
        template?.faqs && template.faqs.length > 0
          ? template.faqs.map((f) => ({ ...f }))
          : [{ question: '', answer: '' }],
    };
    setEditing(blank);
    setTagsInput('');
    setIsNew(true);
    setIsDirty(false);
    setAutosaveStatus(null);
    setRecoveryDraft(null);
    setShowAuthorEditor(false);
    setError(null);
    setSavedNotice(null);
  };

  const startEdit = (art: Article) => {
    const prepared: Article = {
      ...art,
      summary: art.summary || art.shortDescription || '',
      specs: art.specs && art.specs.length > 0 ? art.specs : isReviewMode ? [{ label: '', value: '' }] : [],
      pros: art.pros && art.pros.length > 0 ? art.pros : [],
      cons: art.cons && art.cons.length > 0 ? art.cons : [],
      faqs: art.faqs && art.faqs.length > 0 ? art.faqs : [{ question: '', answer: '' }],
    };
    const hasKnownAuthor = authorOptions.some((a) => a.id === prepared.authorId);
    setEditing(prepared);
    setTagsInput((art.tags || []).join(', '));
    setIsNew(false);
    setIsDirty(false);
    setAutosaveStatus(null);
    checkRecoveryDraft(prepared);
    setShowAuthorEditor(!hasKnownAuthor);
    setError(null);
    setSavedNotice(null);
  };

  useEffect(() => {
    if (!initialArticleId) return;
    const found = articles.find((a) => a.id === initialArticleId);
    if (found) {
      startEdit(found);
    }
    onClearInitialArticle?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialArticleId, articles]);

  useEffect(() => {
    if (!initialCreate) return;
    startCreate();
    onClearInitialCreate?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCreate]);

  useEffect(() => {
    if (!initialStatusFilter) return;
    setStatusFilter(initialStatusFilter);
    onClearInitialStatusFilter?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialStatusFilter]);

  const handleFeaturedUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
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
    setUploadingFeatured(true);
    try {
      const result = await uploadImageFile(file);
      const derivedFromName = deriveImageAltFromUrl(file.name || result.filename, editing.title);
      await saveMediaItem(
        {
          id: makeId('media'),
          filename: result.filename || file.name,
          url: result.url,
          altText: editing.featuredImageAlt || derivedFromName || file.name,
          mimeType: result.mimeType || inferImageMimeType(result.filename || file.name, file.type),
          sizeBytes: result.sizeBytes || file.size,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      await onRefresh();
      updateEditing((prev) => ({
        ...prev,
        featuredImage: result.url!,
        featuredImageAlt:
          prev.featuredImageAlt?.trim() ||
          deriveImageAltFromUrl(file.name || result.filename || result.url, prev.title),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload featured image.');
    } finally {
      setUploadingFeatured(false);
      e.target.value = '';
    }
  };

  const handleAuthorAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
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
    setUploadingAvatar(true);
    try {
      const result = await uploadImageFile(file);
      await saveMediaItem(
        {
          id: makeId('media'),
          filename: result.filename || file.name,
          url: result.url,
          altText: editing.authorName ? `${editing.authorName} portrait` : file.name,
          mimeType: result.mimeType || inferImageMimeType(result.filename || file.name, file.type),
          sizeBytes: result.sizeBytes || file.size,
          uploadedBy: auth.currentUser.uid,
        },
        true
      );
      await onRefresh();
      updateEditing((prev) => ({
        ...prev,
        authorAvatar: result.url!,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload author avatar.');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleSaveAuthorToDirectory = async () => {
    if (!editing) return;
    const targetId = (editing.authorId || currentUserId).trim();
    const cleanName = (editing.authorName || '').trim();
    if (!cleanName) {
      setError('Author name is required before saving to the directory.');
      return;
    }
    setError(null);
    setSavedNotice(null);
    setSavingAuthorProfile(true);
    try {
      const existingAuthor = publicAuthors.find((a) => a.id === targetId);
      await syncPublicAuthor(
        {
          id: targetId,
          displayName: cleanName,
          bio: editing.authorBio || '',
          avatarUrl: editing.authorAvatar || '',
          roleLabel: existingAuthor?.roleLabel,
        },
        true
      );
      await onRefresh();
      setSavedNotice(`Saved "${cleanName}" to the Author Directory.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save author profile.');
    } finally {
      setSavingAuthorProfile(false);
    }
  };

  const performSave = async (
    overrideStatus?: ArticleStatus,
    opts?: { createAnother?: boolean }
  ) => {
    if (!editing) return;
    setError(null);
    setSavedNotice(null);

    if (!editing.title.trim()) {
      setError('Post title is required.');
      return;
    }
    if (!editing.authorName.trim()) {
      setError('Author name is required.');
      setShowAuthorEditor(true);
      return;
    }

    const nextStatus = overrideStatus ?? editing.status;
    const cleanSlug = slugify(editing.slug || editing.title) || makeId('review');
    const slugDuplicate = articles.find(
      (a) => a.id !== editing.id && a.slug.toLowerCase() === cleanSlug.toLowerCase()
    );
    if (slugDuplicate) {
      setError(
        `Duplicate URL slug detected: "/${cleanSlug}" is already assigned to "${slugDuplicate.title}". Please customize the slug.`
      );
      return;
    }

    const summaryText = (editing.summary || '').trim();
    const shortDesc = (editing.shortDescription || summaryText).trim().slice(0, 600);

    const { createdAt: _createdAt, updatedAt: _updatedAt, ...editableFields } = editing;
    const existingPublishedAt = formatArticleDateString(editing.publishedAt);
    const existingScheduledAt = formatArticleDateString(editing.scheduledAt);

    const cleanPayload: Article = {
      ...editableFields,
      authorId: (editing.authorId || currentUserId).trim(),
      authorName: editing.authorName.trim().slice(0, 120),
      authorBio: (editing.authorBio || '').trim().slice(0, 600),
      authorAvatar: (editing.authorAvatar || '').trim(),
      status: nextStatus,
      slug: cleanSlug,
      summary: summaryText,
      shortDescription: shortDesc,
      tags: tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12),
      specs: (editing.specs || []).filter((s) => s.label.trim() || s.value.trim()),
      pros: (editing.pros || []).map((p) => p.trim()).filter(Boolean),
      cons: (editing.cons || []).map((c) => c.trim()).filter(Boolean),
      faqs: (editing.faqs || []).filter((f) => f.question.trim() && f.answer.trim()),
      publishedAt:
        nextStatus === 'published' && !existingPublishedAt
          ? new Date().toISOString()
          : existingPublishedAt,
      scheduledAt: existingScheduledAt,
      bestPick: Boolean(editing.bestPick),
      featured: Boolean(editing.featured),
      pinned: Boolean(editing.pinned),
    };

    setSaving(true);
    try {
      await saveArticle(cleanPayload, isNew, { editorName: currentUserName });
      try {
        window.localStorage.removeItem(`${AUTOSAVE_PREFIX}${cleanPayload.id}`);
      } catch {
        // Ignore storage error
      }
      if (opts?.createAnother) {
        startCreate();
        setSavedNotice(
          `Saved "${cleanPayload.title}". Ready to write your next ${isReviewMode ? 'review' : 'article'}.`
        );
      } else {
        setEditing(cleanPayload);
        setIsNew(false);
        setIsDirty(false);
        setRecoveryDraft(null);
        setAutosaveStatus(null);
        setSavedNotice(
          nextStatus === 'published'
            ? 'Article published and revision saved.'
            : nextStatus === 'draft'
            ? 'Draft saved successfully.'
            : `Post saved (${nextStatus}).`
        );
      }
      try {
        await onRefresh();
      } catch (refreshErr) {
        console.warn('Dashboard refresh after article save failed:', refreshErr);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save post.';
      setError(msg);
      smoothScrollToTop();
    } finally {
      setSaving(false);
    }
  };

  performSaveRef.current = performSave;

  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (saving || pendingDelete || confirmLeaveDirty || confirmBulkDelete) return;
      const key = e.key.toLowerCase();
      if (key === 's' && !e.shiftKey) {
        e.preventDefault();
        void performSaveRef.current?.(editing.status === 'published' ? 'published' : 'draft');
      } else if (key === 'p' && e.shiftKey) {
        e.preventDefault();
        void performSaveRef.current?.('published');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, saving, pendingDelete, confirmLeaveDirty, confirmBulkDelete]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await performSave();
  };

  const handleOpenRevisions = async () => {
    if (!editing || isNew) return;
    setShowRevisions(true);
    setLoadingRevisions(true);
    try {
      const list = await fetchArticleRevisions(editing.id);
      setRevisions(list);
    } finally {
      setLoadingRevisions(false);
    }
  };

  const handleRestoreRevision = (rev: ArticleRevision) => {
    updateEditing((prev) => ({
      ...prev,
      title: rev.title || prev.title,
      slug: rev.slug || prev.slug,
      shortDescription: rev.shortDescription ?? prev.shortDescription,
      summary: rev.summary ?? prev.summary,
      content: rev.content || prev.content,
    }));
    setShowRevisions(false);
    setSavedNotice('Revision loaded into the editor. Save or Publish to persist changes.');
  };

  const handleApplyTemplate = (tpl: ArticleTemplate) => {
    if (!editing) return;
    updateEditing((prev) => ({
      ...prev,
      categorySlug: tpl.categorySlug || prev.categorySlug,
      summary: prev.summary || tpl.summaryTemplate || '',
      content: tpl.contentTemplate || prev.content,
      specs:
        tpl.specs && tpl.specs.length > 0 ? tpl.specs.map((s) => ({ ...s })) : prev.specs,
      faqs: tpl.faqs && tpl.faqs.length > 0 ? tpl.faqs.map((f) => ({ ...f })) : prev.faqs,
    }));
    setShowTemplateModal(false);
    setSavedNotice(`Applied "${tpl.name}" structure.`);
  };

  const handleSaveAsTemplate = async () => {
    if (!editing) return;
    if (!templateName.trim()) {
      setError('Please enter a template name.');
      return;
    }
    setSavingTemplate(true);
    setError(null);
    try {
      const tpl: ArticleTemplate = {
        id: makeId('tpl'),
        name: templateName.trim(),
        description: templateDesc.trim() || `Template created from "${editing.title || 'article'}"`,
        categorySlug: editing.categorySlug,
        summaryTemplate: editing.summary || '',
        contentTemplate: editing.content || '<p></p>',
        specs: (editing.specs || []).filter((s) => s.label.trim() || s.value.trim()),
        faqs: (editing.faqs || []).filter((f) => f.question.trim() || f.answer.trim()),
        createdBy: currentUserId,
      };
      await saveArticleTemplate(tpl, true);
      const updated = await fetchArticleTemplates();
      setTemplates(updated);
      setTemplateName('');
      setTemplateDesc('');
      setShowTemplateModal(false);
      setSavedNotice(`Saved reusable template "${tpl.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save template.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (tpl: ArticleTemplate) => {
    try {
      await deleteArticleTemplateById(tpl.id, tpl.name);
      const updated = await fetchArticleTemplates();
      setTemplates(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove template.');
    }
  };

  const handleQuickStatus = async (art: Article, nextStatus: ArticleStatus) => {
    setError(null);
    const { createdAt: _createdAt, updatedAt: _updatedAt, ...restArt } = art;
    const existingPublishedAt = formatArticleDateString(art.publishedAt);
    try {
      await saveArticle(
        {
          ...restArt,
          status: nextStatus,
          publishedAt:
            nextStatus === 'published'
              ? existingPublishedAt || new Date().toISOString()
              : existingPublishedAt,
          scheduledAt: formatArticleDateString(art.scheduledAt),
        },
        false
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update post status.');
    }
  };

  const handleDuplicate = async (art: Article) => {
    setError(null);
    setSavedNotice(null);
    const copyId = makeId('art');
    const { createdAt: _createdAt, updatedAt: _updatedAt, ...restArt } = art;
    const copyPayload: Article = {
      ...restArt,
      id: copyId,
      title: `${art.title} (Copy)`,
      slug: slugify(`${art.slug || art.title}-copy-${copyId.slice(-4)}`),
      status: 'draft',
      publishedAt: '',
      scheduledAt: '',
      bestPick: false,
      featured: false,
      pinned: false,
      authorId: currentUserId,
    };
    try {
      await saveArticle(copyPayload, true);
      await onRefresh();
      setSavedNotice(`Duplicated "${art.title}" as a draft.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to duplicate post.');
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const art = pendingDelete;
    setDeleting(true);
    setError(null);
    setSavedNotice(null);
    try {
      await deleteArticleById(art);
      await onRefresh();
      if (editing?.id === art.id) {
        setEditing(null);
        setIsDirty(false);
      }
      setPendingDelete(null);
      setSavedNotice(`Deleted "${art.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete post.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkStatus = async (status: ArticleStatus) => {
    const targets = articles.filter((a) => selectedIds.includes(a.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    setError(null);
    try {
      await bulkUpdateArticlesStatus(targets, status);
      await onRefresh();
      setSavedNotice(`Updated ${targets.length} posts to "${status}".`);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk update failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const executeBulkDelete = async () => {
    const targets = articles.filter((a) => selectedIds.includes(a.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    setError(null);
    try {
      await bulkDeleteArticles(targets);
      await onRefresh();
      setSavedNotice(`Deleted ${targets.length} posts.`);
      setSelectedIds([]);
      setConfirmBulkDelete(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk deletion failed.');
      setConfirmBulkDelete(false);
    } finally {
      setBulkBusy(false);
    }
  };

  const insertInternalLink = (url: string, label: string, itemKey?: string) => {
    if (!editing) return;
    if (editorHandleRef.current) {
      const mode = editorHandleRef.current.insertLink(url, label, 'dofollow');
      setIsDirty(true);
      setSavedNotice(
        mode === 'selection'
          ? `Linked selected text to "${label}".`
          : mode === 'cursor'
          ? `Inserted link to "${label}" at cursor.`
          : `Added link to "${label}" at the end of the article.`
      );
    } else {
      const safeLabel = label
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const safeUrl = url.replace(/"/g, '&quot;');
      const addition = `<p>Related: <a href="${safeUrl}">${safeLabel}</a></p>`;
      updateEditing((prev) => ({
        ...prev,
        content: `${prev.content || ''}${addition}`,
      }));
      setSavedNotice(`Inserted internal link to "${label}" in article content.`);
    }
    if (itemKey) {
      setRecentlyInsertedKey(itemKey);
      window.setTimeout(() => {
        setRecentlyInsertedKey((cur) => (cur === itemKey ? null : cur));
      }, 1800);
    }
  };

  const copyLinkUrl = (url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedUrl(url);
    window.setTimeout(() => setCopiedUrl(null), 1500);
  };

  if (editing) {
    const slugPrefix = `/${editing.categorySlug}${
      editing.subcategorySlug ? `/${editing.subcategorySlug}` : ''
    }/`;
    const previewUrl = getArticleUrl(editing);
    const normalizedSlug = slugify(editing.slug || '');
    const slugConflict = normalizedSlug
      ? articles.find(
          (a) => a.id !== editing.id && a.slug.toLowerCase() === normalizedSlug.toLowerCase()
        )
      : undefined;

    const metaTitleVal = editing.seoTitle || '';
    const metaDescVal = editing.metaDescription || '';
    const focusKw = (editing.focusKeywords || '').trim().toLowerCase();
    const focusKwSlug = slugify(focusKw);
    const plainBody = stripHtmlText(editing.content || '').toLowerCase();

    const seoChecks = [
      {
        label: 'In the SEO title',
        passed: Boolean(focusKw && (metaTitleVal || editing.title).toLowerCase().includes(focusKw)),
      },
      {
        label: 'In the meta description',
        passed: Boolean(
          focusKw &&
            (metaDescVal || editing.summary || editing.shortDescription)
              .toLowerCase()
              .includes(focusKw)
        ),
      },
      {
        label: 'In the URL slug',
        passed: Boolean(focusKwSlug && (editing.slug || '').toLowerCase().includes(focusKwSlug)),
      },
      {
        label: 'In the article',
        passed: Boolean(focusKw && plainBody.includes(focusKw)),
      },
    ];

    const editingTags = tagsInput
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const reviewByProductId = new Map<string, Article>();
    articles.forEach((a) => {
      if (a.productId && a.id !== editing.id) {
        const existing = reviewByProductId.get(a.productId);
        if (!existing || (existing.status !== 'published' && a.status === 'published')) {
          reviewByProductId.set(a.productId, a);
        }
      }
    });

    type InternalLinkCandidate = {
      key: string;
      kind: 'review' | 'blog' | 'product';
      title: string;
      subtitle: string;
      url: string;
      badge: string;
      status?: ArticleStatus;
      score: number;
    };

    const q = internalLinkQuery.trim().toLowerCase();
    const editingTagsLower = new Set(editingTags);

    const articleCandidates: InternalLinkCandidate[] = articles
      .filter((a) => a.id !== editing.id)
      .map((a) => {
        const isRev = isProductReviewArticle(a);
        const kind: 'review' | 'blog' = isRev ? 'review' : 'blog';
        const url = getArticleUrl(a);
        let score = a.status === 'published' ? 2 : 0;
        if (a.categorySlug === editing.categorySlug) score += 3;
        if (editing.subcategorySlug && a.subcategorySlug === editing.subcategorySlug) score += 4;
        (a.tags || []).forEach((t) => {
          if (editingTagsLower.has(t.toLowerCase())) score += 2;
        });
        return {
          key: `art-${a.id}`,
          kind,
          title: a.title || 'Untitled',
          subtitle: a.subcategorySlug
            ? `${a.categorySlug} / ${a.subcategorySlug}`
            : a.categorySlug || '',
          url,
          badge: isRev ? 'Review' : 'Blog',
          status: a.status,
          score,
          searchText: `${a.title} ${a.slug} ${a.productName || ''} ${a.categorySlug} ${a.subcategorySlug || ''} ${(a.tags || []).join(' ')}`.toLowerCase(),
        };
      })
      .filter((item) => {
        if (internalLinkFilter === 'reviews' && item.kind !== 'review') return false;
        if (internalLinkFilter === 'blog' && item.kind !== 'blog') return false;
        if (internalLinkFilter === 'products') return false;
        if (q) return item.searchText.includes(q);
        return true;
      })
      .sort((a, b) => b.score - a.score);

    const productCandidates: InternalLinkCandidate[] = products
      .map((p) => {
        const linkedReview = reviewByProductId.get(p.id);
        const catUrl = p.subcategorySlug
          ? `/${p.categorySlug}/${p.subcategorySlug}`
          : `/${p.categorySlug}`;
        const url = linkedReview ? getArticleUrl(linkedReview) : catUrl;
        let score = linkedReview ? 3 : 1;
        if (p.categorySlug === editing.categorySlug) score += 3;
        if (editing.subcategorySlug && p.subcategorySlug === editing.subcategorySlug) score += 3;
        if (p.id === editing.productId) score -= 5;
        return {
          key: `prod-${p.id}`,
          kind: 'product' as const,
          title: p.name,
          subtitle: linkedReview
            ? `Links to review: ${linkedReview.title}`
            : `${p.brand ? `${p.brand} · ` : ''}Category page`,
          url,
          badge: linkedReview ? 'Product · Review' : 'Product · Category',
          status: linkedReview?.status,
          score,
          searchText: `${p.name} ${p.brand || ''} ${p.categorySlug} ${p.subcategorySlug || ''} ${linkedReview?.title || ''} ${linkedReview?.slug || ''}`.toLowerCase(),
        };
      })
      .filter((item) => {
        if (internalLinkFilter === 'reviews' || internalLinkFilter === 'blog') return false;
        if (q) return item.searchText.includes(q);
        return true;
      })
      .sort((a, b) => b.score - a.score);

    const internalLinkResults: InternalLinkCandidate[] = q
      ? [...articleCandidates, ...productCandidates]
          .sort((a, b) => b.score - a.score)
          .slice(0, 15)
      : internalLinkFilter === 'products'
      ? productCandidates.slice(0, 12)
      : internalLinkFilter === 'reviews' || internalLinkFilter === 'blog'
      ? articleCandidates.slice(0, 12)
      : [
          ...articleCandidates.filter((a) => a.score > 2).slice(0, 4),
          ...productCandidates.filter((p) => p.score > 1).slice(0, 3),
        ].slice(0, 7);

    const displayedInternalLinks: InternalLinkCandidate[] =
      !q && internalLinkResults.length === 0
        ? [...articleCandidates.slice(0, 4), ...productCandidates.slice(0, 3)]
        : internalLinkResults;

    const plainBodyWords = stripHtmlText(editing.content || '')
      .split(/\s+/)
      .filter(Boolean).length;
    const metaDescLen = (editing.metaDescription || '').trim().length;
    const readinessChecks = [
      { label: 'Title added', ok: editing.title.trim().length >= 5 },
      { label: 'URL slug set', ok: (editing.slug || slugify(editing.title)).trim().length > 0 },
      { label: 'Featured image', ok: (editing.featuredImage || '').trim().length > 0 },
      { label: 'Image alt text', ok: (editing.featuredImageAlt || '').trim().length > 0 },
      {
        label: `Meta description (${metaDescLen}/160)`,
        ok: metaDescLen >= 110 && metaDescLen <= 165,
      },
      { label: `Body copy (${plainBodyWords} words)`, ok: plainBodyWords >= 250 },
    ];
    const readinessPassed = readinessChecks.filter((c) => c.ok).length;

    return (
      <form
        onSubmit={handleSave}
        className={`mx-auto space-y-8 pb-20 pt-1 transition-[max-width] duration-200 ${
          splitPreview ? 'max-w-[1600px]' : 'max-w-6xl'
        }`}
      >
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#EAE0D6]">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                if (isDirty) {
                  setConfirmLeaveDirty(true);
                } else {
                  setEditing(null);
                }
              }}
              className="inline-flex items-center gap-2 text-sm text-[#5E5751] hover:text-[#34312F] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{isReviewMode ? 'All reviews' : 'All blog posts'}</span>
            </button>

            <ReadingTimeBadge article={editing} size="xs" showWordCount />

            <button
              type="button"
              onClick={() => setShowReadinessDetails((v) => !v)}
              aria-expanded={showReadinessDetails}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                readinessPassed === readinessChecks.length
                  ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                  : 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]'
              }`}
            >
              {readinessPassed === readinessChecks.length ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <AlertTriangle className="w-3 h-3" />
              )}
              <span className="tabular-nums">
                {readinessPassed}/{readinessChecks.length} Ready
              </span>
            </button>

            {autosaveStatus && (
              <span className="text-[11px] text-[#8C715B] inline-flex items-center gap-1.5">
                <Clock className="w-3 h-3" />
                <span>{autosaveStatus}</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#E6DCD4] hover:border-[#C9A98F] text-xs font-medium text-[#34312F] transition-colors cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-[#8C715B]" />
              <span>Templates</span>
            </button>

            {!isNew && (
              <button
                type="button"
                onClick={handleOpenRevisions}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#E6DCD4] hover:border-[#C9A98F] text-xs font-medium text-[#34312F] transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-[#8C715B]" />
                <span>Revisions</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSplitPreview((v) => !v)}
              aria-pressed={splitPreview}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                splitPreview
                  ? 'bg-[#F4E8E5] border-[#A56572]/60 text-[#A56572]'
                  : 'bg-white border-[#E6DCD4] hover:border-[#C9A98F] text-[#34312F]'
              }`}
            >
              <Columns2 className={`w-3.5 h-3.5 ${splitPreview ? 'text-[#A56572]' : 'text-[#8C715B]'}`} />
              <span>{splitPreview ? 'Hide Split' : 'Split Preview'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPreview(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#E6DCD4] hover:border-[#C9A98F] text-xs font-medium text-[#34312F] transition-colors cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-[#8C715B]" />
              <span>Preview</span>
            </button>

            {!isNew && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#E6DCD4] hover:border-[#C9A98F] text-xs font-medium text-[#34312F] transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#7B736C]" />
                <span>Live</span>
              </a>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={() => performSave('draft')}
              title="Save draft (Ctrl/Cmd + S)"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:bg-[#FAF6F2] text-xs font-medium text-[#34312F] disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Draft</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() =>
                performSave(editing.status === 'published' ? 'published' : 'draft', {
                  createAnother: true,
                })
              }
              title="Save current post and open a blank draft"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-xs font-medium text-[#34312F] disabled:opacity-60 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#A56572]" />
              <span>Save &amp; New</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => performSave('published')}
              title="Publish post (Ctrl/Cmd + Shift + P)"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-xs font-medium text-white disabled:opacity-60 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Publish'}</span>
            </button>

            {!isNew && (
              <button
                type="button"
                onClick={() => setPendingDelete(editing)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#F1D5D5] hover:bg-[#FDF2F2] text-xs font-medium text-[#B84A4A] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Expandable Pre-Publish Readiness Checklist */}
        {showReadinessDetails && (
          <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {readinessChecks.map((check) => (
                <span
                  key={check.label}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
                    check.ok
                      ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                      : 'bg-[#FAF7F4] border-[#DFD5CA] text-[#6B645E]'
                  }`}
                >
                  {check.ok ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : (
                    <Circle className="w-3 h-3 text-[#B6ACA2]" />
                  )}
                  <span>{check.label}</span>
                </span>
              ))}
            </div>
            <span className="text-[11px] text-[#8C715B] whitespace-nowrap shrink-0">
              Shortcuts: Ctrl/Cmd+S save · Ctrl/Cmd+Shift+P publish
            </span>
          </div>
        )}

        {/* Recovery Banner from Local Autosave */}
        {recoveryDraft && (
          <div className="p-4 bg-[#FFFBF2] border border-[#EAD7B1] rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B4F1D]">
            <span>
              Unsaved local edits from {formatTimeHm(recoveryDraft.savedAt)} were recovered for this
              post.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(recoveryDraft.article);
                  setTagsInput(recoveryDraft.tagsInput || '');
                  setIsDirty(true);
                  setRecoveryDraft(null);
                  setSavedNotice('Recovered local autosave into editor.');
                }}
                className="px-3.5 py-1.5 rounded-full bg-[#34312F] text-white font-medium cursor-pointer"
              >
                Restore Draft
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.localStorage.removeItem(`${AUTOSAVE_PREFIX}${editing.id}`);
                  } catch {
                    // Ignore
                  }
                  setRecoveryDraft(null);
                }}
                className="px-3 py-1.5 rounded-full border border-[#DFC99B] bg-white cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-2xl text-xs text-[#9E3535]">
            {error}
          </div>
        )}
        {savedNotice && (
          <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-2xl text-xs text-[#2D5F36]">
            {savedNotice}
          </div>
        )}

        {/* Two-Column Studio Workspace (+ optional live side-by-side preview) */}
        <div className={splitPreview ? 'grid grid-cols-1 xl:grid-cols-12 gap-8 items-start' : ''}>
          <div className={splitPreview ? 'xl:col-span-6 min-w-0' : ''}>
            <div
              className={`grid grid-cols-1 gap-8 ${
                splitPreview ? 'space-y-8' : 'lg:grid-cols-12 lg:gap-12 items-start'
              }`}
            >
              {/* Left Main Column */}
              <div className={`${splitPreview ? '' : 'lg:col-span-8 '}space-y-8 min-w-0`}>
            {/* Large Editorial Title */}
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#A56572] font-medium mb-3">
                {isReviewMode ? 'Review Headline' : 'Story Headline'}
              </p>
              <input
                type="text"
                required
                value={editing.title}
                onChange={(e) => {
                  const title = e.target.value;
                  updateEditing((prev) => ({
                    ...prev,
                    title,
                    slug: isNew ? slugify(title) : prev.slug,
                  }));
                }}
                placeholder="Write review or article title..."
                aria-label="Post title"
                className="w-full font-serif text-3xl sm:text-[2.75rem] font-semibold text-[#34312F] leading-[1.12] tracking-[-0.02em] bg-transparent border-0 border-b border-[#EAE0D6] focus:border-[#A56572]/60 pb-4 focus:outline-none transition-colors placeholder:text-[#C5BBB2]"
              />
            </div>

            {/* URL Slug Bar */}
            <div className="space-y-1.5 -mt-2">
              <div
                className={`bg-white border rounded-full px-4 py-2.5 flex items-center gap-0 shadow-2xs ${
                  slugConflict ? 'border-amber-500' : 'border-[#E6DCD4]'
                }`}
              >
                <span className="text-xs text-[#8C715B] shrink-0 font-mono truncate max-w-[45%]">
                  {slugPrefix}
                </span>
                <input
                  type="text"
                  value={editing.slug}
                  onChange={(e) => {
                    const val = e.target.value
                      .toLowerCase()
                      .replace(/\s+/g, '-')
                      .replace(/[^a-z0-9-]+/g, '')
                      .replace(/--+/g, '-');
                    updateEditing((prev) => ({ ...prev, slug: val }));
                  }}
                  onBlur={() =>
                    updateEditing((prev) => ({ ...prev, slug: slugify(prev.slug) || prev.slug }))
                  }
                  placeholder="post-url-slug"
                  aria-label="URL slug"
                  className="flex-1 min-w-0 text-xs text-[#34312F] font-mono bg-transparent focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateEditing((prev) => ({
                      ...prev,
                      slug: slugify(prev.title) || prev.slug,
                    }))
                  }
                  title="Regenerate slug from title"
                  aria-label="Regenerate slug from title"
                  className="p-1.5 rounded-full hover:bg-[#FAF6F2] text-[#7B736C] hover:text-[#A56572] transition-colors cursor-pointer shrink-0 ml-1"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {slugConflict && (
                <p className="text-xs text-amber-800 flex items-center gap-1.5 px-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Duplicate slug: already used by &ldquo;{slugConflict.title}&rdquo;.
                  </span>
                </p>
              )}
            </div>

            {/* Summary */}
            <div>
              <label className="block text-[11px] uppercase tracking-[0.16em] font-medium text-[#7B736C] mb-2.5">
                Excerpt &amp; Summary
              </label>
              <textarea
                rows={3}
                value={editing.summary || ''}
                onChange={(e) => updateEditing((prev) => ({ ...prev, summary: e.target.value }))}
                placeholder="Concise quick summary shown in cards and Quick Summary box..."
                className="w-full bg-white border border-[#E5DBD1] rounded-3xl px-5 py-4 text-[15px] text-[#34312F] leading-[1.7] focus:outline-none focus:border-[#A56572] transition-colors"
              />
            </div>

            {/* Visual WYSIWYG Article Editor */}
            <div>
              <label className="block text-[11px] uppercase tracking-[0.16em] font-medium text-[#7B736C] mb-2.5">
                Article Body
              </label>
              <RichTextEditor
                key={editing.id}
                value={editing.content}
                onChange={(content) => updateEditing((prev) => ({ ...prev, content }))}
                mediaItems={mediaItems}
                onMediaUploaded={onRefresh}
                editorHandleRef={editorHandleRef}
              />
              <p className="mt-3 text-xs tracking-[0.01em] text-[#8A8078]">
                Heading 2 and Heading 3 blocks automatically generate the article Table of Contents.
              </p>
            </div>

            {/* FAQ Card */}
            <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 sm:p-8 space-y-6">
              <div>
                <h2 className="font-serif text-2xl font-semibold text-[#34312F] tracking-[-0.01em]">
                  FAQ
                </h2>
                <p className="text-[13px] text-[#7B736C] leading-relaxed mt-1">
                  Shown at the end of the review and added to search results as FAQ schema.
                </p>
              </div>

              <div className="space-y-4">
                {(editing.faqs || []).map((faq, idx) => (
                  <div
                    key={idx}
                    className="bg-[#FAF7F4]/70 border border-[#EAE1D8] rounded-2xl p-5 space-y-3"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs font-medium text-[#7B736C] tabular-nums w-5 shrink-0">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        placeholder="Question"
                        value={faq.question}
                        onChange={(e) => {
                          const next = [...(editing.faqs || [])];
                          next[idx] = { ...faq, question: e.target.value };
                          updateEditing((prev) => ({ ...prev, faqs: next }));
                        }}
                        className="flex-1 px-4 py-2 bg-white border border-[#E6DCD4] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = (editing.faqs || []).filter((_, i) => i !== idx);
                          updateEditing((prev) => ({
                            ...prev,
                            faqs: next.length > 0 ? next : [{ question: '', answer: '' }],
                          }));
                        }}
                        aria-label={`Remove question ${idx + 1}`}
                        className="p-1.5 rounded-full text-[#8A8078] hover:text-[#B84A4A] hover:bg-white transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="pl-7">
                      <textarea
                        rows={2}
                        placeholder="Answer"
                        value={faq.answer}
                        onChange={(e) => {
                          const next = [...(editing.faqs || [])];
                          next[idx] = { ...faq, answer: e.target.value };
                          updateEditing((prev) => ({ ...prev, faqs: next }));
                        }}
                        className="w-full px-4 py-2.5 bg-white border border-[#E6DCD4] rounded-2xl text-sm text-[#34312F] leading-relaxed focus:outline-none focus:border-[#A56572]"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  updateEditing((prev) => ({
                    ...prev,
                    faqs: [...(prev.faqs || []), { question: '', answer: '' }],
                  }))
                }
                className="w-full py-2.5 rounded-full bg-[#F4E8E5] hover:bg-[#ECD9D4] text-[#7D4652] text-sm font-medium transition-colors cursor-pointer"
              >
                + Add question
              </button>
            </section>
          </div>

          {/* Right Sidebar */}
          <aside className={`${splitPreview ? '' : 'lg:col-span-4 '}space-y-6`}>
            {/* 1. Publishing Card */}
            <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 sm:p-7 space-y-5">
              <h2 className="font-serif text-[22px] font-semibold text-[#34312F] tracking-[-0.01em]">
                Publishing
              </h2>

              {/* Segmented Draft / Schedule / Publish / Unpublished */}
              <div className="grid grid-cols-2 gap-1.5 bg-[#F5EFEA] p-1 rounded-2xl">
                <button
                  type="button"
                  onClick={() => updateEditing((prev) => ({ ...prev, status: 'draft' }))}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    editing.status === 'draft'
                      ? 'bg-white text-[#34312F] shadow-2xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  <FileEdit className="w-3.5 h-3.5" />
                  <span>Draft</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateEditing((prev) => ({ ...prev, status: 'scheduled' }))}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    editing.status === 'scheduled'
                      ? 'bg-white text-[#34312F] shadow-2xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Scheduled</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateEditing((prev) => ({ ...prev, status: 'published' }))}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    editing.status === 'published'
                      ? 'bg-white text-[#34312F] shadow-2xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Published</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateEditing((prev) => ({ ...prev, status: 'unpublished' }))}
                  className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    editing.status === 'unpublished'
                      ? 'bg-white text-[#34312F] shadow-2xs'
                      : 'text-[#6B645E] hover:text-[#34312F]'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Unpublished</span>
                </button>
              </div>

              {editing.status === 'scheduled' && (
                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                    Scheduled date &amp; time
                  </label>
                  <input
                    type="datetime-local"
                    value={
                      editing.scheduledAt
                        ? formatArticleDateString(editing.scheduledAt).slice(0, 16)
                        : ''
                    }
                    onChange={(e) =>
                      updateEditing((prev) => ({ ...prev, scheduledAt: e.target.value }))
                    }
                    className="w-full px-4 py-2 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Publication date
                </label>
                <div className="relative">
                  <input
                    type="date"
                    value={
                      editing.publishedAt
                        ? formatArticleDateString(editing.publishedAt).slice(0, 10)
                        : ''
                    }
                    onChange={(e) =>
                      updateEditing((prev) => ({ ...prev, publishedAt: e.target.value }))
                    }
                    className="w-full px-4 py-2 border border-[#E6DCD4] rounded-full text-sm text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                  />
                  <Calendar className="w-3.5 h-3.5 text-[#8C715B] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-3.5 py-2.5 text-xs text-[#6B645E]">
                {editing.status === 'published'
                  ? 'Live on the website and included in sitemaps.'
                  : editing.status === 'scheduled'
                  ? `Scheduled for ${
                      editing.scheduledAt
                        ? formatArticleDateString(editing.scheduledAt).replace('T', ' ').slice(0, 16)
                        : 'a future date'
                    }.`
                  : editing.status === 'unpublished'
                  ? 'Taken offline cleanly and excluded from public feeds.'
                  : 'Saved as a draft. Only editorial staff can view it.'}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => performSave('draft')}
                  className="py-2.5 rounded-full border border-[#DFD5CA] hover:bg-[#FAF7F4] text-[#34312F] text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
                >
                  Save Draft
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="py-2.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editing.status === 'published' ? 'Update Live' : 'Save Status'}
                </button>
              </div>
              {error && (
                <p className="text-[11px] text-[#9E3535] bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl px-3 py-2 break-words">
                  {error}
                </p>
              )}
            </section>

            {/* 2. Details, Taxonomy, Featured & Author */}
            <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 sm:p-7 space-y-5">
              <h2 className="font-serif text-[22px] font-semibold text-[#34312F] tracking-[-0.01em]">
                Details
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                    Category
                  </label>
                  <select
                    value={editing.categorySlug}
                    onChange={(e) =>
                      updateEditing((prev) => ({
                        ...prev,
                        categorySlug: e.target.value,
                        subcategorySlug: '',
                      }))
                    }
                    className="w-full px-3.5 py-2 bg-white border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  >
                    {editing.categorySlug &&
                      !mainCategories.some((c) => c.slug === editing.categorySlug) && (
                        <option value={editing.categorySlug}>
                          {editing.categorySlug}
                        </option>
                      )}
                    {mainCategories.map((c) => (
                      <option key={c.id} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                    Subcategory
                  </label>
                  <select
                    value={editing.subcategorySlug || ''}
                    onChange={(e) =>
                      updateEditing((prev) => ({ ...prev, subcategorySlug: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 bg-white border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  >
                    <option value="">None</option>
                    {subCategoriesFor(editing.categorySlug).map((sub) => (
                      <option key={sub.id} value={sub.slug}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Tags (comma separated)
                </label>
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => {
                    setTagsInput(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Skincare, Quiet Luxury, Gift Edit"
                  className="w-full px-3.5 py-2 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Featured image
                </label>
                <div className="relative aspect-[16/10] rounded-2xl border border-[#E6DCD4] bg-[#FAF7F4] overflow-hidden mb-2.5 group">
                  {editing.featuredImage ? (
                    <EditorialImage
                      src={editing.featuredImage}
                      alt={resolveFeaturedImageAlt(editing.featuredImageAlt, editing.featuredImage, editing.title)}
                      fallbackTitle={editing.title || 'Featured image'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-xs text-[#8C715B] gap-1.5">
                      <ImagePlus className="w-5 h-5" />
                      <span>Upload featured photo</span>
                    </div>
                  )}
                  <label className="absolute inset-0 bg-[#34312F]/0 group-hover:bg-[#34312F]/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all cursor-pointer">
                    <span className="px-3.5 py-1.5 rounded-full bg-white text-[#34312F] text-xs font-medium shadow-xs">
                      {uploadingFeatured ? 'Uploading...' : 'Replace photo'}
                    </span>
                    <input
                      type="file"
                      accept={IMAGE_FILE_INPUT_ACCEPT}
                      onChange={handleFeaturedUpload}
                      disabled={uploadingFeatured}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2 mb-2">
                  <input
                    type="text"
                    value={editing.featuredImage || ''}
                    onChange={(e) =>
                      updateEditing((prev) => ({ ...prev, featuredImage: e.target.value }))
                    }
                    placeholder="/uploads/... or https://..."
                    className="flex-1 min-w-0 px-3.5 py-1.5 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  />
                  <button
                    type="button"
                    onClick={() => updateEditing((prev) => ({ ...prev, featuredImage: '' }))}
                    title="Remove featured image"
                    aria-label="Remove featured image"
                    className="p-1.5 rounded-full text-[#7B736C] hover:text-[#B84A4A] hover:bg-[#FDF2F2] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {Boolean(editing.featuredImage && /\.png(?:$|[?#])/i.test(editing.featuredImage.trim())) && (
                  <p className="mb-2 text-[11px] leading-snug text-[#8C5B18] bg-[#FDF6E9] border border-[#F0DEC0] rounded-lg px-2.5 py-1.5">
                    PNG detected — WebP or JPG loads faster and improves social share previews.
                  </p>
                )}

                <input
                  type="text"
                  value={editing.featuredImageAlt || ''}
                  onChange={(e) =>
                    updateEditing((prev) => ({ ...prev, featuredImageAlt: e.target.value }))
                  }
                  placeholder={
                    deriveImageAltFromUrl(editing.featuredImage) ||
                    'Featured image alt text (auto-uses image name if blank)'
                  }
                  className="w-full px-3.5 py-1.5 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />

                {mediaItems.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      const picked = mediaItems.find((m) => m.url === e.target.value);
                      if (picked) {
                        updateEditing((prev) => ({
                          ...prev,
                          featuredImage: picked.url,
                          featuredImageAlt:
                            prev.featuredImageAlt?.trim() ||
                            picked.altText?.trim() ||
                            deriveImageAltFromUrl(picked.filename || picked.url, prev.title),
                        }));
                      }
                    }}
                    className="mt-2 w-full px-3.5 py-1.5 bg-[#FAF7F4] border border-[#E6DCD4] rounded-full text-xs text-[#5E5751]"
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

              {isReviewMode && (
                <div>
                  <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                    Related catalog product
                  </label>
                  <select
                    value={editing.productId || ''}
                    onChange={(e) => {
                      const p = products.find((item) => item.id === e.target.value);
                      updateEditing((prev) => ({
                        ...prev,
                        productId: p?.id || '',
                        productName: p?.name || '',
                        amazonUrl: p?.amazonUrl || prev.amazonUrl,
                        affiliateLinkId: p?.affiliateLinkId || prev.affiliateLinkId,
                        productRating: p?.rating ?? prev.productRating,
                        featuredImage: prev.featuredImage || p?.image || '',
                      }));
                    }}
                    className="w-full px-4 py-2 bg-white border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                  >
                    <option value="">None / Editorial Essay</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="col-span-2">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="block text-xs font-medium text-[#5E5751]">
                        Author
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowAuthorEditor((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A56572] hover:text-[#8E4F5C] cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{showAuthorEditor ? 'Done editing' : 'Edit details'}</span>
                      </button>
                    </div>
                    {role === 'super_admin' || role === 'editor' ? (
                      <select
                        value={editing.authorId || currentUserId}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__custom__') {
                            const isExistingOption = authorOptions.some(
                              (a) => a.id === editing.authorId
                            );
                            updateEditing((prev) => ({
                              ...prev,
                              authorId: isExistingOption ? makeId('author') : prev.authorId || makeId('author'),
                              authorName: isExistingOption ? '' : prev.authorName,
                              authorBio: isExistingOption ? '' : prev.authorBio,
                              authorAvatar: isExistingOption ? '' : prev.authorAvatar,
                            }));
                            setShowAuthorEditor(true);
                            return;
                          }
                          const chosen = authorOptions.find((a) => a.id === val);
                          if (chosen) {
                            updateEditing((prev) => ({
                              ...prev,
                              authorId: chosen.id,
                              authorName: chosen.displayName,
                              authorBio: chosen.bio,
                              authorAvatar: chosen.avatarUrl,
                            }));
                          }
                        }}
                        className="w-full px-3.5 py-2 bg-white border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      >
                        {!authorOptions.some((a) => a.id === editing.authorId) && (
                          <option value={editing.authorId || '__custom__'}>
                            {editing.authorName ? `${editing.authorName} (Custom)` : 'Custom Author'}
                          </option>
                        )}
                        {authorOptions.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.displayName}
                          </option>
                        ))}
                        <option value="__custom__">+ Custom / Guest Author...</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={editing.authorName}
                        onChange={(e) =>
                          updateEditing((prev) => ({ ...prev, authorName: e.target.value }))
                        }
                        placeholder="Author display name"
                        className="w-full px-3.5 py-2 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                      Rating (private)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="5"
                      value={editing.productRating ?? 4.8}
                      onChange={(e) =>
                        updateEditing((prev) => ({
                          ...prev,
                          productRating: Number(e.target.value),
                          ratingVerified: true,
                        }))
                      }
                      className="w-full px-3.5 py-2 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] tabular-nums focus:outline-none focus:border-[#A56572]"
                    />
                  </div>
                </div>

                {showAuthorEditor && (
                  <div className="p-3.5 bg-[#FAF7F4] border border-[#E6DCD4] rounded-xl space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-[#EDE3DA] border border-[#DFD5CA] overflow-hidden flex items-center justify-center shrink-0">
                        {editing.authorAvatar ? (() => {
                          const avatarAttrs = buildResponsiveImageAttrs(editing.authorAvatar, '40px', [80, 160]);
                          return (
                            <img
                              src={avatarAttrs.src}
                              srcSet={avatarAttrs.srcSet}
                              sizes={avatarAttrs.sizes}
                              alt={editing.authorName || 'Author avatar'}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          );
                        })() : (
                          <User className="w-4 h-4 text-[#8C715B]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#34312F] truncate">
                          {editing.authorName || 'Custom Author'}
                        </p>
                        <p className="text-[11px] text-[#7B736C]">
                          Customize author profile for this post
                        </p>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
                        Author Name *
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={editing.authorName}
                        onChange={(e) =>
                          updateEditing((prev) => ({ ...prev, authorName: e.target.value }))
                        }
                        placeholder="e.g. Elena Vance"
                        className="w-full px-3.5 py-2 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[11px] font-medium text-[#5E5751]">
                          Author Bio
                        </label>
                        <span className="text-[10px] text-[#8A827B] tabular-nums">
                          {(editing.authorBio || '').length}/600
                        </span>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={600}
                        value={editing.authorBio || ''}
                        onChange={(e) =>
                          updateEditing((prev) => ({ ...prev, authorBio: e.target.value }))
                        }
                        placeholder="Short editorial bio shown at the bottom of the article..."
                        className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[#5E5751]">
                        Author Avatar Image
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={editing.authorAvatar || ''}
                          onChange={(e) =>
                            updateEditing((prev) => ({ ...prev, authorAvatar: e.target.value }))
                          }
                          placeholder="https://... or upload image"
                          className="flex-1 min-w-0 px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                        />
                        <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[11px] font-medium text-[#34312F] cursor-pointer shrink-0">
                          <ImagePlus className="w-3.5 h-3.5 text-[#A56572]" />
                          <span>{uploadingAvatar ? 'Uploading...' : 'Upload'}</span>
                          <input
                            type="file"
                            accept={IMAGE_FILE_INPUT_ACCEPT}
                            onChange={handleAuthorAvatarUpload}
                            disabled={uploadingAvatar}
                            className="hidden"
                          />
                        </label>
                      </div>
                      {mediaItems.length > 0 && (
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) {
                              updateEditing((prev) => ({ ...prev, authorAvatar: e.target.value }));
                            }
                          }}
                          className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-full text-[11px] text-[#5E5751]"
                        >
                          <option value="">Or choose avatar from Media Library...</option>
                          {mediaItems.map((m) => (
                            <option key={m.id} value={m.url}>
                              {m.filename}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {(role === 'super_admin' ||
                      role === 'editor' ||
                      (editing.authorId || currentUserId) === currentUserId) && (
                      <div className="pt-1 flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[#7B736C]">
                          Reuse this author across posts
                        </span>
                        <button
                          type="button"
                          disabled={savingAuthorProfile || !editing.authorName.trim()}
                          onClick={handleSaveAuthorToDirectory}
                          className="px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-[11px] font-medium text-[#34312F] disabled:opacity-50 cursor-pointer"
                        >
                          {savingAuthorProfile ? 'Saving...' : 'Save to Author Directory'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Placement Toggles: Featured, Pinned, Best Pick */}
              <div className="pt-5 mt-2 border-t border-[#EFE8E1] space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#34312F]">Editor&apos;s Pick</p>
                    <p className="text-[11px] text-[#7B736C]">
                      {isReviewMode
                        ? 'Boost in Homepage picks & related suggestions'
                        : 'Show in Blog & Homepage curated picks'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(editing.bestPick)}
                    onClick={() =>
                      updateEditing((prev) => ({ ...prev, bestPick: !prev.bestPick }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      editing.bestPick ? 'bg-[#A56572]' : 'bg-[#DFD5CA]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        editing.bestPick ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#34312F]">
                      {isReviewMode ? 'Featured Review' : 'Featured Article'}
                    </p>
                    <p className="text-[11px] text-[#7B736C]">
                      {isReviewMode
                        ? 'Highlight on Homepage & Reviews archive'
                        : 'Highlight in Blog hero spotlight & Homepage'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(editing.featured)}
                    onClick={() =>
                      updateEditing((prev) => ({ ...prev, featured: !prev.featured }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      editing.featured ? 'bg-[#A56572]' : 'bg-[#DFD5CA]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        editing.featured ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#34312F]">Pin to Top</p>
                    <p className="text-[11px] text-[#7B736C]">
                      {isReviewMode
                        ? 'Show first on Homepage, category & review feeds'
                        : 'Pin first in Blog hero, category & latest feeds'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(editing.pinned)}
                    onClick={() =>
                      updateEditing((prev) => ({ ...prev, pinned: !prev.pinned }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      editing.pinned ? 'bg-[#A56572]' : 'bg-[#DFD5CA]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        editing.pinned ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </section>

            {/* 3. Search Engine & Social SEO Card */}
            <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 sm:p-7 space-y-5">
              <div>
                <h2 className="font-serif text-[22px] font-semibold text-[#34312F] tracking-[-0.01em]">
                  Search &amp; Social SEO
                </h2>
                <p className="text-xs text-[#7B736C] leading-relaxed mt-1">
                  Configure Google snippet, social sharing image, canonical URL, and indexing.
                </p>
              </div>

              {/* Live SERP Preview */}
              <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-2xl p-4 space-y-1.5">
                <p className="text-[11px] text-[#6B645E] truncate">
                  softlifepicks.com{previewUrl}
                </p>
                <p className="text-sm font-medium text-[#1A56DB] line-clamp-1">
                  {metaTitleVal || editing.title || 'Untitled Review – SoftLifePicks'}
                </p>
                <p className="text-xs text-[#5E5751] line-clamp-2 leading-relaxed">
                  {metaDescVal ||
                    editing.summary ||
                    editing.shortDescription ||
                    'Write a meta description to preview how this story appears in search results.'}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[#5E5751]">SEO title</label>
                  <span className="text-[11px] text-[#8A8078] tabular-nums">
                    {metaTitleVal.length}/60
                  </span>
                </div>
                <input
                  type="text"
                  value={metaTitleVal}
                  onChange={(e) =>
                    updateEditing((prev) => ({ ...prev, seoTitle: e.target.value }))
                  }
                  placeholder={editing.title || 'SEO title...'}
                  className="w-full px-4 py-2 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[#5E5751]">
                    Meta description
                  </label>
                  <span className="text-[11px] text-[#8A8078] tabular-nums">
                    {metaDescVal.length}/160
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={metaDescVal}
                  onChange={(e) =>
                    updateEditing((prev) => ({ ...prev, metaDescription: e.target.value }))
                  }
                  placeholder="Write a concise unique description for search engines..."
                  className="w-full px-4 py-2.5 border border-[#E6DCD4] rounded-2xl text-xs text-[#34312F] leading-relaxed focus:outline-none focus:border-[#A56572]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Focus keywords
                </label>
                <input
                  type="text"
                  value={editing.focusKeywords || ''}
                  onChange={(e) =>
                    updateEditing((prev) => ({ ...prev, focusKeywords: e.target.value }))
                  }
                  placeholder="e.g., quiet luxury cashmere scarf"
                  className="w-full px-4 py-2 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Social sharing image (OG / Pinterest)
                </label>
                <input
                  type="text"
                  value={editing.ogImage || ''}
                  onChange={(e) =>
                    updateEditing((prev) => ({ ...prev, ogImage: e.target.value }))
                  }
                  placeholder="Optional custom URL (defaults to featured image)"
                  className="w-full px-4 py-2 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Canonical URL (optional)
                </label>
                <input
                  type="text"
                  value={editing.canonicalUrl || ''}
                  onChange={(e) =>
                    updateEditing((prev) => ({ ...prev, canonicalUrl: e.target.value }))
                  }
                  placeholder="Leave blank to use default article permalink"
                  className="w-full px-4 py-2 border border-[#E6DCD4] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#34312F]">
                <input
                  type="checkbox"
                  checked={Boolean(editing.noIndex)}
                  onChange={(e) =>
                    updateEditing((prev) => ({ ...prev, noIndex: e.target.checked }))
                  }
                />
                <span>Exclude from search indexing &amp; sitemap (noindex)</span>
              </label>

              {/* Live SEO Checklist */}
              <ul className="space-y-2 pt-1 border-t border-[#EFE8E1]">
                {seoChecks.map((item) => (
                  <li
                    key={item.label}
                    className={`flex items-center gap-2 text-xs ${
                      item.passed ? 'text-[#34312F]' : 'text-[#8A8078]'
                    }`}
                  >
                    {item.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#A56572] shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#CBBFB4] shrink-0" />
                    )}
                    <span>{item.label}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* 4. Internal Linking Search & Recommendations */}
            <section className="bg-white border border-[#E5DBD1] rounded-3xl p-6 sm:p-7 space-y-4">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#A56572]" />
                <h2 className="font-serif text-xl font-semibold text-[#34312F] tracking-[-0.01em]">
                  Internal Linking
                </h2>
              </div>
              <p className="text-xs text-[#7B736C] leading-relaxed">
                Search products, reviews, or blog posts. Select text in the editor first to wrap it as a link, or click Insert Link to place it at your cursor.
              </p>

              {/* Search Input */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={internalLinkQuery}
                  onChange={(e) => setInternalLinkQuery(e.target.value)}
                  placeholder="Search reviews, products, or blog posts..."
                  className="w-full pl-8 pr-8 py-2 bg-[#FAF7F4] border border-[#E5DBD1] rounded-full text-xs text-[#34312F] placeholder:text-[#9A9088] focus:outline-none focus:border-[#A56572] focus:bg-white transition-colors"
                />
                {internalLinkQuery && (
                  <button
                    type="button"
                    onClick={() => setInternalLinkQuery('')}
                    aria-label="Clear internal link search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A8078] hover:text-[#34312F] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Filter Tabs */}
              <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter internal link targets">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'reviews', label: 'Reviews' },
                    { id: 'products', label: 'Products' },
                    { id: 'blog', label: 'Blog' },
                  ] as const
                ).map((tab) => {
                  const active = internalLinkFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setInternalLinkFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#A56572] text-white'
                          : 'bg-[#FAF7F4] border border-[#E5DBD1] text-[#5E5751] hover:border-[#C9A98F]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Results */}
              {displayedInternalLinks.length > 0 ? (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
                  {displayedInternalLinks.map((item) => {
                    const isInserted = recentlyInsertedKey === item.key;
                    const badgeClasses =
                      item.kind === 'product'
                        ? 'bg-[#F2ECE3] text-[#7A614A]'
                        : item.kind === 'review'
                        ? 'bg-[#F4E8E5] text-[#A56572]'
                        : 'bg-[#ECEFF3] text-[#4E5D6C]';
                    return (
                      <div
                        key={item.key}
                        className="p-2.5 bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-medium text-[#34312F] line-clamp-2 leading-snug">
                            {item.title}
                          </p>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${badgeClasses}`}
                          >
                            {item.badge}
                          </span>
                        </div>
                        <p className="text-[10px] text-[#8A8078] truncate" title={item.url}>
                          {item.status && item.status !== 'published' ? `[${item.status}] · ` : ''}
                          {item.url}
                        </p>
                        <div className="flex items-center gap-2 text-[11px] pt-0.5">
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => insertInternalLink(item.url, item.title, item.key)}
                            className="inline-flex items-center gap-1 text-[#A56572] font-medium hover:underline cursor-pointer"
                          >
                            {isInserted ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Inserted</span>
                              </>
                            ) : (
                              <span>+ Insert Link</span>
                            )}
                          </button>
                          <span aria-hidden="true" className="text-[#CBBFB4]">·</span>
                          <button
                            type="button"
                            onClick={() => copyLinkUrl(item.url)}
                            className="text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                          >
                            {copiedUrl === item.url ? 'Copied' : 'Copy Path'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#8A8078] py-4 text-center bg-[#FAF7F4] border border-dashed border-[#E5DBD1] rounded-xl">
                  No matching products, reviews, or blog posts found.
                </p>
              )}
            </section>
          </aside>
            </div>
          </div>

          {splitPreview && (
            <div className="xl:col-span-6 xl:sticky xl:top-[calc(var(--admin-sticky-top,64px)+16px)] min-w-0">
              <LiveReviewPreviewPanel
                article={editing}
                categoryLabel={
                  mainCategories.find((c) => c.slug === editing.categorySlug)?.name ||
                  editing.categorySlug
                }
                isReviewMode={isReviewMode}
                viewport={splitPreviewViewport}
                onViewportChange={setSplitPreviewViewport}
                onExpandModal={() => setShowPreview(true)}
                onClose={() => setSplitPreview(false)}
              />
            </div>
          )}
        </div>

        {/* Preview Modal (Desktop / Tablet / Mobile) */}
        {showPreview && (
          <div className="fixed inset-0 z-50 bg-[#34312F]/60 flex flex-col p-4 sm:p-6 overflow-hidden">
            <div className="bg-white rounded-t-2xl border-b border-[#EAE1D8] px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <span className="font-serif text-lg font-semibold text-[#34312F]">
                  Responsive Preview
                </span>
                <span className="text-xs text-[#7B736C] capitalize">({previewViewport})</span>
              </div>
              <div className="flex items-center gap-1.5 bg-[#FAF7F4] p-1 rounded-full border border-[#EAE1D8]">
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs cursor-pointer ${
                    previewViewport === 'desktop'
                      ? 'bg-white text-[#34312F] font-medium shadow-2xs'
                      : 'text-[#6B645E]'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('tablet')}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs cursor-pointer ${
                    previewViewport === 'tablet'
                      ? 'bg-white text-[#34312F] font-medium shadow-2xs'
                      : 'text-[#6B645E]'
                  }`}
                >
                  <Tablet className="w-3.5 h-3.5" />
                  <span>Tablet</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs cursor-pointer ${
                    previewViewport === 'mobile'
                      ? 'bg-white text-[#34312F] font-medium shadow-2xs'
                      : 'text-[#6B645E]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Mobile</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="p-1.5 rounded-full hover:bg-[#FAF7F4] text-[#5E5751] cursor-pointer"
                aria-label="Close preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 bg-[#F5EFEA] rounded-b-2xl overflow-y-auto p-4 sm:p-8 flex justify-center">
              <div
                className={`bg-[#FCF9F4] border border-[#EAE1D6] rounded-2xl matte-shadow-md p-6 sm:p-10 h-fit transition-all ${
                  previewViewport === 'desktop'
                    ? 'w-full max-w-4xl'
                    : previewViewport === 'tablet'
                    ? 'w-full max-w-[768px]'
                    : 'w-full max-w-[375px]'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 mb-2.5">
                  <span className="text-[11px] uppercase tracking-widest text-[#8C715B]">
                    {editing.categorySlug}
                  </span>
                  <ReadingTimeBadge article={editing} showWordCount />
                </div>
                <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F] mb-3">
                  {editing.title || 'Untitled Article'}
                </h1>
                <p className="text-xs text-[#7B736C] mb-6">
                  By {editing.authorName} ·{' '}
                  {editing.publishedAt ? editing.publishedAt.slice(0, 10) : 'Draft'}
                </p>
                {editing.featuredImage && (
                  <div className="aspect-[16/10] rounded-xl overflow-hidden bg-[#F5EFEA] mb-6">
                    <EditorialImage
                      src={editing.featuredImage}
                      alt={resolveFeaturedImageAlt(editing.featuredImageAlt, editing.featuredImage, editing.title)}
                      fallbackTitle={editing.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                {(editing.summary || editing.shortDescription) && (
                  <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl p-5 mb-6 text-sm text-[#4A4643] leading-relaxed">
                    {editing.summary || editing.shortDescription}
                  </div>
                )}
                <div
                  className="editorial-prose text-[#34312F] leading-relaxed"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeEditorialHtml(editing.content || '<p></p>'),
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Revisions Modal */}
        {showRevisions && (
          <div className="modal-backdrop-transition fixed inset-0 z-50 bg-[#312D2A]/45 flex items-center justify-center p-4">
            <div className="modal-panel-transition bg-[#FFFDFA] border border-[#EAE1D6] rounded-2xl max-w-2xl w-full max-h-[82vh] flex flex-col overflow-hidden matte-shadow-md">
              <div className="px-6 py-4 border-b border-[#EFE8E1] flex items-center justify-between">
                <div>
                  <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                    Revision History
                  </h3>
                  <p className="text-xs text-[#7B736C]">
                    Restore an earlier snapshot into the editor.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRevisions(false)}
                  className="p-1.5 rounded-full hover:bg-[#FAF7F4] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 overflow-y-auto space-y-3">
                {loadingRevisions ? (
                  <p className="text-xs text-[#7B736C] text-center py-8">
                    Loading snapshots...
                  </p>
                ) : revisions.length === 0 ? (
                  <p className="text-xs text-[#7B736C] text-center py-8">
                    Revisions will appear here after each saved update.
                  </p>
                ) : (
                  revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="p-4 bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <p className="text-sm font-medium text-[#34312F]">{rev.title}</p>
                        <p className="text-xs text-[#7B736C]">
                          {formatRevisionDate(rev.createdAt)} · {rev.editorName} ·{' '}
                          <span className="capitalize">{rev.status}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRestoreRevision(rev)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-[#DFD5CA] hover:border-[#A56572] text-xs font-medium text-[#34312F] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-[#A56572]" />
                        <span>Restore Version</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Templates Modal */}
        {showTemplateModal && (
          <div className="modal-backdrop-transition fixed inset-0 z-50 bg-[#312D2A]/45 flex items-center justify-center p-4">
            <div className="modal-panel-transition bg-[#FFFDFA] border border-[#EAE1D6] rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden matte-shadow-md">
              <div className="px-6 py-4 border-b border-[#EFE8E1] flex items-center justify-between">
                <div>
                  <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                    Article Templates
                  </h3>
                  <p className="text-xs text-[#7B736C]">
                    Apply a reusable layout structure or save the current article as a template.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTemplateModal(false)}
                  className="p-1.5 rounded-full hover:bg-[#FAF7F4] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 overflow-y-auto space-y-6">
                <div className="space-y-2.5">
                  {templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="p-4 bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 max-w-md">
                        <p className="text-sm font-medium text-[#34312F]">{tpl.name}</p>
                        {tpl.description && (
                          <p className="text-xs text-[#7B736C]">{tpl.description}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleApplyTemplate(tpl)}
                          className="px-3.5 py-1.5 rounded-full bg-[#34312F] text-white text-xs font-medium hover:bg-[#4B4643] cursor-pointer"
                        >
                          Use Structure
                        </button>
                        {!tpl.id.startsWith('tpl_default_') && (
                          <button
                            type="button"
                            onClick={() => handleDeleteTemplate(tpl)}
                            aria-label={`Delete template ${tpl.name}`}
                            className="p-1.5 rounded-full text-[#8A8078] hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Save current article as template */}
                <div className="border-t border-[#EFE8E1] pt-5 space-y-3">
                  <h4 className="font-serif text-base font-semibold text-[#34312F] flex items-center gap-1.5">
                    <BookmarkPlus className="w-4 h-4 text-[#A56572]" />
                    <span>Save Current Article as Template</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveAsTemplate();
                        }
                      }}
                      placeholder="Template name (e.g., Seasonal Wardrobe Capsule)"
                      className="px-3.5 py-2 border border-[#DFD5CA] rounded-full text-xs"
                    />
                    <input
                      type="text"
                      value={templateDesc}
                      onChange={(e) => setTemplateDesc(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveAsTemplate();
                        }
                      }}
                      placeholder="Short description (optional)"
                      className="px-3.5 py-2 border border-[#DFD5CA] rounded-full text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveAsTemplate}
                    disabled={savingTemplate || !templateName.trim()}
                    className="px-4 py-2 rounded-full bg-[#A56572] text-white text-xs font-medium hover:bg-[#925562] disabled:opacity-60 cursor-pointer"
                  >
                    {savingTemplate ? 'Saving Template...' : 'Save as Reusable Template'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <ConfirmDialog
          open={Boolean(pendingDelete)}
          title="Delete post?"
          description={`Remove "${pendingDelete?.title || 'this post'}" permanently? This cannot be undone.`}
          confirmLabel="Delete post"
          busy={deleting}
          onConfirm={executeDelete}
          onCancel={() => setPendingDelete(null)}
        />

        <ConfirmDialog
          open={confirmLeaveDirty}
          title="Unsaved changes in editor"
          description="You have unpublished edits in the editor. Leave anyway? (Your local autosave remains stored on this browser.)"
          confirmLabel="Leave Editor"
          busy={false}
          onConfirm={() => {
            setConfirmLeaveDirty(false);
            setIsDirty(false);
            setEditing(null);
          }}
          onCancel={() => setConfirmLeaveDirty(false)}
        />
      </form>
    );
  }

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((a) => selectedIds.includes(a.id));

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">
            {isReviewMode ? 'Product Reviews' : 'Blog Articles'}
          </h1>
          <p className="text-sm text-[#6B645E] mt-1">
            {isReviewMode
              ? 'Create, edit, and publish product review articles with specs, pros, cons, ratings, and affiliate links.'
              : role === 'author'
              ? 'Write and manage your editorial blog articles and guides.'
              : 'Write, publish, schedule, and bulk-manage editorial blog posts and guides.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={isReviewMode ? '/reviews' : '/blog'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-full hover:bg-[#FAF7F4]"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#8C715B]" />
            <span>{isReviewMode ? 'View Reviews' : 'View Blog'}</span>
          </a>
          {templates.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                const picked = templates.find((t) => t.id === e.target.value);
                if (picked) startCreate(picked);
              }}
              aria-label={isReviewMode ? 'New review from template' : 'New blog post from template'}
              className="px-4 py-2.5 bg-white border border-[#DFD5CA] text-[#34312F] text-xs font-medium rounded-full cursor-pointer"
            >
              <option value="">New from Template...</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => startCreate()}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isReviewMode ? 'New Review Article' : 'New Blog Article'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-2xl text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {savedNotice && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-2xl text-xs text-[#2D5F36]">
          {savedNotice}
        </div>
      )}

      {/* Quick Status Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'all', label: 'All', count: statusCounts.all },
            { id: 'published', label: 'Published', count: statusCounts.published },
            { id: 'draft', label: 'Drafts', count: statusCounts.draft },
            { id: 'scheduled', label: 'Scheduled', count: statusCounts.scheduled },
            { id: 'unpublished', label: 'Unpublished', count: statusCounts.unpublished },
          ] as const
        ).map((tab) => {
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#34312F] text-white border-[#34312F]'
                  : 'bg-white text-[#5E5751] border-[#EAE1D8] hover:border-[#C9A98F]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] tabular-nums ${
                  active ? 'text-white/80' : 'text-[#8C715B]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="bg-white border border-[#EAE1D8] rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8C715B] absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isReviewMode
                ? 'Search product reviews by title, slug, or author...'
                : 'Search blog articles by title, slug, or author...'
            }
            className="w-full pl-10 pr-4 py-2 border border-[#DFD5CA] rounded-full text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ArticleStatus)}
          className="px-4 py-2 border border-[#DFD5CA] rounded-full text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="scheduled">Scheduled</option>
          <option value="unpublished">Unpublished</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-4 py-2 border border-[#DFD5CA] rounded-full text-sm"
        >
          <option value="all">All Categories</option>
          {mainCategories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Bulk Management Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#34312F] text-white rounded-2xl px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 text-[#E6B8C1]" />
            <span>{selectedIds.length} selected</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus('published')}
              className="px-3.5 py-1.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white font-medium disabled:opacity-50 cursor-pointer"
            >
              Publish Selected
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus('draft')}
              className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white font-medium disabled:opacity-50 cursor-pointer"
            >
              Move to Draft
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus('unpublished')}
              className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white font-medium disabled:opacity-50 cursor-pointer"
            >
              Unpublish
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setConfirmBulkDelete(true)}
              className="px-3.5 py-1.5 rounded-full bg-red-600/90 hover:bg-red-700 text-white font-medium disabled:opacity-50 cursor-pointer"
            >
              Delete Selected
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 text-white/75 hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Posts Table */}
      <div className="bg-white border border-[#EAE1D8] rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
            <tr>
              <th className="w-10 px-4 py-3.5 text-left">
                <input
                  type="checkbox"
                  aria-label="Select all visible posts"
                  checked={allFilteredSelected}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIds(filtered.map((a) => a.id));
                    } else {
                      setSelectedIds([]);
                    }
                  }}
                />
              </th>
              <th className="text-left px-4 py-3.5 font-medium">Title</th>
              <th className="text-left px-4 py-3.5 font-medium">Category</th>
              <th className="text-left px-4 py-3.5 font-medium">Author</th>
              <th className="text-left px-4 py-3.5 font-medium">Status</th>
              <th className="text-left px-4 py-3.5 font-medium">Date</th>
              <th className="text-right px-5 py-3.5 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {filtered.map((art) => {
              const checked = selectedIds.includes(art.id);
              return (
                <tr key={art.id} className="hover:bg-[#FAF7F4]/60">
                  <td className="px-4 py-3.5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${art.title}`}
                      checked={checked}
                      onChange={(e) => {
                        setSelectedIds((prev) =>
                          e.target.checked
                            ? [...prev, art.id]
                            : prev.filter((id) => id !== art.id)
                        );
                      }}
                    />
                  </td>
                  <td className="px-4 py-3.5 max-w-xs">
                    <button
                      type="button"
                      onClick={() => startEdit(art)}
                      className="font-medium text-[#34312F] hover:text-[#A56572] text-left line-clamp-1 cursor-pointer"
                    >
                      {art.title}
                    </button>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <span className="text-xs text-[#8C715B] truncate font-mono">
                        {getArticleUrl(art)}
                      </span>
                      <ReadingTimeBadge article={art} size="xs" />
                      {art.pinned && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#A56572]">
                          <Pin className="w-2.5 h-2.5" /> Pinned
                        </span>
                      )}
                      {art.featured && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#8C715B]">
                          <Sparkles className="w-2.5 h-2.5" /> Featured
                        </span>
                      )}
                      {art.bestPick && (
                        <span className="text-[10px] font-medium text-[#34312F]">· Pick</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#5E5751] capitalize">
                    {art.categorySlug}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#5E5751]">{art.authorName}</td>
                  <td className="px-4 py-3.5 text-xs">
                    <span
                      className={
                        art.status === 'published'
                          ? 'text-emerald-800 font-medium'
                          : art.status === 'scheduled'
                          ? 'text-amber-800 font-medium'
                          : 'text-[#7B736C]'
                      }
                    >
                      {art.status.charAt(0).toUpperCase() + art.status.slice(1)}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#7B736C] tabular-nums">
                    {art.publishedAt ? art.publishedAt.slice(0, 10) : '—'}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-2.5">
                    <button
                      type="button"
                      onClick={() => startEdit(art)}
                      className="text-xs font-medium text-[#34312F] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(art)}
                      title="Duplicate post as draft"
                      aria-label={`Duplicate ${art.title}`}
                      className="inline-flex items-center text-xs text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {art.status !== 'published' ? (
                      <button
                        type="button"
                        onClick={() => handleQuickStatus(art, 'published')}
                        className="text-xs font-medium text-[#A56572] hover:underline cursor-pointer"
                      >
                        Publish
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleQuickStatus(art, 'unpublished')}
                        className="text-xs text-[#7B736C] hover:underline cursor-pointer"
                      >
                        Unpublish
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingDelete(art)}
                      aria-label={`Delete ${art.title}`}
                      className="inline-flex items-center text-xs text-red-700 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#7B736C]">
                  No posts match your filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete post?"
        description={`Remove "${pendingDelete?.title || 'this post'}" permanently? This cannot be undone.`}
        confirmLabel="Delete post"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        title={`Delete ${selectedIds.length} selected posts?`}
        description="This permanently removes all selected posts and cannot be undone."
        confirmLabel="Delete Selected"
        busy={bulkBusy}
        onConfirm={executeBulkDelete}
        onCancel={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
