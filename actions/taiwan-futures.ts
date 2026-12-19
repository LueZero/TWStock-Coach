import { defineAction } from "@agent-native/core/action";

import { futures } from "../server/stock/futures";
import { intradayOptions, session, contract } from "../shared/intraday";
export default defineAction({
  description:
    "查台指期日盤 day 或夜盤 night 的成交、五檔（口）和分 K 摘要。省略 month 自選最近月，可指定 YYYY-MM。detail=true 查完整分 K。盤別與契約各自獨立。",
  schema: intradayOptions.extend({ session, month: contract.optional() }),
  http: { method: "POST" },
  readOnly: true,
  agentTool: true,
  mcpTool: true,
  run: futures,
});
