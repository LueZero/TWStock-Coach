import { z } from "zod";

import type { Selection, Bar, Listing } from "../../shared/market";
import { enrich, inRange, summarize } from "./analysis";

const cache = new Map<string, { expires: number; promise: Promise<unknown> }>();
export function cached<T>(
  key: string,
  ttl: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  const old = cache.get(key);
  if (old && old.expires > now) return old.promise as Promise<T>;
  if (cache.size >= 160) cache.delete(cache.keys().next().value!);
  const promise = fetcher().catch((err) => {
    if (cache.get(key)?.promise === promise) cache.delete(key);
    throw err;
  });
  cache.set(key, { expires: now + ttl, promise });
  return promise;
}
export async function fetchJson(url: string) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(8500),
    headers: {
      "User-Agent": "Mozilla/5.0 TWStockCoach/2.0",
      Accept: "application/json",
    },
    redirect: "error",
  });
  if (!r.ok) throw new Error("來源 HTTP " + r.status);
  return r.json() as Promise<unknown>;
}
const price = (value?: string) => {
  const v = value?.trim().replaceAll(",", "");
  return v && Number.isFinite(Number(v)) ? Number(v) : null;
};
export function localDate(value: string) {
  const raw = value.replaceAll("/", "");
  if (!/^\d{7,8}$/.test(raw)) return "";
  const year = Number(raw.slice(0, -4)) + (raw.length === 7 ? 1911 : 0);
  return year + "-" + raw.slice(-4, -2) + "-" + raw.slice(-2);
}
export function normalizeList(
  input: unknown,
  market: Listing["market"],
): Listing[] {
  const tw = market === "TWSE";
  const result = z
    .array(z.record(z.string(), z.string().nullable()))
    .parse(input)
    .flatMap((row) => {
      const val = (k: string) => row[k] ?? "";
      const symbol = val(tw ? "Code" : "SecuritiesCompanyCode").trim(),
        name = val(tw ? "Name" : "CompanyName").trim(),
        date = localDate(val("Date"));
      if (
        !/^(?:\d{4}|00\d{2,4}[A-Z]{0,2}|[1-9]\d{3}[A-Z])$/.test(symbol) ||
        !name ||
        !date
      )
        return [];
      const close = price(val(tw ? "ClosingPrice" : "Close"));
      return [
        {
          market,
          symbol,
          name,
          date,
          price: close && close > 0 ? close : null,
          change: price(val("Change")),
          volume: price(val(tw ? "TradeVolume" : "TradingShares")),
        },
      ];
    });
  if (!result.length) throw new Error(market + " 無有效資料");
  return result;
}

export function dailyTable(input: unknown) {
  const report = z
    .object({
      stat: z.literal("OK"),
      date: z.string().regex(/^\d{8}$/),
      tables: z.array(z.unknown()),
    })
    .parse(input);
  const table = z
    .object({ fields: z.array(z.string()), data: z.array(z.array(z.string())) })
    .parse(
      report.tables.find(
        (t) =>
          typeof t === "object" &&
          t !== null &&
          "fields" in t &&
          Array.isArray(t.fields) &&
          t.fields.includes("證券代號"),
      ),
    );
  const index = (name: string) => {
    const id = table.fields.indexOf(name);
    if (id < 0) throw new Error("缺少收盤欄位");
    return id;
  };
  const id = index("證券代號"),
    name = index("證券名稱"),
    volume = index("成交股數"),
    close = index("收盤價"),
    sign = index("漲跌(+/-)"),
    delta = index("漲跌價差");
  return normalizeList(
    table.data.map((row) => {
      const direction = row[sign]?.replace(/<[^>]+>/g, "").trim();
      const diff = price(row[delta]);
      const change =
        diff === null
          ? null
          : direction === "-"
            ? -diff
            : direction === "+" || (!direction && diff === 0)
              ? diff
              : null;
      return {
        Date: report.date,
        Code: row[id],
        Name: row[name],
        TradeVolume: row[volume],
        ClosingPrice: row[close],
        Change: change === null ? null : String(change),
      };
    }),
    "TWSE",
  );
}
export async function freshestListing(requests: Promise<Listing[]>[]) {
  const results = await Promise.allSettled(requests);
  const valid = results.flatMap((r) =>
    r.status === "fulfilled" && r.value.length ? [r.value] : [],
  );
  const best = valid.sort((a, b) => b[0]!.date.localeCompare(a[0]!.date))[0];
  if (!best) throw new Error("交易所無有效日行情");
  return best;
}
export const listings = (m: Listing["market"]) =>
  cached(m, 300000, async () =>
    m === "TPEX"
      ? normalizeList(
          await fetchJson(
            "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
          ),
          m,
        )
      : freshestListing([
          fetchJson(
            "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999",
          ).then(dailyTable),
          fetchJson(
            "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
          ).then((data) => normalizeList(data, m)),
        ]),
  );
