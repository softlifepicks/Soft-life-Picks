import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Bookmark, Flame, Search, Sparkles, Tag, X } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { useWishlist } from '../context/WishlistContext';
import { applySeoMeta, getArticleUrl, resolveFeaturedImageAlt } from '../lib/seo';
import { isProductReviewArticle } from '../lib/articleKind';
import { PublicLayout } from '../components/PublicLayout';
import { EditorialImage } from '../components/EditorialImage';
import { ArticleCard } from '../components/ArticleCard';
import { CategoryFilterPills } from '../components/CategoryFilterPills';
import {
  AuthorFilterDropdown,
  articleMatchesAuthorFilter,
  buildAuthorFilterOptions,
} from '../components/AuthorFilterDropdown';
import {
  ActiveAuthorBanner,
  AuthorBadgeFilters,
  BrowseAuthorsShelf,
} from '../components/AuthorSpotlightStrip';
import { buildPublicAuthorsDirectory } from '../lib/authors';
import { ReadingTimeBadge } from '../components/ReadingTimeBadge';
import { NewsletterSection } from '../components/NewsletterSection';
import { ScrollReveal } from '../components/ScrollReveal';
import { AdSlot } from '../components/ads/AdSlot';

const BLOG_PAGE_SIZE = 6;

export function BlogPage() {
  const { articles, categories, articleStats, publicAuthors, globalSettings } = useSiteData();
  const { isSaved, toggleWishlist } = useWishlist();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialCat = searchParams.get('category') || 'all';
  const initialSub = searchParams.get('subcategory') || 'all';
  const initialTag = searchParams.get('tag') || '';
  const initialAuthor = searchParams.get('author') || 'all';
  const initialQuery = searchParams.get('q') || '';

  const [selectedCategory, setSelectedCategory] = useState(initialCat);
  const [selectedSubcategory, setSelectedSubcategory] = useState(initialSub);
  const [selectedTag, setSelectedTag] = useState(initialTag);
  const [selectedAuthor, setSelectedAuthor] = useState(initialAuthor);
  const [query, setQuery] = useState(initialQuery);
  const [visibleCount, setVisibleCount] = useState(BLOG_PAGE_SIZE);
  const [trendingCategory, setTrendingCategory] = useState<string>('');

  useEffect(() => {
    setSelectedCategory(searchParams.get('category') || 'all');
    setSelectedSubcategory(searchParams.get('subcategory') || 'all');
    setSelectedTag(searchParams.get('tag') || '');
    setSelectedAuthor(searchParams.get('author') || 'all');
    setQuery(searchParams.get('q') || '');
  }, [searchParams]);

  const updateFilters = (next: {
    category?: string;
    subcategory?: string;
    tag?: string;
    author?: string;
    q?: string;
  }) => {
    const params = new URLSearchParams();
    const cat = next.category ?? selectedCategory;
    const sub = next.subcategory ?? selectedSubcategory;
    const tag = next.tag ?? selectedTag;
    const author = next.author ?? selectedAuthor;
    const q = next.q ?? query;
    if (cat && cat !== 'all') params.set('category', cat);
    if (sub && sub !== 'all') params.set('subcategory', sub);
    if (tag) params.set('tag', tag);
    if (author && author !== 'all') params.set('author', author);
    if (q.trim()) params.set('q', q.trim());
    setSearchParams(params, { replace: true });
  };

  useEffect(() => {
    const origin = window.location.origin;
    const isThinFiltered = Boolean(selectedTag || selectedAuthor !== 'all' || query.trim());
    const blogPosts = articles.filter((a) => !isProductReviewArticle(a)).slice(0, 12);
    applySeoMeta({
      title: selectedTag
        ? `Articles tagged “${selectedTag}” – ${globalSettings.brandName}`
        : `Editorial Blog – ${globalSettings.brandName}`,
      description:
        'Long-form editorial stories, curated beauty routines, timeless wardrobe notes, and calm home guides from our editorial team.',
      canonicalUrl: `${origin}/blog`,
      ogImage: blogPosts[0]?.featuredImage || globalSettings.seoOgImage,
      siteName: globalSettings.brandName,
      noIndex: isThinFiltered || !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Blog',
            name: `${globalSettings.brandName} Editorial Blog`,
            description:
              'Long-form editorial stories, curated beauty routines, timeless wardrobe notes, and calm home guides from our editorial team.',
            url: `${origin}/blog`,
            ...(blogPosts.length > 0
              ? {
                  blogPost: blogPosts.map((post) => ({
                    '@type': 'BlogPosting',
                    headline: post.title,
                    url: `${origin}${getArticleUrl(post)}`,
                    ...(post.publishedAt ? { datePublished: post.publishedAt } : {}),
                  })),
                }
              : {}),
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
              { '@type': 'ListItem', position: 2, name: 'Blog', item: `${origin}/blog` },
            ],
          },
        ],
      },
    });
  }, [articles, globalSettings, selectedTag, selectedAuthor, query]);

  const topCategories = useMemo(
    () =>
      categories
        .filter((c) => !c.parentSlug && (c.categoryType || 'all') !== 'reviews')
        .sort((a, b) => {
          const aBlog = a.categoryType === 'blog' ? 0 : 1;
          const bBlog = b.categoryType === 'blog' ? 0 : 1;
          if (aBlog !== bBlog) return aBlog - bBlog;
          return a.sortOrder - b.sortOrder;
        }),
    [categories]
  );

  const subcategoriesByParent = useMemo(() => {
    const map = new Map<string, typeof categories>();
    categories
      .filter((c) => Boolean(c.parentSlug) && (c.categoryType || 'all') !== 'reviews')
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((sub) => {
        const list = map.get(sub.parentSlug) || [];
        list.push(sub);
        map.set(sub.parentSlug, list);
      });
    return map;
  }, [categories]);

  const viewsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of articleStats) {
      map.set(s.articleId, s.views || 0);
    }
    return map;
  }, [articleStats]);

  // Strictly show editorial blog stories (non-product-reviews) on the Blog feed
  const blogArticles = useMemo(
    () => articles.filter((a) => !isProductReviewArticle(a)),
    [articles]
  );

  const reviewArticleCount = articles.length - blogArticles.length;

  // Featured / Pinned article spotlight
  const spotlightArticle = useMemo(() => {
    if (blogArticles.length === 0) return null;
    return (
      blogArticles.find((a) => a.pinned) ||
      blogArticles.find((a) => a.featured) ||
      blogArticles.find((a) => a.bestPick) ||
      blogArticles[0]
    );
  }, [blogArticles]);

  // Category-based trending articles sorted by actual readership stats (never mixing all blogs)
  const trendingCategoryGroups = useMemo(() => {
    const bySlug = new Map<string, typeof blogArticles>();
    for (const art of blogArticles) {
      const slug = art.categorySlug || 'uncategorized';
      const list = bySlug.get(slug) || [];
      list.push(art);
      bySlug.set(slug, list);
    }

    const sortByReads = (list: typeof blogArticles) =>
      [...list].sort((a, b) => {
        const va = viewsMap.get(a.id) || 0;
        const vb = viewsMap.get(b.id) || 0;
        if (vb !== va) return vb - va;
        return (b.publishedAt || '').localeCompare(a.publishedAt || '');
      });

    const orderedSlugs: string[] = [];
    for (const cat of topCategories) {
      if (bySlug.has(cat.slug) && !orderedSlugs.includes(cat.slug)) {
        orderedSlugs.push(cat.slug);
      }
    }
    for (const slug of bySlug.keys()) {
      if (!orderedSlugs.includes(slug)) orderedSlugs.push(slug);
    }

    return orderedSlugs.map((slug) => {
      const cat = categories.find((c) => c.slug === slug && !c.parentSlug);
      const name =
        cat?.name ||
        slug
          .split('-')
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
          .join(' ');
      return {
        slug,
        name,
        articles: sortByReads(bySlug.get(slug) || []),
      };
    });
  }, [blogArticles, categories, topCategories, viewsMap]);

  const activeTrendingGroup = useMemo(
    () =>
      trendingCategoryGroups.find((g) => g.slug === trendingCategory) ||
      trendingCategoryGroups[0] ||
      null,
    [trendingCategoryGroups, trendingCategory]
  );

  // Editor's Picks scoped strictly to the active category (never mixing categories together)
  const editorsPicks = useMemo(() => {
    if (!activeTrendingGroup) return [];
    const shownIds = new Set(activeTrendingGroup.articles.slice(0, 4).map((a) => a.id));
    return activeTrendingGroup.articles
      .filter((a) => (a.bestPick || a.featured) && !shownIds.has(a.id))
      .slice(0, 3);
  }, [activeTrendingGroup]);

  // Collect popular tags cleanly
  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of blogArticles) {
      for (const t of a.tags || []) {
        const clean = t.trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([tag]) => tag);
  }, [blogArticles]);

  const authorOptions = useMemo(
    () => buildAuthorFilterOptions(blogArticles, publicAuthors),
    [blogArticles, publicAuthors]
  );

  const blogAuthors = useMemo(
    () =>
      buildPublicAuthorsDirectory(publicAuthors, articles)
        .filter((a) => a.blogCount > 0)
        .sort((a, b) => {
          if (b.blogCount !== a.blogCount) return b.blogCount - a.blogCount;
          return a.displayName.localeCompare(b.displayName);
        }),
    [publicAuthors, articles]
  );

  const activeAuthorOption = useMemo(() => {
    if (!selectedAuthor || selectedAuthor === 'all') return null;
    const lower = selectedAuthor.trim().toLowerCase();
    return (
      authorOptions.find((opt) => opt.key.toLowerCase() === lower) ||
      authorOptions.find((opt) => opt.displayName.toLowerCase() === lower) ||
      null
    );
  }, [authorOptions, selectedAuthor]);

  const activeDirectoryAuthor = useMemo(() => {
    if (!selectedAuthor || selectedAuthor === 'all') return null;
    const lower = selectedAuthor.trim().toLowerCase();
    return (
      blogAuthors.find((a) => a.key.toLowerCase() === lower) ||
      blogAuthors.find((a) => a.displayName.toLowerCase() === lower) ||
      null
    );
  }, [blogAuthors, selectedAuthor]);

  // Search, tag & author matched articles for accurate pill counts
  const baseMatchedArticles = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tagLower = selectedTag.trim().toLowerCase();
    return blogArticles.filter((a) => {
      if (tagLower && !(a.tags || []).some((t) => t.toLowerCase() === tagLower)) {
        return false;
      }
      if (
        selectedAuthor !== 'all' &&
        !articleMatchesAuthorFilter(a, selectedAuthor, publicAuthors)
      ) {
        return false;
      }
      if (q) {
        const hit =
          a.title.toLowerCase().includes(q) ||
          a.shortDescription.toLowerCase().includes(q) ||
          (a.summary || '').toLowerCase().includes(q) ||
          (a.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [blogArticles, selectedTag, selectedAuthor, publicAuthors, query]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of baseMatchedArticles) {
      map.set(a.categorySlug, (map.get(a.categorySlug) || 0) + 1);
    }
    return map;
  }, [baseMatchedArticles]);

  const subcategoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of baseMatchedArticles) {
      if (a.categorySlug && a.subcategorySlug) {
        const key = `${a.categorySlug}:${a.subcategorySlug}`;
        map.set(key, (map.get(key) || 0) + 1);
      }
    }
    return map;
  }, [baseMatchedArticles]);

  // Latest articles filtered and sorted (pinned first when unfiltered, then publishedAt descending)
  const filteredArticles = useMemo(() => {
    return baseMatchedArticles
      .filter((a) => {
        if (selectedCategory !== 'all' && a.categorySlug !== selectedCategory) return false;
        if (selectedSubcategory !== 'all' && a.subcategorySlug !== selectedSubcategory) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.publishedAt || '').localeCompare(a.publishedAt || '');
      });
  }, [baseMatchedArticles, selectedCategory, selectedSubcategory]);

  const handleSelectCategory = (catSlug: string) => {
    setSelectedCategory(catSlug);
    setSelectedSubcategory('all');
    setVisibleCount(BLOG_PAGE_SIZE);
    updateFilters({ category: catSlug, subcategory: 'all' });
  };

  const handleSelectSubcategory = (catSlug: string, subSlug: string) => {
    setSelectedCategory(catSlug);
    setSelectedSubcategory(subSlug);
    setVisibleCount(BLOG_PAGE_SIZE);
    updateFilters({ category: catSlug, subcategory: subSlug });
  };

  const handleSelectAuthor = (authorKey: string) => {
    setSelectedAuthor(authorKey);
    setVisibleCount(BLOG_PAGE_SIZE);
    updateFilters({ author: authorKey });
  };

  const visibleArticles = filteredArticles.slice(0, visibleCount);
  const hasMore = visibleCount < filteredArticles.length;
  const hasFilters =
    selectedCategory !== 'all' ||
    selectedSubcategory !== 'all' ||
    selectedAuthor !== 'all' ||
    Boolean(selectedTag) ||
    Boolean(query.trim());

  const handleReset = () => {
    setSelectedCategory('all');
    setSelectedSubcategory('all');
    setSelectedTag('');
    setSelectedAuthor('all');
    setQuery('');
    setVisibleCount(BLOG_PAGE_SIZE);
    setSearchParams({}, { replace: true });
  };

  return (
    <PublicLayout>
      {/* Blog Masthead */}
      <section className="bg-[#F4ECE7] border-b border-[#E8DDD4] py-12 sm:py-16 px-5 sm:px-8">
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
            <div>
              <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-3">
                The SoftLifePicks Journal
              </p>
              <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#34312F] mb-3 text-balance">
                Editorial Stories &amp; Curated Guides
              </h1>
              <p className="text-base text-[#5E5751] max-w-2xl leading-relaxed">
                Calm lifestyle essays, beauty routines, and home-living guides, separate from our hands-on product reviews.
              </p>
              {reviewArticleCount > 0 && (
                <div className="mt-4">
                  <Link
                    to="/reviews"
                    className="group inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#7D4652] transition-colors"
                  >
                    <span>Looking for hands-on product reviews? Browse Reviews ({reviewArticleCount})</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Link>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateFilters({ q: query });
                }}
                className="relative w-full sm:w-64"
              >
                <Search className="w-4 h-4 text-[#7B736C] absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuery(val);
                    setVisibleCount(BLOG_PAGE_SIZE);
                    updateFilters({ q: val });
                  }}
                  placeholder="Search blog articles &amp; topics..."
                  className="w-full pl-11 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] focus:outline-none focus:border-[#A56572]"
                />
              </form>

              <AuthorFilterDropdown
                options={authorOptions}
                selectedAuthor={selectedAuthor}
                totalCount={blogArticles.length}
                allLabel="All Authors"
                ariaLabel="Filter blog articles by author"
                onSelectAuthor={handleSelectAuthor}
              />
            </div>
          </div>

          <div className="space-y-5 mb-8">
            <CategoryFilterPills
              categories={topCategories}
              subcategoriesByParent={subcategoriesByParent}
              selectedCategory={selectedCategory}
              selectedSubcategory={selectedSubcategory}
              totalCount={baseMatchedArticles.length}
              categoryCounts={categoryCounts}
              subcategoryCounts={subcategoryCounts}
              allLabel="All Topics"
              ariaLabel="Filter blog articles by category"
              showSubcategoryPills
              onSelectCategory={handleSelectCategory}
              onSelectSubcategory={handleSelectSubcategory}
            />

            {blogAuthors.length > 0 && (
              <div className="pt-4 border-t border-[#E8DDD4]">
                <AuthorBadgeFilters
                  authors={blogAuthors}
                  selectedAuthor={selectedAuthor}
                  feedType="blog"
                  totalCount={blogArticles.length}
                  onSelectAuthor={handleSelectAuthor}
                />
              </div>
            )}
          </div>

          {/* 1. Featured Spotlight Article */}
          {spotlightArticle && !hasFilters && (
            <article className="group bg-[#FFFDFA] border border-[#E8DDD4] rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 matte-shadow-xs">
              <Link
                to={getArticleUrl(spotlightArticle)}
                className="lg:col-span-6 aspect-[4/3] lg:aspect-auto lg:min-h-[360px] overflow-hidden bg-[#F2EAE2] block"
              >
                <EditorialImage
                  src={spotlightArticle.featuredImage}
                  alt={resolveFeaturedImageAlt(spotlightArticle.featuredImageAlt, spotlightArticle.featuredImage, spotlightArticle.title)}
                  eager
                  fallbackTitle={spotlightArticle.title}
                  className="w-full h-full object-cover matte-img-zoom"
                />
              </Link>
              <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-between space-y-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#7B736C]">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4E8E5] text-[#A56572] font-medium">
                      <Sparkles className="w-3 h-3" />
                      <span>{spotlightArticle.pinned ? 'Pinned Story' : 'Featured Article'}</span>
                    </span>
                    <span className="uppercase tracking-wider text-[#8C715B] font-medium">
                      {categories.find((c) => c.slug === spotlightArticle.categorySlug && !c.parentSlug)
                        ?.name || spotlightArticle.categorySlug}
                    </span>
                    <ReadingTimeBadge article={spotlightArticle} />
                  </div>

                  <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F] leading-tight">
                    <Link
                      to={getArticleUrl(spotlightArticle)}
                      className="hover:text-[#A56572] transition-colors"
                    >
                      {spotlightArticle.title}
                    </Link>
                  </h2>

                  <p className="text-sm sm:text-base text-[#5E5751] leading-relaxed line-clamp-3">
                    {spotlightArticle.shortDescription || spotlightArticle.summary}
                  </p>
                </div>

                <div className="pt-4 border-t border-[#EFE8E1] flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs text-[#7B736C]">
                    <span>By {spotlightArticle.authorName}</span>
                    {spotlightArticle.publishedAt && (
                      <span> · {spotlightArticle.publishedAt.slice(0, 10)}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleWishlist(spotlightArticle)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#DFD5CA] text-xs font-medium text-[#5E5751] hover:border-[#A56572] hover:text-[#A56572] cursor-pointer"
                    >
                      <Bookmark
                        className={`w-3.5 h-3.5 ${
                          isSaved(spotlightArticle.id) || isSaved(spotlightArticle.slug)
                            ? 'fill-current text-[#A56572]'
                            : ''
                        }`}
                      />
                      <span>
                        {isSaved(spotlightArticle.id) || isSaved(spotlightArticle.slug)
                          ? 'Saved'
                          : 'Save'}
                      </span>
                    </button>
                    <Link
                      to={getArticleUrl(spotlightArticle)}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-xs font-medium rounded-full transition-colors"
                    >
                      <span>Read Full Story</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            </article>
          )}
        </div>
      </section>

      <AdSlot
        placement="blog-home-top"
        subcategoryKey={
          selectedCategory !== 'all'
            ? selectedSubcategory !== 'all'
              ? `${selectedCategory}/${selectedSubcategory}`
              : selectedCategory
            : undefined
        }
        containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pt-10"
      />

      {/* Trending Articles + Editor's Picks */}
      {!hasFilters && blogArticles.length > 1 && (
        <section className="max-w-6xl mx-auto px-5 sm:px-8 pt-14 space-y-14">
          {/* Trending by Category (strictly category-based, no mixed all-blogs view) */}
          {activeTrendingGroup && (
            <div>
              <ScrollReveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1">
                    <Flame className="w-3.5 h-3.5" />
                    <span>By Category</span>
                  </p>
                  <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]">
                    {activeTrendingGroup.name} Blog Posts
                  </h2>
                </div>

                {trendingCategoryGroups.length > 1 && (
                  <div
                    role="tablist"
                    aria-label="Choose blog category"
                    className="flex flex-wrap items-center gap-2"
                  >
                    {trendingCategoryGroups.map((group) => {
                      const active = group.slug === activeTrendingGroup.slug;
                      return (
                        <button
                          key={`trend-cat-${group.slug}`}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setTrendingCategory(group.slug)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#A56572] border-[#A56572] text-white'
                              : 'bg-[#FFFDFA] border-[#DFD5CA] text-[#5E5751] hover:border-[#A56572] hover:text-[#34312F]'
                          }`}
                        >
                          {group.name} ({group.articles.length})
                        </button>
                      );
                    })}
                  </div>
                )}
              </ScrollReveal>

              <ScrollReveal
                key={`trend-grid-${activeTrendingGroup.slug}`}
                stagger
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
              >
                {activeTrendingGroup.articles.slice(0, 4).map((art, index) => {
                  const reads = viewsMap.get(art.id) || 0;
                  return (
                    <Link
                      key={`trend-${art.id}`}
                      to={getArticleUrl(art)}
                      className="group matte-card rounded-2xl p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#8C715B]">
                          <span className="font-serif text-lg font-semibold text-[#A56572]">
                            0{index + 1}
                          </span>
                          <ReadingTimeBadge article={art} size="xs" />
                        </div>
                        <h3 className="font-serif text-lg font-semibold text-[#34312F] group-hover:text-[#A56572] transition-colors leading-snug line-clamp-2">
                          {art.title}
                        </h3>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#7B736C]">
                        <span className="capitalize">
                          {(art.subcategorySlug || art.categorySlug).replace(/-/g, ' ')}
                        </span>
                        {reads > 0 && (
                          <span className="tabular-nums text-[11px]">{reads.toLocaleString()} reads</span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </ScrollReveal>
            </div>
          )}

          {/* Editor's Picks (strictly scoped to the active category) */}
          {activeTrendingGroup && editorsPicks.length > 0 && (
            <div className="pt-10 border-t border-[#EAE1D6]">
              <ScrollReveal className="flex items-end justify-between gap-4 mb-7">
                <div>
                  <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1">
                    Handpicked by Our Editors
                  </p>
                  <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#34312F]">
                    {activeTrendingGroup.name} Editor&apos;s Picks
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectCategory(activeTrendingGroup.slug)}
                  className="text-xs font-medium text-[#A56572] hover:text-[#34312F] inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Browse {activeTrendingGroup.name}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </ScrollReveal>
              <ScrollReveal
                key={`ed-grid-${activeTrendingGroup.slug}`}
                stagger
                className="grid grid-cols-1 md:grid-cols-3 gap-7"
              >
                {editorsPicks.map((art) => (
                  <ArticleCard key={`ed-${art.id}`} article={art} />
                ))}
              </ScrollReveal>
            </div>
          )}
        </section>
      )}

      <AdSlot
        placement="blog-home-mid"
        subcategoryKey={
          selectedCategory !== 'all'
            ? selectedSubcategory !== 'all'
              ? `${selectedCategory}/${selectedSubcategory}`
              : selectedCategory
            : undefined
        }
        containerClassName="max-w-6xl mx-auto px-5 sm:px-8 pt-10"
      />

      {/* Category, Subcategory & Tag Navigation + Latest Articles Feed */}
      <section id="blog-results" className="max-w-6xl mx-auto px-5 sm:px-8 py-14 space-y-8">
        <div className="space-y-4 border-t border-[#EFE8E1] pt-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1">
                Browse the Archive
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-serif text-3xl font-semibold text-[#34312F]">
                  {selectedTag
                    ? `Tag: #${selectedTag}`
                    : activeAuthorOption
                    ? `By ${activeAuthorOption.displayName}`
                    : 'Latest Articles'}
                </h2>
                {selectedAuthor !== 'all' && activeAuthorOption && (
                  <button
                    type="button"
                    onClick={() => handleSelectAuthor('all')}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F4E8E5] text-xs font-medium text-[#A56572] hover:bg-[#ECDAD5] transition-colors cursor-pointer"
                  >
                    <span>Author: {activeAuthorOption.displayName}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            {hasFilters && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A56572] hover:text-[#7D4652] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset all filters</span>
              </button>
            )}
          </div>

          {/* Tags bar */}
          {allTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="inline-flex items-center gap-1 text-[11px] uppercase tracking-wider text-[#7B736C] mr-1">
                <Tag className="w-3 h-3 text-[#A56572]" />
                <span>Tags:</span>
              </span>
              {allTags.map((tag) => {
                const active = selectedTag.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      const nextTag = active ? '' : tag;
                      setSelectedTag(nextTag);
                      setVisibleCount(BLOG_PAGE_SIZE);
                      updateFilters({ tag: nextTag });
                    }}
                    className={`px-3 py-1 rounded-full text-[11px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#A56572] text-white font-medium'
                        : 'bg-white border border-[#EAE1D8] text-[#5E5751] hover:border-[#C9A98F]'
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Active Author Interactive Profile Card */}
        {activeDirectoryAuthor && (
          <ActiveAuthorBanner
            author={activeDirectoryAuthor}
            onClear={() => handleSelectAuthor('all')}
          />
        )}

        {/* Articles Grid */}
        {visibleArticles.length > 0 ? (
          <>
            <div
              key={`${selectedCategory}-${selectedSubcategory}-${selectedTag}-${selectedAuthor}-${query}`}
              className="panel-transition grid grid-cols-1 md:grid-cols-3 gap-7"
            >
              {visibleArticles.map((art) => (
                <ArticleCard key={art.id} article={art} />
              ))}
            </div>

            {hasMore && (
              <div className="pt-4 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + BLOG_PAGE_SIZE)}
                  className="px-7 py-3 bg-white border border-[#DFD5CA] hover:border-[#A56572] hover:text-[#A56572] text-sm font-medium text-[#34312F] rounded-full transition-colors cursor-pointer"
                >
                  Load More Articles ({filteredArticles.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="bg-[#F8F4F0] border border-[#E7DFD7] rounded-3xl p-12 text-center">
            <h3 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
              {blogArticles.length === 0 ? 'Editorial stories are coming soon' : 'No matching stories found'}
            </h3>
            <p className="text-sm text-[#5E5751] mb-5">
              {blogArticles.length === 0
                ? 'Browse our hands-on product reviews while new journal essays are being prepared.'
                : 'Try clearing your filters or searching for another topic.'}
            </p>
            {blogArticles.length === 0 ? (
              <Link
                to="/reviews"
                className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors"
              >
                <span>Browse Product Reviews</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleReset}
                className="px-6 py-2.5 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors cursor-pointer"
              >
                View All Articles
              </button>
            )}
          </div>
        )}
      </section>

      {/* Interactive Writer Discovery Cards */}
      {!activeDirectoryAuthor && blogAuthors.length > 0 && (
        <BrowseAuthorsShelf
          authors={blogAuthors}
          feedType="blog"
          onSelectAuthor={handleSelectAuthor}
          scrollTargetId="blog-results"
        />
      )}

      <NewsletterSection source="blog-hub" variant="banner" />
    </PublicLayout>
  );
}
