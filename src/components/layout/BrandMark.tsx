/** Guestle mark: a "G" with a check-in tick breaking out of it, tinted with the event's brand colour. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="9" fill="var(--brand)" />
      <g fill="none" stroke="var(--brand-fg)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M22.13 10.86A8 8 0 1 0 23.73 18.07" />
        <path d="m12.75 16.25 3 3 8.5-8.5" />
      </g>
    </svg>
  );
}
