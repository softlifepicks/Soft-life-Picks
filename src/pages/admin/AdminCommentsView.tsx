import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  CheckSquare,
  CornerDownRight,
  Download,
  ExternalLink,
  HelpCircle,
  MessageCircle,
  Pencil,
  Search,
  Send,
  ShieldAlert,
  Square,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import {
  bulkModerateArticleComments,
  deleteArticleCommentById,
  fetchAdminArticles,
  fetchAllArticleComments,
  moderateArticleComment,
  submitOfficialArticleReply,
  updateArticleCommentEntry,
} from '../../lib/cmsService';
import {
  computeQaSummary,
  exportRowsToCsv,
  getCommentKind,
  getTimestampMillis,
} from '../../lib/qaAnalytics';
import { useAuth } from '../../context/AuthContext';
import type { ArticleComment, ArticleCommentKind } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

export type CommentQueueFilter = 'all' | 'pending' | 'unanswered' | 'approved' | 'spam';
type KindFilter = 'all' | 'question' | 'thought' | 'answer';
type SortOption = 'newest' | 'oldest' | 'highest';

const TOPIC_SUGGESTIONS = [
  'Quality',
  'Fit & Sizing',
  'Everyday Use',
  'Value',
  'Comparison',
  'Care',
  'Takeaways',
  'Tips',
  'Experience',
  'Follow-up',
];

function formatCommentDate(createdAt: unknown): string {
  const ts = createdAt as { toDate?: () => Date } | undefined;
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return 'Recent';
}

interface AdminCommentsViewProps {
  initialFilter?: CommentQueueFilter;
  onClearInitialFilter?: () => void;
  onCountsChanged?: (counts: { pendingCount: number; openQuestionsCount: number }) => void;
}

