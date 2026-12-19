import { z } from "zod";

import { taipei, type Interval } from "../../shared/intraday";
import type { Bar } from "../../shared/market";
import { enrich } from "./analysis";
import { dateOf, numeric, str, type Security } from "./filings";
import { cached, fetchJson } from "./sources";

export function positive(v: unknown) {
  const n = numeric(v);
  return n !== null && n > 0 ? n : null;
}
export function count(v: unknown) {
  const n = numeric(v);
  return n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}
export function bookSide(price: unknown[], size: unknown[]) {
  return Array.from({ length: 5 }, (_, i) => {
    const p = positive(price[i]);
    return { price: p, size: p === null ? null : count(size[i]) };
  });
}
export function quote(
  last: unknown,
  ref: unknown,
  open: unknown,
  high: unknown,
  low: unknown,
) {
  const price = positive(last),
    reference = positive(ref);
  return {
    price,
    reference,
    open: positive(open),
    high: positive(high),
    low: positive(low),
    change: price && reference ? price - reference : null,
    pct: price && reference ? (price / reference - 1) * 100 : null,
  };
}
const levels = (s: unknown) => str(s).split("_");
const board = (m: Security["market"]) => (m === "TWSE" ? "tse" : "otc");
export function parseMis(
  input: unknown,
  { market, symbol }: Security,
  now = Date.now(),
) {
  const raw = z
    .object({
      rtcode: z.literal("0000"),
      msgArray: z.array(z.record(z.string(), z.unknown())),
    })
    .parse(input);
  const r = raw.msgArray.find(
    (x) => x.c === symbol && x.ex === board(market) && x.ch === symbol + ".tw",
  );
  if (!r) throw Error("查無相符的市場與代號");
  const day = dateOf(r.d),
    clock = str(r.t);
  const ms = Date.parse(day + "T" + clock + "+08:00");
  const time =
    /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(clock) && Number.isFinite(ms)
      ? taipei(ms)
      : null;
  const local = taipei(now);
  const state = !time
    ? "無報價時間"
    : day < local.slice(0, 10)
      ? "最近交易日"
      : ms > now + 60000
        ? "時間待確認"
        : clock < "09:00:00"
          ? "開盤前試算"
          : clock >= "13:30:00" || local.slice(11, 16) >= "13:30"
            ? "盤後快照"
            : now - ms > 120000
              ? "報價逾兩分鐘"
              : clock >= "13:25:00"
                ? "收盤前試算"
                : "盤中快照";
  return {
    ...quote(!time || clock < "09:00:00" ? null : r.z, r.y, r.o, r.h, r.l),
    symbol,
    name: str(r.n),
    date: day,
    time,
    state,
    receivedAt: new Date(now).toISOString(),
    volume: count(r.v),
    unit: "張",
    bids: bookSide(levels(r.b), levels(r.g)),
    asks: bookSide(levels(r.a), levels(r.f)),
    source: "證交所 MIS",
  };
}
export type Minute = {
  start: number;
  offset: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
};
export function minute(
  start: number,
  offset: number,
  fields: unknown[],
): Minute | null {
  const [open, high, low, close] = fields.slice(0, 4).map(positive);
  if (
    !open ||
    !high ||
    !low ||
    !close ||
    high < Math.max(open, close) ||
    low > Math.min(open, close)
  )
    return null;
  return { start, offset, open, high, low, close, volume: count(fields[4]) };
}
export function aggregate(
  raw: Minute[],
  interval: Interval,
  now: number,
  endMinute: number,
) {
  const width = Number(interval);
  const grouped = new Map<number, Bar>();
  const unique = new Map(raw.map((r) => [r.start, r]));
  for (const r of [...unique.values()].sort((a, b) => a.start - b.start)) {
    if (r.start > now || r.offset < 0 || r.offset > endMinute) continue;
    // Preserve the TWSE closing auction in the last larger interval. At 1m
    // it keeps its own source label, including when the auction is the only trade.
    const offset =
      r.offset === endMinute && width > 1 ? endMinute - 1 : r.offset;
    const index = Math.floor(offset / width) * width;
    const start = r.start - (r.offset - index) * 60000;
    const end = start + Math.min(width, endMinute - index) * 60000;
    const bar = grouped.get(start);
    if (!bar) {
      grouped.set(start, {
        date: taipei(start),
        open: r.open,
        high: r.high,
        low: r.low,
        close: r.close,
        volume: r.volume,
        final: now >= end + 5000,
      });
    } else {
      bar.high = Math.max(bar.high, r.high);
      bar.low = Math.min(bar.low, r.low);
      bar.close = r.close;
      bar.volume =
        bar.volume === null || r.volume === null ? null : bar.volume + r.volume;
    }
  }
  return [...grouped.values()];
}
const numbers = z.array(z.number().nullable());
export function stockMinutes(input: unknown, code: string, now = Date.now()) {
  const c = z
    .object({
      chart: z.object({
        result: z.array(
          z.object({
            meta: z.object({
              symbol: z.literal(code),
              exchangeTimezoneName: z.literal("Asia/Taipei"),
              dataGranularity: z.literal("1m"),
            }),
            timestamp: z.array(z.number().int()),
            indicators: z.object({
              quote: z.array(
                z.object({
                  open: numbers,
                  high: numbers,
                  low: numbers,
                  close: numbers,
                  volume: numbers.optional(),
                }),
              ),
            }),
          }),
        ),
      }),
    })
    .parse(input).chart.result[0];
  const q = c?.indicators.quote[0];
  if (!c || !q) throw Error("分時缺資料");
  const rows = c.timestamp.flatMap((stamp, i) => {
    const start = Math.floor(stamp / 60) * 60000;
    const offset = ((start / 60000 + 480) % 1440) - 540;
    if (stamp * 1000 > now || offset < 0 || offset > 270) return [];
    const item = minute(start, offset, [
      q.open[i],
      q.high[i],
      q.low[i],
      q.close[i],
      q.volume?.[i],
    ]);
    return item ? [item] : [];
  });
  if (!rows.length) throw Error("分時無有效價量");
  return { rows, receivedAt: new Date(now).toISOString() };
}
async function loadStockMinutes(code: string) {
  return cached("minute:" + code, 30000, async () => {
    for (const host of ["query1", "query2"]) {
      try {
        return stockMinutes(
          await fetchJson(
            "https://" +
              host +
              ".finance.yahoo.com/v8/finance/chart/" +
              encodeURIComponent(code) +
              "?range=5d&interval=1m",
          ),
          code,
        );
      } catch {
        if (host === "query2") throw Error("分 K 來源無法使用");
      }
    }
    throw Error("無行情");
  });
}
export function series(rows: Bar[], detail: boolean) {
  const bars = enrich(rows);
  return {
    samples: bars.length,
    start: bars[0]?.date ?? null,
    latest: bars.at(-1) ?? null,
    completed: bars.findLast((b) => b.final) ?? null,
    rows: detail ? bars : [],
  };
}
export async function intraday({
  symbol,
  market,
  minutes,
  days,
  detail,
}: Security & { minutes: Interval; days: "1" | "5"; detail: boolean }) {
  const code = symbol + (market === "TWSE" ? ".TW" : ".TWO");
  const [snapshot, history] = await Promise.all([
    cached("mis:" + code, 12000, async () =>
      parseMis(
        await fetchJson(
          "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=" +
            board(market) +
            "_" +
            symbol +
            ".tw&json=1&delay=0",
        ),
        { symbol, market },
      ),
    ).catch(() => null),
    loadStockMinutes(code).catch(() => null),
  ]);
  const dates = [
    ...new Set(history?.rows.map((x) => taipei(x.start).slice(0, 10))),
  ]
    .sort()
    .slice(-Number(days));
  const bars = history
    ? aggregate(
        history.rows.filter((r) =>
          dates.includes(taipei(r.start).slice(0, 10)),
        ),
        minutes,
        Date.parse(history.receivedAt),
        270,
      )
    : [];
  return {
    instrument: "stock" as const,
    market,
    symbol,
    minutes,
    dates,
    snapshot,
    ...series(bars, detail),
    chartSource: "Yahoo Finance",
    chartReceivedAt: history?.receivedAt ?? null,
    volumeUnit: "股",
    warnings: [
      ...(!snapshot ? ["證交所快照與五檔未取得"] : []),
      ...(!history ? ["無法取得分 K"] : []),
      ...(snapshot && history && dates.at(-1) !== snapshot.date
        ? ["分 K 與五檔日期不同"]
        : []),
    ],
    basis:
      "台北時間。個股快照與一般交易五檔以張為單位，分 K 量以股為單位，兩個來源可能不同步。空值不補價，僅提供觀察，不產生正式訊號。",
  };
}
export type Intraday = Awaited<ReturnType<typeof intraday>>;
