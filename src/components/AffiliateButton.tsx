import { ExternalLink } from 'lucide-react';
import { trackAffiliateClick } from '../lib/cmsService';
import { isSafeHttpUrl } from '../lib/seo';

interface AffiliateButtonProps {
  url: string;
  affiliateLinkId?: string;
  productId?: string;
  productName?: string;
  articleId?: string;
  articleSlug?: string;
  source?: string;
  label?: string;
  price?: string;
  variant?: 'primary' | 'secondary';
  showDisclosure?: boolean;
  className?: string;
}

export function AffiliateButton({
  url,
  affiliateLinkId,
  productId,
  productName,
  articleId,
  articleSlug,
  source = 'article-cta',
  label = 'Check Price on Amazon',
  price,
  variant = 'primary',
  showDisclosure = false,
  className = '',
}: AffiliateButtonProps) {
  if (!isSafeHttpUrl(url)) return null;

  const handleClick = () => {
    trackAffiliateClick({
      affiliateLinkId,
      productId,
      productName,
      articleId,
      articleSlug,
      source,
    });
  };

  const styles =
    variant === 'primary'
      ? 'bg-[#A56572] text-white hover:bg-[#925562] rounded-full matte-shadow-xs'
      : 'bg-[#F4ECE7] text-[#34312F] border border-[#DFD5CA] hover:bg-[#EDE1DB] rounded-full';

  return (
    <div className={className}>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer sponsored nofollow"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${styles}`}
      >
        <span>{price ? `${label} · ${price}` : label}</span>
        <ExternalLink className="w-4 h-4 shrink-0" strokeWidth={1.6} />
      </a>
      {showDisclosure && (
        <p className="mt-2 text-xs text-[#7B736C] leading-relaxed">
          Affiliate disclosure: We may earn a small commission if you purchase through this link, at no extra cost to you.
        </p>
      )}
    </div>
  );
}
