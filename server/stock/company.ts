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
  tw,
  type Board,
  type Security,
  type Raw,
} from "./filings";

function identity(row: Raw) {
  return {
    symbol: str(row.公司代號 ?? row.SecuritiesCompanyCode ?? row.Code),
    name: str(row.公司名稱 ?? row.CompanyName ?? row.Name),
  };
}
function yearOf(v: unknown) {
  const value = String(v).trim();
  if (!/^\d{3,4}$/.test(value)) throw Error("無效年度");
  return Number(value) + (value.length === 3 ? 1911 : 0);
}
export function revenueRows(data: unknown) {
  return objects(data, [
    "公司代號",
    "產業別",
    "資料年月",
    "營業收入-當月營收",
  ]).map((r) => {
    const ym = String(r.資料年月).replace("/", "").trim();
    const month = ym.slice(-2);
    if (!/^(0[1-9]|1[012])$/.test(month)) throw Error("月份異常");
    return {
      ...identity(r),
      industry: str(r.產業別),
      period: yearOf(ym.slice(0, -2)) + "-" + month,
      reportDate: dateOf(r.出表日期),
      revenueThousands: numeric(r["營業收入-當月營收"]),
      previousThousands: numeric(r["營業收入-上月營收"]),
      lastYearThousands: numeric(r["營業收入-去年當月營收"]),
      momPct: numeric(r["營業收入-上月比較增減(%)"]),
      yoyPct: numeric(r["營業收入-去年同月增減(%)"]),
      ytdYoyPct: numeric(r["累計營業收入-前期比較增減(%)"]),
    };
  });
}
const forms = {
  ci: "一般業",
  fh: "金控業",
  basi: "金融業",
  ins: "保險業",
  bd: "證券期貨業",
  mim: "異業",
};
type Form = keyof typeof forms;
export function earningsRows(data: unknown, form: Form) {
  return objects(data, ["基本每股盈餘（元）"]).map((r) => {
    const quarter = numeric(r.季別 ?? r.Season);
    if (!quarter || ![1, 2, 3, 4].includes(quarter)) throw Error("無效季別");
    const sales = form === "ci" ? numeric(r.營業收入) : null;
    const ratio = (v: number | null) =>
      sales !== null && sales > 0 && v !== null ? (v * 100) / sales : null;
    const net = numeric(r["本期淨利（淨損）"] ?? r["本期稅後淨利（淨損）"]);
    return {
      ...identity(r),
      category: forms[form],
      reportDate: dateOf(r.出表日期 ?? r.Date),
      period: yearOf(r.年度 ?? r.Year) + " Q" + quarter + " 累計",
      epsTwd: numeric(r["基本每股盈餘（元）"]),
      netThousands: net,
      grossMarginPct: ratio(
        numeric(r["營業毛利（毛損）淨額"] ?? r["營業毛利（毛損）"]),
      ),
      operatingMarginPct: ratio(numeric(r["營業利益（損失）"])),
      netMarginPct: ratio(net),
    };
  });
}
export function valuationRows(data: unknown) {
  const positive = (value: unknown) => {
    const n = numeric(value);
    return n !== null && n > 0 ? n : null;
  };
  if (Array.isArray(data))
    return objects(data, ["Date"]).map((r) => {
      if (!("PEratio" in r || "PriceEarningRatio" in r))
        throw Error("缺少本益比欄位");
      return {
        ...identity(r),
        date: dateOf(r.Date),
        pe: positive(r.PEratio ?? r.PriceEarningRatio),
        pb: positive(r.PBratio ?? r.PriceBookRatio),
        yieldPct: numeric(r.DividendYield ?? r.YieldRatio),
      };
    });
  const { date, rows } = table(data);
  return objects(rows, ["證券代號", "本益比", "股價淨值比", "殖利率(%)"]).map(
    (r) => ({
      symbol: str(r.證券代號),
      name: str(r.證券名稱),
      date,
      pe: positive(r.本益比),
      pb: positive(r.股價淨值比),
      yieldPct: numeric(r["殖利率(%)"]),
    }),
  );
}
const base = (m: Board) =>
  m === "TWSE" ? tw + "opendata/t187ap" : otc + "mopsfin_t187ap";
