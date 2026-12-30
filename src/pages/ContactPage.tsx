import React, { useEffect, useState } from 'react';
import { CheckCircle2, Mail, MapPin } from 'lucide-react';
import { useSiteData } from '../context/SiteDataContext';
import { submitContactMessage, subscribeNewsletter } from '../lib/cmsService';
import { applySeoMeta } from '../lib/seo';
import { PublicLayout } from '../components/PublicLayout';

export function ContactPage() {
  const { globalSettings } = useSiteData();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [subscribeEmail, setSubscribeEmail] = useState(false);
  const [subscribedConfirmed, setSubscribedConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const origin = window.location.origin;
    applySeoMeta({
      title: `Contact – ${globalSettings.brandName}`,
      description: 'Get in touch with the SoftLifePicks editorial team for product review requests, press inquiries, and reader notes.',
      canonicalUrl: `${origin}/contact`,
      ogImage: globalSettings.seoOgImage,
      siteName: globalSettings.brandName,
      noIndex: !globalSettings.robotsAllowIndexing,
      googleSiteVerification: globalSettings.googleSiteVerification,
      structuredData: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'ContactPage',
            name: `Contact – ${globalSettings.brandName}`,
            description: 'Get in touch with the SoftLifePicks editorial team for product review requests, press inquiries, and reader notes.',
            url: `${origin}/contact`,
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
              { '@type': 'ListItem', position: 2, name: 'Contact', item: `${origin}/contact` },
            ],
          },
        ],
      },
    });
  }, [globalSettings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !email.trim() || !subject.trim() || !message.trim()) {
      setError('Please complete all fields before sending.');
      return;
    }
    setSubmitting(true);
    try {
      await submitContactMessage({ name, email, subject, message });
      if (subscribeEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        await subscribeNewsletter(email.trim(), 'contact-form', true).catch(() => {});
        setSubscribedConfirmed(true);
      } else {
        setSubscribedConfirmed(false);
      }
      setSent(true);
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
      setSubscribeEmail(false);
    } catch {
      setError('Could not send your message right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <section className="max-w-5xl mx-auto px-5 sm:px-8 py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-5">
            <p className="text-xs uppercase tracking-widest text-[#A56572] font-medium mb-3">
              Editorial Desk
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl font-semibold text-[#34312F] mb-4">
              Contact Us
            </h1>
            <p className="text-base text-[#5E5751] leading-relaxed mb-8">
              Whether you have a question about a reviewed product, a thoughtful suggestion for our next edit, or a press inquiry, we would love to hear from you.
            </p>

            <div className="space-y-4 text-sm text-[#4A4643] border-t border-[#EFE8E1] pt-6">
              <div className="flex items-center gap-3">
                <Mail className="w-4 h-4 text-[#A56572] shrink-0" />
                <a href={`mailto:${globalSettings.contactEmail}`} className="hover:underline">
                  {globalSettings.contactEmail}
                </a>
              </div>
              <div className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-[#A56572] shrink-0" />
                <span>{globalSettings.contactLocation}</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="bg-[#FFFDFA] border border-[#E8DDD4] rounded-3xl p-7 sm:p-9 matte-shadow-xs">
              {sent ? (
                <div className="py-10 text-center">
                  <CheckCircle2 className="w-10 h-10 text-[#A56572] mx-auto mb-4" />
                  <h2 className="font-serif text-3xl font-semibold text-[#34312F] mb-2">
                    Message Received
                  </h2>
                  <p className="text-sm text-[#5E5751] max-w-md mx-auto mb-6">
                    Thank you for writing to SoftLifePicks. Our editorial team reviews every message within two business days.
                    {subscribedConfirmed ? ' You have also been added to our weekly email letter.' : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSent(false)}
                    className="px-6 py-2.5 bg-[#F8F4F0] border border-[#DFD5CA] hover:bg-[#F4E8E5] rounded-full text-sm font-medium text-[#34312F] transition-colors cursor-pointer"
                  >
                    Send Another Note
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label htmlFor="contact-name" className="block text-xs font-medium text-[#5E5751] mb-1.5">
                        Your Name
                      </label>
                      <input
                        id="contact-name"
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="w-full px-4 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-full text-sm focus:outline-none focus:border-[#A56572]"
                      />
                    </div>
                    <div>
                      <label htmlFor="contact-email" className="block text-xs font-medium text-[#5E5751] mb-1.5">
                        Email Address
                      </label>
                      <input
                        id="contact-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full px-4 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-full text-sm focus:outline-none focus:border-[#A56572]"
                      />
                      <p className="mt-1 text-[11px] text-[#7B736C] px-1">
                        We&apos;ll send our reply to this email address.
                      </p>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="contact-subject" className="block text-xs font-medium text-[#5E5751] mb-1.5">
                      Subject
                    </label>
                    <input
                      id="contact-subject"
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Product inquiry, review suggestion, or press"
                      className="w-full px-4 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-full text-sm focus:outline-none focus:border-[#A56572]"
                    />
                  </div>

                  <div>
                    <label htmlFor="contact-message" className="block text-xs font-medium text-[#5E5751] mb-1.5">
                      Message
                    </label>
                    <textarea
                      id="contact-message"
                      rows={5}
                      required
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      className="w-full px-4 py-3 bg-[#FFFDFC] border border-[#DFD5CA] rounded-2xl text-sm focus:outline-none focus:border-[#A56572]"
                    />
                  </div>

                  <div className="pt-4 border-t border-[#EFE8E1] space-y-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#34312F]">
                      <Mail className="w-3.5 h-3.5 text-[#A56572] shrink-0" />
                      <span>Email Updates</span>
                    </div>
                    <label htmlFor="contact-email-updates" className="flex items-start gap-2.5 text-xs text-[#5E5751] cursor-pointer">
                      <input
                        id="contact-email-updates"
                        type="checkbox"
                        checked={subscribeEmail}
                        onChange={(e) => setSubscribeEmail(e.target.checked)}
                        className="mt-0.5 accent-[#A56572]"
                      />
                      <span>
                        Also subscribe my email to the weekly SoftLifePicks edit with new reviews and calm living finds. You can unsubscribe anytime.
                      </span>
                    </label>
                  </div>

                  {error && <p className="text-xs text-red-700">{error}</p>}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-7 py-3 bg-[#A56572] hover:bg-[#925562] text-white text-sm font-medium rounded-full transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? 'Sending...' : 'Send Message'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
