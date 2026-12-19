import { defineAction } from "@agent-native/core/action";

import { intraday } from "../server/stock/intraday";
import { intradayOptions, spans } from "../shared/intraday";
import { market, ticker } from "../shared/market";
export default defineAction({
  description:
    "查台股一般交易成交快照、五檔委買賣（張）、分 K 價量（股）。minutes 是每根分鐘數，days 是最近有資料的交易日數。預設只傳摘要，detail=true 取得全部可用 K 棒。先確認快照時間與分 K 日期。",
  schema: intradayOptions.extend({
    market,
    symbol: ticker,
    days: spans.default("1"),
  }),
  http: { method: "POST" },
  readOnly: true,
  agentTool: true,
  mcpTool: true,
  run: intraday,
});
