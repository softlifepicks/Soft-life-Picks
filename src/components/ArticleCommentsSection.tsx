import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  CornerDownRight,
  HelpCircle,
  MessageCircle,
  MessageSquarePlus,
  Search,
  Send,
  Star,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchApprovedArticleComments,
  submitArticleComment,
} from '../lib/cmsService';
import type { ArticleComment } from '../types/cms';

export interface QaSummarySnapshot {
  totalQuestions: number;
  answeredQuestions: number;
  ratedCount: number;
  avgRating: number;
  helpfulPct: number | null;
}

interface ArticleCommentsSectionProps {
  articleId: string;
  articleSlug: string;
  articleTitle?: string;
  articleAuthorId?: string;
  articleAuthorName?: string;
  isReview?: boolean;
  onSummaryChange?: (summary: QaSummarySnapshot) => void;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Needs work',
  2: 'Fair',
  3: 'Good',
  4: 'Very helpful',
  5: 'Loved it',
};

const REVIEW_TOPICS = ['Quality', 'Fit & Sizing', 'Everyday Use', 'Value', 'Comparison', 'Care'];
const ARTICLE_TOPICS = ['Takeaways', 'Tips', 'Experience', 'Follow-up'];

const FEEDBACK_STORAGE_PREFIX = 'softlifepicks_feedback_';
const UPVOTES_STORAGE_PREFIX = 'softlifepicks_comment_upvotes_';

type ViewTab = 'all' | 'questions' | 'thoughts';
type QuestionStatusFilter = 'all' | 'answered' | 'open';
type CommentSort = 'newest' | 'highest' | 'helpful';
type ComposerMode = 'question' | 'thought';

