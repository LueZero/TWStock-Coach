import { defineAction } from "@agent-native/core/action";
import {
  compareAndSetAppState,
  readAppState,
} from "@agent-native/core/application-state";
import { z } from "zod";

import { book, position, editBook } from "../shared/market";
export default defineAction({
  description:
    "以持股表單更新目前帳戶的自選或持有快照。股數為 0 時僅追蹤。無下單功能。",
  schema: z.object({
    item: position,
    revision: z.number().int().nonnegative(),
    remove: z.boolean(),
  }),
  http: { method: "POST" },
  agentTool: false,
  uiOnly: true,
  requiresAuth: true,
  mcpTool: false,
  persistInChatHistory: false,
  run: async ({ item, revision, remove }) => {
    const key = "coach-positions";
    const previous = await readAppState(key);
    const data = book.parse(previous ?? { revision: 0, items: [] });
    const next = editBook(data, item, remove);
    if (
      data.revision !== revision ||
      !(await compareAndSetAppState(key, previous, next))
    )
      throw new Error("持股已變更，請重新整理再試。");
    return { revision: next.revision };
  },
});
