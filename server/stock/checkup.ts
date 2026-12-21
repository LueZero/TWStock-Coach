import { priceStats, readClose } from "../../shared/brief";
import {
  numberText as fmt,
  type Checkup,
  type Evidence,
} from "../../shared/checkup";
import { taipei } from "../../shared/intraday";
import type { Selection } from "../../shared/market";
import { companyResearch, type CompanyReport } from "./company";
import { stockFlows, type FlowReport } from "./flows";
import { history, type HistoryReport } from "./history";
import { holdings, type Holdings } from "./holdings";
import {
  research,
  globalMarkets,
  type Research,
  type Markets,
} from "./sources";

type Inputs = {
  daily?: Research | null;
  company?: CompanyReport | null;
  fund?: Holdings | null;
  flow?: FlowReport | null;
  recent?: HistoryReport | null;
  world?: Markets | null;
};
const text = (n: number | null | undefined, unit: string, digits = 2) =>
  n == null ? "—" : fmt(n, digits) + unit;
const pct = (n: number | null | undefined) => text(n, "%");
function unavailable(title: string, source: string, note: string): Evidence {
  return {
    title,
    source,
    date: "—",
    text: "資料不足",
    note,
    status: "missing",
  };
}
export { priceStats };
export function comparablePeers(company: CompanyReport) {
  const target = company.valuation.value;
  if (!target?.pe) return null;
  const peers = company.comparison.rows.filter(
    (r) => r.valuationDate === target.date && r.pe !== null && r.pe > 0,
  );
  if (peers.length < 2) return null;
  const values = peers.map((r) => r.pe!).sort((a, b) => a - b);
  const m = Math.floor(values.length / 2);
  return {
    count: peers.length,
    median: (values[m]! + values[values.length - 1 - m]!) / 2,
  };
}
export function buildCheckup(
  stock: Selection,
  inputs: Inputs,
  now = new Date(),
): Checkup {
  const { daily, company, fund, flow, recent, world } = inputs;
  const etf = stock.symbol.startsWith("00"),
    exchange = stock.market === "TWSE" ? "證交所" : "櫃買中心";
  const last = daily?.confirmed,
    stats = priceStats(daily?.rows ?? []);
  const metrics: Checkup["metrics"] = {},
    sections: Evidence[] = [],
    issues: string[] = [];
  const brief = daily
    ? readClose(
        daily.rows,
        daily.listing,
        world?.find((m) => m.code === "^TWII")?.benchmark,
      )
    : null;
  if (brief) issues.push(...brief.issues);
  if (brief?.change != null && !brief.benchmark)
    issues.push("加權指數缺漏或起訖日不同，未比較單日漲跌。");
  function metric(
    key: keyof Checkup["metrics"],
    value: number | null | undefined,
    date: string,
  ) {
    if (value != null && Number.isFinite(value)) metrics[key] = { value, date };
  }
  const today = taipei(now.getTime()).slice(0, 10);
  const inst = flow?.institutions.value,
    valuation = company?.valuation.value;
  const confirmedDate = last?.date ?? null;
  const lag =
    !!last &&
    (brief?.behind ||
      Date.parse(today) - Date.parse(last.date) > 7 * 86400000 ||
      [inst?.date, valuation?.date].some((d) => d && d > last.date));
  const enough =
    !!last && last.ma5 !== null && last.ma20 !== null && last.ma60 !== null;
  let summary = "缺少完成日線，暫不判讀價格趨勢。";
  let watch = "先確認日線來源與最近交易日，再核對均線。";
  if (last && daily) {
    metric("close", last.close, last.date);
    metric("rsi", last.rsi, last.date);
    metric("ma20", last.ma20, last.date);
    const date = stats.firstDate + " 至 " + last.date;
    metric("change", stats.change, date);
    metric("drawdown", stats.drawdown, date);
    if (!daily.latest?.final)
      issues.push("最新一根日 K 尚未完成，收盤與區間統計均已排除。");
    if (lag && brief) {
      brief.headline = "歷史回看 · " + brief.headline;
      brief.watch = "日線日期較早，待新收盤價到齊再重新比較。";
      brief.second = "下一筆交易日可能已經過去，先核對近期成交紀錄。";
    }
    if (lag)
      issues.push(
        "完成日線早於其他交易資料或距今超過七個日曆日，僅能回看當時狀態。",
      );
    const event = daily.events.at(-1);
    sections.push({
      title: "價格與波動",
      date,
      source: daily.source,
      status:
        enough && stats.count >= 2 && !lag && !brief?.conflict
          ? "ready"
          : "partial",
      text:
        "收盤 " +
        text(last.close, " 元") +
        "，區間漲跌 " +
        pct(stats.change) +
        "，最大回撤 " +
        pct(stats.drawdown) +
        "。",
      note:
        "最大回撤看收盤從先前高點到之後低點最多跌了多少。" +
        (stats.count < 2 ? "完成日線少於兩筆，無法計算。" : ""),
    });
    sections.push({
      title: "均線與動能",
      source: daily.source,
      date: last.date,
      status:
        enough && last.rsi !== null && !lag && !brief?.conflict
          ? "ready"
          : "partial",
      text:
        daily.trend +
        " · 5／20／60 日均價 " +
        [last.ma5, last.ma20, last.ma60].map((n) => fmt(n)).join("／") +
        " 元，RSI 14 為 " +
        fmt(last.rsi) +
        "。",
      note: event
        ? "最近一次交叉在 " + event.date + "，為" + event.signal + "。"
        : "所選區間未找到已確認的均線交叉。",
    });
    const relation =
      last.ma20 === null
        ? ""
        : last.close > last.ma20
          ? "高於"
          : last.close < last.ma20
            ? "低於"
            : "等於";
    summary =
      (lag ? "截至 " + last.date + "，" : "") +
      daily.trend +
      (relation ? "，收盤" + relation + " 20 日均價" : "") +
      "。";
    if (brief?.conflict) summary = "收盤價待核對，暫停價格方向判讀。";
    if (enough && !lag && !brief?.conflict) {
      if (daily.trend === "多頭排列" && last.close < last.ma20!)
        summary += "短均線仍在上方，但收盤已落到月線下。";
      if (daily.trend === "空頭排列" && last.close > last.ma20!)
        summary += "收盤已回到月線上方，短均線仍低於長均線。";
      watch =
        "下次收盤看價格能否" +
        (last.close > last.ma20! ? "守在" : "站上") +
        "更新後的 20 日均價。本次均價為 " +
        text(last.ma20, " 元") +
        "。";
    }
  } else
    sections.push(
      unavailable(
        "價格與波動",
        "Yahoo Finance",
        "日線無法取得或尚無完成日線。",
      ),
    );
  if (etf) {
    if (fund?.date && fund.rows.length) {
      const top = [...fund.rows].sort(
        (a, b) => (b.weight ?? -1) - (a.weight ?? -1),
      )[0]!;
      if (fund.total !== null) {
        metric("weight", top.weight, fund.date);
        if (last && !lag && !brief?.conflict)
          summary +=
            " " +
            fund.date +
            " 已列 " +
            fund.rows.length +
            " 項部位合計 " +
            pct(fund.total) +
            "。";
      }
      sections.push({
        title: "持有部位",
        source: fund.source,
        date: fund.date,
        status: fund.total === null ? "partial" : "ready",
        text:
          "已列部位中權重最高的是 " +
          top.name +
          "（" +
          pct(top.weight) +
          "），已列 " +
          fund.rows.length +
          " 項合計 " +
          pct(fund.total) +
          "。",
        note: "來源最多列出十項。未列出不代表基金未持有，請核對投信最新公告。",
      });
    } else
      sections.push(
        unavailable(
          "持有部位",
          "Yahoo 股市",
          fund?.message || "無法核對主要持有部位。",
        ),
      );
    const a = fund?.allocation;
    if (a) {
      const verifyCash = a.cash === 100 && !!fund?.rows.length;
      if (verifyCash)
        issues.push(
          "資產配置顯示全數現金，另有持股揭露。兩份資料可能不同日，待投信確認。",
        );
      else metric("stock", a.stock, a.date);
      sections.push({
        title: "資產配置",
        source: fund!.source,
        date: a.date,
        status:
          verifyCash || [a.stock, a.cash, a.bond, a.other].includes(null)
            ? "partial"
            : "ready",
        text:
          "股票 " +
          pct(a.stock) +
          "、債券 " +
          pct(a.bond) +
          "、現金 " +
          pct(a.cash) +
          "、其他 " +
          pct(a.other) +
          "。",
        note: verifyCash
          ? "全數現金待投信確認，不推論已出清持股。"
          : "配置日與主要持有部位的揭露日可能不同。",
      });
    } else
      sections.push(
        unavailable("資產配置", "Yahoo 股市", "來源未提供可核對的配置。"),
      );
  } else {
    const r = company?.revenue.value,
      e = company?.income.value;
    if (r) {
      const months =
        (Number(today.slice(0, 4)) - Number(r.period.slice(0, 4))) * 12 +
        Number(today.slice(5, 7)) -
        Number(r.period.slice(5, 7));
      const current = months >= 0 && months <= 2;
      if (!current)
        issues.push("月營收期間距今超過兩個月或日期異常，僅列明細。");
      metric("revenue", r.yoyPct, r.period);
      sections.push({
        title: "營收成長",
        date: r.period,
        source: exchange,
        status:
          !current ||
          r.yoyPct === null ||
          r.momPct === null ||
          r.ytdYoyPct === null
            ? "partial"
            : "ready",
        text: "月營收年增 " + pct(r.yoyPct) + "，月增 " + pct(r.momPct) + "。",
        note:
          "累計營收年增 " +
          pct(r.ytdYoyPct) +
          "。年增和去年同月比較，可減少季節性干擾。",
      });
      if (current && r.yoyPct != null && enough && !lag && !brief?.conflict)
        summary +=
          " " +
          r.period +
          " 營收" +
          (r.yoyPct === 0
            ? "與去年同月持平"
            : r.yoyPct > 0
              ? "高於去年同月"
              : "低於去年同月") +
          "。";
    } else
      sections.push(unavailable("營收成長", exchange, "無可核對的月營收。"));
    if (e) {
      metric("eps", e.epsTwd, e.period);
      sections.push({
        title: "累計獲利",
        date: e.period,
        source: exchange,
        status: e.epsTwd === null ? "partial" : "ready",
        text:
          "基本每股盈餘 " +
          text(e.epsTwd, " 元") +
          "。" +
          (e.netMarginPct === null
            ? ""
            : "淨利率 " + pct(e.netMarginPct) + "。"),
        note: "年初至該季累計。比較成長時請對照去年同期，出表日不等於公告日。",
      });
    } else
      sections.push(
        unavailable("累計獲利", exchange, "無可核對的累計損益表。"),
      );
    if (valuation && company) {
      const peers = comparablePeers(company);
      metric("pe", valuation.pe, valuation.date);
      sections.push({
        title: "相對估值",
        date: valuation.date,
        source: exchange,
        status: peers ? "ready" : "partial",
        text:
          "本益比 " +
          text(valuation.pe, " 倍") +
          "，股價淨值比 " +
          text(valuation.pb, " 倍") +
          "。",
        note: peers
          ? "同產業、同月營收規模相近且估值同日的 " +
            peers.count +
            " 家，本益比中位數 " +
            text(peers.median, " 倍") +
            "。產品與成長性可能不同。"
          : "缺少本益比或同日有效同業少於兩家，不作相對比較。",
      });
    } else
      sections.push(
        unavailable("相對估值", exchange, "未取得可核對的估值資料。"),
      );
  }
  const credit = flow?.credit.value;
  if (inst || credit) {
    sections.push({
      title: "單日籌碼",
      date: inst?.date ?? credit!.date,
      source: exchange,
      status:
        inst?.total != null &&
        !inst.mismatch &&
        credit?.margin.current != null &&
        credit.short.current != null
          ? "ready"
          : "partial",
      text: inst?.mismatch
        ? "法人分項與總數不符，不採用合計。"
        : inst
          ? "三大法人淨額 " +
            text(inst.total === null ? null : inst.total / 1000, " 張", 3) +
            "。"
          : "缺少單日法人資料。",
      note: credit
        ? credit.date +
          " 融資餘額 " +
          text(credit.margin.current, " 張", 0) +
          "，融券餘額 " +
          text(credit.short.current, " 張", 0) +
          "。"
        : "缺少資券資料。",
    });
  } else
    sections.push(
      unavailable("單日籌碼", exchange, "法人與資券資料均無法核對。"),
    );
  const t = recent?.totals;
  if (recent && t && recent.rows.length) {
    const first = recent.rows[0]!.date,
      end = recent.rows.at(-1)!.date;
    const overlap = recent.rows.find((r) => r.date === inst?.date);
    const conflict = !!(
      inst &&
      overlap &&
      "total" in overlap &&
      (inst.mismatch ||
        (inst.total !== null &&
          overlap.total !== null &&
          inst.total !== overlap.total))
    );
    const complete =
      recent.rows.length === 5 &&
      t.complete === 5 &&
      t.total !== null &&
      !conflict;
    const date = first + " 至 " + end;
    if (complete) metric("flow", t.total! / 1000, date);
    const aligned =
      complete &&
      end === confirmedDate &&
      !!daily &&
      daily.rows
        .filter((r) => r.final)
        .slice(-5)
        .map((r) => r.date)
        .join() === recent.rows.map((r) => r.date).join();
    if (conflict) issues.push("同日法人來源數字不一致，已停用區間合計。");
    if (aligned && !lag && brief && !brief.conflict && t.total !== 0) {
      const direction = t.total! > 0 ? "買超" : "賣超";
      if (
        inst?.date === confirmedDate &&
        inst?.total != null &&
        inst.total * t.total! < 0
      ) {
        brief.flowNote =
          "法人單日" +
          (inst.total > 0 ? "買超" : "賣超") +
          "，近五日合計卻是" +
          direction +
          "。這一天的交易還沒扭轉五日淨額。";
      } else if (
        (!inst || inst.date !== confirmedDate || inst.total == null) &&
        brief.change != null &&
        brief.change * t.total! < 0
      ) {
        brief.flowNote =
          "單日股價" +
          (brief.change > 0 ? "上漲" : "下跌") +
          "，但法人近五日合計" +
          direction +
          "。這是不同期間的觀察，不能推論法人當天的動向。";
      }
    }
    if (aligned && enough && !lag && !brief?.conflict && t.total !== 0) {
      const buying = t.total! > 0;
      const diverges =
        (buying && daily.trend === "空頭排列") ||
        (!buying && daily.trend === "多頭排列");
      if (diverges)
        watch += " 法人方向和均線排列不同，接下來看兩者是否持續分歧。";
      summary +=
        (diverges ? " 不過，" : " ") +
        "近五筆法人合計" +
        (buying ? "買超 " : "賣超 ") +
        text(Math.abs(t.total!) / 1000, " 張", 3) +
        "。";
    }
    sections.push({
      title: "區間法人",
      date,
      source: "FinMind",
      status: aligned ? "ready" : "partial",
      text:
        "取得 " +
        recent.rows.length +
        " 日，分項完整 " +
        t.complete +
        " 日。" +
        (complete
          ? "三大法人淨額 " + text(t.total! / 1000, " 張", 3) + "。"
          : "未採用五日合計。"),
      note: aligned
        ? "與最後五根完成日線日期相符。區間淨額無法判斷是否每天同方向。"
        : "資料未齊、日期不同或來源矛盾，不與最新日線合併判讀。",
    });
  } else
    sections.push(
      unavailable(
        "區間法人",
        "FinMind",
        recent?.message || "無法取得最近五個有資料日的法人交易。",
      ),
    );
  const markets = (world ?? []).map((m) => ({
    name: m.name,
    date: m.date ?? null,
    price: m.price ?? null,
    change: m.change ?? null,
  }));
  if (!markets.length || markets.some((m) => m.price === null))
    issues.push("部分跨市場報價無法取得。");
  const gaps = sections.filter((s) => s.status !== "ready").map((s) => s.title);
  if (gaps.length) issues.push("需補查或核對　" + gaps.join("、") + "。");
  if (!enough && last) issues.push("均線暖機資料不足，不能判斷完整排列。");
  if (!last && !sections.some((s) => s.status !== "missing"))
    summary = "此標的沒有足夠資料，請核對市場與代號，或稍後重試。";
  return {
    ...stock,
    version: 1,
    brief,
    name:
      company?.name || fund?.name || inst?.name || daily?.name || stock.symbol,
    generatedAt: now.toISOString(),
    confirmedDate,
    count: stats.count,
    firstDate: stats.firstDate,
    metrics,
    summary,
    watch,
    issues,
    sections,
    markets,
    basis:
      "僅日線統計隨期間切換。股價未計含息還原，除權息可能造成缺口。其他資料各按最新可得日期列示。指數為 Yahoo Finance 當地日行情，可能仍在交易。VIX 衡量預期波動，不指示台股方向。本報告為規則計算，未估計勝率或提供買賣指令。",
  };
}
export async function stockCheckup(stock: Selection, review = false) {
  const etf = stock.symbol.startsWith("00");
  const [daily, company, fund, flow, recent, world] = await Promise.all([
    research(stock).catch(() => null),
    etf ? null : companyResearch(stock).catch(() => null),
    etf ? holdings(stock).catch(() => null) : null,
    stockFlows(stock).catch(() => null),
    history({ ...stock, section: "flows", days: "5", quarters: "4" }).catch(
      () => null,
    ),
    globalMarkets(review).catch(() => null),
  ]);
  const report = buildCheckup(stock, {
    daily,
    company,
    fund,
    flow,
    recent,
    world,
  });
  if (review) {
    const days = world?.find((m) => m.code === "^TWII")?.reviewDays ?? [];
    report.reviewDays = days.filter(
      (r) => report.firstDate && r.date >= report.firstDate,
    );
  }
  return report;
}
