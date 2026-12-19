import type { AnchorHTMLAttributes, ReactNode } from "react";

export interface AnchorProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  external?: boolean;
  children?: ReactNode;
}

export function Anchor({
  external = true,
  className = "",
  children,
  ...rest
}: AnchorProps) {
  return (
    <a
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`font-medium text-[var(--brand-text)] hover:text-[var(--brand-text-hover)] underline underline-offset-2 ${className}`}
      {...rest}
    >
      {children}
    </a>
  );
}
