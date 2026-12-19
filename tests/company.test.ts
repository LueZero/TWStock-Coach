import { describe, it, expect, vi, afterEach } from "vitest";

import {
  revenueRows,
  earningsRows,
  valuationRows,
  companyResearch,
  peers,
} from "../server/stock/company";
import { dateOf, numeric, select } from "../server/stock/filings";
import { institutionalRows, marginRows } from "../server/stock/flows";
import { currentView } from "../shared/market";

const base = {
  公司代號: "3333",
  公司名稱: "公司甲",
  出表日期: "1151209",
  產業別: "光電業",
};
const monthly = {
  ...base,
  資料年月: "11511",
  "營業收入-當月營收": "1,000",
  "營業收入-去年同月增減(%)": "0",
};
const statement = {
  ...base,
  年度: "115",
  季別: "3",
  "基本每股盈餘（元）": "-0.21",
  營業收入: "1000",
  "營業毛利（毛損）淨額": "400",
  "營業利益（損失）": "100",
  "本期淨利（淨損）": "-10",
};
afterEach(() => vi.unstubAllGlobals());
describe("公司研究", () => {
  it("金額、數量、日期不默認為零或今日", () => {
    expect(numeric("0")).toBe(0);
    expect(numeric("-12,345.67")).toBe(-12345.67);
    for (const v of ["", null, "--", "N/A", "12,34", "1.23%"])
      expect(numeric(v)).toBeNull();
    expect(dateOf("115/12/09")).toBe("2026-12-09");
    expect(() => dateOf("1150230")).toThrow();
  });
  it("同一產業限同月份、排除自己與缺值，依營收距離排序", () => {
    const list = revenueRows([
      monthly,
      { ...monthly, 公司代號: "4444", "營業收入-當月營收": "510" },
      { ...monthly, 公司代號: "5555", "營業收入-當月營收": "980" },
      { ...monthly, 公司代號: "6666", 資料年月: "11510" },
      { ...monthly, 公司代號: "7777", 產業別: "食品" },
      { ...monthly, 公司代號: "8888", "營業收入-當月營收": "" },
    ]);
    expect(list[0]).toMatchObject({
      period: "2026-11",
      yoyPct: 0,
      momPct: null,
      revenueThousands: 1000,
    });
    expect(peers(list[0]!, list).map((r) => r.symbol)).toEqual([
      "5555",
      "4444",
    ]);
  });
  it("季報為年初累計，金融業或零收入不推算一般業利潤率", () => {
    expect(earningsRows([statement], "ci")[0]).toMatchObject({
      period: "2026 Q3 累計",
      netMarginPct: -1,
      grossMarginPct: 40,
      operatingMarginPct: 10,
      epsTwd: -0.21,
    });
    expect(
      earningsRows([{ ...statement, 營業收入: "0" }], "ci")[0]?.netMarginPct,
    ).toBeNull();
    expect(
      earningsRows(
        [
          {
            Date: "1151209",
            Year: "115",
            Season: "3",
            SecuritiesCompanyCode: "2222",
            "本期稅後淨利（淨損）": "54",
            "基本每股盈餘（元）": "0.06",
          },
        ],
        "fh",
      )[0],
    ).toMatchObject({ symbol: "2222", netThousands: 54, netMarginPct: null });
  });
  it("估值不可把空白本益比當成零倍或把零殖利率丟掉", () => {
    expect(
      valuationRows([
        {
          Date: "1151209",
          SecuritiesCompanyCode: "4444",
          PriceEarningRatio: "0",
          PriceBookRatio: "1.2",
          YieldRatio: "0",
        },
      ])[0],
    ).toMatchObject({ pe: null, pb: 1.2, yieldPct: 0 });
    expect(
      valuationRows({
        stat: "OK",
        date: "20261209",
        fields: ["證券代號", "本益比", "殖利率(%)", "股價淨值比"],
        data: [["3333", "-", "0.0", "1.14"]],
      })[0],
    ).toMatchObject({ pe: null, yieldPct: 0, pb: 1.14 });
  });
  it("自訂比較隨頁面傳給助手，切換畫面及非法代號不沿用", () => {
    const view = (q: string) => currentView(new URLSearchParams(q)).compare;
    expect(view("tab=company&symbol=3189&compare=3037,3037,8046,3189")).toEqual(
      ["3037", "8046"],
    );
    expect(view("tab=company&compare=oops")).toEqual([]);
    expect(view("tab=overview&compare=3037")).toEqual([]);
  });
  it("未列與連線失敗分開，ETF 不查公司報表", async () => {
    expect(
      select({ rows: new Map(), source: "x", receivedAt: "t" }, "9999", "x")
        .status,
    ).toBe("missing");
    expect(select(null, "9999", "x").status).toBe("unavailable");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(
      (await companyResearch({ symbol: "00927", market: "TWSE" })).income
        .status,
    ).toBe("notApplicable");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("單一來源中斷，其他資料與指定跨產業對照仍保留", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("05_L"))
        return Response.json([
          monthly,
          { ...monthly, 公司代號: "9999", 產業別: "電子" },
        ]);
      if (url.includes("06_L_ci")) return Response.json([statement]);
      throw Error("offline");
    });
    const r = await companyResearch({
      market: "TWSE",
      symbol: "3333",
      compare: ["9999", "9999"],
    });
    expect(r.valuation.status).toBe("unavailable");
    expect(r.income.status).toBe("ready");
    expect(r.comparison.rows).toHaveLength(1);
    expect(r.comparison.rows[0]?.industry).toBe("電子");
  });
});
describe("籌碼", () => {
  it("上市與上櫃外陸資均排除外資自營商，檢查官方合計", () => {
    const fields = [
      "證券代號",
      "投信買賣超股數",
      "自營商買賣超股數",
      "外資自營商買賣超股數",
      "外陸資買賣超股數(不含外資自營商)",
      "三大法人買賣超股數",
    ];
    const rows = institutionalRows({
      fields,
      stat: "OK",
      date: "20261209",
      data: [
        ["00927", "0", "-200", "50", "1,250", "1,050"],
        ["3333", "0", "0", "5", "15", "20"],
      ],
    });
    expect(rows[0]).toMatchObject({
      symbol: "00927",
      foreign: 1250,
      total: 1050,
      mismatch: false,
    });
    expect(rows[1]).toMatchObject({ total: null, mismatch: true });
    const otc = institutionalRows([
      {
        Date: "1151208",
        SecuritiesCompanyCode: "1111",
        "Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Difference":
          "10",
        "ForeignDealers-Difference": "5",
        "SecuritiesInvestmentTrustCompanies-Difference": "2",
        "Dealers-Difference": "-3",
        TotalDifference: "9",
      },
    ]);
    expect(otc[0]).toMatchObject({ date: "2026-12-08", foreign: 10, total: 9 });
  });
  it("區分兩組同名餘額，融資與融券增減方向獨立計算", () => {
    const rows = marginRows({
      stat: "OK",
      date: "20261208",
      tables: [
        {
          fields: [
            "代號",
            "名稱",
            "現金償還",
            "前日餘額",
            "今日餘額",
            "現券償還",
            "前日餘額",
            "今日餘額",
          ],
          data: [["3333", "甲", "0", "1,090", "1,091", "0", "5", "0"]],
        },
      ],
    });
    expect(rows[0]).toMatchObject({
      margin: { change: 1 },
      short: { change: -5, current: 0 },
    });
    expect(
      marginRows([
        {
          Date: "1151208",
          SecuritiesCompanyCode: "2222",
          MarginPurchaseBalance: "20",
          ShortSaleBalance: "0",
          ShortSaleBalancePreviousDay: "0",
        },
      ])[0],
    ).toMatchObject({ margin: { change: null }, short: { change: 0 } });
  });
});
