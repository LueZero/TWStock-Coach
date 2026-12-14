import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { simulate } from "../server/stock/analysis";
import { research } from "../server/stock/sources";
import { selection } from "../shared/market";
export default defineAction({
  description:
    "以台股已完成日線回測 MA5 上穿 MA20 買進、下穿賣出。買賣成本分別以基點指定，1 基點等於 0.01%。報酬為百分比，非預測。",
  schema: selection.extend({
    buyBps: z.number().min(0).max(500),
    sellBps: z.number().min(0).max(500),
  }),
  http: { method: "POST" },
  readOnly: true,
  mcpTool: true,
  run: async ({ buyBps, sellBps, ...stock }) => {
    const data = await research(stock);
    return {
      ...stock,
      source: data.source,
      receivedAt: data.receivedAt,
      ...simulate(data.rows, buyBps, sellBps),
    };
  },
});
