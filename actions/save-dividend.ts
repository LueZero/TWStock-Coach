import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { saveInvestment } from "../server/stock/investments";
import { changeDividend, editDividends } from "../shared/dividends";
export default defineAction({
  description: "由我的投資表單新增、更正或刪除一筆已入帳現金股利，不改變持股。",
  schema: z.object({
    revision: z.number().int().nonnegative(),
    change: changeDividend,
  }),
  http: { method: "POST" },
  agentTool: false,
  uiOnly: true,
  mcpTool: false,
  requiresAuth: true,
  persistInChatHistory: false,
  run: async ({ revision, change }) =>
    saveInvestment(revision, (current) => editDividends(current, change)),
});