export async function universe() {
  const markets = ["TWSE", "TPEX"] as const;
  const responses = await Promise.allSettled(markets.map(listings));
  const missing = markets.filter((_, i) => responses[i]!.status === "rejected");
  if (missing.length === markets.length)
    throw new Error("證交所與櫃買中心暫時無法取得，請稍後重試");
  return {
    rows: responses.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
    missing,
  };
}
const values = z.array(z.number().nullable());
const chartSchema = z.object({
  meta: z.object({
    symbol: z.string(),
    exchangeTimezoneName: z.string(),
    regularMarketTime: z.number().optional(),
    regularMarketPrice: z.number().optional(),
    longName: z.string().optional(),
  }),
  timestamp: z.array(z.number()),
  indicators: z.object({
    quote: z.array(
      z.object({
        open: values,
        close: values,
        low: values,
        high: values,
        volume: values.optional(),
      }),
    ),
  }),
});
export function parseChart(data: unknown, code: string, now = new Date()) {
  const chart = chartSchema.parse(
    (data as { chart?: { result?: unknown[] } })?.chart?.result?.[0],
  );
  if (chart.meta.symbol !== code) throw new Error("來源代號不符");
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: chart.meta.exchangeTimezoneName,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const local = fmt.format(now);
  const q = chart.indicators.quote[0];
  if (!q) throw new Error("來源沒有 OHLC 報價");
  const grouped = new Map<string, Bar>();
  chart.timestamp.forEach((stamp, i) => {
    const open = q.open[i],
      high = q.high[i],
      low = q.low[i],
      close = q.close[i];
    if (
      !open ||
      !high ||
      !low ||
      !close ||
      low <= 0 ||
      low > Math.min(open, close) ||
      high < Math.max(open, close) ||
      stamp * 1000 > now.getTime()
    )
      return;
    const date = fmt.format(stamp * 1000).slice(0, 10);
    const final =
      date < local.slice(0, 10) ||
      (chart.meta.exchangeTimezoneName === "Asia/Taipei" &&
        local.slice(-5) >= "14:00");
    grouped.set(date, {
      date,
      open,
      high,
      low,
      close,
      volume: q.volume?.[i] ?? null,
      final,
    });
  });
  const bars = [...grouped.values()].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  if (bars.length < 2) throw new Error("可用日線不足");
  return {
    bars,
    name: chart.meta.longName,
    source: "Yahoo Finance",
    receivedAt: now.toISOString(),
    quoteTime: chart.meta.regularMarketTime
      ? new Date(chart.meta.regularMarketTime * 1000).toISOString()
      : null,
  };
}
function chart(code: string, range: string) {
  return cached(code + ":" + range, 60000, async () => {
    for (const host of ["query1", "query2"]) {
      try {
        const url =
          "https://" +
          host +
          ".finance.yahoo.com/v8/finance/chart/" +
          encodeURIComponent(code) +
          "?range=" +
          range +
          "&interval=1d";
        return parseChart(await fetchJson(url), code);
      } catch {
        if (host === "query2") break;
      }
    }
    throw new Error(code + " 日行情暫無資料或來源無法連線");
  });
}
export async function research(stock: Selection) {
  const code = stock.symbol + (stock.market === "TWSE" ? ".TW" : ".TWO");
  const [data, catalog] = await Promise.all([
    chart(code, stock.period === "2y" ? "5y" : "2y"),
    listings(stock.market).catch(() => []),
  ]);
  const { bars, ...meta } = data;
  const rows = inRange(enrich(bars), stock.period);
  const listing = catalog.find((x) => x.symbol === stock.symbol);
  return {
    ...meta,
    ...stock,
    ...(listing ? { listing } : {}),
    name: listing?.name ?? meta.name ?? stock.symbol,
    rows,
    ...summarize(rows),
    basis:
      "來源日 K，非還原含息報酬。以最後可用日期為準，台北時間 14 時前當日 K 棒暫不計入收盤訊號。",
  };
}
const indices: [string, string, string][] = [
  ["^TWII", "加權指數", "台灣上市市場"],
  ["^GSPC", "標普 500", "美國大型股"],
  ["^IXIC", "那斯達克", "美國那斯達克綜合指數"],
  ["^DJI", "道瓊工業", "美國大型藍籌股"],
  ["^SOX", "費城半導體", "半導體產業"],
  ["^VIX", "VIX 波動率", "美股未來約 30 日的預期波動，無漲跌方向"],
];
export function globalMarkets(review = false) {
  return Promise.all(
    indices.map(async ([code, name, context]) => {
      try {
        const withDates = review && code === "^TWII";
        const { bars, quoteTime, receivedAt } = await chart(
          code,
          withDates ? "2y" : "3mo",
        );
        const r = bars.at(-1)!;
        const completed = code === "^TWII" ? bars.filter((b) => b.final) : [];
        const last = completed.at(-1),
          prev = completed.at(-2);
        const benchmark =
          last && prev
            ? {
                date: last.date,
                previousDate: prev.date,
                change: 100 * (last.close / prev.close - 1),
              }
            : undefined;
        return {
          code,
          name,
          context,
          benchmark,
          reviewDays: withDates
            ? completed.map(({ date, close }) => ({ date, close }))
            : undefined,
          date: r.date,
          price: r.close,
          change: 100 * (r.close / bars.at(-2)!.close - 1),
          history: bars.slice(-22).map((b) => b.close),
          quoteTime,
          receivedAt,
          source: "Yahoo Finance",
        };
      } catch {
        return { code, name, context, error: "來源暫無資料" };
      }
    }),
  );
}
export type Research = Awaited<ReturnType<typeof research>>;
export type Markets = Awaited<ReturnType<typeof globalMarkets>>;
