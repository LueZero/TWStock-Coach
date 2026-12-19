import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { companyResearch } from "../server/stock/company";
import { market, ticker } from "../shared/market";

export default defineAction({
  description:
    "個股最新月營收、年增率、累計季報 EPS 與利潤率、估值及同業比較。compare 可指定同一市場最多五個代號，留空按同產業同月營收規模挑選。非歷史回測資料。",
  schema: z.object({
    market,
    symbol: ticker,
    compare: z.array(ticker).max(5).default([]),
  }),
  http: { method: "POST" },
  readOnly: true,
  agentTool: true,
  mcpTool: true,
  run: companyResearch,
});