export function AdminCommentsView({
  initialFilter,
  onClearInitialFilter,
  onCountsChanged,
}: AdminCommentsViewProps = {}) {
  const { cmsUser } = useAuth();
  const [comments, setComments] = useState<ArticleComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<CommentQueueFilter>(initialFilter || 'all');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!initialFilter) return;
    setFilter(initialFilter);
    if (initialFilter === 'unanswered') {
      setKindFilter('question');
    }
    onClearInitialFilter?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFilter]);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ArticleComment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Official reply composer state
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState('');
  const [replySending, setReplySending] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editKind, setEditKind] = useState<ArticleCommentKind>('thought');
  const [editIsOfficial, setEditIsOfficial] = useState(false);
  const [editSaving, setEditSaving] = useState(false);

  const [articleAuthorById, setArticleAuthorById] = useState<Map<string, string>>(new Map());

  const loadComments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, articles] = await Promise.all([
        fetchAllArticleComments(),
        cmsUser ? fetchAdminArticles(cmsUser.role, cmsUser.uid).catch(() => []) : Promise.resolve([]),
      ]);
      const sorted = [...list].sort(
        (a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
      );
      setComments(sorted);
      const authorMap = new Map<string, string>();
      articles.forEach((a) => {
        if (a.id && a.authorName?.trim()) {
          authorMap.set(a.id, a.authorName.trim());
        }
      });
      setArticleAuthorById(authorMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load comments.');
    } finally {
      setLoading(false);
    }
  }, [cmsUser]);

  useEffect(() => {
    loadComments();
  }, [loadComments]);

  const summary = useMemo(() => computeQaSummary(comments), [comments]);

  useEffect(() => {
    if (!loading) {
      onCountsChanged?.({
        pendingCount: summary.pendingCount,
        openQuestionsCount: summary.unansweredQuestions,
      });
    }
  }, [loading, onCountsChanged, summary.pendingCount, summary.unansweredQuestions]);

  const commentById = useMemo(() => {
    const map = new Map<string, ArticleComment>();
    comments.forEach((c) => map.set(c.id, c));
    return map;
  }, [comments]);

  const availableTopics = useMemo(() => {
    const set = new Set<string>();
    comments.forEach((c) => {
      if (c.topic?.trim()) set.add(c.topic.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [comments]);

  const handleModerate = async (
    comment: ArticleComment,
    nextStatus: 'approved' | 'pending' | 'spam'
  ) => {
    setBusyId(comment.id);
    setError(null);
    setNotice(null);
    try {
      await moderateArticleComment(comment.id, nextStatus);
      setComments((prev) =>
        prev.map((c) => (c.id === comment.id ? { ...c, status: nextStatus } : c))
      );
      setNotice(`Entry from "${comment.authorName}" marked as ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to moderate entry.');
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkModerate = async (nextStatus: 'approved' | 'spam') => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    setError(null);
    setNotice(null);
    try {
      await bulkModerateArticleComments(selectedIds, nextStatus);
      const idSet = new Set(selectedIds);
      setComments((prev) =>
        prev.map((c) => (idSet.has(c.id) ? { ...c, status: nextStatus } : c))
      );
      setNotice(
        `Updated ${selectedIds.length} ${selectedIds.length === 1 ? 'entry' : 'entries'} to ${nextStatus}.`
      );
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply bulk action.');
    } finally {
      setBulkBusy(false);
    }
  };

  const startEdit = (comment: ArticleComment) => {
    setEditingId(comment.id);
    setEditContent(comment.content);
    setEditTopic(comment.topic || '');
    setEditKind(getCommentKind(comment));
    setEditIsOfficial(Boolean(comment.isOfficial));
    setReplyTargetId(null);
  };

  const handleSaveEdit = async (comment: ArticleComment) => {
    const cleanBody = editContent.trim();
    if (cleanBody.length < 2) {
      setError('Entry text must be at least 2 characters.');
      return;
    }
    setEditSaving(true);
    setError(null);
    setNotice(null);
    try {
      const nextKind: ArticleCommentKind = comment.parentId ? 'answer' : editKind;
      const nextIsOfficial = comment.parentId ? editIsOfficial : false;
      await updateArticleCommentEntry(comment.id, {
        content: cleanBody,
        topic: editTopic.trim(),
        kind: nextKind,
        ...(comment.parentId ? { isOfficial: nextIsOfficial } : {}),
      });
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? {
                ...c,
                content: cleanBody,
                topic: editTopic.trim() || undefined,
                kind: nextKind,
                ...(comment.parentId ? { isOfficial: nextIsOfficial } : {}),
              }
            : c
        )
      );
      setEditingId(null);
      setNotice(`Saved changes to entry by "${comment.authorName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save edits.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleOfficialReply = async (parent: ArticleComment) => {
    const body = replyContent.trim();
    if (body.length < 2) return;
    setReplySending(true);
    setError(null);
    setNotice(null);
    try {
      const authorNameForPost =
        articleAuthorById.get(parent.articleId) || cmsUser?.displayName || 'Editorial Team';
      const posted = await submitOfficialArticleReply({
        articleId: parent.articleId,
        articleSlug: parent.articleSlug,
        parentId: parent.id,
        authorName: authorNameForPost,
        content: body,
        ...(parent.topic ? { topic: parent.topic } : {}),
      });
      setComments((prev) => [posted, ...prev]);
      setReplyContent('');
      setReplyTargetId(null);
      setNotice(`Published Editorial Team reply as ${authorNameForPost} to "${parent.authorName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish official reply.');
    } finally {
      setReplySending(false);
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await deleteArticleCommentById(pendingDelete.id);
      setComments((prev) => prev.filter((c) => c.id !== pendingDelete.id));
      setSelectedIds((prev) => prev.filter((id) => id !== pendingDelete.id));
      setNotice(`Deleted entry by "${pendingDelete.authorName}".`);
      setPendingDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete entry.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const kindCounts = useMemo(
    () => ({
      all: comments.length,
      question: comments.filter((c) => getCommentKind(c) === 'question').length,
      thought: comments.filter((c) => getCommentKind(c) === 'thought').length,
      answer: comments.filter((c) => getCommentKind(c) === 'answer').length,
    }),
    [comments]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = comments.filter((c) => {
      if (filter === 'unanswered') {
        if (!summary.openQuestionIds.has(c.id)) return false;
      } else if (filter !== 'all' && c.status !== filter) {
        return false;
      }
      if (kindFilter !== 'all' && getCommentKind(c) !== kindFilter) return false;
      if (topicFilter !== 'all' && (c.topic || '') !== topicFilter) return false;
      if (q) {
        const hay = `${c.authorName} ${c.content} ${c.articleSlug} ${c.topic || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') {
        return getTimestampMillis(a.createdAt) - getTimestampMillis(b.createdAt);
      }
      if (sortBy === 'highest') {
        return (b.rating || 0) - (a.rating || 0) || getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
      }
      return getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
    });
  }, [comments, filter, kindFilter, topicFilter, searchQuery, sortBy, summary.openQuestionIds]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((item) => selectedIds.includes(item.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(filtered.map((f) => f.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((f) => f.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleExportCsv = () => {
    exportRowsToCsv(
      `softlifepicks-qa-${new Date().toISOString().slice(0, 10)}.csv`,
      ['ID', 'Type', 'Status', 'Article Slug', 'Topic', 'Author', 'Official Team', 'Rating', 'Helpful', 'Replies', 'Date', 'Content'],
      filtered.map((c) => [
        c.id,
        getCommentKind(c),
        c.status,
        c.articleSlug,
        c.topic || '',
        c.authorName,
        c.isOfficial ? 'Yes' : 'No',
        c.rating || '',
        typeof c.helpful === 'boolean' ? (c.helpful ? 'Yes' : 'No') : '',
        summary.replyCountByParent.get(c.id) || 0,
        formatCommentDate(c.createdAt),
        c.content,
      ])
    );
  };

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">
            Reader Q&amp;A &amp; Comments
          </h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Answer open shopper questions fast, moderate community thoughts, and track buying objections by topic.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-medium text-[#34312F] hover:bg-[#FAF7F4] disabled:opacity-50 cursor-pointer self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export CSV ({filtered.length})</span>
        </button>
      </div>

      {/* Q&A Health KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setFilter('pending');
            setKindFilter('all');
          }}
          className={`bg-white border rounded-xl p-4 text-left transition-colors cursor-pointer ${
            summary.pendingCount > 0 ? 'border-[#E6C5AC] hover:border-[#C98A5B]' : 'border-[#EAE1D8]'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">Pending Queue</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {summary.pendingCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('unanswered');
            setKindFilter('question');
          }}
          className={`bg-white border rounded-xl p-4 text-left transition-colors cursor-pointer ${
            summary.unansweredQuestions > 0
              ? 'border-[#D9A7B2] hover:border-[#A56572]'
              : 'border-[#EAE1D8]'
          }`}
        >
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">Open Questions</p>
          <p
            className={`font-serif text-2xl font-semibold mt-1 tabular-nums ${
              summary.unansweredQuestions > 0 ? 'text-[#A56572]' : 'text-[#34312F]'
            }`}
          >
            {summary.unansweredQuestions}
          </p>
        </button>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">Answer Rate</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {summary.totalQuestions > 0 ? `${summary.answerRatePct}%` : '—'}
          </p>
          {summary.totalQuestions > 0 && (
            <p className="text-[11px] text-[#8A8078] tabular-nums">
              {summary.answeredQuestions} of {summary.totalQuestions} Qs
            </p>
          )}
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">Team Replies</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-1 tabular-nums">
            {summary.officialReplies}
          </p>
          <p className="text-[11px] text-[#8A8078] tabular-nums">
            {summary.readerReplies} from readers
          </p>
        </div>

        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 col-span-2 lg:col-span-1">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C] font-medium">Reader Rating</p>
          <div className="flex items-baseline gap-1.5 mt-1">
            <p className="font-serif text-2xl font-semibold text-[#34312F] tabular-nums">
              {summary.ratedCount > 0 ? summary.avgRating.toFixed(1) : '—'}
            </p>
            {summary.ratedCount > 0 && <Star className="w-4 h-4 fill-[#A56572] text-[#A56572]" />}
          </div>
          <p className="text-[11px] text-[#8A8078] tabular-nums">
            {summary.helpfulPct !== null
              ? `${summary.helpfulPct}% found helpful`
              : `${summary.ratedCount} ratings`}
          </p>
        </div>
      </div>

      {/* Top Shopper Topics */}
      {summary.topicBreakdown.length > 0 && (
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#34312F]">
              Top Shopper Topics
            </p>
            {topicFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setTopicFilter('all')}
                className="text-[11px] font-medium text-[#A56572] hover:underline cursor-pointer"
              >
                Clear topic filter
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {summary.topicBreakdown.map((t) => {
              const active = topicFilter === t.topic;
              return (
                <button
                  key={t.topic}
                  type="button"
                  onClick={() => setTopicFilter((prev) => (prev === t.topic ? 'all' : t.topic))}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#34312F] border-[#34312F] text-white'
                      : 'bg-[#FAF7F4] border-[#E8DDD4] text-[#4A4643] hover:border-[#A56572]'
                  }`}
                >
                  <span className="font-medium">{t.topic}</span>
                  <span className={`tabular-nums text-[11px] ${active ? 'text-[#E8DDD4]' : 'text-[#8A8078]'}`}>
                    {t.count}
                  </span>
                  {t.openQuestions > 0 && (
                    <span
                      className={`px-1.5 py-0 rounded-full text-[10px] font-semibold tabular-nums ${
                        active ? 'bg-[#A56572] text-white' : 'bg-[#F4E8E5] text-[#7D4652]'
                      }`}
                    >
                      {t.openQuestions} open
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-xl text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-xl text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {/* Queue Tabs + Kind Filters + Search */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'All', count: comments.length },
                { id: 'pending', label: 'Pending', count: summary.pendingCount },
                { id: 'unanswered', label: 'Unanswered Q&A', count: summary.unansweredQuestions },
                { id: 'approved', label: 'Approved', count: summary.approvedCount },
                { id: 'spam', label: 'Spam', count: summary.spamCount },
              ] as Array<{ id: CommentQueueFilter; label: string; count: number }>
            ).map((tab) => {
              const active = filter === tab.id;
              const isAlert = tab.id === 'unanswered' && tab.count > 0 && !active;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFilter(tab.id);
                    if (tab.id === 'unanswered') setKindFilter('question');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? tab.id === 'unanswered'
                        ? 'bg-[#A56572] text-white'
                        : 'bg-[#34312F] text-white'
                      : isAlert
                      ? 'bg-[#FBF2F3] border border-[#E2BFC5] text-[#8E4F5C] hover:bg-[#F4E8E5]'
                      : 'bg-white border border-[#DFD5CA] text-[#5E5751] hover:bg-[#FAF7F4]'
                  }`}
                >
                  {tab.id === 'unanswered' && tab.count > 0 && (
                    <AlertCircle className="w-3 h-3" />
                  )}
                  <span>{tab.label}</span>
                  <span className="tabular-nums opacity-80">({tab.count})</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All types' },
                { id: 'question', label: 'Questions' },
                { id: 'thought', label: 'Thoughts' },
                { id: 'answer', label: 'Replies' },
              ] as Array<{ id: KindFilter; label: string }>
            ).map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setKindFilter(k.id)}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                  kindFilter === k.id
                    ? 'bg-[#F4E8E5] text-[#7D4652] border border-[#D9BAC0]'
                    : 'bg-white border border-[#EAE1D8] text-[#6B645E] hover:bg-[#FAF7F4]'
                }`}
              >
                {k.label} ({kindCounts[k.id]})
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search text, author, article slug, or topic..."
              className="w-full pl-9 pr-8 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A8078] hover:text-[#34312F] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {availableTopics.length > 0 && (
              <select
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
                aria-label="Filter by topic"
                className="px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
              >
                <option value="all">All topics</option>
                {availableTopics.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort entries"
              className="px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest / waiting longest</option>
              <option value="highest">Highest rated</option>
            </select>

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#5E5751] hover:bg-[#FAF7F4] cursor-pointer"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[#A56572]" />
                ) : (
                  <Square className="w-3.5 h-3.5" />
                )}
                <span>{allVisibleSelected ? 'Deselect all' : 'Select visible'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#34312F] text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium tabular-nums">
            {selectedIds.length} {selectedIds.length === 1 ? 'entry' : 'entries'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkModerate('approved')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#4A7E56] hover:bg-[#3F6D4A] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Approve selected</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkModerate('spam')}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#5E5751] hover:bg-[#4A4643] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Mark spam</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 text-xs text-[#DFD5CA] hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-8 text-center text-sm text-[#7B736C]">
          Loading reader Q&amp;A and comments...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-[#EAE1D8] rounded-xl p-10 text-center space-y-2">
          <MessageCircle className="w-6 h-6 text-[#C5BBB2] mx-auto" />
          <p className="text-sm text-[#7B736C]">
            {filter === 'unanswered'
              ? 'All approved shopper questions have been answered!'
              : 'No entries match your current filters.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((comment) => {
            const kind = getCommentKind(comment);
            const isOpenQuestion = summary.openQuestionIds.has(comment.id);
            const replyCount = summary.replyCountByParent.get(comment.id) || 0;
            const canReply = kind !== 'answer' && comment.status === 'approved';
            const isReplying = replyTargetId === comment.id;
            const isEditing = editingId === comment.id;
            const isSelected = selectedIds.includes(comment.id);
            const parentItem = comment.parentId ? commentById.get(comment.parentId) : undefined;

            return (
              <div
                key={comment.id}
                className={`bg-white border rounded-2xl p-5 space-y-3 transition-colors ${
                  isSelected
                    ? 'border-[#A56572] bg-[#FFFDFC]'
                    : isOpenQuestion
                    ? 'border-[#E2BFC5]'
                    : 'border-[#EAE1D8]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleSelectOne(comment.id)}
                      aria-label={`Select entry by ${comment.authorName}`}
                      className="mt-0.5 text-[#8A8078] hover:text-[#A56572] cursor-pointer shrink-0"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#A56572]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>

                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#34312F]">
                          {comment.isOfficial
                            ? articleAuthorById.get(comment.articleId) || comment.authorName
                            : comment.authorName}
                        </span>
                        {comment.isOfficial ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4E8E5] text-[#7D4652] text-[10px] font-medium">
                            <BadgeCheck className="w-3 h-3 text-[#A56572]" />
                            <span>Editorial Team</span>
                          </span>
                        ) : kind === 'answer' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F2ECE6] border border-[#E2D8CE] text-[#6B645E] text-[10px] font-medium">
                            Public
                          </span>
                        ) : null}
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider ${
                            kind === 'question'
                              ? 'bg-[#34312F] text-white'
                              : kind === 'answer'
                              ? 'bg-[#F8F4F0] text-[#6B645E] border border-[#E8DDD4]'
                              : 'bg-[#FAF5EE] text-[#8C715B] border border-[#E6D9CC]'
                          }`}
                        >
                          {kind === 'question' && <HelpCircle className="w-2.5 h-2.5" />}
                          {kind === 'answer' && <CornerDownRight className="w-2.5 h-2.5" />}
                          <span>{kind}</span>
                        </span>
                        {isOpenQuestion && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FDF2F3] border border-[#E6C5CA] text-[#8E4F5C] text-[10px] font-semibold">
                            Needs answer
                          </span>
                        )}
                        {kind === 'question' && replyCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F4F8F4] text-[#2D5F36] text-[10px] font-medium tabular-nums">
                            {replyCount} {replyCount === 1 ? 'answer' : 'answers'}
                          </span>
                        )}
                        {comment.topic && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F8F4F0] border border-[#EAE1D8] text-[#5E5751] text-[10px] font-medium">
                            {comment.topic}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium capitalize ${
                            comment.status === 'approved'
                              ? 'bg-[#F4F8F4] text-[#2D5F36]'
                              : comment.status === 'pending'
                              ? 'bg-[#FFF9EB] text-[#8F6512]'
                              : 'bg-[#FDF2F2] text-[#9E3535]'
                          }`}
                        >
                          {comment.status}
                        </span>
                        <span className="text-[#8A8078]">· {formatCommentDate(comment.createdAt)}</span>
                        <a
                          href={`/reviews/${comment.articleSlug}#comments`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8C715B] hover:text-[#A56572]"
                        >
                          <span>/{comment.articleSlug}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                        {typeof comment.rating === 'number' && comment.rating >= 1 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4E8E5] text-[#7D4652] text-[11px] font-medium tabular-nums">
                            <Star className="w-3 h-3 fill-[#A56572] text-[#A56572]" />
                            <span>{comment.rating}/5</span>
                          </span>
                        )}
                        {typeof comment.helpful === 'boolean' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F8F4F0] border border-[#EAE1D8] text-[#5E5751] text-[11px] font-medium">
                            {comment.helpful ? (
                              <>
                                <ThumbsUp className="w-3 h-3 text-[#2D5F36]" />
                                <span>Helpful</span>
                              </>
                            ) : (
                              <>
                                <ThumbsDown className="w-3 h-3 text-[#7B736C]" />
                                <span>Needs detail</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>

                      {parentItem && (
                        <div className="text-xs text-[#6B645E] bg-[#FAF7F4] border-l-2 border-[#D9BAC0] px-3 py-1.5 rounded-r-lg">
                          <span className="font-medium text-[#34312F]">
                            Replying to {parentItem.authorName}:
                          </span>{' '}
                          <span className="line-clamp-1">{parentItem.content}</span>
                        </div>
                      )}

                      {isEditing ? (
                        <div className="space-y-2.5 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {!comment.parentId ? (
                              <select
                                value={editKind}
                                onChange={(e) => setEditKind(e.target.value as ArticleCommentKind)}
                                aria-label="Entry type"
                                className="px-2.5 py-1.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F]"
                              >
                                <option value="question">Question</option>
                                <option value="thought">Thought</option>
                              </select>
                            ) : (
                              <select
                                value={editIsOfficial ? 'editorial' : 'public'}
                                onChange={(e) => setEditIsOfficial(e.target.value === 'editorial')}
                                aria-label="Reply badge"
                                className="px-2.5 py-1.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F]"
                              >
                                <option value="public">Public</option>
                                <option value="editorial">Editorial Team</option>
                              </select>
                            )}
                            <input
                              type="text"
                              list="qa-topic-suggestions"
                              maxLength={40}
                              value={editTopic}
                              onChange={(e) => setEditTopic(e.target.value)}
                              placeholder="Topic (e.g. Fit & Sizing)"
                              className="px-2.5 py-1.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-lg text-xs text-[#34312F]"
                            />
                            <datalist id="qa-topic-suggestions">
                              {TOPIC_SUGGESTIONS.map((t) => (
                                <option key={t} value={t} />
                              ))}
                            </datalist>
                          </div>
                          <textarea
                            rows={3}
                            maxLength={2000}
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            className="w-full px-3 py-2 bg-[#FFFDFC] border border-[#DFD5CA] rounded-xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-3 py-1.5 rounded-lg text-xs text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={editSaving}
                              onClick={() => handleSaveEdit(comment)}
                              className="px-3.5 py-1.5 rounded-lg bg-[#34312F] hover:bg-[#4A4643] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                            >
                              {editSaving ? 'Saving...' : 'Save Changes'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-[#4A4643] leading-relaxed whitespace-pre-line">
                          {comment.content}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-7 sm:pl-0">
                    {canReply && (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTargetId((prev) => (prev === comment.id ? null : comment.id));
                          setEditingId(null);
                          setReplyContent('');
                        }}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                          isOpenQuestion
                            ? 'bg-[#A56572] hover:bg-[#925562] text-white'
                            : 'bg-[#F4E8E5] hover:bg-[#ECD9D5] text-[#7D4652]'
                        }`}
                      >
                        <CornerDownRight className="w-3.5 h-3.5" />
                        <span>{kind === 'question' ? 'Answer' : 'Reply'}</span>
                      </button>
                    )}
                    {comment.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={busyId === comment.id}
                        onClick={() => handleModerate(comment, 'approved')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#F4F8F4] hover:bg-[#E4EFE4] text-[#2D5F36] text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                    )}
                    {comment.status !== 'spam' && (
                      <button
                        type="button"
                        disabled={busyId === comment.id}
                        onClick={() => handleModerate(comment, 'spam')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FAF7F4] hover:bg-[#F1EAE3] text-[#7B736C] text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Spam</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingId(null) : startEdit(comment))}
                      aria-label={`Edit entry by ${comment.authorName}`}
                      className="p-1.5 rounded-full text-[#8A8078] hover:text-[#34312F] hover:bg-[#FAF7F4] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(comment)}
                      aria-label={`Delete entry by ${comment.authorName}`}
                      className="p-1.5 rounded-full text-[#8A8078] hover:text-[#B84A4A] hover:bg-[#FDF2F2] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {isReplying && (
                  <div className="pt-3 border-t border-[#EFE8E1] space-y-2.5 sm:pl-7">
                    <textarea
                      rows={2}
                      maxLength={1500}
                      value={replyContent}
                      onChange={(e) => setReplyContent(e.target.value)}
                      placeholder={`Write an official Editorial Team ${kind === 'question' ? 'answer' : 'reply'} as ${articleAuthorById.get(comment.articleId) || cmsUser?.displayName || 'Editorial Team'} to ${comment.authorName}...`}
                      className="w-full px-3.5 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReplyTargetId(null)}
                        className="px-3 py-1.5 rounded-full text-xs text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={replySending || replyContent.trim().length < 2}
                        onClick={() => handleOfficialReply(comment)}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        <span>{replySending ? 'Publishing...' : 'Publish Official Reply'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete entry?"
        description={`Remove entry by "${pendingDelete?.authorName || 'reader'}" permanently?`}
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
