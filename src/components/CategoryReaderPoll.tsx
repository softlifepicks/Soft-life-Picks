import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Check } from 'lucide-react';
import {
  castCategoryPollVote,
  type CategoryPollCounts,
  subscribeCategoryPoll,
} from '../lib/cmsService';

interface CategoryReaderPollProps {
  categorySlug: string;
  categoryName: string;
  parentSlug?: string;
}

interface PollDefinition {
  question: string;
  options: [string, string, string, string];
}

const POLL_BY_SLUG: Record<string, PollDefinition> = {
  beauty: {
    question: 'What matters most in your beauty picks?',
    options: ['Gentle formulas', 'Visible results', 'Everyday value', 'Minimal steps'],
  },
  skincare: {
    question: 'What matters most in your skincare routine?',
    options: ['Barrier comfort', 'Visible glow', 'Fragrance-free', 'Everyday value'],
  },
  haircare: {
    question: 'What do you look for first in haircare?',
    options: ['Moisture & shine', 'Frizz control', 'Volume & bounce', 'Scalp comfort'],
  },
  makeup: {
    question: 'What wins a spot in your daily makeup bag?',
    options: ['Skin-like finish', 'All-day wear', 'Easy blending', 'Smart value'],
  },
  'beauty-tools': {
    question: 'Which beauty tool payoff matters most?',
    options: ['Saves time', 'Spa-like feel', 'Built to last', 'Easy to clean'],
  },
  fragrance: {
    question: 'How do you choose a signature scent?',
    options: ['Soft skin scent', 'Fresh & airy', 'Warm & cozy', 'Long longevity'],
  },
  fashion: {
    question: 'What guides your wardrobe upgrades most?',
    options: ['Timeless fit', 'Fabric quality', 'Day-to-night ease', 'Cost per wear'],
  },
  'womens-clothing': {
    question: 'What matters most in everyday clothing?',
    options: ['Breathable fabric', 'Tailored drape', 'Easy layering', 'Wash durability'],
  },
  'womens-shoes': {
    question: 'What makes a shoe truly worth buying?',
    options: ['All-day comfort', 'Versatile style', 'True-to-size fit', 'Durable sole'],
  },
  'womens-handbags': {
    question: 'What matters most in an everyday bag?',
    options: ['Smart pockets', 'Lightweight feel', 'Soft leather', 'Classic shape'],
  },
  'womens-watches': {
    question: 'What draws you to a timepiece first?',
    options: ['Slim profile', 'Easy-read dial', 'Swap-friendly strap', 'Daily durability'],
  },
  'womens-jewelry': {
    question: 'What matters most for daily jewelry?',
    options: ['Tarnish resistance', 'Lightweight wear', 'Easy layering', 'Giftable finish'],
  },
  'home-decor': {
    question: 'What transforms a room most easily?',
    options: ['Warm textures', 'Calm neutral tones', 'Accent swaps', 'Functional beauty'],
  },
  'lighting-home-accessories': {
    question: 'What sets the best ambient mood?',
    options: ['Warm dim glow', 'Cordless ease', 'Sculptural shape', 'Subtle scent'],
  },
  'furniture-storage': {
    question: 'What matters most in home organization?',
    options: ['Hidden clutter', 'Compact footprint', 'Easy assembly', 'Warm materials'],
  },
  'kitchen-dining': {
    question: 'What earns permanent counter space?',
    options: ['Daily reliability', 'Easy cleanup', 'Clean silhouette', 'Smart value'],
  },
  'bedding-bath': {
    question: 'What defines a softer home routine?',
    options: ['Breathable feel', 'Hotel-soft touch', 'Easy wash care', 'Lasting weave'],
  },
};

const VOTED_STORAGE_KEY = 'softlifepicks_category_poll_votes_v1';

function readVotedMap(): Record<string, 0 | 1 | 2 | 3> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(VOTED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, 0 | 1 | 2 | 3> = {};
    Object.entries(parsed).forEach(([key, val]) => {
      if (val === 0 || val === 1 || val === 2 || val === 3) {
        clean[key] = val;
      }
    });
    return clean;
  } catch {
    return {};
  }
}

