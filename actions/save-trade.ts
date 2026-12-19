import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { saveInvestment } from "../server/stock/investments";
import { changeTrade, editTrades } from "../shared/journal";
export default defineAction({
  description: "由我的投資表單新增、更正或刪除一筆已成交紀錄，不會送出委託。",
  schema: z.object({
    revision: z.number().int().nonnegative(),
    change: changeTrade,
  }),
  http: { method: "POST" },
  agentTool: false,
  uiOnly: true,
  mcpTool: false,
  requiresAuth: true,
  persistInChatHistory: false,
  run: async ({ revision, change }) =>
    saveInvestment(revision, (current) => editTrades(current, change)),
});
