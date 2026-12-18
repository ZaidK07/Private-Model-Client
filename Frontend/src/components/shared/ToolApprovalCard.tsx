import { ShieldAlert, Check, X } from "lucide-react";
import { Button, Card, CardBody } from "@/components/ui";

export interface PendingApproval {
  approval_id: string;
  message_id: string;
  tool_call_id: string;
  tool_name: string;
  args: Record<string, unknown>;
}

export function ToolApprovalCard({
  approval,
  loading = false,
  onDecision,
}: {
  approval: PendingApproval;
  loading?: boolean;
  onDecision: (approved: boolean) => void;
}) {
  return (
    <Card className="border-[var(--accent-warning)]/40 bg-[var(--accent-warning-soft)]/30">
      <CardBody className="space-y-3 p-4">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="h-4.5 w-4.5 text-[var(--accent-warning)] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              Approval required to run <code className="font-mono">{approval.tool_name}</code>
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
              {JSON.stringify(approval.args, null, 2)}
            </pre>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button
            size="sm"
            variant="danger-outline"
            disabled={loading}
            leftIcon={<X className="h-3.5 w-3.5" />}
            onClick={() => onDecision(false)}
          >
            Deny
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={loading}
            leftIcon={<Check className="h-3.5 w-3.5" />}
            onClick={() => onDecision(true)}
          >
            Approve & Run
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
