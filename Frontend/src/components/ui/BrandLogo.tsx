export type BrandLogoVariant = "mark" | "sidebar" | "auth";

export interface BrandLogoProps {
  /** Visual container treatment for sidebar badge, auth badge, or bare mark. */
  variant?: BrandLogoVariant;
  /** Optional class name applied to the outer wrapper or SVG element. */
  className?: string;
  /** Primary stroke color override when rendering the bare mark. */
  strokeColor?: string;
  /** Accent diamond color override when rendering the bare mark. */
  accentColor?: string;
  /** Screen-reader label; pass undefined to hide decorative instances. */
  label?: string;
}

/**
 * Core Stack Cube brand emblem shared across the sidebar, auth cards, and header slots.
 */
export function BrandLogo({
  variant = "mark",
  className,
  strokeColor,
  accentColor,
  label = "PMC",
}: BrandLogoProps) {
  const isSidebar = variant === "sidebar";
  const isAuth = variant === "auth";

  const resolvedStroke =
    strokeColor ?? (isAuth ? "#FFFFFF" : isSidebar ? "var(--sidebar-logo-stroke)" : "currentColor");
  const resolvedAccent =
    accentColor ?? (isAuth ? "#81E696" : "var(--accent-success)");

  const svg = (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={variant === "mark" && label ? "img" : undefined}
      aria-label={variant === "mark" ? label : undefined}
      aria-hidden={variant !== "mark" || !label ? true : undefined}
      className={[
        variant === "mark" ? "h-6 w-6 shrink-0" : "h-full w-full",
        variant === "mark" ? className : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <path
        d="M16 3.5L27 9.8V22.2L16 28.5L5 22.2V9.8L16 3.5Z"
        stroke={resolvedStroke}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M16 7.5L22.5 11.2L16 14.9L9.5 11.2L16 7.5Z"
        fill={resolvedAccent}
      />
      <path
        d="M9.5 15.8L16 19.5L22.5 15.8"
        stroke={resolvedStroke}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M16 19.5V27.5"
        stroke={resolvedStroke}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );

  if (variant === "mark") {
    return svg;
  }

  return (
    <div
      role="img"
      aria-label={label}
      className={[
        "flex shrink-0 items-center justify-center shadow-[var(--shadow-sm)]",
        isSidebar ? "h-9 w-9 rounded-md bg-[var(--sidebar-logo-bg)] p-1.5" : "",
        isAuth ? "h-12 w-12 rounded-xl bg-[var(--brand-primary)] p-2.5" : "",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {svg}
    </div>
  );
}
