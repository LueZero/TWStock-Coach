import { z } from "zod";

import {
  capture,
  dateOf,
  exchange,
  load,
  numeric,
  objects,
  otc,
  select,
  str,
  table,
  type Security,
} from "./filings";

function quantity(v: unknown) {
  const n = numeric(v);
  return n !== null && Number.isSafeInteger(n) ? n : null;
}
export function institutionalRows(data: unknown) {
  const board = Array.isArray(data)
    ? {
        date: null,
        rows: objects(data, [
          "TotalDifference",
          "Dealers-Difference",
          "SecuritiesInvestmentTrustCompanies-Difference",
        ]),
      }
    : table(data);
  const rows = board.date
    ? objects(board.rows, [
        "證券代號",
        "外陸資買賣超股數(不含外資自營商)",
        "投信買賣超股數",
        "自營商買賣超股數",
        "三大法人買賣超股數",
      ])
    : board.rows;
  return rows.map((r) => {
    const foreign = quantity(
      r["外陸資買賣超股數(不含外資自營商)"] ??
        r[
          "Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Difference"
        ],
    );
    const trust = quantity(
      r.投信買賣超股數 ?? r["SecuritiesInvestmentTrustCompanies-Difference"],
    );
    const dealer = quantity(r.自營商買賣超股數 ?? r["Dealers-Difference"]);
    const total = quantity(r.三大法人買賣超股數 ?? r.TotalDifference);
    const mismatch =
      foreign !== null &&
      trust !== null &&
      dealer !== null &&
      total !== null &&
      foreign + trust + dealer !== total;
    return {
      symbol: str(r.證券代號 ?? r.SecuritiesCompanyCode),
      name: str(r.證券名稱 ?? r.CompanyName),
      date: board.date ?? dateOf(r.Date),
      foreign,
      trust,
      dealer,
      total: mismatch ? null : total,
      mismatch,
    };
  });
}
function balance(previous: unknown, current: unknown) {
  const before = quantity(previous),
    now = quantity(current);
  return {
    previous: before,
    current: now,
    change: now === null || before === null ? null : now - before,
  };
}
export function marginRows(data: unknown) {
  if (Array.isArray(data))
    return objects(data, [
      "SecuritiesCompanyCode",
      "Date",
      "MarginPurchaseBalance",
      "ShortSaleBalance",
    ]).map((r) => ({
      symbol: str(r.SecuritiesCompanyCode),
      name: str(r.CompanyName),
      date: dateOf(r.Date),
      margin: balance(
        r.MarginPurchaseBalancePreviousDay,
        r.MarginPurchaseBalance,
      ),
      short: balance(r.ShortSaleBalancePreviousDay, r.ShortSaleBalance),
    }));
  const raw = z
    .object({
      stat: z.literal("OK"),
      date: z.string(),
      tables: z.array(z.unknown()),
    })
    .parse(data);
  const date = dateOf(raw.date);
  for (const t of raw.tables) {
    const tdata = z
      .object({
        fields: z.array(z.string()),
        data: z.array(z.array(z.unknown())).min(1),
      })
      .safeParse(t);
    if (!tdata.success) continue;
    const { fields, data: rows } = tdata.data;
    // TWSE repeats the two balance headings under separate groups.
    const margin = fields.indexOf("現金償還"),
      short = fields.indexOf("現券償還");
    if (
      fields[0] !== "代號" ||
      ![margin, short].every(
        (i) =>
          i >= 0 &&
          fields[i + 1] === "前日餘額" &&
          fields[i + 2] === "今日餘額",
      )
    )
      continue;
    return rows.map((r) => ({
      symbol: str(r[0]),
      name: str(r[1]),
      date,
      margin: balance(r[margin + 1], r[margin + 2]),
      short: balance(r[short + 1], r[short + 2]),
    }));
  }
  throw Error("查無資券明細欄位");
}
export async function stockFlows({ symbol, market }: Security) {
  const instUrl =
    market === "TWSE"
      ? exchange + "fund/T86?response=json&selectType=ALLBUT0999"
      : otc + "tpex_3insti_daily_trading";
  const marginUrl =
    market === "TWSE"
      ? exchange + "marginTrading/MI_MARGN?response=json&selectType=ALL"
      : otc + "tpex_mainboard_margin_balance";
  const [daily, credit] = await Promise.all([
    capture(load(instUrl, institutionalRows)),
    capture(load(marginUrl, marginRows)),
  ]);
  return {
    symbol,
    market,
    institutions: select(daily, symbol, instUrl),
    credit: select(credit, symbol, marginUrl),
    basis:
      "各自最新可得交易日。法人單日淨買賣超單位為股，外陸資排除外資自營商。融資、融券餘額和日增減單位為張。缺值不可視為零。",
  };
}
export type FlowReport = Awaited<ReturnType<typeof stockFlows>>;
