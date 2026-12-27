import { parseFocusKeywords } from './seoAdvancedTools';
import type { Article } from '../types/cms';

export type KeywordIntent =
  | 'Commercial'
  | 'Transactional'
  | 'Informational'
  | 'Navigational';

export type DifficultyLabel = 'Very Easy' | 'Easy' | 'Moderate' | 'Hard' | 'Very Hard';

export interface KeywordEstimate {
  keyword: string;
  wordCount: number;
  difficulty: number; // 0-100
  difficultyLabel: DifficultyLabel;
  volumeMin: number;
  volumeMax: number;
  volumeMid: number;
  volumeLabel: string;
  cpcEstimate: string;
  intent: KeywordIntent;
  opportunityScore: number; // 0-100
  siteCoverageCount: number;
  coveredArticleIds: string[];
  signals: string[];
  relatedIdeas: string[];
}

const COMMERCIAL_MODIFIERS = [
  'review', 'reviews', 'best', 'top', 'vs', 'versus', 'compare', 'comparison',
  'worth it', 'pros and cons', 'honest', 'alternative', 'alternatives', 'dupe',
  'dupes', 'tested', 'rating', 'recommend', 'recommended', 'favorite', 'favorites',
];

const TRANSACTIONAL_MODIFIERS = [
  'buy', 'price', 'cheap', 'affordable', 'budget', 'luxury', 'discount', 'sale',
  'deal', 'amazon', 'sephora', 'ulta', 'target', 'where to buy', 'shop', 'order',
  'coupon', 'under 20', 'under 30', 'under 50', 'under 100',
];

const INFORMATIONAL_MODIFIERS = [
  'how', 'what', 'why', 'when', 'guide', 'tips', 'routine', 'tutorial', 'ideas',
  'checklist', 'benefits', 'difference', 'steps', 'does', 'can you', 'should',
  'for beginners', 'everyday', 'morning', 'night', 'summer', 'winter', 'spring', 'fall',
];

const HIGH_AUTHORITY_HEAD_TERMS = new Set([
  'makeup', 'skincare', 'fashion', 'beauty', 'decor', 'home', 'furniture', 'jeans',
  'primer', 'mascara', 'foundation', 'eyeshadow', 'eyeliner', 'lipstick', 'lip oil',
  'lip balm', 'serum', 'moisturizer', 'cleanser', 'comforter', 'projector', 'dining',
  'cabinet', 'shorts', 'tops', 'dresses', 'shoes', 'perfume', 'candle', 'lamp',
  'air purifier', 'ice cream maker', 'blender', 'vacuum', 'mattress', 'pillow',
]);

const HIGH_DEMAND_BRANDS = new Set([
  'elf', 'e.l.f.', 'sephora', 'ulta', 'amazon', 'ninja', 'dyson', 'levoit', 'nike',
  'zara', 'skims', 'glossier', 'rare beauty', 'charlotte tilbury', 'sol de janeiro',
  'ikea', 'west elm', 'pottery barn', 'target', 'walmart', 'costco', 'sony', 'apple',
  'samsung', 'xgimi', 'horizon', 'costway', 'evaless', 'pacific coast', 'olaplex',
  'cerave', 'la roche posay', 'laneige', 'tarte', 'maybelline', 'loreal', 'nyx',
]);

const NICHE_LONGTAIL_MODIFIERS = [
  'for women', 'for sensitive skin', 'for dry skin', 'for oily skin', 'for beginners',
  'small space', 'apartment', 'minimalist', 'soft life', 'quiet luxury', 'everyday',
  'travel size', 'long lasting', 'cruelty free', 'drugstore', 'under $25', 'under $50',
  'high waisted', 'baggy', 'business casual', 'before and after', '2026', '2027',
];

function hashKeyword(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295; // 0..1 deterministic jitter
}

