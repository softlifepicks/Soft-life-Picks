import { Star } from 'lucide-react';

interface RatingStarsProps {
  rating?: number;
  verified?: boolean;
  showValue?: boolean;
}

export function RatingStars({ rating, verified = true, showValue = true }: RatingStarsProps) {
  if (!verified || rating === undefined || rating <= 0) return null;

  const fullStars = Math.round(rating);

  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-[#5E5751] tabular-nums">
      <span className="inline-flex items-center gap-0.5 text-[#C9A98F]" aria-label={`Rated ${rating} out of 5`}>
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            className="w-3.5 h-3.5"
            fill={star <= fullStars ? '#C9A98F' : 'transparent'}
            strokeWidth={1.5}
          />
        ))}
      </span>
      {showValue && <span className="font-medium text-[#34312F]">{rating.toFixed(1)}</span>}
    </span>
  );
}
