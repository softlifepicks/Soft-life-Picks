import { AlertOctagon, AlertTriangle, ArrowRight, X } from 'lucide-react';
import type { SeoGradeSummary } from '../../lib/seoHealthAudit';

interface SeoGradeAlertBannerProps {
  gradeSummary: SeoGradeSummary;
  onOpenSeoAudit: () => void;
  onDismiss?: () => void;
}

export function isSeoGradeBelowB(gradeSummary: SeoGradeSummary): boolean {
  return gradeSummary.score < 83;
}

export function SeoGradeAlertBanner({
  gradeSummary,
  onOpenSeoAudit,
  onDismiss,
}: SeoGradeAlertBannerProps) {
  if (!isSeoGradeBelowB(gradeSummary)) return null;

  const isCritical = gradeSummary.score < 70;
  const brokenLinks = gradeSummary.breakdown.links.brokenLinks;
  const missingMeta = gradeSummary.breakdown.metaDescriptions.missingCount;
  const flaggedKeywords =
    gradeSummary.breakdown.keywordDensity.missingCount +
    gradeSummary.breakdown.keywordDensity.highCount;

  const reasons: string[] = [];
  if (brokenLinks > 0) {
    reasons.push(`${brokenLinks} broken internal ${brokenLinks === 1 ? 'link' : 'links'}`);
  }
  if (missingMeta > 0) {
    reasons.push(`${missingMeta} missing meta ${missingMeta === 1 ? 'description' : 'descriptions'}`);
  }
  if (flaggedKeywords > 0) {
    reasons.push(`${flaggedKeywords} flagged keyword ${flaggedKeywords === 1 ? 'score' : 'scores'}`);
  }

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`mb-6 max-w-6xl rounded-xl border border-l-4 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm ${
        isCritical
          ? 'bg-[#FDF2F2] border-[#E7B8B8] border-l-[#9E3535]'
          : 'bg-[#FFF8EC] border-[#E5C992] border-l-[#B76E1A]'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
        <div
          className={`w-12 h-12 rounded-xl flex items-center justify-center font-serif text-2xl font-semibold tracking-tight shrink-0 ${
            isCritical ? 'bg-[#9E3535] text-white' : 'bg-[#9A5B13] text-white'
          }`}
          aria-label={`SEO grade ${gradeSummary.grade}`}
        >
          {gradeSummary.grade}
        </div>

        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {isCritical ? (
              <AlertOctagon className="w-4 h-4 text-[#9E3535] shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[#9A5B13] shrink-0" />
            )}
            <span
              className={`text-[10px] uppercase tracking-wider font-bold ${
                isCritical ? 'text-[#9E3535]' : 'text-[#8C500E]'
              }`}
            >
              {isCritical ? 'Critical SEO Alert' : 'High-Priority SEO Alert'}
            </span>
          </div>

          <p className="text-sm font-semibold text-[#34312F]">
            Your site&apos;s overall SEO grade is below B ({gradeSummary.grade} ·{' '}
            <span className="tabular-nums">{gradeSummary.score}/100</span> — {gradeSummary.label}).
          </p>

          <p className="text-xs text-[#5E5751]">
            {reasons.length > 0
              ? `Action needed: ${reasons.join(' · ')}.`
              : 'Review your broken links, meta descriptions, and keyword density to restore a B grade or higher.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
        <button
          type="button"
          onClick={onOpenSeoAudit}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
            isCritical
              ? 'bg-[#9E3535] hover:bg-[#822B2B]'
              : 'bg-[#9A5B13] hover:bg-[#7E490F]'
          }`}
        >
          <span>Open SEO Audit</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss SEO grade alert for this session"
            className="p-2 rounded-lg text-[#6B645E] hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
