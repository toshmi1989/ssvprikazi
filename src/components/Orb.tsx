/** «Живой» шар маслаҳатчи: дышит, когда идёт работа. */
export function Orb({ size = 40, busy = false, className = "" }: { size?: number; busy?: boolean; className?: string }) {
  return <span className={`orb inline-block shrink-0 ${className}`} data-busy={busy} style={{ width: size, height: size }} aria-hidden />;
}
