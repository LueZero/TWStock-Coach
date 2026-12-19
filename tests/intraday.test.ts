import { describe, it, expect } from "vitest";

import { contracts, parseFutures } from "../server/stock/futures";
import {
  aggregate,
  minute,
  parseMis,
  series,
  stockMinutes,
} from "../server/stock/intraday";
import { currentView } from "../shared/market";
const date = "2026-12-15";
const taiwan = (clock: string) => Date.parse(date + "T" + clock + ":00+08:00");
const sec = { market: "TWSE", symbol: "00927" } as const;
const mis = {
  c: "00927",
  ex: "tse",
  ch: "00927.tw",
  d: "20261215",
  t: "09:01:35",
  z: "-",
  y: "29.1",
  b: "29.2_-_29.1_",
  g: "20_2_4_",
  a: "29.3_",
  f: "10_",
  v: "0",
};
const quote = (
  overrides: Record<string, unknown> = {},
  now = taiwan("09:02"),
) =>
  parseMis({ rtcode: "0000", msgArray: [{ ...mis, ...overrides }] }, sec, now);
describe("個股盤中行情", () => {
  it("保留缺檔、不以買價或前收代替尚無成交的價格", () => {
    const r = quote();
    expect(r.price).toBeNull();
    expect(r.change).toBeNull();
    expect(r.volume).toBe(0);
    expect(r.bids).toHaveLength(5);
    expect(r.bids[1]).toEqual({ price: null, size: null });
    expect(r.bids[2]).toEqual({ price: 29.1, size: 4 });
    expect(r.asks[4]?.price).toBeNull();
  });
  it("證券代號與市場必須相符", () => {
    expect(() => quote({ ex: "otc" })).toThrow();
    expect(() => quote({ c: "927" })).toThrow();
  });
  it("區分過期、盤前試算、盤中與盤後資料", () => {
    expect(quote({ d: "20261214" }).state).toBe("最近交易日");
    expect(quote({ z: "30", t: "08:58:00" }).price).toBeNull();
    expect(quote().state).toBe("盤中快照");
    expect(quote({}, taiwan("09:06")).state).toBe("報價逾兩分鐘");
    expect(quote({ t: "13:30:00" }, taiwan("14:00")).state).toBe("盤後快照");
  });
  it("Yahoo 合約代號、時區與頻率必須相符，剔除空值和未來資料", () => {
    const meta = {
      symbol: "00927.TW",
      exchangeTimezoneName: "Asia/Taipei",
      dataGranularity: "1m",
    };
    const prices = [11, null, 12, 13];
    const input = {
      chart: {
        result: [
          {
            meta,
            timestamp: ["09:00", "09:01", "09:02", "09:03"].map(
              (t) => taiwan(t) / 1000,
            ),
            indicators: {
              quote: [
                { open: prices, high: prices, low: prices, close: prices },
              ],
            },
          },
        ],
      },
    };
    expect(stockMinutes(input, meta.symbol, taiwan("09:02")).rows).toHaveLength(
      2,
    );
    expect(() => stockMinutes(input, "00927.TWO")).toThrow();
    meta.dataGranularity = "1d";
    expect(() => stockMinutes(input, meta.symbol)).toThrow();
  });
  it("合併 OHLC、股數、重複分鐘與缺量，區分最新和已完成", () => {
    const item = (offset: number, n: number, v: number | null) =>
      minute(taiwan("09:00") + offset * 60000, offset, [
        n,
        n + 2,
        n - 1,
        n + 1,
        v,
      ])!;
    const bars = aggregate(
      [
        item(2, 13, 2),
        item(0, 10, 5),
        item(2, 14, 7),
        item(5, 15, 1),
        item(6, 11, null),
        item(9, 10, 4),
      ],
      "5",
      taiwan("09:07"),
      270,
    );
    expect(bars).toHaveLength(2);
    expect(bars[0]).toMatchObject({
      open: 10,
      high: 16,
      low: 9,
      close: 15,
      volume: 12,
      final: true,
      date: "2026-12-15T09:00:00+08:00",
    });
    expect(bars[1]).toMatchObject({ final: false, volume: null });
    const result = series(bars, false);
    expect(result.completed?.close).toBe(15);
    expect(result.latest?.close).toBe(12);
    expect(result.rows).toEqual([]);
  });
  it("收盤撮合歸入最後一段，跨交易日不混合", () => {
    const end = minute(taiwan("13:30"), 270, [31, 31, 31, 31, 100])!;
    const next = minute(taiwan("09:00") + 86400000, 0, [25, 25, 25, 25, 3])!;
    const bars = aggregate([end, next], "60", next.start + 3606000, 270);
    expect(bars.map((b) => b.date)).toEqual([
      "2026-12-15T13:00:00+08:00",
      "2026-12-16T09:00:00+08:00",
    ]);
    expect(aggregate([end], "1", next.start, 270)[0]?.date).toBe(
      "2026-12-15T13:30:00+08:00",
    );
  });
  it("畫面保留盤別、契約與分鐘設定，拒絕非法區間", () => {
    expect(
      currentView(
        new URLSearchParams(
          "tab=intraday&instrument=night&minutes=60&month=2027-01",
        ),
      ).intraday,
    ).toMatchObject({ instrument: "night", minutes: "60", month: "2027-01" });
    expect(
      currentView(new URLSearchParams("tab=intraday&minutes=8&days=30"))
        .intraday,
    ).toMatchObject({ minutes: "5", days: "1" });
  });
});
const list = {
  QuoteList: ["TXF-P", "TXFA7-M", "TXFL6-F", "TXFL6-M", "TXFL6/TXFA7-M"].map(
    (SymbolID) => ({ SymbolID, CDate: "20261215", CTime: "000125" }),
  ),
};
const selected = contracts(list, "night")[0]!;
const ticks = {
  SymbolID: "TXFL6-M",
  Info: { Status: "0", Sessions: [{ Start: "1500", End: "0500" }] },
  Quote: {
    CDate: "20261215",
    CLastPrice: "30001",
    CRefPrice: "30000",
    CBidPrice1: "30000",
    CBidSize1: "8",
  },
  Field: ["T", "O", "H", "L", "C", "V"],
  Ticks: ["150100", "235900", "000000", "000100", "000200"].map((t) => [
    t,
    "30000",
    "30002",
    "30000",
    "30001",
    "5",
  ]),
};
describe("台指期契約與夜盤", () => {
  it("分開日夜盤、跨年和跨十年契約，排除現貨與價差", () => {
    expect(contracts(list, "night").map((x) => x.month)).toEqual([
      "2026-12",
      "2027-01",
    ]);
    expect(contracts(list, "day").map((x) => x.code)).toEqual(["TXFL6-F"]);
    expect(
      contracts(
        { QuoteList: [{ SymbolID: "TXFA0-F", CDate: "20291201" }] },
        "day",
      )[0]?.month,
    ).toBe("2030-01");
  });
  it("分鐘結束標記轉成起始時間，午夜跨日不改來源日期", () => {
    const r = parseFutures(
      ticks,
      selected,
      "night",
      "1",
      Date.parse("2026-12-16T00:01:30+08:00"),
    );
    expect(r.snapshot.time).toBe("2026-12-16T00:01:25+08:00");
    expect(r.snapshot.date).toBe(date);
    expect(r.rows.map((b) => b.date.slice(11, 16))).toEqual([
      "15:00",
      "23:58",
      "23:59",
      "00:00",
      "00:01",
    ]);
    expect(r.rows.at(-1)).toMatchObject({
      final: false,
      date: "2026-12-16T00:01:00+08:00",
    });
    expect(r.snapshot.bids[0]).toEqual({ price: 30000, size: 8 });
  });
  it("拒絕錯月、錯日和不同盤別的資料", () => {
    expect(() =>
      parseFutures({ ...ticks, SymbolID: "TXFA7-M" }, selected, "night", "5"),
    ).toThrow();
    expect(() =>
      parseFutures(
        { ...ticks, Quote: { CDate: "20261214" } },
        selected,
        "night",
        "5",
      ),
    ).toThrow();
    expect(() => parseFutures(ticks, selected, "day", "5")).toThrow();
  });
});
