import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useSiteData } from '../context/SiteDataContext';
import { applySeoMeta } from '../lib/seo';
import { IMAGES } from '../lib/defaults';
import { PublicLayout } from '../components/PublicLayout';
import { EditorialImage } from '../components/EditorialImage';
import { NewsletterSection } from '../components/NewsletterSection';
import { ScrollReveal } from '../components/ScrollReveal';

export function AboutPage() {
  const { globalSettings } = useSiteData();

  useEffect(() => {
    const origin = window.location.origin;
    applySeoMeta({
      title: `About Us – ${globalSettings.brandName}`,
      description: 'Learn how SoftLifePicks tests, curates, and reviews beauty, fashion, and home essentials for calmer everyday living.',
      canonicalUrl: `${origin}/about`,
      ogImage: globalSettings.seoOgImage || IMAGES.homeDecor,
      siteName: globalSettings.brandName,
      noIndex: !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'AboutPage',
            name: `About Us – ${globalSettings.brandName}`,
            description: 'Learn how SoftLifePicks tests, curates, and reviews beauty, fashion, and home essentials for calmer everyday living.',
            url: `${origin}/about`,
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
              { '@type': 'ListItem', position: 2, name: 'About', item: `${origin}/about` },
            ],
          },
        ],
      },
    });
  }, [globalSettings]);

  return (
    <PublicLayout>
      <section className="bg-[#F4ECE7] border-b border-[#E8DDD4] py-16 px-5 sm:px-8">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-3">
              Our Philosophy
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#34312F] mb-5 text-balance">
              Thoughtful picks for a gentler, more intentional home and wardrobe.
            </h1>
            <p className="text-base text-[#5E5751] leading-relaxed">
              {globalSettings.brandName} was created as an antidote to rushed trend cycles and overwhelming shopping feeds. We spend weeks living with every serum, leather bag, and ceramic lamp before recommending it.
            </p>
          </div>
          <div className="lg:col-span-6">
            <div className="group aspect-[4/3] lg:h-full rounded-3xl overflow-hidden border border-[#E8DDD4] bg-[#F2EAE2] matte-shadow-xs">
              <EditorialImage
                src={IMAGES.homeDecor}
                alt="Serene sunlit living corner with boucle armchair and ceramic lamp"
                eager
                className="w-full h-full object-cover matte-img-zoom"
              />
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-4xl mx-auto px-5 sm:px-8 py-16 space-y-10">
        <ScrollReveal stagger className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <p className="text-xs font-medium text-[#A56572] mb-2">01. Real Testing</p>
            <h2 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
              Weeks, Not Minutes
            </h2>
            <p className="text-sm text-[#5E5751] leading-relaxed">
              Every skincare formula, textile, and accessory is tested in ordinary routines across weeks of wear and washing.
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#A56572] mb-2">02. Honest Nuance</p>
            <h2 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
              Who It Fits and Who Should Skip
            </h2>
            <p className="text-sm text-[#5E5751] leading-relaxed">
              Nothing is right for everyone. Each review highlights clear tradeoffs so you only bring home pieces you genuinely love.
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#A56572] mb-2">03. Reader Trust</p>
            <h2 className="font-serif text-2xl font-semibold text-[#34312F] mb-2">
              Transparent Partnerships
            </h2>
            <p className="text-sm text-[#5E5751] leading-relaxed">
              Our editorial picks are never paid placements. Qualifying Amazon affiliate commissions simply fund independent testing.
            </p>
          </div>
        </ScrollReveal>

        <ScrollReveal>
          <div className="bg-[#F4ECE7] border border-[#E8DDD4] rounded-3xl p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6 matte-shadow-xs">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-[#34312F] mb-1">
                Have a product you’d love us to test?
              </h2>
              <p className="text-sm text-[#5E5751]">
                Reach out to our editorial desk or share a reader question anytime.
              </p>
            </div>
            <Link
              to="/contact"
              className="px-7 py-3 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors whitespace-nowrap shrink-0"
            >
              Contact Editors
            </Link>
          </div>
        </ScrollReveal>
      </section>

      <NewsletterSection source="about" />
    </PublicLayout>
  );
}
