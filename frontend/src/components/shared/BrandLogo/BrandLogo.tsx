import { useId } from 'react';

export interface BrandLogoProps {
  size?: number;
  className?: string;
}

/** App mark: a crowned, watching eye on a gold crest. Keep in sync with assets/logo.svg and public/favicon.svg. */
export const BrandLogo = ({ size = 32, className = '' }: BrandLogoProps) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="UnderWatch"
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
        <radialGradient id={`${id}-iris`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff1c4" />
          <stop offset="0.55" stopColor="#f2b544" />
          <stop offset="1" stopColor="#b4641c" />
        </radialGradient>
      </defs>
      <path
        d="M32 4 L56 12 V30 C56 45 46 55 32 60 C18 55 8 45 8 30 V12 Z"
        fill={`url(#${id}-bg)`}
        stroke={`url(#${id}-gold)`}
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M23.5 21 L25 13 L29 17 L32 11 L35 17 L39 13 L40.5 21 Z" fill={`url(#${id}-gold)`} />
      <path
        d="M14 36 C20 28 26 25 32 25 C38 25 44 28 50 36 C44 44 38 47 32 47 C26 47 20 44 14 36 Z"
        fill="#0f1218"
        stroke={`url(#${id}-gold)`}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="36" r="8" fill={`url(#${id}-iris)`} />
      <ellipse cx="32" cy="36" rx="2.2" ry="6" fill="#0f1218" />
      <circle cx="35" cy="33" r="1.4" fill="#fff8e0" />
    </svg>
  );
};
