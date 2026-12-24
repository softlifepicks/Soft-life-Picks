import { useEffect } from 'react';
import { useSiteData } from '../context/SiteDataContext';
import { applySeoMeta } from '../lib/seo';
import { PublicLayout } from '../components/PublicLayout';

export function AffiliateDisclosurePage() {
  const { globalSettings } = useSiteData();

  useEffect(() => {
    const origin = window.location.origin;
    applySeoMeta({
      title: `Affiliate Disclosure – ${globalSettings.brandName}`,
      description: 'Read how SoftLifePicks participates in the Amazon Associates Program and maintains editorial independence.',
      canonicalUrl: `${origin}/affiliate-disclosure`,
      ogImage: globalSettings.seoOgImage,
      siteName: globalSettings.brandName,
      noIndex: !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
    });
  }, [globalSettings]);

  return (
    <PublicLayout>
      <div className="max-w-3xl mx-auto px-5 sm:px-8 py-16 space-y-6">
        <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium">Transparency</p>
        <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#34312F]">
          Affiliate Disclosure
        </h1>
        <p className="text-base text-[#4A4643] leading-relaxed">
          {globalSettings.brandName} is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites to earn advertising fees by advertising and linking to Amazon.com and affiliated storefronts.
        </p>
        <h2 className="font-serif text-2xl font-semibold text-[#34312F] pt-3">
          How Affiliate Links Work
        </h2>
        <p className="text-base text-[#4A4643] leading-relaxed">
          When you click a “Check Price on Amazon” or product link on our site and complete a qualifying purchase, {globalSettings.brandName} may earn a modest referral commission. This never changes the price you pay.
        </p>
        <h2 className="font-serif text-2xl font-semibold text-[#34312F] pt-3">
          Editorial Independence
        </h2>
        <p className="text-base text-[#4A4643] leading-relaxed">
          Our editorial team selects, tests, and scores products independently. Commissions help cover product testing costs and keep our reviews ad-light and reader-focused. Every review lists both strengths and potential drawbacks.
        </p>
      </div>
    </PublicLayout>
  );
}

export function PrivacyPolicyPage() {
  const { globalSettings } = useSiteData();

  useEffect(() => {
    const origin = window.location.origin;
    applySeoMeta({
      title: `Privacy Policy – ${globalSettings.brandName}`,
      description: 'Privacy Policy detailing how SoftLifePicks handles newsletter emails, contact inquiries, and analytics.',
      canonicalUrl: `${origin}/privacy-policy`,
      ogImage: globalSettings.seoOgImage,
      siteName: globalSettings.brandName,
      noIndex: !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
    });
  }, [globalSettings]);

  return (
    <PublicLayout>
      <div className="max-w-3xl mx-auto px-5 sm:px-8 py-16 space-y-6">
        <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium">Legal</p>
        <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#34312F]">
          Privacy Policy
        </h1>
        <p className="text-sm text-[#7B736C]">Last updated: December 2026</p>
        <p className="text-base text-[#4A4643] leading-relaxed">
          {globalSettings.brandName} respects your privacy. We collect only the information you voluntarily provide, such as your email address when subscribing to our weekly newsletter or your name and message when submitting our contact form.
        </p>
        <h2 className="font-serif text-2xl font-semibold text-[#34312F] pt-3">
          How We Use Your Information
        </h2>
        <ul className="list-disc pl-6 space-y-2 text-base text-[#4A4643]">
          <li>To deliver our weekly editorial digest when you opt into the newsletter.</li>
          <li>To respond to reader questions and inquiries sent through our contact page.</li>
          <li>To measure aggregate outbound affiliate link clicks without selling personal data.</li>
        </ul>
        <h2 className="font-serif text-2xl font-semibold text-[#34312F] pt-3">
          Your Choices
        </h2>
        <p className="text-base text-[#4A4643] leading-relaxed">
          You may request deletion of your subscriber email or contact inquiry at any time by writing to{' '}
          <a href={`mailto:${globalSettings.contactEmail}`} className="underline">
            {globalSettings.contactEmail}
          </a>
          .
        </p>
      </div>
    </PublicLayout>
  );
}

export function TermsConditionsPage() {
  const { globalSettings } = useSiteData();

  useEffect(() => {
    const origin = window.location.origin;
    applySeoMeta({
      title: `Terms & Conditions – ${globalSettings.brandName}`,
      description: 'Terms and conditions governing use of SoftLifePicks editorial content and product recommendations.',
      canonicalUrl: `${origin}/terms-and-conditions`,
      ogImage: globalSettings.seoOgImage,
      siteName: globalSettings.brandName,
      noIndex: !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
    });
  }, [globalSettings]);

  return (
    <PublicLayout>
      <div className="max-w-3xl mx-auto px-5 sm:px-8 py-16 space-y-6">
        <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium">Legal</p>
        <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#34312F]">
          Terms & Conditions
        </h1>
        <p className="text-base text-[#4A4643] leading-relaxed">
          By accessing {globalSettings.brandName}, you agree to use our editorial reviews, guides, and product comparisons for personal, non-commercial informational purposes.
        </p>
        <h2 className="font-serif text-2xl font-semibold text-[#34312F] pt-3">
          Product Pricing & Availability
        </h2>
        <p className="text-base text-[#4A4643] leading-relaxed">
          Product prices, ratings, and availability shown in reviews reflect information verified at the time of publication and may change on third-party retailer websites such as Amazon.
        </p>
        <h2 className="font-serif text-2xl font-semibold text-[#34312F] pt-3">
          Intellectual Property
        </h2>
        <p className="text-base text-[#4A4643] leading-relaxed">
          All editorial photography, written reviews, and layout elements published on {globalSettings.brandName} remain the property of {globalSettings.brandName} and may not be republished without written consent.
        </p>
      </div>
    </PublicLayout>
  );
}
