import type { HTMLAttributes, ReactNode, TableHTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";

export function Table({
  className = "",
  children,
  ...rest
}: TableHTMLAttributes<HTMLTableElement> & { children?: ReactNode }) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={`w-full border-collapse text-left text-[13px] ${className}`} {...rest}>
        {children}
      </table>
    </div>
  );
}

export function TableHead({
  className = "",
  children,
  ...rest
}: HTMLAttributes<HTMLTableSectionElement> & { children?: ReactNode }) {
  return (
    <thead
      className={`bg-[var(--bg-subtle)] text-[var(--text-muted)] border-b border-[var(--border-subtle)] ${className}`}
      {...rest}
    >
      {children}
    </thead>
  );
}

export function TableBody({
  className = "",
  children,
  ...rest
}: HTMLAttributes<HTMLTableSectionElement> & { children?: ReactNode }) {
  return (
    <tbody className={`divide-y divide-[var(--border-subtle)] ${className}`} {...rest}>
      {children}
    </tbody>
  );
}

export function TableRow({
  className = "",
  children,
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & { children?: ReactNode }) {
  return (
    <tr className={`transition-colors hover:bg-[var(--bg-subtle)]/70 ${className}`} {...rest}>
      {children}
    </tr>
  );
}

export function TableHeaderCell({
  className = "",
  children,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { children?: ReactNode }) {
  return (
    <th
      className={`px-4 py-3 text-xs font-medium text-[var(--text-muted)] whitespace-nowrap ${className}`}
      {...rest}
    >
      {children}
    </th>
  );
}

export function TableCell({
  className = "",
  children,
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement> & { children?: ReactNode }) {
  return (
    <td className={`px-4 py-3 text-[var(--text-secondary)] ${className}`} {...rest}>
      {children}
    </td>
  );
}
