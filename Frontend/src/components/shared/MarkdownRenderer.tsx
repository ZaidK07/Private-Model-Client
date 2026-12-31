import { isValidElement, memo, useMemo, useState, type ReactElement } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { Anchor, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui";
import { Check, Copy, Maximize2 } from "lucide-react";
import { IconButton } from "@/components/ui";
import { MermaidViewer } from "@/components/shared/MermaidViewer";
import type { ArtifactRecord } from "@/types/api";

const REMARK_PLUGINS_PLAIN = [remarkGfm];
const REMARK_PLUGINS_MATH = [remarkGfm, remarkMath];
const REHYPE_PLUGINS_MATH = [rehypeKatex];
const EMPTY_PLUGINS: never[] = [];
const MATH_HINT_RE = /\$|\\\(|\\\[/;
const LANG_CLASS_RE = /language-([\w+-]+)/;

function buildBaseComponents(variant: "chat" | "document"): Components {
  const isDoc = variant === "document";
  return {
    h1({ children }) {
      return (
        <h1
          className={
            isDoc
              ? "mt-6 mb-3 border-b border-[var(--border-subtle)] pb-2 text-2xl font-semibold tracking-tight text-[var(--text-heading)]"
              : "mt-5 mb-2.5 text-xl font-semibold tracking-tight text-[var(--text-heading)]"
          }
        >
          {children}
        </h1>
      );
    },
    h2({ children }) {
      return (
        <h2
          className={
            isDoc
              ? "mt-6 mb-2.5 border-b border-[var(--border-subtle)] pb-1.5 text-lg font-semibold tracking-tight text-[var(--text-heading)]"
              : "mt-5 mb-2 text-lg font-semibold tracking-tight text-[var(--text-heading)]"
          }
        >
          {children}
        </h2>
      );
    },
    h3({ children }) {
      return (
        <h3 className={`${isDoc ? "mt-5" : "mt-4"} mb-1.5 text-[15px] font-semibold text-[var(--text-heading)]`}>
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
    h5({ children }) {
      return (
        <h5 className="mt-3 mb-1 text-[13px] font-semibold text-[var(--text-heading)]">
          {children}
        </h5>
      );
    },
    h6({ children }) {
      return (
        <h6 className="mt-3 mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          {children}
        </h6>
      );
    },
    p({ children }) {
      return <p className={isDoc ? "my-3 leading-[1.72]" : "my-3 leading-[1.75]"}>{children}</p>;
    },
    ul({ children, className }) {
      const isTaskList = className?.includes("contains-task-list");
      return (
        <ul
          className={`my-2.5 space-y-1.5 [&_ul]:my-1.5 [&_ol]:my-1.5 ${
            isTaskList ? "list-none pl-1" : "list-disc pl-5 marker:text-[var(--brand-text)]"
          }`}
        >
          {children}
        </ul>
      );
    },
    ol({ children }) {
      return (
        <ol className="my-2.5 list-decimal pl-5 space-y-1.5 marker:text-[var(--text-muted)] marker:font-medium [&_ul]:my-1.5 [&_ol]:my-1.5">
          {children}
        </ol>
      );
    },
    li({ children, className }) {
      const isTaskItem = className?.includes("task-list-item");
      return (
        <li
          className={`leading-[1.65] ${
            isTaskItem ? "flex items-start gap-2 pl-0 list-none" : "pl-0.5"
          }`}
        >
          {children}
        </li>
      );
    },
    input({ type, checked, ...rest }) {
      if (type === "checkbox") {
        return (
          <input
            type="checkbox"
            checked={checked}
            readOnly
            className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-[var(--border-input)] accent-[var(--brand-primary)]"
          />
        );
      }
      return <input type={type} checked={checked} {...rest} />;
    },
    strong({ children }) {
      return (
        <strong className="font-semibold text-[var(--text-heading)]">
          {children}
        </strong>
      );
    },
    em({ children }) {
      return <em className="italic">{children}</em>;
    },
    del({ children }) {
      return <del className="line-through text-[var(--text-muted)]">{children}</del>;
    },
    blockquote({ children }) {
      return (
        <blockquote className="my-3 border-l-[3px] border-[var(--brand-primary)]/45 bg-[var(--bg-subtle)]/70 rounded-r-lg px-4 py-2 text-[13.5px] text-[var(--text-secondary)] [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
          {children}
        </blockquote>
      );
    },
    hr() {
      return <hr className={isDoc ? "my-5 border-[var(--border-subtle)]" : "my-4 border-[var(--border-subtle)]"} />;
    },
    a(props) {
      return <Anchor {...props} />;
    },
    img({ className = "", alt = "", ...rest }) {
      return (
        <img
          alt={alt}
          className={`my-3 max-w-full rounded-xl border border-[var(--border-subtle)] ${className}`}
          {...rest}
        />
      );
    },
    table(props) {
      return (
        <div className="my-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <Table className="text-[12.5px]" {...props} />
        </div>
      );
    },
    thead(props) {
      return <TableHead {...props} />;
    },
    tbody(props) {
      return <TableBody {...props} />;
    },
    tr(props) {
      return <TableRow {...props} />;
    },
    th(props) {
      return <TableHeaderCell className="px-3.5 py-2" {...props} />;
    },
    td(props) {
      return <TableCell className="px-3.5 py-2 align-top" {...props} />;
    },
  };
}

const CHAT_BASE_COMPONENTS = buildBaseComponents("chat");
const DOC_BASE_COMPONENTS = buildBaseComponents("document");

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
    <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-code)] bg-[var(--bg-code)] text-slate-100">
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

export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  onOpenArtifact,
  streaming = false,
  variant = "chat",
}: {
  content: string;
  onOpenArtifact?: (artifact: ArtifactRecord) => void;
  streaming?: boolean;
  variant?: "chat" | "document";
}) {
  const hasMath = useMemo(() => MATH_HINT_RE.test(content), [content]);

  const components = useMemo<Components>(() => {
    const base = variant === "document" ? DOC_BASE_COMPONENTS : CHAT_BASE_COMPONENTS;
    return {
      ...base,
      pre({ children }) {
        if (isValidElement(children)) {
          const codeEl = children as ReactElement<{ className?: string; children?: unknown }>;
          const className = codeEl.props.className || "";
          const match = LANG_CLASS_RE.exec(className);
          const raw = String(codeEl.props.children ?? "").replace(/\n$/, "");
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
          <pre className="my-3 overflow-x-auto rounded-xl border border-[var(--border-code)] bg-[var(--bg-code)] p-3.5 text-xs leading-relaxed text-slate-100">
            {children}
          </pre>
        );
      },
      code({ children, className, ...rest }) {
        return (
          <code
            className={`rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[12.5px] font-mono text-[var(--text-heading)] break-words ${className ?? ""}`}
            {...rest}
          >
            {children}
          </code>
        );
      },
    };
  }, [onOpenArtifact, streaming, variant]);

  return (
    <div
      className={`${
        variant === "document" ? "text-[14.5px] leading-[1.72]" : "text-[15px] leading-[1.75]"
      } text-[var(--text-primary)] break-words [&>*:first-child]:mt-0 [&>*:last-child]:mb-0`}
    >
      <ReactMarkdown
        remarkPlugins={hasMath ? REMARK_PLUGINS_MATH : REMARK_PLUGINS_PLAIN}
        rehypePlugins={hasMath ? REHYPE_PLUGINS_MATH : EMPTY_PLUGINS}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});
