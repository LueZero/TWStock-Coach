import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { history } from "../server/stock/history";
import { reportType, quarterCount, tradingDays } from "../shared/history";
import { market, ticker } from "../shared/market";
export default defineAction({
  description:
    "台股歷史財報與區間法人。section=income 查單季損益、balance 期末資產負債、cash 年初累計及推算的單季營業現金流，quarters 選 4/8/12 季。flows 查最近 5/20/60 個有資料日的法人淨股數，使用 days。天數與季數皆傳字串。資料期末並非公告日。",
  schema: z.object({
    market,
    symbol: ticker,
    section: reportType,
    quarters: quarterCount.default("8"),
    days: tradingDays.default("20"),
  }),
  readOnly: true,
  http: { method: "POST" },
  agentTool: true,
  mcpTool: true,
  run: history,
});
