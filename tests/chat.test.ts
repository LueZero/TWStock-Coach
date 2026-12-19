import { createAgentNativeAgentKitTransport } from "@agent-native/core/client/agentkit-chat/transport";
import { describe, expect, it } from "vitest";

// Use the same private-history projection as the server. Pinned to the core
// version in pnpm-workspace.yaml until upstream handles redacted follow-ups.
import { sanitizeThreadDataForPrivateActions } from "../node_modules/@agent-native/core/dist/agent/thread-data-builder.js";

const message = {
  role: "user",
  id: "m1",
  threadId: "chat1",
  parts: [{ type: "text", text: "測試訊息" }],
  createdAt: "2026-01-01T00:00:00.000Z",
};
const keep = {
  id: "s2",
  runId: "public-run",
  label: "查詢成交量",
  prompt: "最近成交量如何？",
};
const stored = (suggestions: unknown[]) => ({
  agentKit: { messages: [message], suggestions },
});
async function reopen(repo: unknown) {
  const transport = createAgentNativeAgentKitTransport({
    fetch: async (url) =>
      Response.json(
        String(url).includes("/threads/")
          ? {
              id: "chat1",
              createdAt: 5,
              updatedAt: 30,
              threadData: JSON.stringify(repo),
            }
          : {},
      ),
  });
  try {
    return await transport.getThreadSnapshot!({ threadId: "chat1" });
  } finally {
    await transport.dispose?.();
  }
}
describe("原生對話快照", () => {
  it("私密回合的追問與提示不寫入紀錄，保留其他追問和使用者訊息", async () => {
    const input = stored([
      {
        id: "s1",
        runId: "private-run",
        label: "private-label",
        prompt: "private-text",
      },
      keep,
    ]);
    const safe = sanitizeThreadDataForPrivateActions(
      input,
      new Set(["my-stocks"]),
      [{ runId: "private-run", toolName: "my-stocks" }],
    );
    expect(safe).toEqual(stored([keep]));
    expect(input.agentKit.suggestions).toHaveLength(2);
    const result = await reopen(safe);
    expect(result?.messages[0]?.parts).toEqual(message.parts);
    expect(result?.suggestions).toEqual([keep]);
  });
  it("舊對話能略過無標題、空白和遮蔽的追問，不用提示內容還原標題", async () => {
    const result = await reopen(
      stored([
        { id: "s1", runId: "private-run", omitFromPersistedHistory: true },
        { id: "s3", label: "", prompt: "do-not-show" },
        { id: "s4", label: "   " },
        { id: "s5", omitFromPersistedHistory: true, label: "private" },
        keep,
      ]),
    );
    expect(result?.suggestions).toEqual([keep]);
    expect(result?.messages).toHaveLength(1);
  });
  it("其他格式錯誤仍由原生協定拒絕", async () => {
    await expect(reopen(stored([{ label: "missing-id" }]))).rejects.toThrow(
      /suggestions\[0\].id/,
    );
  });
});
