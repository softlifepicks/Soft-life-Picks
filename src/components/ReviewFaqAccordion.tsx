import { useEffect, useState } from 'react';
import { ChevronDown, HelpCircle } from 'lucide-react';
import type { FaqItem } from '../types/cms';

interface ReviewFaqAccordionProps {
  faqs: FaqItem[];
  resetKey?: string;
}

export function ReviewFaqAccordion({ faqs, resetKey }: ReviewFaqAccordionProps) {
  const [openIndices, setOpenIndices] = useState<number[]>([0]);

  useEffect(() => {
    setOpenIndices([0]);
  }, [resetKey]);

  if (faqs.length === 0) return null;

  const allExpanded = openIndices.length === faqs.length;

  const toggleIndex = (idx: number) => {
    setOpenIndices((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const toggleAll = () => {
    if (allExpanded) {
      setOpenIndices([]);
    } else {
      setOpenIndices(faqs.map((_, idx) => idx));
    }
  };

  return (
    <section id="faqs" className="pt-2">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest text-[#A56572] font-medium mb-1.5">
            <HelpCircle className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Reader Q&amp;A</span>
          </p>
          <h2 className="font-serif text-3xl font-semibold text-[#34312F]">
            Frequently Asked Questions
          </h2>
        </div>

        {faqs.length > 1 && (
          <button
            type="button"
            onClick={toggleAll}
            className="text-xs font-medium text-[#A56572] hover:text-[#7D4652] underline underline-offset-4 transition-colors cursor-pointer"
          >
            {allExpanded ? 'Collapse all' : 'Expand all'}
          </button>
        )}
      </div>

      <div className="border border-[#E8DDD4] rounded-2xl divide-y divide-[#EAE1D6] bg-[#FFFDFA] overflow-hidden matte-shadow-xs">
        {faqs.map((faq, idx) => {
          const isOpen = openIndices.includes(idx);
          const buttonId = `faq-trigger-${idx}`;
          const panelId = `faq-panel-${idx}`;

          return (
            <div
              key={`${faq.question}-${idx}`}
              className={`transition-colors duration-200 ${
                isOpen ? 'bg-[#F4ECE7]/65' : 'bg-[#FFFDFA]'
              }`}
            >
              <h3 className="m-0 font-normal">
                <button
                  id={buttonId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => toggleIndex(idx)}
                  className="w-full px-6 py-4.5 text-left flex items-center justify-between gap-4 hover:bg-[#F8F4F0]/70 transition-colors cursor-pointer"
                >
                  <span className="flex items-baseline gap-3 min-w-0">
                    <span className="text-xs font-medium text-[#A56572] tabular-nums shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="font-medium text-sm sm:text-base text-[#34312F] leading-snug">
                      {faq.question}
                    </span>
                  </span>
                  <span
                    className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 transition-all duration-200 ${
                      isOpen
                        ? 'bg-[#A56572] border-[#A56572] text-white'
                        : 'bg-[#FFFDFC] border-[#E7DFD7] text-[#7B736C]'
                    }`}
                  >
                    <ChevronDown
                      aria-hidden="true"
                      className={`w-4 h-4 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </span>
                </button>
              </h3>

              <div
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                  isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden">
                  <div
                    data-slp-faq-answer="true"
                    className="px-6 pb-5 pl-12 sm:pl-13 text-sm text-[#5E5751] leading-relaxed"
                  >
                    {faq.answer}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
