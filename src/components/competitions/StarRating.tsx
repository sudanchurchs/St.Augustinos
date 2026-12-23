import React from 'react';
import { Star } from 'lucide-react';
import { getStarsArabicLabel } from '../../utils/competitionsShared';

interface StarRatingProps {
  stars: number; // 1 to 5
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  lg: 'w-7 h-7',
};

export const StarRating: React.FC<StarRatingProps> = ({
  stars,
  size = 'sm',
  showLabel = false,
  className = '',
}) => {
  const safeStars = Math.max(1, Math.min(5, Math.round(stars || 1)));
  const iconCls = SIZE_MAP[size];

  return (
    <span
      data-testid="star-rating"
      data-stars={safeStars}
      aria-label={`التقييم: ${safeStars} من 5 نجوم`}
      className={`inline-flex flex-wrap items-center gap-1 max-w-full min-w-0 ${className}`}
    >
      <span className="inline-flex items-center gap-0.5 shrink-0" dir="ltr">
        {[1, 2, 3, 4, 5].map((idx) => {
          const filled = idx <= safeStars;
          return (
            <Star
              key={idx}
              aria-hidden="true"
              className={`${iconCls} transition-transform ${
                filled
                  ? 'fill-[#C99B3B] text-[#B68627] dark:fill-[#F2D17B] dark:text-[#C99B3B]'
                  : 'fill-slate-200/70 text-slate-300 dark:fill-slate-800 dark:text-slate-700'
              }`}
            />
          );
        })}
      </span>
      {showLabel && (
        <span className="text-[11px] leading-tight font-bold text-[#0E2A47] dark:text-[#F2D17B] break-words">
          {getStarsArabicLabel(safeStars)}
        </span>
      )}
    </span>
  );
};