const suffix = (m: Board) => (m === "TWSE" ? "_L" : "_O");
const formUrl = (m: Board, f: Form) => base(m) + "06" + suffix(m) + "_" + f;
async function statements({ market, symbol }: Security) {
  const query = (f: Form) =>
    capture(load(formUrl(market, f), (raw) => earningsRows(raw, f), 3600000));
  // Most listings only require the ordinary filing. Financial companies file separate forms.
  const general = await query("ci");
  if (general?.rows.has(symbol)) return general;
  const special = await Promise.all(
    (["fh", "basi", "ins", "bd", "mim"] as const).map(query),
  );
  return (
    special.find((t) => t?.rows.has(symbol)) ??
    (general && special.every(Boolean) ? general : null)
  );
}
export type Revenue = ReturnType<typeof revenueRows>[number];
export function peers(target: Revenue, rows: Revenue[]) {
  if (!target.industry || target.revenueThousands === null) return [];
  const size = target.revenueThousands;
  return rows
    .filter(
      (x) =>
        x.symbol !== target.symbol &&
        x.industry === target.industry &&
        x.period === target.period &&
        x.revenueThousands !== null,
    )
    .sort(
      (a, b) =>
        Math.abs(a.revenueThousands! - size) -
          Math.abs(b.revenueThousands! - size) ||
        a.symbol.localeCompare(b.symbol),
    );
}
export async function companyResearch({
  market,
  symbol,
  compare = [],
}: Security & { compare?: string[] }) {
  const revenueUrl = base(market) + "05" + suffix(market);
  const valuationUrl =
    market === "TWSE"
      ? exchange + "afterTrading/BWIBBU_d?response=json&selectType=ALL"
      : otc + "tpex_mainboard_peratio_analysis";
  const applicable = !symbol.startsWith("00");
  const [monthly, earnings, ratios] = await Promise.all([
    applicable ? capture(load(revenueUrl, revenueRows, 1800000)) : null,
    applicable ? statements({ market, symbol }) : null,
    applicable
      ? capture(
          load(valuationUrl, valuationRows).catch((err) => {
            if (market === "TPEX") throw err;
            return load(tw + "exchangeReport/BWIBBU_ALL", valuationRows);
          }),
        )
      : null,
  ]);
  const revenue = select(monthly, symbol, revenueUrl, applicable);
  const income = select(earnings, symbol, formUrl(market, "ci"), applicable);
  const valuation = select(ratios, symbol, valuationUrl, applicable);
  const candidates =
    monthly && revenue.value
      ? peers(revenue.value, [...monthly.rows.values()])
      : [];
  const chosen = [...new Set(compare)].filter((x) => x !== symbol);
  const ids = chosen.length
    ? chosen
    : candidates.slice(0, 5).map((x) => x.symbol);
  function summary(id: string) {
    const r = monthly?.rows.get(id),
      v = ratios?.rows.get(id);
    return {
      symbol: id,
      name: r?.name || v?.name || null,
      industry: r?.industry || null,
      month: r?.period ?? null,
      revenueThousands: r?.revenueThousands ?? null,
      yoyPct: r?.yoyPct ?? null,
      valuationDate: v?.date ?? null,
      pe: v?.pe ?? null,
      pb: v?.pb ?? null,
      yieldPct: v?.yieldPct ?? null,
    };
  }
  return {
    market,
    symbol,
    name:
      revenue.value?.name ||
      income.value?.name ||
      valuation.value?.name ||
      null,
    revenue,
    income,
    valuation,
    comparison: {
      custom: chosen.length > 0,
      mode: chosen.length
        ? "指定同市場代號，可跨產業"
        : "同市場、同產業、同月營收金額最接近的五家",
      target: summary(symbol),
      rows: applicable ? ids.map(summary) : [],
    },
    basis:
      "各資料為最新可得快照，報表出表日不等於公告日。金額為新台幣千元，基本 EPS 為年初至該季累計元。比率為 %，本益比與股價淨值比為倍數。00 開頭商品不套用公司財報。",
  };
}
export type CompanyReport = Awaited<ReturnType<typeof companyResearch>>;
