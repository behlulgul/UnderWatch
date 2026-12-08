import { useId } from 'react';

export interface BrandLogoProps {
  size?: number;
  className?: string;
}

/** App mark: a gold crowned crest. Also used as the favicon (public/favicon.svg). */
export const BrandLogo = ({ size = 32, className = '' }: BrandLogoProps) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="Underwatch"
    >
      <defs>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset="0.5" stopColor="#f2b544" />
          <stop offset="1" stopColor="#d9822b" />
        </linearGradient>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#232937" />
          <stop offset="1" stopColor="#0f1218" />
        </linearGradient>
      </defs>
      <path
        d="M32 4 L56 12 V30 C56 45 46 55 32 60 C18 55 8 45 8 30 V12 Z"
        fill={`url(#${id}-bg)`}
        stroke={`url(#${id}-gold)`}
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M19 39 L21.5 23 L28 30.5 L32 19 L36 30.5 L42.5 23 L45 39 Z" fill={`url(#${id}-gold)`} />
      <rect x="19" y="42" width="26" height="4.5" rx="1.5" fill={`url(#${id}-gold)`} />
    </svg>
  );
};
