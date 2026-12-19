import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { stockFlows } from "../server/stock/flows";
import { market, ticker } from "../shared/market";

export default defineAction({
  description:
    "查上市櫃個股、ETF 最新單日籌碼。三大法人淨買賣超（股）、融資融券餘額和增減（張）。逐項列出日期，非區間合計。",
  schema: z.object({ market, symbol: ticker }),
  http: { method: "POST" },
  readOnly: true,
  agentTool: true,
  mcpTool: true,
  run: stockFlows,
});
