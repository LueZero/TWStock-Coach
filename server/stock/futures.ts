import { z } from "zod";

import { taipei, type Interval, type Session } from "../../shared/intraday";
import { dateOf, str } from "./filings";
import { aggregate, bookSide, count, minute, quote, series } from "./intraday";
import { cached } from "./sources";

const object = z.record(z.string(), z.unknown());
async function post(
  endpoint: "getQuoteList" | "getChartData1M",
  params: Record<string, string>,
) {
  const r = await fetch("https://mis.taifex.com.tw/futures/api/" + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    redirect: "error",
    signal: AbortSignal.timeout(8500),
  });
  if (!r.ok) throw Error("無法連線至期交所");
  return z
    .object({ RtCode: z.literal("0"), RtData: object })
    .parse(await r.json()).RtData;
}
export function contracts(data: unknown, session: Session) {
  const list = z.object({ QuoteList: z.array(object) }).parse(data).QuoteList;
  const result = list
    .flatMap((item) => {
      const code = str(item.SymbolID);
      const match = /^TXF([A-L])(\d)-([FM])$/.exec(code);
      if (!match || match[3] !== (session === "night" ? "M" : "F")) return [];
      const date = dateOf(item.CDate);
      const year = Number(date.slice(0, 4)),
        month = match[1]!.charCodeAt(0) - 64;
      const expiry = year + ((Number(match[2]) + 10 - (year % 10)) % 10);
      const distance = (expiry - year) * 12 + month - Number(date.slice(5, 7));
      if (distance < 0 || distance > 18) return [];
      return [
        {
          item,
          date,
          code,
          month: expiry + "-" + String(month).padStart(2, "0"),
        },
      ];
    })
    .sort((a, b) => a.month.localeCompare(b.month));
  if (!result.length) throw Error("此盤別無台指期契約");
  return result;
}
type Contract = ReturnType<typeof contracts>[number];
const clock = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(2, 4));
const valid = (s: string) => /^([01]\d|2[0-3])[0-5]\d[0-5]\d$/.test(s);
const stamp = (s: string) =>
  s.slice(0, 2) + ":" + s.slice(2, 4) + ":" + s.slice(4);
export function parseFutures(
  data: unknown,
  selected: Contract,
  session: Session,
  minutes: Interval,
  now = Date.now(),
) {
  const { code, date, item } = selected;
  const raw = z
    .object({
      SymbolID: z.literal(code),
      Quote: object,
      Info: z.object({
        Status: z.string(),
        Sessions: z.array(z.object({ Start: z.string(), End: z.string() })),
      }),
      Field: z.tuple([
        z.literal("T"),
        z.literal("O"),
        z.literal("H"),
        z.literal("L"),
        z.literal("C"),
        z.literal("V"),
      ]),
      Ticks: z.array(z.array(z.unknown())),
    })
    .parse(data);
  const q = raw.Quote,
    window = raw.Info.Sessions[0],
    night = session === "night";
  if (
    dateOf(q.CDate) !== date ||
    !window ||
    window.Start !== (night ? "1500" : "0845") ||
    !(night ? ["0500"] : ["1330", "1345"]).includes(window.End)
  )
    throw Error("契約行情日期或盤別不符");
  const start = clock(window.Start),
    length = clock(window.End) + (night ? 1440 : 0) - start;
  const last = str(item.CTime);
  const close = raw.Info.Status === "4" || item.Status === "TC";
  let anchor = Date.parse(date + "T" + stamp(window.Start + "00") + "+08:00");
  // Preserve the exchange's CDate separately from the calendar date after midnight.
  if (night && anchor > now && valid(last) && clock(last) <= 300)
    anchor -= 86400000;
  const time = valid(last)
    ? taipei(
        anchor +
          (clock(last) + (night && clock(last) <= 300 ? 1440 : 0) - start) *
            60000 +
          Number(last.slice(4)) * 1000,
      )
    : null;
  const levels = (prefix: string) =>
    Array.from({ length: 5 }, (_, i) => q[prefix + (i + 1)]);
  const ticks = raw.Ticks.flatMap((row) => {
    const t = str(row[0]);
    if (!valid(t)) return [];
    // TAIFEX labels the end of each minute, e.g. 08:46 is the 08:45 bar.
    const offset = clock(t) + (night && clock(t) <= 300 ? 1440 : 0) - start - 1;
    if (offset < 0 || offset >= length) return [];
    const bar = minute(anchor + offset * 60000, offset, row.slice(1));
    return bar ? [bar] : [];
  });
  const rows = aggregate(ticks, minutes, now, length);
  return {
    snapshot: {
      ...quote(
        q.CLastPrice,
        q.CRefPrice,
        q.COpenPrice,
        q.CHighPrice,
        q.CLowPrice,
      ),
      name: night ? "台指期夜盤" : "台指期日盤",
      symbol: code,
      date,
      time,
      state: close
        ? "該盤已收盤"
        : !time
          ? "無成交時間"
          : Date.parse(time) > now + 60000
            ? "時間待確認"
            : now - Date.parse(time) > 120000
              ? "報價逾兩分鐘"
              : "期交所快照",
      volume: count(q.CTotalVolume),
      unit: "口",
      receivedAt: new Date(now).toISOString(),
      source: "期交所 MIS",
      bids: bookSide(levels("CBidPrice"), levels("CBidSize")),
      asks: bookSide(levels("CAskPrice"), levels("CAskSize")),
    },
    rows,
  };
}
export async function futures({
  session,
  month,
  minutes,
  detail,
}: {
  session: Session;
  month?: string | undefined;
  minutes: Interval;
  detail: boolean;
}) {
  const list = await cached("txf:" + session, 12000, async () =>
    contracts(
      await post("getQuoteList", {
        MarketType: session === "day" ? "0" : "1",
        SymbolType: "F",
        KindID: "1",
        CID: "TXF",
        ExpireMonth: "",
        SortColumn: "",
        AscDesc: "A",
      }),
      session,
    ),
  );
  const selected = month ? list.find((c) => c.month === month) : list[0];
  if (!selected) throw Error("此盤別找不到指定月份，請重新選擇契約");
  const chart = await cached(
    "txf:" + selected.code + ":" + selected.date,
    12000,
    async () => ({
      data: await post("getChartData1M", { SymbolID: selected.code }),
      received: Date.now(),
    }),
  );
  const { snapshot, rows } = parseFutures(
    chart.data,
    selected,
    session,
    minutes,
    chart.received,
  );
  return {
    instrument: session,
    minutes,
    month: selected.month,
    months: list.map((c) => c.month),
    symbol: selected.code,
    snapshot,
    ...series(rows, detail),
    chartSource: "期交所 MIS",
    chartReceivedAt: snapshot.receivedAt,
    volumeUnit: "口",
    warnings: rows.length ? [] : ["此盤別未提供分 K"],
    basis:
      "台指期單一月份契約。五檔及成交量單位為口。date 是期交所盤別日期，夜盤依台北時間跨午夜。漲跌依該盤參考價，並非現貨指數或連續合約。",
  };
}
export type Futures = Awaited<ReturnType<typeof futures>>;
