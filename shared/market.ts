import { z } from "zod";

import { strategyView } from "./backtest";
import { coverageView } from "./coverage";
import { historyView } from "./history";
import { intradayView } from "./intraday";

export const ticker = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^\d{4,6}[A-Z]{0,2}$/, "請輸入台股代號");
export const market = z.enum(["TWSE", "TPEX"]);
export const period = z.enum(["1m", "3m", "6m", "1y", "2y"]);
export const selection = z.object({
  symbol: ticker,
  market,
  period: period.default("6m"),
});
export type Selection = z.infer<typeof selection>;
export const screens = {
  overview: "研究總覽",
  intraday: "盤中看盤",
  company: "個股研究",
  global: "全球市場",
  scan: "台股探索",
  strategy: "策略回測",
  positions: "我的投資",
};
export type Screen = keyof typeof screens;
export function currentView(params: URLSearchParams) {
  const tab = params.get("tab") ?? "";
  const screen: Screen = Object.prototype.hasOwnProperty.call(screens, tab)
    ? (tab as Screen)
    : "overview";
  const parsed = selection.safeParse({
    symbol: params.get("symbol") ?? "2330",
    market: params.get("market") ?? "TWSE",
    period: params.get("period") ?? "6m",
  });
  const requested = params.get("compare")?.split(",") ?? [];
  const ids = z.array(ticker).max(5).safeParse(requested);
  const compare =
    screen === "company" && parsed.success && ids.success
      ? [...new Set(ids.data)].filter(
          (id) => id !== parsed.data.symbol && !id.startsWith("00"),
        )
      : [];
  return {
    screen,
    stock: parsed.success ? parsed.data : null,
    compare,
    ...(screen === "company"
      ? { history: historyView(params), coverage: coverageView(params) }
      : {}),
    ...(screen === "strategy" ? { strategy: strategyView(params) } : {}),
    ...(screen === "intraday" ? { intraday: intradayView(params) } : {}),
  };
}
export type Bar = {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  final: boolean;
};
export type Listing = {
  symbol: string;
  market: Selection["market"];
  name: string;
  date: string;
  price: number | null;
  change: number | null;
  volume: number | null;
};
export const position = z
  .object({
    symbol: ticker,
    market,
    shares: z.number().int().min(0).max(1e9),
    cost: z.number().nonnegative().max(1e7),
  })
  .refine(
    (p) => (p.shares === 0 ? p.cost === 0 : p.cost > 0),
    "有持股需填入平均成本，自選股的成本為零",
  );
export type Position = z.infer<typeof position>;
export const trade = z
  .object({
    id: z.uuid(),
    market,
    symbol: ticker,
    date: z.iso.date(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/),
    side: z.enum(["buy", "sell"]),
    shares: z.number().int().positive().max(1e9),
    price: z.number().positive().max(1e7).multipleOf(0.0001),
    fee: z.number().nonnegative().max(1e9).multipleOf(0.01),
    tax: z.number().nonnegative().max(1e9).multipleOf(0.01),
    note: z.string().trim().max(100).default(""),
  })
  .refine((t) => t.side === "sell" || t.tax === 0, "買入請勿填寫賣出交易稅");
export type Trade = z.infer<typeof trade>;
export const dividend = z
  .object({
    id: z.uuid(),
    market,
    symbol: ticker,
    date: z.iso.date(),
    exDate: z.iso.date().nullable(),
    net: z.number().positive().max(1e10).multipleOf(0.01),
    deductions: z.number().nonnegative().max(1e10).multipleOf(0.01).nullable(),
    note: z.string().trim().max(100).default(""),
  })
  .refine((d) => !d.exDate || d.exDate <= d.date, "除息日不能晚於入帳日。");
export type Dividend = z.infer<typeof dividend>;
const watchPreference = z.object({
  symbol: ticker,
  market,
  enabled: z.boolean(),
});
export const book = z
  .object({
    revision: z.number().int().nonnegative(),
    items: z.array(position).max(50),
    trades: z.array(trade).default([]),
    dividends: z.array(dividend).default([]),
    watch: z.array(watchPreference).default([]),
  })
  .transform(({ items, watch, ...data }) => {
    // A zero-share row in older books was an explicit watch, never an opening lot.
    const preferences = watch.slice();
    for (const item of items) {
      if (!item.shares && !preferences.some((w) => sameStock(w, item)))
        preferences.push({
          market: item.market,
          symbol: item.symbol,
          enabled: true,
        });
    }
    return {
      ...data,
      items: items.filter((x) => x.shares > 0),
      watch: preferences,
    };
  });
export type Book = z.infer<typeof book>;
export const sameStock = (
  a: Pick<Selection, "symbol" | "market">,
  b: Pick<Selection, "symbol" | "market">,
) => a.symbol === b.symbol && a.market === b.market;
export function editBook(current: Book, item: Position, remove: boolean) {
  const revision = current.revision + 1;
  if (item.shares === 0) {
    const watch = current.watch.filter((w) => !sameStock(w, item));
    watch.push({ market: item.market, symbol: item.symbol, enabled: !remove });
    return { ...current, revision, watch };
  }
  const others = current.items.filter((x) => !sameStock(x, item));
  if (!remove && others.length >= 50) throw new Error("期初庫存最多 50 檔。");
  // A removal is valid only if the subsequent trades still reconcile.
  return { ...current, revision, items: remove ? others : [item, ...others] };
}
