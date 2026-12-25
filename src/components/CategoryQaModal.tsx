import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BadgeCheck,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  MessageCircle,
  MessageSquarePlus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { submitArticleComment, trackAffiliateClick } from '../lib/cmsService';
import { getArticleUrl } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import type { Article, ArticleComment, Product } from '../types/cms';

interface CategoryQaModalProps {
  open: boolean;
  onClose: () => void;
  categoryName: string;
  articles: Article[];
  products: Product[];
  comments: ArticleComment[];
  loadingComments?: boolean;
  initialTab?: 'browse' | 'ask';
}

interface UnifiedQaItem {
  id: string;
  source: 'reader' | 'faq';
  question: string;
  topic: string;
  authorName?: string;
  article: Article;
  product?: Product;
  replies: {
    id: string;
    authorName: string;
    content: string;
    isOfficial: boolean;
    dateLabel: string;
  }[];
  hasOfficialAnswer: boolean;
  isAnswered: boolean;
  timestampMs: number;
}

const QUESTION_TOPICS = ['Quality', 'Fit & Sizing', 'Everyday Use', 'Value', 'Comparison', 'Care'];
const READER_NAME_STORAGE_KEY = 'softlifepicks_reader_name';

function formatShortDate(val: unknown): string {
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

function getMillis(val: unknown): number {
  if (
    val &&
    typeof val === 'object' &&
    typeof (val as { toMillis?: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function getEntryKind(item: ArticleComment): 'thought' | 'question' | 'answer' {
  if (item.kind === 'question' || item.kind === 'answer' || item.kind === 'thought') {
    return item.kind;
  }
  return item.parentId ? 'answer' : 'thought';
}

function readSavedReaderName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(READER_NAME_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeSavedReaderName(name: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(READER_NAME_STORAGE_KEY, name);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function CategoryQaModal({
  open,
  onClose,
  categoryName,
  articles,
  products,
  comments,
  loadingComments = false,
  initialTab = 'browse',
}: CategoryQaModalProps) {
  const [activeTab, setActiveTab] = useState<'browse' | 'ask'>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTopic, setSelectedTopic] = useState<string>('All');
  const [answeredOnly, setAnsweredOnly] = useState(false);

  // Composer state
  const [targetArticleId, setTargetArticleId] = useState('');
  const [composerTopic, setComposerTopic] = useState('Quality');
  const [authorName, setAuthorName] = useState(() => readSavedReaderName());
  const [questionText, setQuestionText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submittedArticle, setSubmittedArticle] = useState<Article | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);

  const preferredArticles = useMemo(() => {
    const reviews = articles.filter((a) => isProductReviewArticle(a));
    return reviews.length > 0 ? [...reviews, ...articles.filter((a) => !isProductReviewArticle(a))] : articles;
  }, [articles]);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setSubmitError('');
      setSubmittedArticle(null);
      if (!targetArticleId || !articles.some((a) => a.id === targetArticleId)) {
        setTargetArticleId(preferredArticles[0]?.id || '');
      }
    }
  }, [open, initialTab, articles, preferredArticles, targetArticleId]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const articleById = useMemo(() => {
    const map = new Map<string, Article>();
    articles.forEach((a) => map.set(a.id, a));
    return map;
  }, [articles]);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      map.set(p.id, p);
    });
    return map;
  }, [products]);

  const productByArticleSlug = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => {
      if (p.relatedArticleSlug) map.set(p.relatedArticleSlug, p);
    });
    return map;
  }, [products]);

  const qaItems = useMemo<UnifiedQaItem[]>(() => {
    const repliesByParent = new Map<string, ArticleComment[]>();
    comments.forEach((c) => {
      if (c.parentId) {
        const list = repliesByParent.get(c.parentId) || [];
        list.push(c);
        repliesByParent.set(c.parentId, list);
      }
    });

    const readerItems: UnifiedQaItem[] = [];
    comments.forEach((c) => {
      if (c.parentId) return;
      if (getEntryKind(c) !== 'question') return;
      const article = articleById.get(c.articleId);
      if (!article) return;

      const rawReplies = (repliesByParent.get(c.id) || []).sort(
        (a, b) => Number(Boolean(b.isOfficial)) - Number(Boolean(a.isOfficial)) || getMillis(a.createdAt) - getMillis(b.createdAt)
      );

      const replies = rawReplies.map((r) => ({
        id: r.id,
        authorName: r.authorName,
        content: r.content,
        isOfficial: Boolean(r.isOfficial),
        dateLabel: formatShortDate(r.createdAt),
      }));

      const product =
        (article.productId ? productById.get(article.productId) : undefined) ||
        productByArticleSlug.get(article.slug);

      readerItems.push({
        id: `reader-${c.id}`,
        source: 'reader',
        question: c.content,
        topic: c.topic || 'General',
        authorName: c.authorName,
        article,
        product,
        replies,
        hasOfficialAnswer: replies.some((r) => r.isOfficial),
        isAnswered: replies.length > 0,
        timestampMs: getMillis(c.createdAt),
      });
    });

    const faqItems: UnifiedQaItem[] = [];
    articles.forEach((art) => {
      if (!Array.isArray(art.faqs)) return;
      const product =
        (art.productId ? productById.get(art.productId) : undefined) ||
        productByArticleSlug.get(art.slug);
      art.faqs.forEach((faq, idx) => {
        if (!faq?.question?.trim() || !faq?.answer?.trim()) return;
        faqItems.push({
          id: `faq-${art.id}-${idx}`,
          source: 'faq',
          question: faq.question.trim(),
          topic: 'Editor FAQ',
          article: art,
          product,
          replies: [
            {
              id: `faq-ans-${art.id}-${idx}`,
              authorName: art.authorName || 'Editorial Team',
              content: faq.answer.trim(),
              isOfficial: true,
              dateLabel: 'Review FAQ',
            },
          ],
          hasOfficialAnswer: true,
          isAnswered: true,
          timestampMs: 0,
        });
      });
    });

    return [
      ...readerItems.sort((a, b) => Number(b.hasOfficialAnswer) - Number(a.hasOfficialAnswer) || b.timestampMs - a.timestampMs),
      ...faqItems,
    ];
  }, [comments, articles, articleById, productById, productByArticleSlug]);

  const availableTopics = useMemo(() => {
    const set = new Set<string>();
    qaItems.forEach((item) => set.add(item.topic));
    return ['All', ...Array.from(set)];
  }, [qaItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return qaItems.filter((item) => {
      if (selectedTopic !== 'All' && item.topic !== selectedTopic) return false;
      if (answeredOnly && !item.isAnswered) return false;
      if (!q) return true;
      const haystack = [
        item.question,
        item.topic,
        item.article.title,
        item.product?.name || '',
        ...item.replies.map((r) => r.content),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [qaItems, selectedTopic, answeredOnly, searchQuery]);

  const answeredCount = useMemo(
    () => qaItems.filter((i) => i.isAnswered).length,
    [qaItems]
  );

  const handleSubmitQuestion = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    const target = articleById.get(targetArticleId) || preferredArticles[0];
    if (!target) {
      setSubmitError('There are no reviews in this category yet to attach your question to.');
      return;
    }
    const cleanName = authorName.trim();
    const cleanQuestion = questionText.trim();
    if (cleanName.length < 2) {
      setSubmitError('Please enter your first name or display name.');
      return;
    }
    if (cleanQuestion.length < 8) {
      setSubmitError('Please share a few more details so our editors can give a helpful answer.');
      return;
    }

    setSubmitting(true);
    try {
      await submitArticleComment({
        articleId: target.id,
        articleSlug: target.slug,
        authorName: cleanName,
        content: cleanQuestion,
        kind: 'question',
        topic: composerTopic,
      });
      writeSavedReaderName(cleanName);
      setQuestionText('');
      setSubmittedArticle(target);
    } catch {
      setSubmitError('We could not send your question right now. Please try again in a moment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAffiliateClick = (item: UnifiedQaItem, url: string) => {
    void trackAffiliateClick({
      affiliateLinkId: item.article.affiliateLinkId || item.product?.affiliateLinkId,
      productId: item.product?.id || item.article.productId,
      productName: item.product?.name || item.article.productName || item.article.title,
      articleId: item.article.id,
      articleSlug: item.article.slug,
      source: 'category-qa-modal',
    });
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="category-qa-modal-title"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close Q&A drawer"
        onClick={onClose}
        className="absolute inset-0 bg-[#2C2420]/40 backdrop-blur-[2px] cursor-default transition-opacity"
      />

      {/* Drawer Panel */}
      <div
        ref={panelRef}
        className="relative z-10 w-full max-w-lg h-full bg-[#FFFCF8] border-l border-[#E8DDD4] shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-6 sm:px-7 pt-6 pb-5 border-b border-[#EAE0D6] bg-[#FAF4EE]/80">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#A56572] font-medium mb-2">
                {categoryName} · Shopper Q&A
              </p>
              <h2
                id="category-qa-modal-title"
                className="font-serif text-2xl sm:text-[1.75rem] font-semibold text-[#34312F] leading-tight tracking-[-0.01em]"
              >
                Ask Before You Buy
              </h2>
              <p className="text-xs sm:text-[13px] text-[#6A615A] leading-relaxed mt-1.5">
                {qaItems.length > 0
                  ? `${answeredCount} answered ${answeredCount === 1 ? 'question' : 'questions'} across ${articles.length} ${articles.length === 1 ? 'guide' : 'guides'}, or ask our editors directly.`
                  : 'Real answers from our editorial team and fellow readers, no account needed.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Q&A drawer"
              className="h-9 w-9 rounded-full border border-[#DFD5CA] bg-white text-[#5E5751] hover:text-[#34312F] hover:border-[#C9A98F] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Mode Tabs */}
          <div className="mt-5 inline-flex items-center gap-1 p-1 rounded-full bg-[#EFE6DE] border border-[#E6DAD0]">
            <button
              type="button"
              onClick={() => setActiveTab('browse')}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'browse'
                  ? 'bg-[#FFFCF8] text-[#34312F] shadow-2xs'
                  : 'text-[#6A615A] hover:text-[#34312F]'
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5 text-[#A56572]" />
              <span>Answers ({qaItems.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('ask');
                setSubmittedArticle(null);
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                activeTab === 'ask'
                  ? 'bg-[#FFFCF8] text-[#34312F] shadow-2xs'
                  : 'text-[#6A615A] hover:text-[#34312F]'
              }`}
            >
              <MessageSquarePlus className="h-3.5 w-3.5 text-[#A56572]" />
              <span>Ask a Question</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-6">
          {activeTab === 'browse' ? (
            <div className="space-y-5">
              {/* Search & Filter */}
              {qaItems.length > 0 && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="h-4 w-4 text-[#8C8178] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={`Search ${categoryName.toLowerCase()} questions...`}
                      aria-label={`Search ${categoryName} questions`}
                      className="w-full pl-10 pr-4 py-2.5 rounded-2xl border border-[#E2D6CA] bg-white text-sm text-[#34312F] placeholder:text-[#9B9087] focus:outline-none focus:border-[#A56572] focus:ring-2 focus:ring-[#A56572]/15"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {availableTopics.map((topic) => (
                        <button
                          key={topic}
                          type="button"
                          onClick={() => setSelectedTopic(topic)}
                          className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                            selectedTopic === topic
                              ? 'bg-[#A56572] text-white'
                              : 'bg-[#F4ECE7] text-[#5E5751] hover:text-[#34312F] hover:bg-[#EBDFD7]'
                          }`}
                        >
                          {topic}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-[#6A615A] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={answeredOnly}
                      onChange={(e) => setAnsweredOnly(e.target.checked)}
                      className="rounded border-[#D4C7BA] text-[#A56572] focus:ring-[#A56572]"
                    />
                    Show answered questions only
                  </label>
                </div>
              )}

              {loadingComments ? (
                <div className="py-12 text-center text-sm text-[#7B736C]">
                  Loading recent reader questions…
                </div>
              ) : filteredItems.length > 0 ? (
                <div className="space-y-4">
                  {filteredItems.map((item) => {
                    const buyUrl = item.product?.amazonUrl || item.article.amazonUrl;
                    const priceLabel = item.product?.price;
                    return (
                      <article
                        key={item.id}
                        className="rounded-2xl border border-[#E8DDD4] bg-white p-5 space-y-3.5 transition-colors hover:border-[#D6C5B6]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-[#A56572]">
                            <HelpCircle className="h-3.5 w-3.5" />
                            <span>{item.topic}</span>
                          </span>
                          {item.hasOfficialAnswer ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4E6B58]">
                              <BadgeCheck className="h-3.5 w-3.5" />
                              Editorial answer
                            </span>
                          ) : item.isAnswered ? (
                            <span className="text-[11px] font-medium text-[#7B736C]">
                              Community reply
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-[#9A6F52]">
                              Awaiting reply
                            </span>
                          )}
                        </div>

                        <p className="font-serif text-[17px] font-medium text-[#34312F] leading-snug">
                          {item.question}
                        </p>

                        {item.replies.length > 0 && (
                          <div className="space-y-2.5 pl-3.5 border-l-2 border-[#E8DDD4]">
                            {item.replies.map((reply) => (
                              <div key={reply.id} className="space-y-1">
                                <div className="flex items-center gap-1.5 text-[11px] text-[#7B736C]">
                                  <span className="font-semibold text-[#4C4540]">
                                    {reply.isOfficial
                                      ? (item.article.authorName || '').trim() || reply.authorName
                                      : reply.authorName}
                                  </span>
                                  {reply.isOfficial ? (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#F4E8E5] text-[#7D4652] text-[10px] font-medium">
                                      <BadgeCheck className="h-3 w-3 text-[#A56572]" />
                                      <span>Editorial Team</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#F2ECE6] border border-[#E2D8CE] text-[#6B645E] text-[10px] font-medium">
                                      Public
                                    </span>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span>{reply.dateLabel}</span>
                                </div>
                                <p className="text-[13px] text-[#5E5751] leading-relaxed">
                                  {reply.content}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="pt-3 border-t border-[#F1E9E1] flex flex-wrap items-center justify-between gap-2">
                          <Link
                            to={`${getArticleUrl(item.article)}#comments`}
                            onClick={onClose}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#5E5751] hover:text-[#A56572] transition-colors min-w-0"
                          >
                            <span className="truncate max-w-[190px] sm:max-w-[230px]">
                              {item.article.title}
                            </span>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                          </Link>

                          {buyUrl && (
                            <button
                              type="button"
                              onClick={() => handleAffiliateClick(item, buyUrl)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F4ECE7] hover:bg-[#A56572] text-[#34312F] hover:text-white text-[11px] font-medium transition-colors cursor-pointer shrink-0"
                            >
                              <span>{priceLabel ? `Check Price (${priceLabel})` : 'Check Price'}</span>
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-3xl border border-[#E8DDD4] bg-[#F7F1EB] p-8 text-center space-y-3">
                  <div className="mx-auto h-11 w-11 rounded-2xl bg-white border border-[#E8DDD4] flex items-center justify-center text-[#A56572]">
                    <MessageCircle className="h-5 w-5" />
                  </div>
                  <h3 className="font-serif text-xl font-semibold text-[#34312F]">
                    {qaItems.length === 0 ? 'Be the first to ask' : 'No matching questions'}
                  </h3>
                  <p className="text-sm text-[#6A615A] leading-relaxed max-w-xs mx-auto">
                    {qaItems.length === 0
                      ? `Have a question about fit, longevity, or which ${categoryName.toLowerCase()} pick suits you best? Our editors answer every submission.`
                      : 'Try clearing your filter or ask our editorial team directly.'}
                  </p>
                  {articles.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setActiveTab('ask')}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors cursor-pointer mt-1"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      Ask an Editor
                    </button>
                  ) : (
                    <Link
                      to="/reviews"
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors mt-1"
                    >
                      Browse All Reviews
                    </Link>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              {articles.length === 0 ? (
                <div className="rounded-3xl border border-[#E8DDD4] bg-[#F7F1EB] p-8 text-center space-y-3">
                  <p className="font-serif text-xl font-semibold text-[#34312F]">
                    Reviews coming soon
                  </p>
                  <p className="text-sm text-[#6A615A] leading-relaxed">
                    Our editors are testing {categoryName.toLowerCase()} picks now. Explore published reviews in other guides to ask a question.
                  </p>
                  <Link
                    to="/reviews"
                    onClick={onClose}
                    className="inline-block px-5 py-2.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors"
                  >
                    Browse All Reviews
                  </Link>
                </div>
              ) : submittedArticle ? (
                <div className="rounded-3xl border border-[#D8E5DC] bg-[#F4F9F5] p-7 text-center space-y-3.5">
                  <div className="mx-auto h-11 w-11 rounded-full bg-white border border-[#CFE0D4] flex items-center justify-center text-[#4E6B58]">
                    <CheckCircle2 className="h-5 w-5" />
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-[#34312F]">
                    Question received
                  </h3>
                  <p className="text-sm text-[#5E5751] leading-relaxed max-w-sm mx-auto">
                    Thanks for asking. Our editorial team reviews every submission and will post the answer on{' '}
                    <span className="font-medium text-[#34312F]">{submittedArticle.title}</span>.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <Link
                      to={`${getArticleUrl(submittedArticle)}#comments`}
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium transition-colors"
                    >
                      View Review Q&A
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setSubmittedArticle(null)}
                      className="px-5 py-2.5 rounded-full border border-[#DFD5CA] bg-white text-[#5E5751] hover:text-[#34312F] text-xs font-medium transition-colors cursor-pointer"
                    >
                      Ask Another
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitQuestion} className="space-y-5">
                  <div>
                    <label
                      htmlFor="cat-qa-article"
                      className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#7B736C] mb-2"
                    >
                      Which review or guide?
                    </label>
                    <select
                      id="cat-qa-article"
                      value={targetArticleId}
                      onChange={(e) => setTargetArticleId(e.target.value)}
                      className="w-full rounded-2xl border border-[#E2D6CA] bg-white px-4 py-3 text-sm text-[#34312F] focus:outline-none focus:border-[#A56572] focus:ring-2 focus:ring-[#A56572]/15"
                    >
                      {preferredArticles.map((art) => (
                        <option key={art.id} value={art.id}>
                          {art.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#7B736C] mb-2">
                      Topic
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {QUESTION_TOPICS.map((topic) => (
                        <button
                          key={topic}
                          type="button"
                          onClick={() => setComposerTopic(topic)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                            composerTopic === topic
                              ? 'bg-[#A56572] text-white'
                              : 'bg-[#F4ECE7] text-[#5E5751] hover:text-[#34312F] hover:bg-[#EBDFD7]'
                          }`}
                        >
                          {topic}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="cat-qa-name"
                      className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#7B736C] mb-2"
                    >
                      Your Name
                    </label>
                    <input
                      id="cat-qa-name"
                      type="text"
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      placeholder="e.g. Maya"
                      maxLength={80}
                      required
                      className="w-full rounded-2xl border border-[#E2D6CA] bg-white px-4 py-3 text-sm text-[#34312F] placeholder:text-[#9B9087] focus:outline-none focus:border-[#A56572] focus:ring-2 focus:ring-[#A56572]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="cat-qa-question"
                      className="block text-[11px] uppercase tracking-[0.14em] font-medium text-[#7B736C] mb-2"
                    >
                      Your Question
                    </label>
                    <textarea
                      id="cat-qa-question"
                      value={questionText}
                      onChange={(e) => setQuestionText(e.target.value)}
                      placeholder={`Ask anything about ${categoryName.toLowerCase()} picks: wear, materials, sizing, or comparisons...`}
                      rows={4}
                      maxLength={2000}
                      required
                      className="w-full rounded-2xl border border-[#E2D6CA] bg-white px-4 py-3 text-sm text-[#34312F] placeholder:text-[#9B9087] leading-relaxed focus:outline-none focus:border-[#A56572] focus:ring-2 focus:ring-[#A56572]/15 resize-none"
                    />
                    <p className="mt-1.5 text-[11px] text-[#8C8178]">
                      No login needed. Questions are reviewed before publishing to keep answers helpful and trustworthy.
                    </p>
                  </div>

                  {submitError && (
                    <p className="rounded-xl bg-[#FDF2F2] border border-[#EBCACA] px-4 py-2.5 text-xs text-[#9E3D3D]">
                      {submitError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#A56572] hover:bg-[#925562] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                  >
                    <Send className="h-4 w-4" />
                    <span>{submitting ? 'Sending Question…' : 'Send Question to Editors'}</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Footer switch prompt */}
        {activeTab === 'browse' && qaItems.length > 0 && (
          <div className="px-6 sm:px-7 py-4 border-t border-[#EAE0D6] bg-[#FAF4EE]/80 flex items-center justify-between gap-3">
            <p className="text-xs text-[#6A615A]">Still deciding on a pick?</p>
            <button
              type="button"
              onClick={() => {
                setActiveTab('ask');
                setSubmittedArticle(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#34312F] hover:bg-[#A56572] text-white text-xs font-medium transition-colors cursor-pointer shrink-0"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              Ask an Editor
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
