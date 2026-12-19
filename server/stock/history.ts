import type { Section } from "../../shared/history";
import { taipei } from "../../shared/intraday";
import { numeric, objects, str, type Security, type Raw } from "./filings";
import { cached, fetchJson, listings } from "./sources";

const datasets = {
  income: "TaiwanStockFinancialStatements",
  balance: "TaiwanStockBalanceSheet",
  cash: "TaiwanStockCashFlowsStatement",
  flows: "TaiwanStockInstitutionalInvestorsBuySell",
};
export const definitions = {
  income:
    "單季損益，金融業收入可能為淨收益。金額新台幣元，EPS 元／股。非年初累計。",
  balance: "季末資產、負債與權益，新台幣元。負債比率為負債除以資產，單位 %。",
  cash: "年初至季末累計，金額新台幣元。各季不可直接相加。單季營業現金流依同年緊鄰上季累計差額計算，缺上季不補。",
  flows:
    "來源最近有資料的日期，淨額為股。外陸資排除外資自營商，自營商含自行買賣及避險。分項缺漏時不推算該日合計，無法保證涵蓋每個交易日。",
};
function dayOf(row: Raw) {
  const d = str(row.date);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(d) ||
    !Number.isFinite(Date.parse(d)) ||
    new Date(d).toISOString().slice(0, 10) !== d
  )
    throw Error("報表日期異常");
  return d;
}
function group(input: unknown, symbol: string, section: Section, end: string) {
  const groups = new Map<string, Map<string, number | null>>();
  const flow = section === "flows";
  for (const row of objects(input, [
    "stock_id",
    "date",
    ...(flow ? ["name", "buy", "sell"] : ["type", "value"]),
  ])) {
    if (row.stock_id !== symbol) throw Error("來源代號不符");
    const d = dayOf(row);
    if (d > end || (!flow && !/-(03-31|06-30|09-30|12-31)$/.test(d))) continue;
    const items = groups.get(d) ?? new Map<string, number | null>();
    const key = str(flow ? row.name : row.type);
    if (!key) continue;
    let v = numeric(row.value);
    if (flow) {
      const buy = numeric(row.buy),
        sell = numeric(row.sell);
      v =
        buy !== null &&
        sell !== null &&
        buy >= 0 &&
        sell >= 0 &&
        Number.isSafeInteger(buy) &&
        Number.isSafeInteger(sell)
          ? buy - sell
          : null;
    }
    // Never count revisions twice. An unresolved conflicting pair is unavailable.
    items.set(key, items.has(key) && items.get(key) !== v ? null : v);
    groups.set(d, items);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
const plus = (a: number | null, b: number | null) =>
  a === null || b === null ? null : a + b;
const aggregate = (values: (number | null)[]) =>
  values.length ? values.reduce(plus) : null;
export function flowRows(input: unknown, symbol: string, end: string) {
  return group(input, symbol, "flows", end).map(([date, values]) => {
    const foreign = values.get("Foreign_Investor") ?? null,
      trust = values.get("Investment_Trust") ?? null;
    const dealer = plus(
      values.get("Dealer_self") ?? null,
      values.get("Dealer_Hedging") ?? null,
    );
    return {
      date,
      foreign,
      trust,
      dealer,
      total: plus(plus(foreign, trust), dealer),
    };
  });
}
export function summarizeFlows(rows: ReturnType<typeof flowRows>) {
  return {
    foreign: aggregate(rows.map((r) => r.foreign)),
    trust: aggregate(rows.map((r) => r.trust)),
    dealer: aggregate(rows.map((r) => r.dealer)),
    total: aggregate(rows.map((r) => r.total)),
    complete: rows.filter((r) => r.total !== null).length,
  };
}
export function financialRows(
  input: unknown,
  symbol: string,
  section: Exclude<Section, "flows">,
  end: string,
) {
  const periods = group(input, symbol, section, end);
  return periods.map(([date, values], i) => {
    const q = Number(date.slice(5, 7)) / 3;
    const period = date.slice(0, 4) + " Q" + q;
    const val = (k: string) => values.get(k) ?? null;
    if (section === "income")
      return {
        date,
        period,
        revenue: val("Revenue"),
        net: val("IncomeAfterTaxes"),
        eps: val("EPS"),
      };
    if (section === "balance") {
      const assets = val("TotalAssets"),
        debt = val("Liabilities");
      return {
        date,
        period,
        assets,
        debt,
        equity: val("Equity"),
        debtPct:
          assets !== null && assets > 0 && debt !== null
            ? (100 * debt) / assets
            : null,
      };
    }
    const operating = val("CashFlowsFromOperatingActivities");
    const prev = periods[i - 1];
    const previous =
      prev &&
      prev[0].slice(0, 4) === date.slice(0, 4) &&
      Number(prev[0].slice(5, 7)) === (q - 1) * 3
        ? (prev[1].get("CashFlowsFromOperatingActivities") ?? null)
        : null;
    return {
      date,
      period,
      operating,
      investing: val("CashProvidedByInvestingActivities"),
      financing: val("CashFlowsProvidedFromFinancingActivities"),
      quarterOperating:
        q === 1
          ? operating
          : operating !== null && previous !== null
            ? operating - previous
            : null,
    };
  });
}
type Options = Security & {
  section: Section;
  quarters: "4" | "8" | "12";
  days: "5" | "20" | "60";
};
export async function history({
  symbol,
  market,
  section,
  quarters,
  days,
}: Options) {
  const flows = section === "flows";
  const limit = Number(flows ? days : quarters);
  const today = taipei(Date.now()).slice(0, 10);
  const meta = {
    symbol,
    market,
    section,
    limit,
    basis: definitions[section],
    source: "FinMind · " + datasets[section],
  };
  function issue(status: string, message: string) {
    return {
      ...meta,
      status,
      message,
      rows: [],
      totals: null,
      receivedAt: null,
    };
  }
  if (!flows && symbol.startsWith("00"))
    return issue("notApplicable", "此商品不套用公司財報。");
  // The provider uses only the ticker, so validate the requested exchange first.
  const board = await listings(market).catch(() => null);
  if (!board)
    return issue("unavailable", "交易所暫時無法核對市場，請稍後再試。");
  const listing = board.find((r) => r.symbol === symbol);
  if (!listing)
    return issue("missing", "交易所最新清單未列這個代號，請核對市場。");
  try {
    const data = await cached(
      ["history", market, symbol, section, today].join(":"),
      flows ? 300000 : 3600000,
      async () => {
        const start = new Date(
          Date.parse(today) - (flows ? 155 : 1370) * 86400000,
        )
          .toISOString()
          .slice(0, 10);
        const params = new URLSearchParams({
          dataset: datasets[section],
          data_id: symbol,
          start_date: start,
          end_date: today,
        });
        const response = (await fetchJson(
          "https://api.finmindtrade.com/api/v4/data?" + params,
        )) as { status?: unknown; data?: unknown };
        if (response?.status !== 200 || !Array.isArray(response.data))
          throw Error("回應無效");
        const rows =
          response.data.length === 0
            ? []
            : section === "flows"
              ? flowRows(response.data, symbol, today)
              : financialRows(response.data, symbol, section, today);
        return { rows, receivedAt: new Date().toISOString() };
      },
    );
    const rows = data.rows.slice(-limit);
    if (!rows.length) return issue("missing", "此來源查無這段期間的資料。");
    const totals = flows
      ? summarizeFlows(rows as ReturnType<typeof flowRows>)
      : null;
    return {
      ...meta,
      name: listing.name,
      receivedAt: data.receivedAt,
      rows,
      totals,
      start: rows[0]!.date,
      end: rows.at(-1)!.date,
      status: "ready",
      message: rows.length < limit ? "可用資料少於所選筆數。" : "",
    };
  } catch {
    return issue(
      "unavailable",
      "FinMind 暫時無法取得或解析資料，可能是連線或用量限制。",
    );
  }
}
export type HistoryReport = Awaited<ReturnType<typeof history>>;