function formatCommentDate(val: unknown): string {
  if (!val) return 'Recently';
  if (typeof val === 'object' && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return 'Recently';
}

function getCommentMillis(val: unknown): number {
  if (
    val &&
    typeof val === 'object' &&
    typeof (val as { toMillis?: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'R';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getEntryKind(item: ArticleComment): 'thought' | 'question' | 'answer' {
  if (item.kind === 'question' || item.kind === 'answer' || item.kind === 'thought') {
    return item.kind;
  }
  return item.parentId ? 'answer' : 'thought';
}

function readStoredFeedback(articleId: string): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${FEEDBACK_STORAGE_PREFIX}${articleId}`);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

function writeStoredFeedback(articleId: string, value: boolean) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${FEEDBACK_STORAGE_PREFIX}${articleId}`, String(value));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function readStoredUpvotes(articleId: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${UPVOTES_STORAGE_PREFIX}${articleId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function writeStoredUpvotes(articleId: string, ids: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${UPVOTES_STORAGE_PREFIX}${articleId}`, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function hasTooManyLinks(text: string): boolean {
  const matches = text.match(/https?:\/\//gi) || [];
  return matches.length > 1;
}

function StarDisplay({ rating, size = 'sm' }: { rating: number; size?: 'xs' | 'sm' }) {
  const starSize = size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5';
  return (
    <span
      className="inline-flex items-center gap-0.5 shrink-0"
      aria-label={`Rated ${rating} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= Math.round(rating);
        return (
          <Star
            key={star}
            className={`${starSize} ${filled ? 'text-[#A56572] fill-[#A56572]' : 'text-[#D8CCBF]'}`}
            strokeWidth={1.7}
            aria-hidden="true"
          />
        );
      })}
    </span>
  );
}

export function ArticleCommentsSection({
  articleId,
  articleSlug,
  articleTitle,
  articleAuthorId,
  articleAuthorName,
  isReview = true,
  onSummaryChange,
}: ArticleCommentsSectionProps) {
  const { cmsUser, role, authReady } = useAuth();
  const resolvedAuthorName = (articleAuthorName || '').trim();
  const canSignAsEditorialTeam = Boolean(
    authReady &&
      cmsUser &&
      cmsUser.status === 'active' &&
      (role === 'super_admin' ||
        role === 'editor' ||
        (role === 'author' && articleAuthorId && cmsUser.uid === articleAuthorId))
  );
  const officialReplyName = resolvedAuthorName || cmsUser?.displayName || 'Editorial Team';
  const composerRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [comments, setComments] = useState<ArticleComment[]>([]);
  const [loading, setLoading] = useState(true);

  // Browsing & filter state
  const [viewTab, setViewTab] = useState<ViewTab>('all');
  const [questionStatus, setQuestionStatus] = useState<QuestionStatusFilter>('all');
  const [sortBy, setSortBy] = useState<CommentSort>('newest');
  const [searchQuery, setSearchQuery] = useState('');

  // Quick helpfulness vote & per-comment upvote state (stored locally per reader)
  const [quickVote, setQuickVote] = useState<boolean | null>(() => readStoredFeedback(articleId));
  const [upvotedIds, setUpvotedIds] = useState<string[]>(() => readStoredUpvotes(articleId));

  // Main composer state
  const [composerMode, setComposerMode] = useState<ComposerMode>('question');
  const [authorName, setAuthorName] = useState('');
  const [content, setContent] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [rating, setRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [helpfulChoice, setHelpfulChoice] = useState<boolean | null>(() =>
    readStoredFeedback(articleId)
  );
  const [honeypot, setHoneypot] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedInfo, setSubmittedInfo] = useState<{
    mode: ComposerMode;
    rating: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Inline reply / answer composer state
  const [activeReplyParentId, setActiveReplyParentId] = useState<string | null>(null);
  const [replyAuthor, setReplyAuthor] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [replyHoneypot, setReplyHoneypot] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyNoticeByParent, setReplyNoticeByParent] = useState<Record<string, string>>({});

  const topicOptions = isReview ? REVIEW_TOPICS : ARTICLE_TOPICS;
  const itemNoun = isReview ? 'review' : 'article';

  useEffect(() => {
    const stored = readStoredFeedback(articleId);
    setQuickVote(stored);
    setHelpfulChoice(stored);
    setUpvotedIds(readStoredUpvotes(articleId));
    setSubmittedInfo(null);
    setError(null);
    setActiveReplyParentId(null);
    setReplyNoticeByParent({});
    setSearchQuery('');
    setSelectedTopic('');
  }, [articleId]);

  useEffect(() => {
    if (!authReady) return;
    if (canSignAsEditorialTeam) {
      setReplyAuthor(officialReplyName);
    } else {
      setReplyAuthor((prev) =>
        prev === officialReplyName || prev === cmsUser?.displayName ? '' : prev
      );
    }
  }, [articleId, authReady, canSignAsEditorialTeam, officialReplyName, cmsUser?.displayName]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchApprovedArticleComments(articleId)
      .then((rows) => {
        if (active) setComments(rows);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [articleId]);

  // Separate top-level entries from threaded replies/answers (backward compatible)
  const { topLevelEntries, repliesByParent, questionCount, thoughtCount, answeredCount } =
    useMemo(() => {
      const ids = new Set(comments.map((c) => c.id));
      const repliesMap = new Map<string, ArticleComment[]>();
      const topLevel: ArticleComment[] = [];

      for (const item of comments) {
        const parentId = item.parentId?.trim();
        if (parentId && ids.has(parentId)) {
          const existingList = repliesMap.get(parentId) || [];
          existingList.push(item);
          repliesMap.set(parentId, existingList);
        } else {
          topLevel.push(item);
        }
      }

      // Sort replies chronologically (oldest first so the conversation reads naturally)
      repliesMap.forEach((list, key) => {
        repliesMap.set(
          key,
          [...list].sort((a, b) => {
            if (Boolean(a.isOfficial) !== Boolean(b.isOfficial)) {
              return a.isOfficial ? -1 : 1;
            }
            return getCommentMillis(a.createdAt) - getCommentMillis(b.createdAt);
          })
        );
      });

      const qEntries = topLevel.filter((c) => getEntryKind(c) === 'question');
      const tEntries = topLevel.filter((c) => getEntryKind(c) !== 'question');
      const answered = qEntries.filter((q) => (repliesMap.get(q.id)?.length || 0) > 0).length;

      return {
        topLevelEntries: topLevel,
        repliesByParent: repliesMap,
        questionCount: qEntries.length,
        thoughtCount: tEntries.length,
        answeredCount: answered,
      };
    }, [comments]);

  const ratingStats = useMemo(() => {
    const rated = comments.filter(
      (c) => typeof c.rating === 'number' && c.rating >= 1 && c.rating <= 5
    );
    const totalRated = rated.length;
    const sum = rated.reduce((acc, c) => acc + (c.rating || 0), 0);
    const average = totalRated > 0 ? sum / totalRated : 0;
    const counts = [5, 4, 3, 2, 1].map((stars) => {
      const count = rated.filter((c) => Math.round(c.rating || 0) === stars).length;
      const pct = totalRated > 0 ? Math.round((count / totalRated) * 100) : 0;
      return { stars, count, pct };
    });

    const feedbackVotes = comments.filter((c) => typeof c.helpful === 'boolean');
    const helpfulCount = feedbackVotes.filter((c) => c.helpful === true).length;
    const helpfulPct =
      feedbackVotes.length > 0 ? Math.round((helpfulCount / feedbackVotes.length) * 100) : null;

    return {
      totalRated,
      average,
      counts,
      helpfulCount,
      helpfulTotal: feedbackVotes.length,
      helpfulPct,
    };
  }, [comments]);

  useEffect(() => {
    if (loading || !onSummaryChange) return;
    onSummaryChange({
      totalQuestions: questionCount,
      answeredQuestions: answeredCount,
      ratedCount: ratingStats.totalRated,
      avgRating: ratingStats.average,
      helpfulPct: ratingStats.helpfulPct,
    });
  }, [
    loading,
    onSummaryChange,
    questionCount,
    answeredCount,
    ratingStats.totalRated,
    ratingStats.average,
    ratingStats.helpfulPct,
  ]);

  const upvotedSet = useMemo(() => new Set(upvotedIds), [upvotedIds]);

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = topLevelEntries.filter((item) => {
      const kind = getEntryKind(item);
      if (viewTab === 'questions' && kind !== 'question') return false;
      if (viewTab === 'thoughts' && kind === 'question') return false;

      if (viewTab === 'questions' && questionStatus !== 'all') {
        const hasReplies = (repliesByParent.get(item.id)?.length || 0) > 0;
        if (questionStatus === 'answered' && !hasReplies) return false;
        if (questionStatus === 'open' && hasReplies) return false;
      }

      if (q) {
        const replies = repliesByParent.get(item.id) || [];
        const hay = [
          item.authorName,
          item.content,
          item.topic || '',
          ...replies.map((r) => `${r.authorName} ${r.content}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'highest') {
        const ra = a.rating || 0;
        const rb = b.rating || 0;
        if (rb !== ra) return rb - ra;
      } else if (sortBy === 'helpful') {
        const ha = (upvotedSet.has(a.id) ? 1 : 0) + (a.helpful ? 1 : 0);
        const hb = (upvotedSet.has(b.id) ? 1 : 0) + (b.helpful ? 1 : 0);
        if (hb !== ha) return hb - ha;
        const repA = repliesByParent.get(a.id)?.length || 0;
        const repB = repliesByParent.get(b.id)?.length || 0;
        if (repB !== repA) return repB - repA;
      }
      return getCommentMillis(b.createdAt) - getCommentMillis(a.createdAt);
    });
  }, [topLevelEntries, viewTab, questionStatus, searchQuery, sortBy, repliesByParent, upvotedSet]);

  const handleQuickVote = (value: boolean) => {
    setQuickVote(value);
    setHelpfulChoice(value);
    writeStoredFeedback(articleId, value);
  };

  const handleToggleUpvote = (id: string) => {
    setUpvotedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      writeStoredUpvotes(articleId, next);
      return next;
    });
  };

  const jumpToComposer = (mode: ComposerMode) => {
    setComposerMode(mode);
    setSubmittedInfo(null);
    setError(null);
    requestAnimationFrame(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => {
        composerInputRef.current?.focus({ preventScroll: true });
      }, 280);
    });
  };

  const openReplyBox = (parentId: string) => {
    setActiveReplyParentId((prev) => (prev === parentId ? null : parentId));
    setReplyError(null);
    setReplyBody('');
    if (canSignAsEditorialTeam) {
      setReplyAuthor(officialReplyName);
    } else if (replyAuthor === officialReplyName) {
      setReplyAuthor('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (honeypot.trim()) {
      setSubmittedInfo({ mode: composerMode, rating });
      setAuthorName('');
      setContent('');
      return;
    }

    const cleanName = authorName.trim();
    const cleanBody = content.trim();
    if (cleanName.length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    if (cleanBody.length < 4) {
      setError(
        composerMode === 'question'
          ? 'Please enter a brief question before posting.'
          : 'Please share a brief thought before posting.'
      );
      return;
    }
    if (hasTooManyLinks(cleanBody)) {
      setError('Please avoid including multiple links in your post.');
      return;
    }

    setSubmitting(true);
    try {
      await submitArticleComment({
        articleId,
        articleSlug,
        authorName: cleanName,
        content: cleanBody,
        kind: composerMode,
        ...(selectedTopic ? { topic: selectedTopic } : {}),
        ...(composerMode === 'thought' && rating >= 1 && rating <= 5 ? { rating } : {}),
        ...(composerMode === 'thought' && typeof helpfulChoice === 'boolean'
          ? { helpful: helpfulChoice }
          : {}),
      });
      setSubmittedInfo({ mode: composerMode, rating: composerMode === 'thought' ? rating : 0 });
      setAuthorName('');
      setContent('');
      setSelectedTopic('');
      setRating(0);
      setHoverRating(0);
    } catch {
      setError('Unable to submit right now. Please try again shortly.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplySubmit = async (e: React.FormEvent, parent: ArticleComment) => {
    e.preventDefault();
    setReplyError(null);

    if (replyHoneypot.trim()) {
      setReplyNoticeByParent((prev) => ({
        ...prev,
        [parent.id]: 'Thanks! Your reply has been received for review.',
      }));
      setReplyBody('');
      setActiveReplyParentId(null);
      return;
    }

    const cleanName = canSignAsEditorialTeam ? officialReplyName : replyAuthor.trim();
    const cleanBody = replyBody.trim();
    if (!canSignAsEditorialTeam && cleanName.length < 2) {
      setReplyError('Please enter your name (at least 2 characters).');
      return;
    }
    if (cleanBody.length < 2) {
      setReplyError('Please write a brief answer or reply.');
      return;
    }
    if (hasTooManyLinks(cleanBody)) {
      setReplyError('Please avoid including multiple links in replies.');
      return;
    }

    setReplySubmitting(true);
    try {
      await submitArticleComment({
        articleId,
        articleSlug,
        authorName: cleanName,
        content: cleanBody,
        kind: 'answer',
        parentId: parent.id,
        ...(parent.topic ? { topic: parent.topic } : {}),
        ...(canSignAsEditorialTeam ? { isOfficial: true } : {}),
      });
      setReplyNoticeByParent((prev) => ({
        ...prev,
        [parent.id]: canSignAsEditorialTeam
          ? 'Thank you! Your Editorial Team reply has been submitted and will appear once approved by an admin or editor.'
          : 'Thank you! Your reply has been submitted and will appear as Public once approved by an admin or editor.',
      }));
      setReplyBody('');
      setActiveReplyParentId(null);
    } catch {
      setReplyError('Unable to submit reply right now. Please try again.');
    } finally {
      setReplySubmitting(false);
    }
  };

  const activeStar = hoverRating || rating;

  return (
    <section id="comments" className="pt-8 border-t border-[#EFE8E1] space-y-6 scroll-mt-24">
      {/* Section Heading */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1">
            Reader Q&amp;A &amp; Community
          </p>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]">
            Questions &amp; Community Thoughts
          </h2>
          <p className="text-xs text-[#7B736C] mt-1">
            Ask about real-life wear, sizing, or care, or share your own thoughts with fellow
            readers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => jumpToComposer('question')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] hover:bg-[#4A4643] text-white text-xs font-medium transition-colors cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" strokeWidth={1.8} />
            <span>Ask a Question</span>
          </button>
          <button
            type="button"
            onClick={() => jumpToComposer('thought')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#FFFDFA] border border-[#DFD5CA] hover:border-[#A56572] text-[#34312F] hover:text-[#A56572] text-xs font-medium transition-colors cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" strokeWidth={1.8} />
            <span>Share a Thought</span>
          </button>
        </div>
      </div>

      {/* Quick Reader Feedback & Live Rating Summary Card */}
      <div className="bg-[#F8F4F0] border border-[#E8DDD4] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="font-serif text-lg sm:text-xl font-semibold text-[#34312F]">
              Was this {itemNoun} helpful?
            </p>
            <p className="text-xs text-[#7B736C] mt-0.5">
              {quickVote !== null
                ? 'Thanks for voting! Add a question or rating below to help other readers.'
                : 'Your quick impression helps our editorial team refine future guides.'}
            </p>
          </div>
          <div
            className="flex items-center gap-2 shrink-0"
            role="group"
            aria-label="Quick helpfulness feedback"
          >
            <button
              type="button"
              aria-pressed={quickVote === true}
              onClick={() => handleQuickVote(true)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                quickVote === true
                  ? 'bg-[#A56572] border-[#A56572] text-white'
                  : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#34312F] hover:border-[#A56572] hover:text-[#A56572]'
              }`}
            >
              <ThumbsUp className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Helpful</span>
            </button>
            <button
              type="button"
              aria-pressed={quickVote === false}
              onClick={() => handleQuickVote(false)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                quickVote === false
                  ? 'bg-[#34312F] border-[#34312F] text-white'
                  : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F] hover:text-[#34312F]'
              }`}
            >
              <ThumbsDown className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Could be better</span>
            </button>
          </div>
        </div>

        {(ratingStats.totalRated > 0 || ratingStats.helpfulPct !== null || questionCount > 0) && (
          <div className="pt-4 border-t border-[#EAE1D6] grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
            {ratingStats.totalRated > 0 ? (
              <>
                <div className="sm:col-span-4 flex items-center gap-3.5">
                  <span className="font-serif text-4xl font-semibold text-[#34312F] tabular-nums leading-none">
                    {ratingStats.average.toFixed(1)}
                  </span>
                  <div className="space-y-1">
                    <StarDisplay rating={ratingStats.average} />
                    <p className="text-[11px] text-[#7B736C] tabular-nums">
                      {ratingStats.totalRated} reader{' '}
                      {ratingStats.totalRated === 1 ? 'rating' : 'ratings'}
                    </p>
                  </div>
                </div>
                <div className="sm:col-span-8 space-y-1.5">
                  {ratingStats.counts.map((row) => (
                    <div
                      key={row.stars}
                      className="flex items-center gap-2.5 text-[11px] text-[#6B645E]"
                    >
                      <span className="w-7 tabular-nums text-right shrink-0">{row.stars}★</span>
                      <div className="flex-1 h-1.5 rounded-full bg-[#EAE1D6] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#A56572] transition-all duration-300"
                          style={{ width: `${row.pct}%` }}
                        />
                      </div>
                      <span className="w-6 tabular-nums text-right shrink-0 text-[#8A8078]">
                        {row.count}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : null}

            <div className="sm:col-span-12 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[#5E5751] tabular-nums">
              {ratingStats.helpfulPct !== null && (
                <span>
                  <span className="font-semibold text-[#34312F]">{ratingStats.helpfulPct}%</span>{' '}
                  found this {itemNoun} helpful ({ratingStats.helpfulCount}/
                  {ratingStats.helpfulTotal})
                </span>
              )}
              {questionCount > 0 && (
                <span>
                  <span className="font-semibold text-[#34312F]">{answeredCount}</span> of{' '}
                  <span className="font-semibold text-[#34312F]">{questionCount}</span> reader{' '}
                  {questionCount === 1 ? 'question' : 'questions'} answered
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Filter Tabs, Search & Sort Controls */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Filter community posts"
          >
            {(
              [
                { id: 'all', label: 'All', count: topLevelEntries.length },
                { id: 'questions', label: 'Q&A Questions', count: questionCount },
                { id: 'thoughts', label: 'Community Thoughts', count: thoughtCount },
              ] as Array<{ id: ViewTab; label: string; count: number }>
            ).map((tab) => {
              const active = viewTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setViewTab(tab.id);
                    if (tab.id !== 'questions') setQuestionStatus('all');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#34312F] border-[#34312F] text-white'
                      : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#A56572] hover:text-[#34312F]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-[11px] tabular-nums ${
                      active ? 'text-[#E8DDD4]' : 'text-[#8A8078]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {topLevelEntries.length >= 2 && (
            <div className="flex items-center gap-1.5" role="group" aria-label="Sort entries">
              {(
                [
                  { id: 'newest', label: 'Newest' },
                  { id: 'helpful', label: 'Most Helpful' },
                  { id: 'highest', label: 'Highest Rated' },
                ] as Array<{ id: CommentSort; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={sortBy === opt.id}
                  onClick={() => setSortBy(opt.id)}
                  className={`px-3 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                    sortBy === opt.id
                      ? 'bg-[#F4E8E5] border-[#D9BAC0] text-[#7D4652]'
                      : 'bg-[#FFFDFA] border-[#EAE1D6] text-[#6B645E] hover:border-[#C9A98F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {(viewTab === 'questions' && questionCount > 0) || topLevelEntries.length >= 3 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            {viewTab === 'questions' && questionCount > 0 ? (
              <div className="flex items-center gap-1.5" role="group" aria-label="Question status">
                {(
                  [
                    { id: 'all', label: 'All questions' },
                    { id: 'answered', label: 'Answered' },
                    { id: 'open', label: 'Needs answer' },
                  ] as Array<{ id: QuestionStatusFilter; label: string }>
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    aria-pressed={questionStatus === st.id}
                    onClick={() => setQuestionStatus(st.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      questionStatus === st.id
                        ? 'bg-[#F4F8F4] text-[#2D5F36] border border-[#D4E4D4]'
                        : 'text-[#6B645E] hover:text-[#34312F] border border-transparent hover:bg-[#F8F4F0]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            ) : (
              <span />
            )}

            {topLevelEntries.length >= 3 && (
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#8A8078] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search questions or thoughts..."
                  aria-label="Search reader questions and thoughts"
                  className="w-full pl-8 pr-8 py-1.5 bg-[#FFFDFA] border border-[#DFD5CA] rounded-full text-xs text-[#34312F] placeholder:text-[#9A9088] focus:outline-none focus:border-[#A56572]"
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
            )}
          </div>
        ) : null}
      </div>

      {/* Approved Q&A Threads & Community Thoughts */}
      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading reader conversation">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-2xl bg-[#F4ECE7]/55 border border-[#EAE1D6] animate-pulse"
            />
          ))}
        </div>
      ) : visibleEntries.length > 0 ? (
        <div className="space-y-4">
          {visibleEntries.map((item) => {
            const isQuestion = getEntryKind(item) === 'question';
            const replies = repliesByParent.get(item.id) || [];
            const isUpvoted = upvotedSet.has(item.id);
            const isReplyOpen = activeReplyParentId === item.id;
            const replyNotice = replyNoticeByParent[item.id];

            return (
              <article
                key={item.id}
                className={`rounded-2xl p-5 space-y-3.5 matte-shadow-xs border transition-colors ${
                  isQuestion
                    ? 'bg-[#FFFDFA] border-[#DFD0C3]'
                    : 'bg-[#FFFDFA] border-[#E8DDD4]'
                }`}
              >
                {/* Header Row */}
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      aria-hidden="true"
                      className={`w-8 h-8 rounded-full text-[11px] font-semibold inline-flex items-center justify-center shrink-0 ${
                        isQuestion
                          ? 'bg-[#34312F] text-[#FCF9F4]'
                          : 'bg-[#F4E8E5] text-[#7D4652]'
                      }`}
                    >
                      {isQuestion ? (
                        <HelpCircle className="w-4 h-4" strokeWidth={1.9} />
                      ) : (
                        getInitials(item.authorName)
                      )}
                    </span>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-[#34312F] truncate">
                          {item.authorName}
                        </span>
                        {isQuestion && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A56572]">
                            Question
                          </span>
                        )}
                        {item.topic && (
                          <span className="px-2 py-0.5 rounded-full bg-[#F8F4F0] border border-[#E8DDD4] text-[10px] font-medium text-[#6B645E]">
                            {item.topic}
                          </span>
                        )}
                        {typeof item.rating === 'number' && item.rating >= 1 && (
                          <StarDisplay rating={item.rating} size="xs" />
                        )}
                      </div>
                      <p className="text-[11px] text-[#8A8078]">
                        {formatCommentDate(item.createdAt)}
                      </p>
                    </div>
                  </div>

                  {/* Right Status Tag */}
                  {isQuestion ? (
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${
                        replies.length > 0
                          ? 'bg-[#F4F8F4] text-[#2D5F36] border border-[#D4E4D4]'
                          : 'bg-[#FAF5EE] text-[#8C715B] border border-[#E6D9CC]'
                      }`}
                    >
                      {replies.length > 0 ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          <span>
                            {replies.length} {replies.length === 1 ? 'answer' : 'answers'}
                          </span>
                        </>
                      ) : (
                        <span>Open question</span>
                      )}
                    </span>
                  ) : typeof item.helpful === 'boolean' ? (
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap ${
                        item.helpful
                          ? 'bg-[#F4F8F4] text-[#2D5F36] border border-[#D4E4D4]'
                          : 'bg-[#F8F4F0] text-[#7B736C] border border-[#EAE1D8]'
                      }`}
                    >
                      {item.helpful ? (
                        <>
                          <ThumbsUp className="w-2.5 h-2.5" />
                          <span>Found helpful</span>
                        </>
                      ) : (
                        <>
                          <ThumbsDown className="w-2.5 h-2.5" />
                          <span>Feedback</span>
                        </>
                      )}
                    </span>
                  ) : null}
                </div>

                {/* Body */}
                <p
                  className={`leading-relaxed whitespace-pre-line pl-11 ${
                    isQuestion
                      ? 'text-[15px] font-medium text-[#34312F]'
                      : 'text-sm text-[#4A4643]'
                  }`}
                >
                  {item.content}
                </p>

                {/* Action Footer */}
                <div className="flex flex-wrap items-center gap-4 pl-11 pt-0.5">
                  <button
                    type="button"
                    aria-pressed={isUpvoted}
                    onClick={() => handleToggleUpvote(item.id)}
                    className={`inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      isUpvoted
                        ? 'text-[#A56572]'
                        : 'text-[#7B736C] hover:text-[#34312F]'
                    }`}
                  >
                    <ThumbsUp
                      className={`w-3.5 h-3.5 ${isUpvoted ? 'fill-[#A56572]/20' : ''}`}
                      strokeWidth={1.75}
                    />
                    <span>{isUpvoted ? 'Marked helpful (1)' : 'Helpful'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openReplyBox(item.id)}
                    aria-expanded={isReplyOpen}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#7B736C] hover:text-[#A56572] transition-colors cursor-pointer"
                  >
                    <CornerDownRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>{isQuestion ? 'Answer question' : 'Reply'}</span>
                  </button>
                </div>

                {/* Threaded Replies / Answers */}
                {replies.length > 0 && (
                  <div className="ml-5 sm:ml-11 pl-4 border-l-2 border-[#EAE1D6] space-y-3 pt-1">
                    {replies.map((reply) => (
                      <div
                        key={reply.id}
                        className={`rounded-xl p-3.5 space-y-1.5 ${
                          reply.isOfficial
                            ? 'bg-[#FBF5F4] border border-[#EBD5D2]'
                            : 'bg-[#FAF7F4] border border-[#EFE8E1]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-[#34312F]">
                            {reply.isOfficial
                              ? resolvedAuthorName || reply.authorName
                              : reply.authorName}
                          </span>
                          {reply.isOfficial ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4E8E5] text-[#7D4652] text-[10px] font-medium">
                              <BadgeCheck className="w-3 h-3 text-[#A56572]" />
                              <span>Editorial Team</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F2ECE6] border border-[#E2D8CE] text-[#6B645E] text-[10px] font-medium">
                              Public
                            </span>
                          )}
                          <span className="text-[11px] text-[#8A8078]">
                            · {formatCommentDate(reply.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm text-[#4A4643] leading-relaxed whitespace-pre-line">
                          {reply.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {replyNotice && !isReplyOpen && (
                  <p className="ml-11 text-xs text-[#2D5F36] bg-[#F4F8F4] border border-[#D4E4D4] rounded-xl px-3.5 py-2">
                    {replyNotice}
                  </p>
                )}

                {/* Inline Reply / Answer Composer */}
                {isReplyOpen && (
                  <form
                    onSubmit={(e) => handleReplySubmit(e, item)}
                    className="ml-5 sm:ml-11 p-4 rounded-xl bg-[#FAF7F4] border border-[#E8DDD4] space-y-3"
                  >
                    <div className="hidden" aria-hidden="true">
                      <label htmlFor={`reply-website-${item.id}`}>Website</label>
                      <input
                        id={`reply-website-${item.id}`}
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={replyHoneypot}
                        onChange={(e) => setReplyHoneypot(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-[#34312F]">
                        {isQuestion
                          ? `Answer ${item.authorName}’s question`
                          : `Reply to ${item.authorName}`}
                      </p>
                      {authReady && canSignAsEditorialTeam && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] text-[#5E5751]">
                          <span className="font-semibold text-[#34312F]">{officialReplyName}</span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F4E8E5] text-[#7D4652] text-[10px] font-medium">
                            <BadgeCheck className="w-3 h-3 text-[#A56572]" />
                            <span>Editorial Team</span>
                          </span>
                        </div>
                      )}
                    </div>

                    {!canSignAsEditorialTeam && (
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={replyAuthor}
                        onChange={(e) => setReplyAuthor(e.target.value)}
                        placeholder="Your name"
                        aria-label="Your name"
                        className="w-full sm:max-w-xs px-3.5 py-2 bg-[#FFFDFC] border border-[#DFD5CA] rounded-full text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                      />
                    )}

                    <textarea
                      rows={2}
                      required
                      maxLength={1500}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder={
                        isQuestion
                          ? 'Share your experience or helpful answer...'
                          : 'Add a thoughtful reply...'
                      }
                      aria-label={isQuestion ? 'Your answer' : 'Your reply'}
                      className="w-full px-3.5 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-xl text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
                    />

                    {replyError && <p className="text-xs text-[#9E3535]">{replyError}</p>}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-[#8A8078]">
                        {!authReady
                          ? 'Replies are reviewed before appearing publicly.'
                          : canSignAsEditorialTeam
                          ? `Will appear as ${officialReplyName} (Editorial Team) after admin or editor approval.`
                          : 'Will appear as Public after admin or editor approval.'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveReplyParentId(null)}
                          className="px-3 py-1.5 rounded-full text-xs font-medium text-[#6B645E] hover:text-[#34312F] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={replySubmitting}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>
                            {replySubmitting
                              ? 'Sending...'
                              : isQuestion
                              ? 'Post Answer'
                              : 'Post Reply'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-[#F4ECE7]/55 border border-[#EAE1D6] rounded-2xl p-6 text-center space-y-2.5">
          {viewTab === 'questions' ? (
            <HelpCircle className="w-5 h-5 text-[#A56572] mx-auto" />
          ) : (
            <MessageCircle className="w-5 h-5 text-[#A56572] mx-auto" />
          )}
          <p className="text-sm font-medium text-[#34312F]">
            {searchQuery.trim()
              ? 'No matching questions or thoughts found.'
              : viewTab === 'questions'
              ? questionStatus !== 'all'
                ? 'No questions match that filter yet.'
                : `No reader questions yet for this ${itemNoun}.`
              : viewTab === 'thoughts'
              ? `No community thoughts shared yet for this ${itemNoun}.`
              : `Start the conversation on this ${itemNoun}.`}
          </p>
          <p className="text-xs text-[#6B645E] max-w-md mx-auto">
            {searchQuery.trim()
              ? 'Try clearing your search to browse the full reader conversation.'
              : 'Ask about fit, durability, or everyday feel, or leave a quick note for fellow readers.'}
          </p>
          {searchQuery.trim() ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs font-medium text-[#A56572] underline underline-offset-4 cursor-pointer"
            >
              Clear search
            </button>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => jumpToComposer('question')}
                className="px-4 py-1.5 rounded-full bg-[#34312F] text-white text-xs font-medium cursor-pointer"
              >
                Ask the first question
              </button>
              <button
                type="button"
                onClick={() => jumpToComposer('thought')}
                className="px-4 py-1.5 rounded-full bg-[#FFFDFA] border border-[#DFD5CA] text-[#34312F] text-xs font-medium cursor-pointer"
              >
                Share a thought
              </button>
            </div>
          )}
        </div>
      )}

      {/* Dual-Mode Composer: Ask a Question / Share a Thought */}
      <div
        id="community-composer"
        ref={composerRef}
        className="bg-[#FFFDFA] border border-[#EAE1D6] rounded-2xl p-6 space-y-5 matte-shadow-xs scroll-mt-24"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#34312F]">
              {composerMode === 'question' ? 'Ask a Question' : 'Share Your Thoughts'}
            </h3>
            {articleTitle && (
              <p className="text-xs text-[#7B736C] mt-0.5 line-clamp-1">
                About &ldquo;{articleTitle}&rdquo;
              </p>
            )}
          </div>

          {/* Mode Toggle */}
          <div
            className="inline-flex p-1 rounded-full bg-[#F4ECE7] border border-[#E8DDD4] self-start sm:self-auto"
            role="tablist"
            aria-label="Choose post type"
          >
            <button
              type="button"
              role="tab"
              aria-selected={composerMode === 'question'}
              onClick={() => {
                setComposerMode('question');
                setSubmittedInfo(null);
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                composerMode === 'question'
                  ? 'bg-[#34312F] text-white'
                  : 'text-[#5E5751] hover:text-[#34312F]'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Ask Q&amp;A</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={composerMode === 'thought'}
              onClick={() => {
                setComposerMode('thought');
                setSubmittedInfo(null);
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                composerMode === 'thought'
                  ? 'bg-[#A56572] text-white'
                  : 'text-[#5E5751] hover:text-[#34312F]'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Share Thought</span>
            </button>
          </div>
        </div>

        {submittedInfo ? (
          <div className="panel-transition space-y-3">
            <div className="flex items-start gap-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-2xl p-4 text-sm text-[#2D5F36]">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">
                  {submittedInfo.mode === 'question'
                    ? 'Thank you for your question.'
                    : `Thank you for sharing your thoughts${
                        submittedInfo.rating > 0
                          ? ` and ${submittedInfo.rating}-star rating`
                          : ''
                      }.`}
                </p>
                <p className="text-xs mt-0.5 opacity-90">
                  It has been sent to our editorial team and will appear here once approved.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSubmittedInfo(null)}
              className="text-xs font-medium text-[#A56572] hover:text-[#7D4652] underline underline-offset-4 cursor-pointer"
            >
              {submittedInfo.mode === 'question' ? 'Ask another question' : 'Write another thought'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Anti-spam honeypot */}
            <div className="hidden" aria-hidden="true">
              <label htmlFor="comment-website">Website</label>
              <input
                id="comment-website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            {/* Optional Topic Chips */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#5E5751]">
                Topic (optional)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {topicOptions.map((topic) => {
                  const active = selectedTopic === topic;
                  return (
                    <button
                      key={topic}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedTopic((prev) => (prev === topic ? '' : topic))}
                      className={`px-3 py-1 rounded-full border text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#34312F] border-[#34312F] text-white'
                          : 'bg-[#FAF7F4] border-[#E8DDD4] text-[#5E5751] hover:border-[#A56572]'
                      }`}
                    >
                      {topic}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Star Rating + Helpful Toggle (Thought mode only) */}
            {composerMode === 'thought' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-[#FAF7F4] border border-[#EFE8E1]">
                <div>
                  <span className="block text-xs font-medium text-[#5E5751] mb-2">
                    Rate this {itemNoun} (optional)
                  </span>
                  <div
                    className="flex items-center gap-1"
                    role="radiogroup"
                    aria-label={`Rate this ${itemNoun} from 1 to 5 stars`}
                    onMouseLeave={() => setHoverRating(0)}
                  >
                    {[1, 2, 3, 4, 5].map((star) => {
                      const filled = star <= activeStar;
                      return (
                        <button
                          key={star}
                          type="button"
                          role="radio"
                          aria-checked={rating === star}
                          aria-label={`${star} ${star === 1 ? 'star' : 'stars'}: ${RATING_LABELS[star]}`}
                          onMouseEnter={() => setHoverRating(star)}
                          onClick={() => setRating((prev) => (prev === star ? 0 : star))}
                          className="p-1 rounded-full transition-transform duration-150 hover:scale-110 cursor-pointer"
                        >
                          <Star
                            className={`w-5 h-5 transition-colors ${
                              filled
                                ? 'text-[#A56572] fill-[#A56572]'
                                : 'text-[#CBBFB4] hover:text-[#A56572]'
                            }`}
                            strokeWidth={1.75}
                          />
                        </button>
                      );
                    })}
                    <span className="ml-2 text-xs text-[#7B736C] min-w-[5rem]">
                      {activeStar > 0 ? RATING_LABELS[activeStar] : 'Select stars'}
                    </span>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-[#5E5751] mb-2">
                    Overall impression (optional)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={helpfulChoice === true}
                      onClick={() => setHelpfulChoice((prev) => (prev === true ? null : true))}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                        helpfulChoice === true
                          ? 'bg-[#A56572] border-[#A56572] text-white'
                          : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#A56572]'
                      }`}
                    >
                      <ThumbsUp className="w-3 h-3" />
                      <span>Helpful</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={helpfulChoice === false}
                      onClick={() => setHelpfulChoice((prev) => (prev === false ? null : false))}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                        helpfulChoice === false
                          ? 'bg-[#34312F] border-[#34312F] text-white'
                          : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#C9A98F]'
                      }`}
                    >
                      <ThumbsDown className="w-3 h-3" />
                      <span>Needs more detail</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="comment-author" className="block text-xs font-medium text-[#5E5751] mb-1">
                Your Name
              </label>
              <input
                id="comment-author"
                type="text"
                required
                maxLength={80}
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="e.g. Hannah M."
                className="w-full sm:max-w-xs px-4 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="comment-body" className="block text-xs font-medium text-[#5E5751]">
                  {composerMode === 'question' ? 'Your Question' : 'Your Thought'}
                </label>
                <span className="text-[11px] text-[#8A8078] tabular-nums">
                  {content.length} / 1500
                </span>
              </div>
              <textarea
                ref={composerInputRef}
                id="comment-body"
                required
                rows={3}
                maxLength={1500}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={
                  composerMode === 'question'
                    ? isReview
                      ? 'Curious about sizing, fabric feel, washing, or how it holds up over time?'
                      : 'Have a follow-up question or want more detail on something we covered?'
                    : isReview
                    ? 'Have you tried this piece? Share your honest take with other readers...'
                    : 'What resonated with you, or what would you love us to explore next?'
                }
                className="w-full px-4 py-3 bg-[#FFFDFC] border border-[#DFD5CA] rounded-2xl text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
              />
            </div>

            {error && <p className="text-xs text-[#9E3535]">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-[#8A8078]">
                All questions, answers, and thoughts are reviewed to keep discussions calm and helpful.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className={`inline-flex items-center gap-2 px-5 py-2.5 text-white text-xs font-medium rounded-full transition-colors disabled:opacity-60 cursor-pointer ${
                  composerMode === 'question'
                    ? 'bg-[#34312F] hover:bg-[#4A4643]'
                    : 'bg-[#A56572] hover:bg-[#925562]'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Submitting...'
                    : composerMode === 'question'
                    ? 'Post Question'
                    : 'Post Thought'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
