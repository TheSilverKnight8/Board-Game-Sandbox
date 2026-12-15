/** The app's icon: three hexes of a board, two outlined in cream and one in red, on navy. Same drawing as public/favicon.svg and the Mac icon. */
export function AppMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} aria-hidden>
      <rect width="64" height="64" rx="12" fill="#002657" />
      <polygon points="29.58,17.78 29.58,27.47 21.17,32.33 12.77,27.47 12.77,17.77 21.17,12.93" fill="none" stroke="#faeeda" strokeWidth="3.0" strokeLinejoin="round" /><polygon points="51.23,17.78 51.23,27.47 42.83,32.33 34.42,27.47 34.42,17.77 42.83,12.93" fill="none" stroke="#faeeda" strokeWidth="3.0" strokeLinejoin="round" /><polygon points="41.70,35.77 41.70,46.98 32.00,52.58 22.30,46.98 22.30,35.77 32.00,30.18" fill="#fc3f3f" />
    </svg>
  );
}
