import { useAgentThreadSelector } from "@agent-native/toolkit/app/agentkit/react/context";

import { isSubscriptionLimit, usageUrl } from "@/lib/subscription-limit";

export function SubscriptionLimit() {
  return (
    <section
      role="alert"
      className="my-3 rounded-lg border border-border bg-muted/40 p-4 text-sm leading-6 text-foreground"
    >
      <strong>ChatGPT 訂閱分享用量已達上限</strong>
      <p className="mt-1 mb-2">
        這次分析未完成。請確認此應用程式的用量，等額度恢復後再送出問題。看盤、財報和策略回測仍可使用。
      </p>
      <a
        className="font-medium underline underline-offset-4"
        href={usageUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        查看 ChatGPT 用量 ↗
      </a>
    </section>
  );
}

// The built-in sidebar owns the error card. Offer recovery only for its latest turn.
export function SidebarSubscriptionNotice() {
  const limited = useAgentThreadSelector((thread) => {
    const latest = Object.values(thread.runs).sort((a, b) =>
      (b.startedAt ?? "").localeCompare(a.startedAt ?? ""),
    )[0];
    return latest?.status === "failed" && isSubscriptionLimit(latest.error);
  });
  return limited ? <SubscriptionLimit /> : null;
}
