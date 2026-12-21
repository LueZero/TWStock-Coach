import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { stockCheckup } from "../server/stock/checkup";
import { selection } from "../shared/market";
export default defineAction({
  description:
    "研究總覽與綜合健診。brief 含收盤解讀、同日起訖加權指數對照與下次觀察條件。查完成日線與區間回撤、公司營收獲利估值或 ETF 主要部位、單日與最近五個有資料日的法人、跨市場背景。period 只影響日線。先讀 issues 並分列資料日。無買賣指令、預測或個人持股。",
  schema: selection.extend({ review: z.boolean().default(false) }),
  http: { method: "POST" },
  agentTool: true,
  mcpTool: true,
  readOnly: true,
  run: ({ review, ...stock }) => stockCheckup(stock, review),
});
