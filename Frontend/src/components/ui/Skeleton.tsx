export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <div className={`pmc-shimmer rounded-lg ${className}`} />;
}
