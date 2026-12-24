import type { Article } from '../types/cms';

/**
 * Distinguishes product review articles from general editorial blog posts
 * using existing Article fields so no Firestore schema migration is required.
 */
export function isProductReviewArticle(article: Article): boolean {
  return Boolean(
    article.productId?.trim() ||
      article.productName?.trim() ||
      article.amazonUrl?.trim() ||
      article.bestPick ||
      article.finalVerdict?.trim() ||
      article.whoShouldBuy?.trim() ||
      article.whoMightSkip?.trim() ||
      (article.specs && article.specs.some((s) => s.label?.trim() || s.value?.trim())) ||
      (article.pros && article.pros.some((p) => p.trim())) ||
      (article.cons && article.cons.some((c) => c.trim()))
  );
}
