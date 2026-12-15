/** The app's icon: three hexes of a board, two outlined in cream and one in red at the top right, on navy. Same drawing as public/favicon.svg and the Mac icon. */
export function AppMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} aria-hidden>
      <rect width="64" height="64" rx="12" fill="#002657" />
      <polygon points="29.58,17.78 29.58,27.47 21.17,32.33 12.77,27.47 12.77,17.77 21.17,12.93" fill="none" stroke="#faeeda" strokeWidth="3.0" strokeLinejoin="round" /><polygon points="40.40,36.53 40.40,46.23 32.00,51.08 23.60,46.23 23.60,36.53 32.00,31.68" fill="none" stroke="#faeeda" strokeWidth="3.0" strokeLinejoin="round" /><polygon points="52.53,17.03 52.53,28.23 42.83,33.83 33.13,28.23 33.13,17.03 42.83,11.43" fill="#fc3f3f" />
    </svg>
  );
}
