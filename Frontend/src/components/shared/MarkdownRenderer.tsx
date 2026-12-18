import { useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { Check, Copy, Maximize2 } from "lucide-react";
import { IconButton } from "@/components/ui";
import { MermaidViewer } from "@/components/shared/MermaidViewer";
import type { ArtifactRecord } from "@/types/api";

function CodeBlock({
  language,
  code,
  onOpenArtifact,
}: {
  language: string;
  code: string;
  onOpenArtifact?: (artifact: ArtifactRecord) => void;
}) {
  const [copied, setCopied] = useState(false);

  if (language === "mermaid") {
    return <MermaidViewer code={code} />;
  }

  const copyCode = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[#0f172a] text-slate-100">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px] text-slate-400">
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
}: {
  content: string;
  onOpenArtifact?: (artifact: ArtifactRecord) => void;
}) {
  return (
    <div className="prose prose-sm max-w-none text-[var(--text-primary)] dark:prose-invert prose-headings:font-semibold prose-a:text-[var(--brand-primary)] prose-code:rounded prose-code:bg-[var(--bg-subtle)] prose-code:px-1 prose-code:py-0.5 prose-code:text-xs prose-pre:p-0 prose-pre:bg-transparent">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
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
                />
              );
            }
            return (
              <code className={className} {...rest}>
                {children}
              </code>
            );
          },
          a(props) {
            return (
              <a
                {...props}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--brand-primary)] underline underline-offset-2"
              />
            );
          },
          table(props) {
            return (
              <div className="my-2 overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                <table className="w-full border-collapse text-xs" {...props} />
              </div>
            );
          },
          th(props) {
            return (
              <th
                className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-left font-semibold"
                {...props}
              />
            );
          },
          td(props) {
            return (
              <td
                className="border-b border-[var(--border-subtle)] px-3 py-1.5"
                {...props}
              />
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
