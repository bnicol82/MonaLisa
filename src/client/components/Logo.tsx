/** The Mona Lisa mark: a gilded frame around a knowing smile. */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="ml-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffc94d" />
          <stop offset="0.45" stopColor="#ff8a5b" />
          <stop offset="0.7" stopColor="#ff5d73" />
          <stop offset="1" stopColor="#8d7bff" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#ml-grad)" />
      <rect x="9" y="9" width="46" height="46" rx="12" fill="#14101c" />
      <ellipse cx="32" cy="29" rx="11" ry="13" fill="#f3c9a4" />
      <path d="M21 31c0-11 5-17 11-17s11 6 11 17c-3-6-6-9-11-9s-8 3-11 9z" fill="#3b2418" />
      <circle cx="28" cy="29" r="1.4" fill="#2a1a12" />
      <circle cx="36" cy="29" r="1.4" fill="#2a1a12" />
      <path d="M28.5 35.5c2.2 1.4 4.8 1.4 7 0" stroke="#7a3b2e" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M17 55c2-8 8-12 15-12s13 4 15 12z" fill="#3b2418" />
    </svg>
  );
}
