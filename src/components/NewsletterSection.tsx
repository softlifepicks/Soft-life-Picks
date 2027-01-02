import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Mail } from 'lucide-react';
import { subscribeNewsletter } from '../lib/cmsService';
import { useSiteData } from '../context/SiteDataContext';
import { ScrollReveal } from './ScrollReveal';

interface NewsletterSectionProps {
  source?: string;
  variant?: 'compact' | 'banner';
}

export function NewsletterSection({
  source = 'homepage',
  variant = 'compact',
}: NewsletterSectionProps) {
  const { homepageSettings } = useSiteData();
  const [email, setEmail] = useState('');
  const [consentGiven, setConsentGiven] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const heading = homepageSettings.newsletterHeading || 'Soft Picks, Delivered Weekly';
  const description =
    homepageSettings.newsletterDescription ||
    'One quiet Sunday letter with our highest-rated beauty, wardrobe, and home finds. No clutter, always tested.';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!consentGiven) {
      setError('Please confirm permission to receive our weekly editorial emails.');
      return;
    }
    setSubmitting(true);
    try {
      await subscribeNewsletter(trimmed, source, consentGiven);
      setSubmitted(true);
      setEmail('');
    } catch {
      setError('Unable to subscribe right now. Please try again in a moment.');
    } finally {
      setSubmitting(false);
    }
  };

  if (variant === 'banner') {
    return (
      <section
        aria-label="Newsletter signup"
        className="cv-auto max-w-6xl mx-auto px-5 sm:px-8 pt-14 sm:pt-20 pb-2"
      >
        <ScrollReveal>
          <div className="rounded-3xl border border-[#E8DDD4] bg-[#F4ECE7] px-7 py-10 sm:px-12 sm:py-14 lg:px-16 lg:py-16 matte-shadow-xs">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              <div className="lg:col-span-6 space-y-4">
                <p className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-[#A56572] font-medium">
                  <Mail className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Weekly Soft Living Edits</span>
                </p>

                <h2 className="font-serif text-3xl sm:text-4xl lg:text-[2.6rem] font-semibold text-[#34312F] leading-[1.14] text-balance">
                  {heading}
                </h2>

                <p className="text-sm sm:text-base text-[#5E5751] leading-relaxed max-w-lg">
                  {description}
                </p>

                <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#7B736C]">
                  <span>Sunday morning digest</span>
                  <span aria-hidden="true">·</span>
                  <span>Tested picks only</span>
                  <span aria-hidden="true">·</span>
                  <span>Unsubscribe anytime</span>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="bg-[#FFFDFA] border border-[#EAE1D6] rounded-2xl p-6 sm:p-8 matte-shadow-xs">
                <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#34312F] mb-1.5">
                  Join the Sunday Edit
                </h3>
                <p className="text-xs sm:text-sm text-[#6B645E] leading-relaxed mb-5">
                  Subscribe for weekly soft living edits, calm home rituals, and editor-tested favorites.
                </p>

                {submitted ? (
                  <div className="flex items-start gap-3 bg-[#F8F4F0] border border-[#E7DFD7] rounded-2xl px-5 py-4 text-sm text-[#34312F] panel-transition">
                    <CheckCircle2 className="w-5 h-5 text-[#A56572] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-[#34312F]">
                        You&apos;re on the list.
                      </p>
                      <p className="text-xs text-[#5E5751] mt-0.5">
                        Watch your inbox this Sunday for your next soft living edit.
                      </p>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <label htmlFor={`newsletter-${source}`} className="sr-only">
                        Email address
                      </label>
                      <input
                        id={`newsletter-${source}`}
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Enter your email address"
                        className="flex-1 px-5 py-3 bg-[#FFFDFC] border border-[#DFD5CA] rounded-full text-sm text-[#34312F] placeholder:text-[#999088] focus:outline-none focus:border-[#A56572]"
                      />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="group inline-flex items-center justify-center gap-1.5 px-6 py-3 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>{submitting ? 'Subscribing...' : 'Subscribe'}</span>
                        {!submitting && (
                          <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                        )}
                      </button>
                    </div>
                    {error && <p className="text-xs text-red-700 px-1">{error}</p>}
                    <label className="flex items-start gap-2 text-[11px] text-[#6B645E] px-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={consentGiven}
                        onChange={(e) => setConsentGiven(e.target.checked)}
                        className="mt-0.5 accent-[#A56572]"
                      />
                      <span>
                        I consent to receive weekly SoftLifePicks editorial emails and can unsubscribe anytime.
                      </span>
                    </label>
                  </form>
                )}
                </div>
              </div>
            </div>
          </div>
        </ScrollReveal>
      </section>
    );
  }

  return (
    <section className="py-16 sm:py-20 px-5 sm:px-8">
      <ScrollReveal>
        <div className="max-w-4xl mx-auto bg-[#F4ECE7] border border-[#E8DDD4] rounded-3xl px-6 py-12 sm:px-14 sm:py-16 text-center matte-shadow-xs">
        <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-3">
          Weekly Editorial Letter
        </p>
        <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#34312F] mb-3 text-balance">
          {heading}
        </h2>
        <p className="text-sm sm:text-base text-[#5E5751] max-w-xl mx-auto leading-relaxed mb-8">
          {description}
        </p>

        {submitted ? (
          <div className="inline-flex items-center gap-2.5 bg-white border border-[#E2D6CC] rounded-full px-6 py-3.5 text-sm text-[#34312F] panel-transition">
            <CheckCircle2 className="w-4 h-4 text-[#A56572] shrink-0" />
            <span>Thank you for joining SoftLifePicks. Watch your inbox this Sunday.</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="max-w-md mx-auto space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <label htmlFor={`newsletter-${source}`} className="sr-only">
                Email address
              </label>
              <input
                id={`newsletter-${source}`}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email address"
                className="flex-1 px-5 py-3 bg-white border border-[#DFD5CA] rounded-full text-sm text-[#34312F] placeholder:text-[#999088] focus:outline-none focus:border-[#A56572]"
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-7 py-3 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {submitting ? 'Subscribing...' : 'Subscribe'}
              </button>
            </div>
            <label className="inline-flex items-center justify-center gap-2 text-[11px] text-[#6B645E] cursor-pointer">
              <input
                type="checkbox"
                checked={consentGiven}
                onChange={(e) => setConsentGiven(e.target.checked)}
                className="accent-[#A56572]"
              />
              <span>I agree to receive weekly SoftLifePicks emails and updates.</span>
            </label>
          </form>
        )}

        {error && <p className="mt-3 text-xs text-red-700">{error}</p>}
        </div>
      </ScrollReveal>
    </section>
  );
}
