import { defineAction } from "@agent-native/core/action";

import { conditions, discover } from "../server/stock/discovery";
export default defineAction({
  description:
    "依名稱或字串代號查上市櫃股票和 ETF，空白列成交股數或漲跌幅前 30 筆。注意各市場資料日。",
  schema: conditions,
  http: { method: "GET" },
  readOnly: true,
  mcpTool: true,
  run: discover,
});
