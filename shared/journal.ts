import { z } from "zod";

import { taipei } from "./intraday";
import {
  type Book,
  type Trade,
  type Listing,
  trade,
  sameStock,
} from "./market";

export const todayTW = () => taipei(Date.now()).slice(0, 10);
export const stockKey = (x: Pick<Trade, "market" | "symbol">) =>
  x.market + "-" + x.symbol;
export const changeTrade = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), item: trade }),
  z.object({ op: z.literal("edit"), item: trade }),
  z.object({ op: z.literal("delete"), id: z.uuid() }),
]);
export type ChangeTrade = z.infer<typeof changeTrade>;

export function editTrades(
  current: Book,
  change: ChangeTrade,
  today = todayTW(),
): Book {
  const id = change.op === "delete" ? change.id : change.item.id;
  const trades = current.trades.slice();
  const index = trades.findIndex((t) => t.id === id);
  if (change.op === "delete") {
    if (index < 0) throw new Error("找不到原始紀錄，請重新整理。");
    trades.splice(index, 1);
  } else {
    const t = trade.parse(change.item);
    if (t.date > today) throw new Error("成交日不能晚於台北今天。");
    if (change.op === "add") {
      if (index >= 0) throw new Error("這筆交易已登記，請重新整理。");
      trades.push(t);
    } else {
      if (index < 0 || !sameStock(trades[index]!, t))
        throw new Error("請核對原始交易的市場與代號。");
      trades[index] = t;
    }
  }
  return { ...current, revision: current.revision + 1, trades };
}

// Store totals in cents. Round each disposal once and release all remaining cost on liquidation.
function cents(n: number) {
  if (!Number.isSafeInteger(n)) throw new Error("金額超過可精確試算的範圍。");
  return n;
}
function amount(price: number, shares: number) {
  const total = price * shares * 100;
  return cents(Math.round(total + Math.min(1e-6, total * Number.EPSILON)));
}
function allocate(cost: number, shares: number, held: number) {
  return Number(
    (BigInt(cost) * BigInt(shares) + BigInt(Math.floor(held / 2))) /
      BigInt(held),
  );
}
type Balance = Pick<Trade, "market" | "symbol"> & {
  shares: number;
  basis: number;
  realized: number;
  count: number;
  dividendNet: number;
  dividendCount: number;
  lastDate: string | null;
};
export function journal(data: Book) {
  const balances = new Map<string, Balance>();
  function account(x: Pick<Trade, "market" | "symbol">) {
    const k = stockKey(x);
    let row = balances.get(k);
    if (!row) {
      row = {
        market: x.market,
        symbol: x.symbol,
        shares: 0,
        basis: 0,
        realized: 0,
        count: 0,
        dividendNet: 0,
        dividendCount: 0,
        lastDate: null,
      };
      balances.set(k, row);
    }
    return row;
  }
  for (const w of data.watch) if (w.enabled) account(w);
  for (const opening of data.items) {
    const x = account(opening);
    x.shares = opening.shares;
    x.basis = amount(opening.cost, opening.shares);
  }
  // Cash receipts belong to their payment date even if the position has closed.
  for (const payment of data.dividends) {
    const row = account(payment);
    row.dividendNet = cents(row.dividendNet + Math.round(payment.net * 100));
    row.dividendCount++;
  }
  // Stable sort retains input order when multiple fills have the same timestamp.
  const trades = data.trades
    .slice()
    .sort(
      (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
    )
    .map((t) => {
      const x = account(t);
      const gross = amount(t.price, t.shares);
      if (gross === 0) throw new Error("成交金額不足 0.01 元，請核對成交價。");
      const charges = Math.round(t.fee * 100) + Math.round(t.tax * 100);
      const net = cents((t.side === "buy" ? -gross : gross) - charges);
      let profit = null;
      if (t.side === "buy") {
        x.shares += t.shares;
        if (x.shares > 1e9) throw new Error("單檔持股不可超過十億股。");
        x.basis = cents(x.basis - net);
      } else {
        if (t.shares > x.shares)
          throw new Error(
            t.date +
              " " +
              t.time +
              " " +
              t.symbol +
              " 當時僅持有 " +
              x.shares +
              " 股，無法賣出 " +
              t.shares +
              " 股。請核對交易順序。",
          );
        const sold = allocate(x.basis, t.shares, x.shares);
        profit = cents(net - sold);
        x.basis -= sold;
        x.shares -= t.shares;
        x.realized = cents(x.realized + profit);
      }
      x.lastDate = t.date;
      x.count++;
      return {
        ...t,
        gross: gross / 100,
        net: net / 100,
        realized: profit === null ? null : profit / 100,
        remaining: x.shares,
        remainingCost: x.basis / 100,
      };
    });
  const items = Array.from(balances.values(), (x) => ({
    ...x,
    dividendNet: x.dividendNet / 100,
    basis: x.basis / 100,
    cost: x.shares ? x.basis / 100 / x.shares : 0,
    realized: x.realized / 100,
  }));
  return { items, trades };
}
export type Entry = ReturnType<typeof journal>["trades"][number];
export const sumMoney = (numbers: number[]) =>
  numbers.reduce((n, x) => cents(n + Math.round(x * 100)), 0) / 100;
export function portfolio(data: Book, quotes: Listing[]) {
  const ledger = journal(data);
  const preferences = new Map(data.watch.map((w) => [stockKey(w), w.enabled]));
  const records = ledger.items.map((x) => {
    const q = quotes.find((q) => sameStock(q, x));
    const price = q?.price ?? null;
    const value =
      x.shares && price !== null ? amount(price, x.shares) / 100 : null;
    const pnl = value === null ? null : sumMoney([value, -x.basis]);
    const preference = preferences.get(stockKey(x));
    const watched = preference ?? x.shares > 0;
    return {
      ...x,
      watched,
      pinned: preference === true,
      name: q?.name,
      date: q?.date,
      price,
      value,
      pnl,
    };
  });
  const items = records.filter((x) => x.shares > 0 || x.watched);
  const held = items.filter((x) => x.shares > 0);
  const missing = held.filter((x) => x.value === null).length;
  const realized = sumMoney(records.map((x) => x.realized));
  const unrealized = missing ? null : sumMoney(held.map((x) => x.pnl!));
  const dividendNet = sumMoney(records.map((x) => x.dividendNet));
  const summary = {
    dividendNet,
    dividendCount: data.dividends.length,
    holdings: held.length,
    missing,
    basis: sumMoney(held.map((x) => x.basis)),
    value: missing ? null : sumMoney(held.map((x) => x.value!)),
    realized,
    unrealized,
    total:
      unrealized === null
        ? null
        : sumMoney([realized, unrealized, dividendNet]),
  };
  return { items, records, trades: ledger.trades, summary };
}
// Removing an automatic watch applies until the position closes.
export function reconcileBook(next: Book): Book {
  const { items } = portfolio(next, []);
  const held = new Set(items.filter((x) => x.shares > 0).map(stockKey));
  return {
    ...next,
    watch: next.watch.filter((w) => w.enabled || held.has(stockKey(w))),
  };
}
export type Portfolio = ReturnType<typeof portfolio>;
export function totals(rows: Entry[]) {
  return {
    realized: sumMoney(rows.map((t) => t.realized ?? 0)),
    net: sumMoney(rows.map((t) => t.net)),
    fees: sumMoney(rows.map((t) => t.fee)),
    tax: sumMoney(rows.map((t) => t.tax)),
  };
}
