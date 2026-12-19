import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { saveInvestment } from "../server/stock/investments";
import { editBook, position } from "../shared/market";
export default defineAction({
  description:
    "由我的投資表單更新自選或修正期初庫存。零股數代表自選，不會下單。",
  schema: z.object({
    revision: z.number().int().nonnegative(),
    item: position,
    remove: z.boolean(),
  }),
  http: { method: "POST" },
  agentTool: false,
  uiOnly: true,
  mcpTool: false,
  requiresAuth: true,
  persistInChatHistory: false,
  run: async ({ revision, item, remove }) =>
    saveInvestment(revision, (current) => editBook(current, item, remove)),
});
