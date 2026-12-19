import { z } from "zod";

import { taipei } from "../../shared/intraday";
import { numeric, dateOf, str, type Security } from "./filings";
import { cached, listings } from "./sources";

const record = z.record(z.string(), z.unknown());
const portfolio = z.object({
  basicInfo: z.object({ symbol: z.string() }),
  isValidETF: z.literal(true),
  portfolio: z.object({
    top10Holdings: z
      .object({ date: z.string(), holdingDetail: z.array(record).max(10) })
      .nullish(),
    assetAllocation: record.nullish(),
  }),
});
function percent(value: unknown) {
  const n = numeric(value);
  return n === null || n < 0 || n > 100 ? null : n;
}
function asOf(value: unknown, today: string) {
  const day = dateOf(value);
  if (day > today) throw Error("未來日期");
  return day;
}
// Only parse the embedded data object. Never execute provider scripts.
export function parseHoldings(page: string, symbol: string, today: string) {
  const start = /root\.App\.main\s*=\s*/.exec(page);
  if (!start) throw Error("缺少來源資料");
  const offset = start.index + start[0].length;
  const end = page.indexOf("</script>", offset);
  if (end < 0) throw Error("來源不完整");
  const block = page.slice(offset, end);
  const stop = block.lastIndexOf("};");
  if (stop < 0) throw Error("資料格式異常");
  const serialized = block
    .slice(0, stop + 1)
    .replace(/"(?:[^"\\]|\\.)*"|:\s*undefined(?=\s*[,}])/g, (v) =>
      v.startsWith(":") ? ":null" : v,
    );
  const data = portfolio.parse(
    JSON.parse(serialized)?.context?.dispatcher?.stores?.QuoteETFStore?.etfInfo
      ?.data,
  );
  if (data.basicInfo.symbol !== symbol) throw Error("來源標的不符");
  const top = data.portfolio.top10Holdings;
  const date = top?.holdingDetail.length ? asOf(top.date, today) : null;
  const rows = (top?.holdingDetail ?? []).map((h, i) => {
    const ticker = str(h.ticker),
      name = str(h.name);
    if (!name || asOf(h.date, today) !== date) throw Error("部位資料不完整");
    const local = /^(\d{4,6}[A-Z]{0,2})\.(TW|TWO)$/.exec(ticker);
    const target: Security | null = local
      ? { symbol: local[1]!, market: local[2] === "TW" ? "TWSE" : "TPEX" }
      : null;
    return { rank: i + 1, ticker, name, weight: percent(h.weighting), target };
  });
  const codes = rows.map((r) => r.ticker || r.name);
  if (new Set(codes).size !== rows.length) throw Error("重複部位");
  const sum = rows.reduce((n, r) => n + (r.weight ?? 0), 0);
  const total =
    rows.length && rows.every((r) => r.weight !== null) && sum <= 100.05
      ? Math.round(sum * 100) / 100
      : null;
  const a = data.portfolio.assetAllocation;
  const allocation = a?.date
    ? {
        date: asOf(a.date, today),
        stock: percent(a.stock),
        bond: percent(a.bond),
        cash: percent(a.cash),
        other: percent(a.other),
      }
    : null;
  return { date, rows, total, allocation };
}
export async function holdings({ symbol, market }: Security) {
  const code = symbol + (market === "TWSE" ? ".TW" : ".TWO");
  const url = "https://tw.stock.yahoo.com/quote/" + code + "/holding";
  const meta = {
    symbol,
    market,
    url,
    source: "Yahoo 股市",
    basis:
      "來源最多前十大部位，權重為百分比，可能落後。未列不代表未持有。資產配置另有資料日。",
  };
  const issue = (status: string, message: string) => ({
    ...meta,
    status,
    message,
    name: null,
    receivedAt: null,
    date: null,
    rows: [],
    total: null,
    allocation: null,
  });
  if (!symbol.startsWith("00"))
    return issue("notApplicable", "請選擇 ETF 代號。");
  const board = await listings(market).catch(() => null);
  if (!board) return issue("unavailable", "交易所清單暫時無法取得。");
  const item = board.find((row) => row.symbol === symbol);
  if (!item) return issue("missing", "此市場最新清單查無代號。");
  try {
    const result = await cached(
      "portfolio:" + code,
      60 * 60 * 1000,
      async () => {
        const response = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0 TWStockCoach/2.0" },
          redirect: "error",
          signal: AbortSignal.timeout(8500),
        });
        if (!response.ok) throw Error("來源無法取得");
        const parsed = parseHoldings(
          await response.text(),
          code,
          taipei(Date.now()).slice(0, 10),
        );
        return { ...parsed, receivedAt: new Date().toISOString() };
      },
    );
    return {
      ...meta,
      ...result,
      name: item.name,
      status: result.rows.length || result.allocation ? "ready" : "missing",
      message: result.rows.length ? "" : "來源未列主要持有部位。",
    };
  } catch {
    return issue(
      "unavailable",
      "無法取得或核對 ETF 資料，請稍後重試或前往來源確認。",
    );
  }
}
export type Holdings = Awaited<ReturnType<typeof holdings>>;