function formatCompact(n: number): string {
  if (n >= 100000) return `${Math.round(n / 1000)}K`;
  if (n >= 10000) return `${(n / 1000).toFixed(0)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(Math.round(n / 10) * 10);
}

function getDifficultyLabel(score: number): DifficultyLabel {
  if (score <= 22) return 'Very Easy';
  if (score <= 40) return 'Easy';
  if (score <= 60) return 'Moderate';
  if (score <= 78) return 'Hard';
  return 'Very Hard';
}

function detectIntent(kw: string): { intent: KeywordIntent; matchedTerm: string | null } {
  for (const mod of TRANSACTIONAL_MODIFIERS) {
    if (kw.includes(mod)) return { intent: 'Transactional', matchedTerm: mod };
  }
  for (const mod of COMMERCIAL_MODIFIERS) {
    if (kw.includes(mod)) return { intent: 'Commercial', matchedTerm: mod };
  }
  for (const mod of INFORMATIONAL_MODIFIERS) {
    if (kw.includes(mod)) return { intent: 'Informational', matchedTerm: mod };
  }
  for (const brand of HIGH_DEMAND_BRANDS) {
    if (kw === brand || kw.startsWith(`${brand} `)) {
      return { intent: 'Navigational', matchedTerm: brand };
    }
  }
  return { intent: 'Informational', matchedTerm: null };
}

function buildRelatedIdeas(kw: string, intent: KeywordIntent): string[] {
  const clean = kw.replace(/\s+/g, ' ').trim();
  const ideas: string[] = [];
  if (!clean.includes('review')) ideas.push(`${clean} review`);
  if (!clean.includes('worth it')) ideas.push(`is ${clean} worth it`);
  if (!clean.includes('best') && !clean.includes('vs')) {
    ideas.push(`best ${clean} alternatives`);
  }
  if (intent === 'Commercial' || intent === 'Transactional') {
    ideas.push(`${clean} pros and cons`);
    if (!clean.includes('dupe')) ideas.push(`${clean} affordable dupe`);
  } else {
    ideas.push(`${clean} routine tips`);
    ideas.push(`${clean} for beginners`);
  }
  if (!clean.includes('for women') && !clean.includes('for daily')) {
    ideas.push(`${clean} for everyday use`);
  }
  return ideas.filter((i) => i !== clean).slice(0, 5);
}

export function estimateKeywordMetrics(
  rawKeyword: string,
  articles: Article[]
): KeywordEstimate | null {
  const keyword = rawKeyword.toLowerCase().trim().replace(/\s+/g, ' ');
  if (keyword.length < 2) return null;

  const words = keyword.split(' ').filter(Boolean);
  const wordCount = words.length;
  const jitter = hashKeyword(keyword); // deterministic so same keyword stays stable
  const { intent, matchedTerm } = detectIntent(keyword);
  const signals: string[] = [];

  // Base difficulty driven by term breadth (short head terms are dramatically harder)
  let difficulty = 76;
  if (wordCount === 1) {
    difficulty = 86;
    signals.push('Single head term — dominated by major authority sites');
  } else if (wordCount === 2) {
    difficulty = 69;
    signals.push('Broad 2-word phrase — moderate-to-high SERP competition');
  } else if (wordCount === 3) {
    difficulty = 51;
    signals.push('Balanced 3-word phrase — good editorial ranking potential');
  } else if (wordCount === 4) {
    difficulty = 36;
    signals.push('Focused 4-word phrase — lower competition');
  } else {
    difficulty = 24;
    signals.push(`Specific ${wordCount}-word long-tail phrase — strong quick-win potential`);
  }

  // Brand & head-term competition adjustments
  let hasKnownBrand = false;
  for (const brand of HIGH_DEMAND_BRANDS) {
    if (keyword.includes(brand)) {
      hasKnownBrand = true;
      difficulty += wordCount <= 2 ? 10 : 4;
      signals.push(`Recognized brand ("${brand}") boosts demand & competition`);
      break;
    }
  }

  let hasHeadTerm = false;
  for (const term of HIGH_AUTHORITY_HEAD_TERMS) {
    if (keyword.includes(term)) {
      hasHeadTerm = true;
      if (wordCount <= 2) difficulty += 7;
      break;
    }
  }

  // Specific modifiers lower difficulty
  const matchedNiche = NICHE_LONGTAIL_MODIFIERS.filter((m) => keyword.includes(m));
  if (matchedNiche.length > 0) {
    difficulty -= Math.min(18, matchedNiche.length * 7);
    signals.push(`Niche modifier ("${matchedNiche[0]}") narrows competition`);
  }

  if (intent === 'Commercial') {
    difficulty += wordCount <= 3 ? 6 : -3;
    signals.push(`Commercial intent${matchedTerm ? ` ("${matchedTerm}")` : ''} — ideal for reviews`);
  } else if (intent === 'Transactional') {
    difficulty += 8;
    signals.push('Transactional intent — strong affiliate conversion potential');
  } else if (intent === 'Informational' && matchedTerm) {
    difficulty -= 4;
  }

  // Check if keyword already has exact product/model numbers or hyphenated specificity
  if (/\d/.test(keyword)) {
    difficulty -= 5;
    signals.push('Contains model/number specificity — easier to rank for exact queries');
  }

  // Apply modest deterministic spread (-6 to +6) so phrases don't look identically robotic
  difficulty = Math.round(Math.max(8, Math.min(96, difficulty + (jitter - 0.5) * 12)));

  // Volume estimation (log-scaled curve matching realistic search volume distribution)
  let baseVol = 450;
  if (wordCount === 1) baseVol = 28000;
  else if (wordCount === 2) baseVol = 6800;
  else if (wordCount === 3) baseVol = 1900;
  else if (wordCount === 4) baseVol = 720;
  else if (wordCount === 5) baseVol = 340;
  else baseVol = 160;

  if (hasKnownBrand) baseVol *= 1.85;
  if (hasHeadTerm) baseVol *= 1.45;
  if (intent === 'Commercial') baseVol *= 1.15;
  if (intent === 'Transactional') baseVol *= 1.25;
  if (matchedNiche.length > 0) baseVol *= 0.82;
  if (/\d/.test(keyword)) baseVol *= 0.9;

  // Deterministic variance factor (0.7 - 1.35)
  const volFactor = 0.7 + hashKeyword(`vol:${keyword}`) * 0.65;
  const rawMid = Math.max(40, Math.round((baseVol * volFactor) / 10) * 10);
  const volumeMin = Math.max(20, Math.round((rawMid * 0.68) / 10) * 10);
  const volumeMax = Math.round((rawMid * 1.38) / 10) * 10;
  const volumeMid = Math.round((volumeMin + volumeMax) / 2);
  const volumeLabel = `${formatCompact(volumeMin)} – ${formatCompact(volumeMax)}/mo`;

  // Indicative CPC tier based on intent & brand presence
  const cpcBase =
    intent === 'Transactional'
      ? 1.45
      : intent === 'Commercial'
      ? 0.95
      : intent === 'Navigational'
      ? 0.65
      : 0.45;
  const cpcVal = cpcBase * (hasKnownBrand ? 1.25 : 1) * (0.85 + jitter * 0.35);
  const cpcEstimate = `$${cpcVal.toFixed(2)}`;

  // Check existing site coverage across published articles
  const coveredArticleIds: string[] = [];
  for (const art of articles) {
    if (art.status !== 'published') continue;
    const kws = parseFocusKeywords(art.focusKeywords);
    const titleLower = (art.title || '').toLowerCase();
    if (kws.includes(keyword) || titleLower.includes(keyword)) {
      coveredArticleIds.push(art.id);
    }
  }
  const siteCoverageCount = coveredArticleIds.length;
  if (siteCoverageCount === 0) {
    signals.push('Content gap — none of your published posts target this exact phrase yet');
  } else if (siteCoverageCount === 1) {
    signals.push('Already covered by 1 published post on your site');
  } else {
    signals.push(`Covered by ${siteCoverageCount} posts — check for keyword overlap`);
  }

  // Opportunity Score (rewards sweet-spot volume, lower difficulty, commercial intent, and open gap)
  const volScore = Math.min(40, Math.round((Math.log10(Math.max(volumeMid, 10)) / 4.3) * 40));
  const easeScore = Math.round(((100 - difficulty) / 100) * 42);
  const intentBonus =
    intent === 'Commercial' ? 12 : intent === 'Transactional' ? 10 : intent === 'Informational' ? 7 : 3;
  const gapBonus = siteCoverageCount === 0 ? 6 : siteCoverageCount === 1 ? 2 : -6;
  const opportunityScore = Math.max(5, Math.min(99, volScore + easeScore + intentBonus + gapBonus));

  return {
    keyword,
    wordCount,
    difficulty,
    difficultyLabel: getDifficultyLabel(difficulty),
    volumeMin,
    volumeMax,
    volumeMid,
    volumeLabel,
    cpcEstimate,
    intent,
    opportunityScore,
    siteCoverageCount,
    coveredArticleIds,
    signals: signals.slice(0, 4),
    relatedIdeas: buildRelatedIdeas(keyword, intent),
  };
}

export function estimateKeywordBatch(
  rawKeywords: string[],
  articles: Article[]
): KeywordEstimate[] {
  const seen = new Set<string>();
  const results: KeywordEstimate[] = [];
  for (const raw of rawKeywords) {
    const clean = raw.toLowerCase().trim().replace(/\s+/g, ' ');
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    const est = estimateKeywordMetrics(clean, articles);
    if (est) results.push(est);
  }
  return results.sort((a, b) => b.opportunityScore - a.opportunityScore);
}

export function collectSiteFocusKeywords(articles: Article[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const art of articles) {
    if (art.status !== 'published') continue;
    for (const kw of parseFocusKeywords(art.focusKeywords)) {
      if (!seen.has(kw)) {
        seen.add(kw);
        out.push(kw);
      }
    }
  }
  return out;
}

export function exportKeywordEstimatesCsv(rows: KeywordEstimate[]): void {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const headers = [
    'Keyword',
    'Difficulty (0-100)',
    'Difficulty Tier',
    'Est. Monthly Volume Min',
    'Est. Monthly Volume Max',
    'Search Intent',
    'Opportunity Score',
    'Est. CPC',
    'Site Coverage Count',
  ];
  const lines = [
    headers.map(esc).join(','),
    ...rows.map((r) =>
      [
        r.keyword,
        r.difficulty,
        r.difficultyLabel,
        r.volumeMin,
        r.volumeMax,
        r.intent,
        r.opportunityScore,
        r.cpcEstimate,
        r.siteCoverageCount,
      ]
        .map(esc)
        .join(',')
    ),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `softlifepicks-keyword-estimates-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
