import { useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { Anchor, Table, TableCell, TableHead, TableHeaderCell } from "@/components/ui";
import { Check, Copy, Maximize2 } from "lucide-react";
import { IconButton } from "@/components/ui";
import { MermaidViewer } from "@/components/shared/MermaidViewer";
import type { ArtifactRecord } from "@/types/api";

function CodeBlock({
  language,
  code,
  onOpenArtifact,
  streaming,
}: {
  language: string;
  code: string;
  onOpenArtifact?: (artifact: ArtifactRecord) => void;
  streaming?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  if (language === "mermaid") {
    return <MermaidViewer code={code} streaming={streaming} />;
  }

  const copyCode = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-[var(--border-code)] bg-[var(--bg-code)] text-slate-100">
      <div className="flex items-center justify-between border-b border-[var(--border-code)] bg-[var(--bg-code-header)] px-3 py-1.5 text-[11px] text-slate-400">
        <span className="font-mono uppercase">{language || "text"}</span>
        <div className="flex items-center gap-1">
          {onOpenArtifact && (language === "html" || language === "svg") && (
            <IconButton
              label="Preview artifact"
              size="sm"
              className="text-slate-300 hover:text-white"
              icon={<Maximize2 className="h-3.5 w-3.5" />}
              onClick={() =>
                onOpenArtifact({
                  id: crypto.randomUUID(),
                  type: language === "svg" ? "svg" : "html",
                  title: `${language.toUpperCase()} Preview`,
                  content: code,
                  language,
                })
              }
            />
          )}
          <IconButton
            label="Copy code"
            size="sm"
            className="text-slate-300 hover:text-white"
            icon={copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            onClick={copyCode}
          />
        </div>
      </div>
      <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({
  content,
  onOpenArtifact,
  streaming = false,
}: {
  content: string;
  onOpenArtifact?: (artifact: ArtifactRecord) => void;
  streaming?: boolean;
}) {
  return (
    <div className="text-[15px] leading-[1.75] text-[var(--text-primary)] break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          h1({ children }) {
            return (
              <h1 className="mt-5 mb-2.5 text-xl font-semibold tracking-tight text-[var(--text-heading)]">
                {children}
              </h1>
            );
          },
          h2({ children }) {
            return (
              <h2 className="mt-5 mb-2 text-lg font-semibold tracking-tight text-[var(--text-heading)]">
                {children}
              </h2>
            );
          },
          h3({ children }) {
            return (
              <h3 className="mt-4 mb-1.5 text-base font-semibold text-[var(--text-heading)]">
                {children}
              </h3>
            );
          },
          h4({ children }) {
            return (
              <h4 className="mt-3.5 mb-1 text-sm font-semibold text-[var(--text-heading)]">
                {children}
              </h4>
            );
          },
          p({ children }) {
            return <p className="my-3 leading-[1.75]">{children}</p>;
          },
          ul({ children }) {
            return (
              <ul className="my-2.5 list-disc pl-5 space-y-1.5 marker:text-[var(--brand-text)]">
                {children}
              </ul>
            );
          },
          ol({ children }) {
            return (
              <ol className="my-2.5 list-decimal pl-5 space-y-1.5 marker:text-[var(--text-muted)] marker:font-medium">
                {children}
              </ol>
            );
          },
          li({ children }) {
            return <li className="leading-[1.65] pl-0.5">{children}</li>;
          },
          strong({ children }) {
            return (
              <strong className="font-semibold text-[var(--text-heading)]">
                {children}
              </strong>
            );
          },
          blockquote({ children }) {
            return (
              <blockquote className="my-3 border-l-3 border-[var(--brand-primary)]/40 bg-[var(--bg-subtle)]/70 rounded-r-lg px-4 py-2 text-[13.5px] text-[var(--text-secondary)]">
                {children}
              </blockquote>
            );
          },
          hr() {
            return <hr className="my-4 border-[var(--border-subtle)]" />;
          },
          code(props) {
            const { children, className, ...rest } = props;
            const match = /language-(\w+)/.exec(className || "");
            const raw = String(children).replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return (
                <CodeBlock
                  language={match?.[1] ?? "text"}
                  code={raw}
                  onOpenArtifact={onOpenArtifact}
                  streaming={streaming}
                />
              );
            }
            return (
              <code
                className={`rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[12.5px] font-mono text-[var(--text-heading)] ${className ?? ""}`}
                {...rest}
              >
                {children}
              </code>
            );
          },
          a(props) {
            return <Anchor {...props} />;
          },
          table(props) {
            return (
              <div className="my-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
                <Table className="text-xs" {...props} />
              </div>
            );
          },
          thead(props) {
            return <TableHead {...props} />;
          },
          th(props) {
            return <TableHeaderCell className="px-3 py-2" {...props} />;
          },
          td(props) {
            return <TableCell className="px-3 py-1.5" {...props} />;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
