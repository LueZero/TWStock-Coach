import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { research } from "../server/stock/sources";
import { parameters, strategyReport } from "../shared/backtest";
import { selection } from "../shared/market";

export default defineAction({
  description:
    "回測完成日線並比較三種策略。rule 選 ma5（MA5/20，預設）、ma20（MA20/60）、rsi（RSI14 上穿 30 買、下穿 70 賣）。segment 選 full 全期、early 前70%、late 後30%。買賣成本必填，slippageBps 為單側滑價，單位基點。比較摘要含持有基準、超額百分點、回撤、已平倉筆數與歷史勝率。detail=true 才回傳所選曲線與成交明細。缺資料看 issue。",
  schema: selection.extend({
    ...parameters.shape,
    detail: z.boolean().default(false),
  }),
  http: { method: "POST" },
  readOnly: true,
  agentTool: true,
  mcpTool: true,
  run: async ({ symbol, market, period, detail, ...settings }) => {
    const stock = { symbol, market, period };
    const data = await research(stock);
    return {
      ...stock,
      source: data.source,
      receivedAt: data.receivedAt,
      ...strategyReport(data.rows, settings, detail),
    };
  },
});
