import "./overview.css";
import { priceStats, readClose } from "@shared/brief";
import { periods, type Checkup, type Evidence } from "@shared/checkup";
import type { Selection } from "@shared/market";
import {
  IconArrowUpRight,
  IconDownload,
  IconRefresh,
  IconAlertTriangle,
  IconChevronDown,
  IconTargetArrow,
} from "@tabler/icons-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";

import type { Research } from "../../../server/stock/sources";
import { Chart } from "./Chart";
import { download } from "./Checkup";
import { CloseReview } from "./CloseReview";
import { fmt, pct, tone, State, type Open } from "./display";

type Query<T> = {
  data: T | undefined;
  isFetching: boolean;
  isError: boolean;
  refetch: () => unknown;
};

function clue(s: Evidence, d: Checkup) {
  if (s.status === "missing") return s.note;
  const { revenue, flow, eps } = d.metrics;
  switch (s.title) {
    case "營收成長":
      if (revenue)
        return (
          "營收" +
          (revenue.value === 0
            ? "與去年同月相同"
            : "比去年同月" +
              (revenue.value > 0 ? "多 " : "少 ") +
              fmt(Math.abs(revenue.value)) +
              "%")
        );
      break;
    case "累計獲利":
      if (eps)
        return (
          "年初到這一季，每股" +
          (eps.value < 0 ? "虧損 " : eps.value > 0 ? "賺了 " : "損益為 ") +
          fmt(Math.abs(eps.value)) +
          " 元"
        );
      break;
    case "資產配置":
      if (s.status !== "ready") return "配置資料待核對，暫不判讀";
      break;
    case "區間法人":
      if (s.status !== "ready" || !flow)
        return "資料未齊或日期、數字不一致，暫不合併判讀";
      return flowText(flow.value);
  }
  return s.text;
}
function flowText(n: number) {
  return n === 0
    ? "買賣相抵"
    : (n > 0 ? "買超 " : "賣超 ") +
        fmt(Math.abs(n), Number.isInteger(n) ? 0 : 3) +
        " 張";
}
function EvidenceRows({ report: d }: { report: Checkup }) {
  return (
    <>
      {d.sections.map((s) => {
        const line = clue(s, d);
        return (
          <details key={s.title}>
            <summary>
              <strong>{s.title}</strong>
              <span>{line}</span>
              <small>{s.date}</small>
              <IconChevronDown size={17} />
            </summary>
            <div>
              {line !== s.text && s.status !== "missing" && <p>{s.text}</p>}
              {line !== s.note && <p>{s.note}</p>}
              <small>
                {s.source}　·　{s.date}　·　
                {s.status === "ready"
                  ? "資料可用"
                  : s.status === "missing"
                    ? "查無可用資料"
                    : "需核對"}
              </small>
            </div>
          </details>
        );
      })}
    </>
  );
}
export function Overview({
  stock,
  daily,
  report,
  open,
  links,
}: {
  stock: Selection;
  daily: Query<Research>;
  report: Query<Checkup>;
  open: Open;
  links: ReactNode;
}) {
  const [simple, setSimple] = useState(true);
  const data = daily.data,
    d = report.data;
  const last = data?.confirmed,
    stats = priceStats(data?.rows ?? []);
  const mismatch = !!(
    d &&
    data &&
    (d.confirmedDate !== (last?.date ?? null) ||
      d.count !== stats.count ||
      d.firstDate !== stats.firstDate ||
      d.metrics.close?.value !== last?.close)
  );
  const brief =
    mismatch || !d ? readClose(data?.rows ?? [], data?.listing) : d.brief;
  const benchmark = brief?.benchmark;
  const flow =
    !mismatch &&
    d?.sections.some((s) => s.title === "區間法人" && s.status === "ready")
      ? d.metrics.flow
      : null;
  const etf = stock.symbol.startsWith("00");
  const busy = daily.isFetching || report.isFetching;
  const loading = !d && !report.isError;
  const issues = Array.from(
    new Set([
      ...(daily.isError || report.isError
        ? ["部分查詢失敗，已取得的資料可能尚未更新。"]
        : []),
      ...(mismatch
        ? ["圖表與報告的完成日線不同步，已暫停跨來源比較，請重新查詢。"]
        : []),
      ...(!data?.latest?.final && data
        ? ["最新一根日 K 尚未完成，收盤與區間統計均已排除。"]
        : []),
      ...(brief?.issues ?? []),
      ...(d?.issues ?? []),
    ]),
  );
  const refresh = () => {
    void daily.refetch();
    void report.refetch();
  };
  const day = data ? last?.date : d?.confirmedDate;
  const close = data ? last?.close : d?.metrics.close?.value;
  const dateRange = data ? stats : d;
  const view = periods[stock.period];
  return (
    <div className="brief">
      <div className="brief-tools">
        {links}
        <button
          className="coach-btn"
          onClick={refresh}
          disabled={busy}
          aria-label="重新查詢"
        >
          <IconRefresh size={17} className={busy ? "animate-spin" : ""} />
          更新
        </button>
      </div>
      <section className="coach-panel brief-top">
        <div className="brief-line">
          <div className="brief-name">
            <strong>{data?.name ?? d?.name ?? stock.symbol}</strong>
            <span>
              {stock.symbol} · {stock.market === "TWSE" ? "上市" : "上櫃"}
              {etf ? " ETF" : ""}
            </span>
          </div>
          <small>
            {day ? day + " 收盤" : "等待完成日線"}　·　{view} ·{" "}
            {dateRange?.count ?? "—"} 筆
          </small>
        </div>
        <div className="brief-line brief-lead">
          <h2>
            {brief
              ? brief.headline.split("，").map((part, i) => (
                  <span key={i}>
                    {part}
                    {i < brief.headline.split("，").length - 1 ? "，" : ""}
                  </span>
                ))
              : busy
                ? "正在整理收盤資料…"
                : "目前沒有可判讀的完成日線"}
          </h2>
          {close != null && (
            <div className="brief-price">
              {fmt(close)}
              <strong className={tone(brief?.change)}>
                {pct(brief?.change)}
              </strong>
            </div>
          )}
        </div>
        {brief && (
          <p>
            {brief.explain} {brief.flowNote}
          </p>
        )}
        <div className="brief-stats">
          <div>
            <small>區間價格漲跌 · {view}</small>
            <b className={tone(data ? stats.change : d?.metrics.change?.value)}>
              {pct(data ? stats.change : d?.metrics.change?.value)}
            </b>
          </div>
          <div>
            <small>對照加權指數 {benchmark ? pct(benchmark.change) : ""}</small>
            <b>
              {benchmark
                ? Math.abs(benchmark.relative) < 0.005
                  ? "漲跌幅相近"
                  : (benchmark.relative > 0 ? "領先 " : "落後 ") +
                    fmt(Math.abs(benchmark.relative)) +
                    " 個百分點"
                : loading
                  ? "比對中…"
                  : "暫不比較"}
            </b>
          </div>
          <div>
            <small>三大法人 · 近 5 日合計</small>
            <b className={tone(flow?.value)}>
              {flow ? flowText(flow.value) : loading ? "查詢中…" : "待核對"}
            </b>
          </div>
        </div>
        {issues.length > 0 && (
          <details className="brief-alert">
            <summary>
              <IconAlertTriangle size={16} />
              {issues.length} 項待核對　<span>{issues[0]?.split("。")[0]}</span>
              <IconChevronDown size={16} />
            </summary>
            <ul>
              {issues.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </details>
        )}
        {data?.latest && !data.latest.final && (
          <small>
            {data.latest.date} 形成中　{fmt(data.latest.close)} 元，僅於日 K
            顯示
          </small>
        )}
      </section>
      <div className="brief-grid">
        <section className="coach-panel candles">
          <div className="brief-line">
            <h3>價格走勢</h3>
            <div className="seg">
              {["收盤與月線", "日 K 與指標"].map((title, i) => (
                <button
                  key={title}
                  aria-pressed={simple === (i === 0)}
                  onClick={() => setSimple(i === 0)}
                >
                  {title}
                </button>
              ))}
            </div>
          </div>
          {data ? (
            <>
              <Chart data={data} simple={simple} />
              {!simple && (
                <div className="brief-tech">
                  {data.trend}　RSI 14　{fmt(last?.rsi)}　20 日高低　
                  {fmt(data.range20?.high)} ／ {fmt(data.range20?.low)}　
                  {data.events.at(-1)?.date}{" "}
                  {data.events.at(-1)?.signal ?? "無已確認交叉"}
                </div>
              )}
            </>
          ) : (
            <State query={daily} />
          )}
        </section>
        <aside className="coach-panel brief-next">
          <h3>
            <IconTargetArrow size={21} />
            下次收盤看什麼？
          </h3>
          <div>
            <b>01　{brief && !brief.conflict ? "股價和月線" : "先核對資料"}</b>
            <p>
              {brief?.watch ?? "等完成日線更新，再看收盤與 20 日均價的距離。"}
            </p>
          </div>
          <div>
            <b>
              02　{brief && !brief.conflict ? "短期均價方向" : "確認交易日"}
            </b>
            <p>
              {brief?.second ?? "收盤日與指數資料要對齊，才有辦法比較強弱。"}
            </p>
          </div>
          <button onClick={() => open({}, "strategy")}>
            驗證交叉策略 <IconArrowUpRight size={16} />
          </button>
        </aside>
      </div>
      <CloseReview
        stock={stock}
        rows={data?.rows ?? []}
        report={data ? d : undefined}
        blocked={mismatch || daily.isError || report.isError}
        open={open}
      />
      <section className="coach-panel brief-evidence">
        <div className="brief-line">
          <h3>解讀依據</h3>
          <div className="coach-row">
            <Link
              className="coach-btn"
              to={
                "/home?" +
                new URLSearchParams({
                  ...stock,
                  tab: "company",
                  report: "news",
                })
              }
            >
              相關新聞
            </Link>
            <button className="coach-btn" onClick={() => open({}, "global")}>
              全球市場
            </button>
            {d && !mismatch && (
              <button className="coach-btn" onClick={() => download(d, "md")}>
                <IconDownload size={16} />
                下載報告
              </button>
            )}
          </div>
        </div>
        <p>
          期間只影響日線。展開查看{etf ? "基金持股與配置" : "營收、獲利與估值"}
          、法人交易的日期及來源。
          {etf || stock.market === "TPEX" ? "加權指數僅作上市市場參考。" : ""}
        </p>
        {d ? <EvidenceRows report={d} /> : <State query={report} />}
      </section>
      <small>
        {data?.source ?? "日線"}　{dateRange?.firstDate} 至 {day}
        　·　價格未還原除權息，漲跌不含配息。
        {data &&
          "接收於 " +
            new Date(data.receivedAt).toLocaleString("zh-TW", {
              timeZone: "Asia/Taipei",
            })}
      </small>
    </div>
  );
}
