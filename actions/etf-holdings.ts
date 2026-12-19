import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { holdings } from "../server/stock/holdings";
import { market, ticker } from "../shared/market";
export default defineAction({
  description:
    "查台灣掛牌 ETF 公開前十大部位與資產配置，分別核對日期，權重為百分比。僅有部分持股，不能用來排除未列個股。",
  schema: z.object({ market, symbol: ticker }),
  agentTool: true,
  mcpTool: true,
  readOnly: true,
  http: { method: "POST" },
  run: holdings,
});
