/** template (в отличие от layout) пересоздаётся при каждом переходе: страница плавно появляется. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-fade-up">{children}</div>;
}
