import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { isProductReviewArticle } from '../lib/articleKind';
import type { Article } from '../types/cms';
import { ArticleCard } from './ArticleCard';

interface YouMayAlsoLikeSectionProps {
  currentArticle: Article;
  allArticles: Article[];
  categoryName?: string;
  excludeIds?: string[];
  maxItems?: number;
}

function getDateSortKey(article: Article): string {
  if (article.publishedAt) return article.publishedAt;
  if (typeof article.updatedAt === 'string') return article.updatedAt.slice(0, 10);
  return '';
}

export function YouMayAlsoLikeSection({
  currentArticle,
  allArticles,
  categoryName,
  excludeIds = [],
  maxItems = 3,
}: YouMayAlsoLikeSectionProps) {
  const isReview = isProductReviewArticle(currentArticle);

  const { recommendations, hasDirectCategoryMatch } = useMemo(() => {
    const currentTags = new Set(
      (currentArticle.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean)
    );
    const excludedSet = new Set(excludeIds.filter(Boolean));

    const scored = allArticles
      .filter((candidate) => {
        if (candidate.id === currentArticle.id || candidate.slug === currentArticle.slug) {
          return false;
        }
        return !candidate.status || candidate.status === 'published';
      })
      .map((candidate) => {
        let relevance = 0;
        const sameCategory = candidate.categorySlug === currentArticle.categorySlug;
        if (sameCategory) relevance += 4;
        if (
          currentArticle.subcategorySlug &&
          candidate.subcategorySlug === currentArticle.subcategorySlug
        ) {
          relevance += 6;
        }

        let tagMatches = 0;
        for (const tag of candidate.tags || []) {
          if (currentTags.has(tag.trim().toLowerCase())) {
            tagMatches += 1;
          }
        }
        relevance += Math.min(tagMatches * 3, 9);

        if (isProductReviewArticle(candidate) === isReview) {
          relevance += 2;
        }
        if (candidate.bestPick) {
          relevance += 1;
        }

        // Softly deprioritize items already shown in Prev / Next navigation
        // so readers discover fresh articles when the catalog allows it.
        const isAdjacent =
          excludedSet.has(candidate.id) || excludedSet.has(candidate.slug);
        const totalScore = relevance - (isAdjacent ? 5 : 0);

        return {
          candidate,
          sameCategory,
          totalScore,
          dateKey: getDateSortKey(candidate),
        };
      })
      .sort((a, b) => {
        if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
        if (b.dateKey !== a.dateKey) return b.dateKey.localeCompare(a.dateKey);
        return a.candidate.title.localeCompare(b.candidate.title);
      });

    const picked = scored.slice(0, maxItems);
    return {
      recommendations: picked.map((x) => x.candidate),
      hasDirectCategoryMatch: picked.some((x) => x.sameCategory),
    };
  }, [allArticles, currentArticle, excludeIds, isReview, maxItems]);

  if (recommendations.length === 0) {
    return null;
  }

  const browseHref = isReview ? '/reviews' : '/blog';
  const browseLabel = isReview ? 'View All Reviews' : 'Explore the Journal';
  const subtitle =
    hasDirectCategoryMatch && categoryName
      ? `Thoughtfully paired ${categoryName.toLowerCase()} reads and similar everyday picks.`
      : isReview
      ? 'More calm, thoroughly tested picks and lifestyle reads from our editors.'
      : 'Continue reading with our latest reflections, guides, and everyday picks.';

  const gridColsClass =
    recommendations.length === 1
      ? 'grid-cols-1 max-w-md'
      : recommendations.length === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  return (
    <section
      aria-labelledby="you-may-also-like-heading"
      className="cv-auto max-w-6xl mx-auto px-5 sm:px-8 pt-10 pb-10"
    >
      <div className="border-t border-[#EFE8E1] pt-14">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-9">
          <div className="max-w-2xl">
            <p className="text-[11px] uppercase tracking-[0.22em] font-medium text-[#A56572] mb-2">
              Keep Reading
            </p>
            <h2
              id="you-may-also-like-heading"
              className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F] leading-tight"
            >
              You May Also Like
            </h2>
            <p className="text-sm sm:text-base text-[#5E5751] mt-2 leading-relaxed">
              {subtitle}
            </p>
          </div>

          <Link
            to={browseHref}
            className="group inline-flex items-center gap-1.5 text-sm font-medium text-[#34312F] hover:text-[#A56572] border-b border-[#D9CBBF] hover:border-[#A56572] pb-0.5 transition-colors self-start sm:self-auto whitespace-nowrap"
          >
            <span>{browseLabel}</span>
            <ArrowRight
              className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5"
              strokeWidth={1.75}
            />
          </Link>
        </div>

        <div className={`grid ${gridColsClass} gap-7`}>
          {recommendations.map((rec) => (
            <ArticleCard key={rec.id} article={rec} />
          ))}
        </div>
      </div>
    </section>
  );
}
