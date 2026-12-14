import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { globalMarkets } from "../server/stock/sources";
export default defineAction({
  description:
    "台股加權、美股、費半、VIX 最近兩筆日行情漲跌幅（%）與近月收盤序列。逐項附日期，可能延遲，VIX 無方向性。",
  schema: z.object({}),
  http: { method: "GET" },
  readOnly: true,
  mcpTool: true,
  run: () => globalMarkets(),
});
