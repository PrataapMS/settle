/** The Settle mark: a balance beam on its pivot. Decorative; pair it with the name. */
export function SettleMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 8h18" />
      <path d="M12 8 8 19h8l-4-11" />
    </svg>
  )
}
