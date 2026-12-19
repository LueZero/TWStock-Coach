import { defineAction } from "@agent-native/core/action";
import { z } from "zod";

import { investments } from "../server/stock/investments";
import { dividendReport, grossDividend } from "../shared/dividends";
import { portfolio, totals } from "../shared/journal";
import { selection, sameStock } from "../shared/market";
export default defineAction({
  description:
    "僅應使用者要求查個人自選、持股、已收股利或交易。items 限現有持股或自選，shares>0 才是庫存，watched 表示自選。已出清損益保留在 summary。可用 stock 指定市場與代號。history=true 依成交日 from/to 篩選買賣（新到舊，每頁 20 筆，page 從 1 起）。summary 是目前持股及累計損益，history.totals 為篩選期間已實現、淨收付及費稅。dividends=true 按入帳日 from/to 取現金股利，分頁方式同成交。summary.total 已含累計實收 dividendNet，realized 只含買賣。金額為新台幣，無紀錄不能推論未領息。",
  schema: z.object({
    stock: selection.pick({ symbol: true, market: true }).optional(),
    history: z.boolean().default(false),
    dividends: z.boolean().default(false),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    page: z.number().int().positive().max(10000).default(1),
  }),
  http: { method: "POST" },
  readOnly: true,
  mcpTool: false,
  agentTool: true,
  requiresAuth: true,
  persistInChatHistory: false,
  run: async ({ stock, history, dividends, from, to, page }) => {
    if (from && to && from > to) throw new Error("起日不能晚於迄日。");
    const { data, quotes } = await investments();
    const scoped = stock
      ? {
          ...data,
          watch: data.watch.filter((x) => sameStock(x, stock)),
          items: data.items.filter((x) => sameStock(x, stock)),
          dividends: data.dividends.filter((x) => sameStock(x, stock)),
          trades: data.trades.filter((x) => sameStock(x, stock)),
        }
      : data;
    const { items, summary, trades } = portfolio(scoped, quotes);
    const report = dividends
      ? dividendReport(scoped.dividends, { from, to })
      : null;
    const result = {
      revision: data.revision,
      items,
      summary,
      ...(report
        ? {
            dividends: {
              total: report.rows.length,
              totals: report.totals,
              months: report.months,
              page,
              rows: report.rows
                .slice((page - 1) * 20, page * 20)
                .map(({ id, note, ...row }) => ({
                  ...row,
                  gross: grossDividend(row),
                })),
            },
          }
        : {}),
    };
    if (!history) return result;
    const rows = trades
      .filter((t) => (!from || t.date >= from) && (!to || t.date <= to))
      .reverse();
    return {
      ...result,
      history: {
        total: rows.length,
        totals: totals(rows),
        page,
        rows: rows
          .slice((page - 1) * 20, page * 20)
          .map(({ note, id, ...t }) => t),
      },
    };
  },
});
