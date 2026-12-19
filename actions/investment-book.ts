import { defineAction } from "@agent-native/core/action";

import { investments } from "../server/stock/investments";
import { selection } from "../shared/market";
export default defineAction({
  description: "登入後於我的投資表單讀取個人期初庫存、買賣明細與收盤價。",
  schema: selection.pick({ market: true, symbol: true }),
  http: { method: "POST" },
  agentTool: false,
  uiOnly: true,
  mcpTool: false,
  readOnly: true,
  requiresAuth: true,
  persistInChatHistory: false,
  run: async ({ market, symbol }) => investments({ market, symbol }),
});
