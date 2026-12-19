import { describe, it, expect } from "vitest";

import {
  editTrades,
  journal,
  portfolio,
  totals,
  reconcileBook,
} from "../shared/journal";
import { book, trade, editBook, type Book, type Trade } from "../shared/market";
const stock = { symbol: "00927", market: "TWSE" } as const;
const opening = { ...stock, shares: 13, cost: 20 };
const old = book.parse({ revision: 2, items: [opening] });
const empty = book.parse({ revision: 0, items: [] });
const buy = trade.parse({
  ...stock,
  id: "bb340b1d-4733-4b2e-9fab-000000000001",
  date: "2025-06-10",
  time: "09:00:00",
  side: "buy",
  shares: 7,
  price: 30,
  fee: 2,
  tax: 0,
});
const sell = trade.parse({
  ...buy,
  id: "bb340b1d-4733-4b2e-9fab-000000000002",
  side: "sell",
  shares: 10,
  price: 27,
  fee: 2,
  tax: 1,
});
const add = (data: Book, item: Trade) =>
  editTrades(data, { op: "add", item }, "2025-06-11");
const sample = add(add(old, buy), sell);
describe("我的投資", () => {
  it("保留舊快照為期初，不虛構買入或現金流", () => {
    expect(journal(old)).toMatchObject({
      items: [{ shares: 13, basis: 260, realized: 0 }],
      trades: [],
    });
    expect(old.revision).toBe(2);
  });
  it("加碼含手續費，部分賣出按移動平均攤銷，另計已實現和庫存損益", () => {
    const result = portfolio(sample, [
      {
        ...stock,
        name: "ETF",
        price: 30,
        date: "2025-06-10",
        volume: null,
        change: null,
      },
    ]);
    expect(result.items[0]).toMatchObject({
      shares: 10,
      cost: 23.6,
      realized: 31,
      pnl: 64,
    });
    expect(result.summary).toMatchObject({
      value: 300,
      basis: 236,
      realized: 31,
      unrealized: 64,
      total: 95,
    });
    expect(totals(result.trades)).toEqual({
      net: 55,
      realized: 31,
      fees: 4,
      tax: 1,
    });
    expect(totals(result.trades.slice(1)).realized).toEqual(31);
  });
  it("補登或改時間後重算，不可超賣或刪除必要買入", () => {
    const after = add(add(old, sell), { ...buy, time: "08:59:59" });
    expect(journal(after).items).toEqual(journal(sample).items);
    const edited = editTrades(sample, {
      op: "edit",
      item: { ...buy, time: "10:00:00" },
    });
    expect(journal(edited).items[0]?.realized).toBe(67);
    const full = add(add(empty, buy), { ...sell, shares: 7 });
    expect(() =>
      journal(editTrades(full, { op: "delete", id: buy.id })),
    ).toThrow("僅持有 0 股");
    expect(
      journal(editTrades(full, { op: "delete", id: sell.id })).items[0]?.shares,
    ).toBe(7);
    expect(() =>
      journal(editBook(sample, { ...opening, shares: 1 }, false)),
    ).toThrow("僅持有 8 股");
    expect(() => reconcileBook(editBook(sample, opening, true))).toThrow(
      "僅持有 7 股",
    );
  });
  it("賣光後保留損益，再買入時成本重新開始，舊自選不會洗掉紀錄", () => {
    const closed = add(add(empty, buy), { ...sell, shares: 7 });
    expect(portfolio(closed, []).summary).toMatchObject({
      realized: -26,
      total: -26,
      holdings: 0,
    });
    const again = add(closed, {
      ...buy,
      id: buy.id.slice(0, -1) + "3",
      price: 10,
    });
    const watch = { ...opening, shares: 0, cost: 0 };
    const changed = editBook(editBook(again, watch, false), watch, true);
    expect(journal(changed).items[0]).toMatchObject({
      realized: -26,
      basis: 72,
      shares: 7,
    });
  });
  it("首次買入自動帶入庫存及自選，出清只留歷史，刪除賣出會恢復持有", () => {
    const held = add(empty, buy);
    expect(portfolio(held, []).items).toMatchObject([
      { shares: 7, watched: true, pinned: false },
    ]);
    const closed = add(held, { ...sell, shares: 7 });
    const result = portfolio(closed, []);
    expect(result.items).toEqual([]);
    expect(result.records[0]).toMatchObject({
      realized: -26,
      count: 2,
      shares: 0,
    });
    expect(result.trades).toHaveLength(2);
    expect(result.summary.total).toBe(-26);
    const undo = editTrades(closed, { op: "delete", id: sell.id });
    expect(portfolio(undo, []).items).toMatchObject([
      { shares: 7, watched: true },
    ]);
    expect(
      portfolio(editTrades(undo, { op: "delete", id: buy.id }), []).items,
    ).toEqual([]);
  });
  it("取消追蹤不動庫存，部分賣出不重新加入，出清後再買會自動追蹤", () => {
    const unwatch = { ...opening, shares: 0, cost: 0 };
    const muted = reconcileBook(editBook(add(empty, buy), unwatch, true));
    const partial = reconcileBook(add(muted, { ...sell, shares: 3 }));
    expect(portfolio(partial, []).items).toMatchObject([
      { shares: 4, watched: false },
    ]);
    const flat = reconcileBook(
      editTrades(partial, { op: "edit", item: { ...sell, shares: 7 } }),
    );
    expect(flat.watch).toEqual([]);
    const again = add(flat, { ...buy, id: buy.id.slice(0, -1) + "3" });
    expect(portfolio(again, []).items[0]?.watched).toBe(true);
  });
  it("舊自選獨立保留，移除時不改期初、交易及累計損益", () => {
    const watch = { ...opening, cost: 0, shares: 0 };
    const legacy = book.parse({ revision: 1, items: [watch] });
    expect(legacy.items).toEqual([]);
    expect(book.parse(legacy)).toEqual(legacy);
    const pinned = add(editBook(legacy, opening, false), {
      ...sell,
      shares: 13,
    });
    const removed = reconcileBook(editBook(pinned, watch, true));
    expect(portfolio(pinned, []).items).toMatchObject([
      { shares: 0, pinned: true, watched: true },
    ]);
    expect(portfolio(removed, []).items).toEqual([]);
    expect(removed.items).toEqual([opening]);
    expect(removed.trades).toEqual(pinned.trades);
    expect(portfolio(removed, []).summary).toEqual(
      portfolio(pinned, []).summary,
    );
  });
  it("移除誤填期初時按成交重算，不轉成自選", () => {
    expect(
      portfolio(reconcileBook(editBook(old, opening, true)), []).items,
    ).toEqual([]);
    const corrected = reconcileBook(editBook(add(old, buy), opening, true));
    expect(portfolio(corrected, []).items).toMatchObject([
      { shares: 7, basis: 212 },
    ]);
  });
  it("同秒依登記順序，三次部分賣出無殘留分攤誤差", () => {
    let data = add(empty, { ...buy, price: 1, shares: 3, fee: 1 });
    for (const i of [2, 3, 4])
      data = add(data, {
        ...sell,
        shares: 1,
        price: 2,
        fee: 0,
        tax: 0,
        id: sell.id.slice(0, -1) + i,
      });
    expect(journal(data).items[0]).toMatchObject({
      shares: 0,
      basis: 0,
      realized: 2,
    });
  });
  it("跨市場隔離，缺價不補零，自選不影響總值", () => {
    const data = editBook(
      sample,
      { ...opening, market: "TPEX", shares: 0, cost: 0 },
      false,
    );
    expect(portfolio(data, []).summary).toMatchObject({
      holdings: 1,
      missing: 1,
      value: null,
      unrealized: null,
      total: null,
      realized: 31,
    });
    expect(portfolio(data, []).items).toHaveLength(2);
    expect(() => journal(add(old, { ...sell, market: "TPEX" }))).toThrow(
      "僅持有 0 股",
    );
  });
  it("拒絕重複、未來、跨股改寫、錯誤格式與負數", () => {
    expect(() => add(sample, buy)).toThrow("已登記");
    expect(() => add(empty, { ...buy, date: "2025-06-12" })).toThrow("台北");
    expect(() =>
      editTrades(sample, { op: "edit", item: { ...buy, symbol: "2330" } }),
    ).toThrow("代號");
    for (const patch of [
      { date: "2025-02-29" },
      { time: "27:15:00" },
      { shares: 0 },
      { shares: 1.1 },
      { price: 0 },
      { fee: -1 },
      { tax: 2 },
      { note: "X".repeat(101) },
    ])
      expect(trade.safeParse({ ...buy, ...patch }).success).toBe(false);
  });
});
