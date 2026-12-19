import { describe, it, expect } from "vitest";

import {
  dividendReport,
  editDividends,
  grossDividend,
} from "../shared/dividends";
import { portfolio, reconcileBook } from "../shared/journal";
import { book, dividend, type Book, type Dividend } from "../shared/market";

const stock = { market: "TWSE", symbol: "00927" } as const;
const empty = book.parse({ revision: 2, items: [] });
const cash = dividend.parse({
  ...stock,
  id: "e653db90-6190-4487-92b0-c12340000001",
  net: 185.1,
  deductions: 10.05,
  date: "2025-05-06",
  exDate: "2025-04-01",
});
const add = (data: Book, item: Dividend, confirmDuplicate = false) =>
  editDividends(data, { op: "add", item, confirmDuplicate }, "2025-12-31");

describe("股利入帳", () => {
  it("舊帳本不用遷移，股利單獨入帳不會自動建倉或追蹤", () => {
    expect(empty.dividends).toEqual([]);
    const data = add(empty, cash);
    expect(data.revision).toBe(3);
    const p = portfolio(reconcileBook(data), []);
    expect(p.summary).toMatchObject({
      holdings: 0,
      dividendNet: 185.1,
      dividendCount: 1,
      realized: 0,
      total: 185.1,
    });
    expect(p.items).toEqual([]);
    expect(p.trades).toEqual([]);
    expect(empty.dividends).toEqual([]);
  });
  it("股利僅以實收計一次，持股均價和買賣損益不變", () => {
    const data = book.parse({
      revision: 0,
      items: [{ ...stock, shares: 50, cost: 20 }],
    });
    const quote = {
      ...stock,
      name: "ETF",
      date: cash.date,
      price: 18,
      volume: null,
      change: null,
    };
    const p = portfolio(add(data, cash), [quote]);
    expect(p.items[0]).toMatchObject({
      shares: 50,
      cost: 20,
      basis: 1000,
      realized: 0,
      pnl: -100,
      dividendNet: 185.1,
    });
    expect(p.summary).toMatchObject({
      dividendNet: 185.1,
      total: 85.1,
      unrealized: -100,
    });
    expect(portfolio(add(data, cash), []).summary).toMatchObject({
      dividendNet: 185.1,
      unrealized: null,
      total: null,
    });
  });
  it("出清後補登、更正及刪除都保留原始交易及已實現", () => {
    const data = book.parse({
      revision: 2,
      items: [{ ...stock, shares: 10, cost: 20 }],
      trades: [
        {
          ...stock,
          id: "e653db90-6190-4487-92b0-c12340000003",
          date: "2025-04-10",
          time: "09:00:00",
          side: "sell",
          shares: 10,
          price: 23,
          fee: 2,
          tax: 1,
        },
      ],
    });
    const paid = add(data, cash);
    const changed = editDividends(paid, {
      op: "edit",
      item: { ...cash, net: 70 },
      confirmDuplicate: false,
    });
    expect(portfolio(changed, []).summary).toMatchObject({
      realized: 27,
      total: 97,
      holdings: 0,
    });
    expect(portfolio(changed, []).items).toHaveLength(0);
    const removed = editDividends(changed, { op: "delete", id: cash.id });
    expect(removed.trades).toEqual(data.trades);
    expect(portfolio(removed, []).summary.total).toBe(27);
    expect(() => editDividends(removed, { op: "delete", id: cash.id })).toThrow(
      "找不到",
    );
  });
  it("入帳年月、同代號跨市場、未填扣款與明確零元分開處理", () => {
    const source = [
      cash,
      { ...cash, market: "TPEX" as const, deductions: null },
      { ...cash, net: 10.2, date: "2025-06-01", deductions: 0 },
    ];
    const report = dividendReport(source);
    expect(report.totals).toEqual({
      stocks: 2,
      missing: 1,
      gross: null,
      deductions: null,
      net: 380.4,
    });
    expect(report.months).toEqual([
      { month: "2025-05", net: 370.2 },
      { month: "2025-06", net: 10.2 },
    ]);
    expect(
      dividendReport(source, {
        from: "2025-05-06",
        to: "2025-05-06",
        ticker: "TWSE-00927",
      }).totals,
    ).toMatchObject({ gross: 195.15, net: 185.1, stocks: 1, missing: 0 });
    expect(grossDividend({ net: 10.2, deductions: 0 })).toBe(10.2);
    expect(grossDividend({ net: 10.2, deductions: null })).toBeNull();
  });
  it("同日同額需確認，重送相同 ID 仍拒絕", () => {
    const data = add(empty, cash);
    expect(() => add(data, cash, true)).toThrow("已儲存");
    const other = { ...cash, id: cash.id.slice(0, -1) + "2" };
    expect(() => add(data, other)).toThrow("重複");
    expect(add(data, other, true).dividends).toHaveLength(2);
    expect(() =>
      editDividends(data, {
        op: "edit",
        item: { ...cash, symbol: "2330" },
        confirmDuplicate: false,
      }),
    ).toThrow("不能更換");
  });
  it("拒絕尚未入帳、日期矛盾或金額無效", () => {
    expect(() => add(empty, { ...cash, date: "2026-01-01" })).toThrow("已入帳");
    for (const override of [
      { date: "2025-04-31" },
      { exDate: "2025-05-07" },
      { net: 0 },
      { net: -1 },
      { deductions: -1 },
      { net: 1.001 },
      { deductions: 0.111 },
    ])
      expect(dividend.safeParse({ ...cash, ...override }).success).toBe(false);
  });
});