function saveVotedChoice(slug: string, choice: 0 | 1 | 2 | 3) {
  if (typeof window === 'undefined') return;
  try {
    const current = readVotedMap();
    current[slug] = choice;
    window.localStorage.setItem(VOTED_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore private-mode or quota errors
  }
}

const EMPTY_COUNTS: CategoryPollCounts = {
  option0: 0,
  option1: 0,
  option2: 0,
  option3: 0,
  totalVotes: 0,
};

export function CategoryReaderPoll({
  categorySlug,
  categoryName,
  parentSlug,
}: CategoryReaderPollProps) {
  const [counts, setCounts] = useState<CategoryPollCounts>(EMPTY_COUNTS);
  const [votedIndex, setVotedIndex] = useState<0 | 1 | 2 | 3 | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [voteError, setVoteError] = useState('');

  const poll = useMemo<PollDefinition>(() => {
    const key = categorySlug.toLowerCase();
    if (POLL_BY_SLUG[key]) return POLL_BY_SLUG[key];
    if (parentSlug && POLL_BY_SLUG[parentSlug.toLowerCase()]) {
      return {
        ...POLL_BY_SLUG[parentSlug.toLowerCase()],
        question: `What matters most in your ${categoryName.toLowerCase()} picks?`,
      };
    }
    return {
      question: `What matters most in your ${categoryName.toLowerCase()} picks?`,
      options: ['Everyday quality', 'Honest value', 'Ease of use', 'Timeless look'],
    };
  }, [categorySlug, categoryName, parentSlug]);

  useEffect(() => {
    const stored = readVotedMap();
    setVotedIndex(stored[categorySlug] ?? null);
    setVoteError('');
    const unsubscribe = subscribeCategoryPoll(categorySlug, (next) => {
      setCounts(next);
    });
    return () => unsubscribe();
  }, [categorySlug]);

  const optionCounts = [counts.option0, counts.option1, counts.option2, counts.option3];
  const hasVoted = votedIndex !== null;

  const handleVote = async (idx: 0 | 1 | 2 | 3) => {
    if (hasVoted || submitting) return;
    setVoteError('');
    setSubmitting(true);
    try {
      const updated = await castCategoryPollVote(categorySlug, idx);
      setCounts(updated);
      setVotedIndex(idx);
      saveVotedChoice(categorySlug, idx);
    } catch {
      setVoteError('Could not save your vote right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="rounded-3xl border border-[#E8DDD4] bg-[#FFFCF8] px-5 py-4 sm:px-6 sm:py-5 matte-shadow-xs"
      role="region"
      aria-label={`${categoryName} live reader poll`}
    >
      <div className="flex items-center justify-between gap-3 mb-2">
        <p className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] uppercase tracking-[0.18em] text-[#A56572] font-medium">
          <BarChart3 className="h-3.5 w-3.5" />
          <span>Reader Poll</span>
        </p>
        <span className="text-[11px] text-[#7B736C] tabular-nums">
          {counts.totalVotes > 0
            ? `${counts.totalVotes} ${counts.totalVotes === 1 ? 'vote' : 'votes'}`
            : 'Cast the first vote'}
        </span>
      </div>

      <p className="font-serif text-[17px] sm:text-[18px] font-medium text-[#34312F] leading-snug mb-3.5">
        {poll.question}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {poll.options.map((label, rawIdx) => {
          const idx = rawIdx as 0 | 1 | 2 | 3;
          const optVotes = optionCounts[idx];
          const pct = counts.totalVotes > 0 ? Math.round((optVotes / counts.totalVotes) * 100) : 0;
          const isSelected = votedIndex === idx;

          if (!hasVoted) {
            return (
              <button
                key={label}
                type="button"
                disabled={submitting}
                onClick={() => handleVote(idx)}
                className="group/opt flex items-center justify-between gap-2 rounded-2xl border border-[#E5D9CE] bg-white hover:border-[#A56572] hover:bg-[#FAF3F0] disabled:opacity-60 px-3.5 py-2.5 text-left text-xs sm:text-[13px] font-medium text-[#463F3B] hover:text-[#34312F] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A56572]"
              >
                <span className="truncate">{label}</span>
                <span
                  aria-hidden="true"
                  className="h-4 w-4 rounded-full border border-[#D4C6B9] group-hover/opt:border-[#A56572] shrink-0 transition-colors"
                />
              </button>
            );
          }

          return (
            <div
              key={label}
              className={`relative overflow-hidden rounded-2xl border px-3.5 py-2.5 ${
                isSelected ? 'border-[#A56572]/60 bg-[#FAF2F3]' : 'border-[#E9DFD5] bg-white'
              }`}
            >
              <div
                aria-hidden="true"
                className={`absolute inset-y-0 left-0 transition-all duration-500 ease-out ${
                  isSelected ? 'bg-[#E9D1D7]/70' : 'bg-[#F2EAE2]/80'
                }`}
                style={{ width: `${pct}%` }}
              />
              <div className="relative flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-medium text-[#34312F] min-w-0">
                  {isSelected && <Check className="h-3.5 w-3.5 text-[#A56572] shrink-0" />}
                  <span className="truncate">{label}</span>
                </span>
                <span
                  className={`text-[11px] font-semibold tabular-nums shrink-0 ${
                    isSelected ? 'text-[#8F4F5C]' : 'text-[#6A615A]'
                  }`}
                >
                  {pct}%
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {voteError && (
        <p className="mt-2.5 text-[11px] text-[#9E3D3D]">{voteError}</p>
      )}
      {hasVoted && !voteError && (
        <p className="mt-3 text-[11px] text-[#7B736C] leading-relaxed">
          Thanks for sharing. Results update live as more readers vote.
        </p>
      )}
    </div>
  );
}
