import { describe, expect, it } from "vitest";

import { enrich, simulate, summarize, inRange } from "../server/stock/analysis";
import {
  cached,
  normalizeList,
  parseChart,
  dailyTable,
  freshestListing,
} from "../server/stock/sources";
import {
  book,
  currentView,
  editBook,
  position,
  selection,
  type Bar,
} from "../shared/market";
const source = (prices: number[]): Bar[] =>
  prices.map((close, i) => ({
    date: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
    open: close,
    close,
    high: close,
    low: close,
    volume: 1000,
    final: true,
  }));
const initial = source([...Array(20).fill(10), 11, 12, 4, 6]);
describe("市場來源", () => {
  it("保留前導零、交易日期及股數", () => {
    const [r] = normalizeList(
      [
        {
          Date: "1151211",
          Code: "00927",
          Name: "ETF",
          ClosingPrice: "--",
          TradeVolume: "1,122",
          Change: "",
        },
      ],
      "TWSE",
    );
    expect(r).toMatchObject({
      date: "2026-12-11",
      symbol: "00927",
      price: null,
      volume: 1122,
      change: null,
    });
  });
  it("櫃買市場欄位", () => {
    expect(
      normalizeList(
        [
          {
            Date: "115/01/01",
            SecuritiesCompanyCode: "6488",
            CompanyName: "環球晶",
            Close: "432",
            TradingShares: "123",
          },
        ],
        "TPEX",
      )[0]!.price,
    ).toBe(432);
  });
  it("盤中最後一筆未完成，濾除未來及缺價日線", () => {
    const quote = {
      open: [1, 1, 1, 1],
      close: [1, null, 2, 2],
      high: [2, 2, 2, 2],
      low: [1, 1, 1, 1],
    };
    const data = {
      chart: {
        result: [
          {
            meta: { symbol: "00927.TW", exchangeTimezoneName: "Asia/Taipei" },
            timestamp: [1, 2, 3, 4].map(
              (day) => Date.UTC(2025, 0, day, 1) / 1000,
            ),
            indicators: { quote: [quote] },
          },
        ],
      },
    };
    const result = parseChart(data, "00927.TW", new Date("2025-01-03T03:00Z"));
    expect(result.bars.map((b) => b.final)).toEqual([true, false]);
    expect(() => parseChart(data, "2330.TW")).toThrow();
  });
  it("同時查詢只計算一次，失敗可重新嘗試", async () => {
    let count = 0;
    const get = () => cached("cache_test", 5000, async () => ++count);
    expect(await Promise.all([get(), get()])).toEqual([1, 1]);
    await expect(
      cached("failed", 5000, async () => {
        throw Error("失敗");
      }),
    ).rejects.toThrow();
    expect(await cached("failed", 5000, async () => 2)).toBe(2);
  });
});
describe("研究與回測", () => {
  it("均線暖機與日曆月末", () => {
    const rows = enrich(source(Array.from({ length: 91 }, (_, i) => i + 1)));
    expect(rows[18]!.ma20).toBeNull();
    expect(rows[19]!.ma20).toBe(10.5);
    expect(inRange(rows, "1m")[0]!.date).toBe("2024-02-29");
    expect(rows[29]!.rsi).toBe(100);
  });
  it("不從未完成 K 棒發出交叉", () => {
    const data = enrich(initial.slice(0, 21));
    data[20]!.final = false;
    expect(summarize(data).events).toHaveLength(0);
    expect(summarize(data).confirmed?.date).toBe(data[19]!.date);
  });
  it("次日開盤交易，兩側成本各套一次", () => {
    const sim = simulate(enrich(initial).slice(19), 10, 30);
    expect(sim.trades.map((t) => t.price)).toEqual([12, 6]);
    expect(sim.total).toBeCloseTo(((6 * 0.997) / (12 * 1.001) - 1) * 100);
    expect(sim.maxDrawdown).toBeLessThan(-60);
  });
  it("未等到下一交易日不買入", () => {
    const sample = enrich(source([...Array(21).fill(10), 12])).slice(19);
    expect(simulate(sample, 0, 0).trades).toEqual([]);
  });
});
describe("分頁與持股", () => {
  const item = position.parse({
    symbol: "00927",
    market: "TWSE",
    shares: 13,
    cost: 39.5,
  });
  it("使用字串代號且拒絕任意市場與期間", () => {
    expect(selection.safeParse({ ...item, market: "US" }).success).toBe(false);
    expect(
      currentView(new URLSearchParams("symbol=00927&period=3m")).stock?.symbol,
    ).toBe("00927");
    expect(
      currentView(new URLSearchParams("symbol=00927&period=0")).stock,
    ).toBeNull();
  });
  it("持股更新不重複，分清自選與持有", () => {
    const state = editBook(book.parse({ revision: 0, items: [] }), item, false);
    const next = editBook(state, { ...item, shares: 77 }, false);
    expect(next.items).toHaveLength(1);
    expect(next.items[0]!.shares).toBe(77);
    expect(editBook(next, item, true).items).toHaveLength(0);
    expect(position.safeParse({ ...item, cost: 0 }).success).toBe(false);
  });
});
it("上市取最新有效交易日、解讀下跌符號，單一來源故障仍可查詢", async () => {
  const today = dailyTable({
    stat: "OK",
    date: "20261005",
    tables: [
      {
        fields: [
          "證券代號",
          "證券名稱",
          "成交股數",
          "收盤價",
          "漲跌(+/-)",
          "漲跌價差",
        ],
        data: [["00927", "ETF", "1,050", "32.1", "<p>-</p>", "0.25"]],
      },
    ],
  });
  const older = [{ ...today[0]!, date: "2026-10-02" }];
  expect(today[0]).toMatchObject({
    symbol: "00927",
    change: -0.25,
    volume: 1050,
  });
  expect(
    await freshestListing([Promise.resolve(older), Promise.resolve(today)]),
  ).toEqual(today);
  expect(
    await freshestListing([
      Promise.reject(Error("暫停")),
      Promise.resolve(older),
    ]),
  ).toEqual(older);
  await expect(freshestListing([Promise.resolve([])])).rejects.toThrow();
});
