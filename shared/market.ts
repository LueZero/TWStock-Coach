import { z } from "zod";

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
  return { screen, stock: parsed.success ? parsed.data : null };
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
export const book = z.object({
  revision: z.number().int().nonnegative(),
  items: z.array(position).max(50),
});
export type Book = z.infer<typeof book>;
export const sameStock = (
  a: Pick<Selection, "symbol" | "market">,
  b: Pick<Selection, "symbol" | "market">,
) => a.symbol === b.symbol && a.market === b.market;
export function editBook(current: Book, item: Position, remove: boolean) {
  const others = current.items.filter((x) => !sameStock(x, item));
  return book.parse({
    revision: current.revision + 1,
    items: remove ? others : [item, ...others],
  });
}
