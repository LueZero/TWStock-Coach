import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { research } from "../server/stock/sources";
import { selection } from "../shared/market";
export default defineAction({
  description:
    "查指定台股的日行情、均線、RSI14、交叉和最近 20 日高低。預設只回傳摘要，detail 可傳 true 取得區間全日 K。",
  schema: selection.extend({ detail: z.boolean().default(false) }),
  http: { method: "POST" },
  readOnly: true,
  mcpTool: true,
  run: async ({ detail, ...stock }) => {
    const { rows, ...report } = await research(stock);
    return {
      ...report,
      firstDate: rows[0]?.date,
      samples: rows.length,
      rows: detail ? rows : [],
    };
  },
});
