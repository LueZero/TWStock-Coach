import { defineAction } from "@agent-native/core/action";
import { readAppState } from "@agent-native/core/application-state";
import { z } from "zod";

import { universe } from "../server/stock/sources";
import { book, sameStock } from "../shared/market";
export default defineAction({
  description:
    "僅當使用者要求檢視自己的自選或持股時使用。取得持股快照、最近交易所收盤價與未含費稅配息的帳面損益。",
  schema: z.object({}),
  http: { method: "POST" },
  readOnly: true,
  mcpTool: false,
  agentTool: true,
  requiresAuth: true,
  persistInChatHistory: false,
  run: async () => {
    const data = book.parse(
      (await readAppState("coach-positions")) ?? { revision: 0, items: [] },
    );
    const rows = data.items.length
      ? (await universe().catch(() => ({ rows: [] }))).rows
      : [];
    return {
      revision: data.revision,
      items: data.items.map((item) => {
        const listed = rows.find((x) => sameStock(x, item));
        const price = listed?.price ?? null;
        return {
          ...item,
          name: listed?.name,
          date: listed?.date,
          price,
          pnl:
            price !== null && item.shares
              ? (price - item.cost) * item.shares
              : null,
        };
      }),
    };
  },
});
