import { useActionQuery } from "@agent-native/core/client/hooks";
import { dateIssue, shift, feedKind, type Coverage } from "@shared/coverage";
import { taipei } from "@shared/intraday";
import type { Selection } from "@shared/market";
import { useState } from "react";
import { useSearchParams } from "react-router";

import type { Holdings } from "../../../server/stock/holdings";
import type { NewsReport } from "../../../server/stock/news";
import { State, defaults, fmt, type Open } from "./display";

const percent = (v: number | null) => (v === null ? "—" : fmt(v) + "%");
const allocationKeys = {
  stock: "股票",
  bond: "債券",
  cash: "現金",
  other: "其他",
} as const;
const received = (d: string | null) =>
  d ? taipei(Date.parse(d)).slice(0, 16).replace("T", " ") : "—";

export function ETFPanel({ stock, open }: { stock: Selection; open: Open }) {
  const { market, symbol } = stock;
  const query = useActionQuery<Holdings>(
    "etf-holdings",
    { market, symbol },
    { ...defaults, method: "POST" },
  );
  const d = query.data;
  if (!d) return <State query={query} />;
  const asset = d.allocation;
  return (
    <section className="coach-panel etf-panel">
      <div className="coach-title">
        <h3>{d.name ?? symbol} · 主要持有部位</h3>
        <div className="coach-row">
          <a
            className="coach-config"
            href={d.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Yahoo 股市 ↗
          </a>
          <button
            className="coach-btn"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            重新查詢
          </button>
        </div>
      </div>
      {query.isError && <p role="alert">更新失敗，以下為上次成功資料。</p>}
      {d.message && <p role="status">{d.message}</p>}
      {d.rows.length > 0 && (
        <>
          <div className="fund-summary">
            <div>
              <small>已列 {d.rows.length} 筆合計</small>
              <b>{percent(d.total)}</b>
            </div>
            <div>
              持股資料日 <strong>{d.date}</strong>
              <small>最多列前十大部位，未列不代表未持有。</small>
            </div>
          </div>
          <ol className="holding-list">
            {d.rows.map((r) => (
              <li key={r.rank}>
                <small>{String(r.rank).padStart(2, "0")}</small>
                <div>
                  {r.target ? (
                    <button
                      onClick={() => open(r.target!, "company")}
                      title={"查看 " + r.name + " 個股研究"}
                    >
                      {r.name} ↗
                    </button>
                  ) : (
                    r.name
                  )}
                  <small>{r.target?.symbol ?? r.ticker}</small>
                </div>
                <span aria-hidden="true">
                  {r.weight !== null && <i style={{ width: r.weight + "%" }} />}
                </span>
                <b>{percent(r.weight)}</b>
              </li>
            ))}
          </ol>
        </>
      )}
      {asset && (
        <>
          <div className="coach-title">
            <h3>資產配置</h3>
            <small>配置資料日 {asset.date}</small>
          </div>
          <div className="stock-facts">
            {(
              Object.keys(allocationKeys) as Array<keyof typeof allocationKeys>
            ).map((k) => (
              <div key={k}>
                <small>{allocationKeys[k]}</small>
                <b>{percent(asset[k])}</b>
              </div>
            ))}
          </div>
        </>
      )}
      {d.receivedAt && (
        <small>
          {d.source} · {received(d.receivedAt)}{" "}
          接收。各表更新頻率不同，權重請以投信公告為準。
        </small>
      )}
    </section>
  );
}
const labels = { media: "媒體", community: "社群", all: "全部" } as const;
type NewsView = Extract<Coverage, { report: "news" }>;
export function NewsPanel({
  stock,
  view,
}: {
  stock: Selection;
  view: NewsView;
}) {
  const [params, set] = useSearchParams();
  const today = taipei(Date.now()).slice(0, 10);
  const [from, start] = useState(view.from),
    [to, end] = useState(view.to);
  const problem = dateIssue(from, to, today);
  const initialProblem = dateIssue(view.from, view.to, today);
  const { market, symbol } = stock;
  const query = useActionQuery<NewsReport>(
    "stock-news",
    {
      market,
      symbol,
      from: view.from,
      to: view.to,
      kind: view.kind,
      limit: 60,
    },
    { ...defaults, enabled: !initialProblem, method: "POST" },
  );
  function apply(first: string, last: string, kind = view.kind) {
    const next = new URLSearchParams(params);
    next.set("from", first);
    next.set("to", last);
    next.set("kind", kind);
    set(next);
    start(first);
    end(last);
  }
  const d = query.data;
  return (
    <section className="coach-panel news-panel">
      <div className="coach-title">
        <h3>{d?.name ?? symbol} · 相關新聞</h3>
        <div className="seg">
          {[1, 3, 7].map((n) => (
            <button
              key={n}
              aria-pressed={
                view.from === shift(today, 1 - n) && view.to === today
              }
              onClick={() => apply(shift(today, 1 - n), today)}
            >
              {n === 1 ? "今天" : "近 " + n + " 天"}
            </button>
          ))}
        </div>
      </div>
      <form
        className="coach-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (!problem) apply(from, to);
        }}
      >
        <label>
          新聞起日
          <input
            type="date"
            value={from}
            max={today}
            required
            onChange={(e) => start(e.target.value)}
          />
        </label>
        <label>
          新聞迄日
          <input
            type="date"
            value={to}
            max={today}
            required
            onChange={(e) => end(e.target.value)}
          />
        </label>
        <button className="coach-btn" disabled={!!problem}>
          套用區間
        </button>
        <small>台北時間 · 最多 7 天</small>
      </form>
      {problem && <p role="alert">{problem}</p>}
      <div className="coach-title">
        <div className="seg">
          {feedKind.options.map((k) => (
            <button
              key={k}
              disabled={!!initialProblem}
              aria-pressed={view.kind === k}
              onClick={() => apply(view.from, view.to, k)}
            >
              {labels[k]}
            </button>
          ))}
        </div>
        <button
          className="coach-btn"
          disabled={!!initialProblem || query.isFetching}
          onClick={() => void query.refetch()}
        >
          重新查詢
        </button>
      </div>
      {!initialProblem &&
        (!d ? (
          <State query={query} />
        ) : (
          <>
            <small>
              {d.from} — {d.to} · {labels[d.kind]} ·{" "}
              {d.rows.length === d.total
                ? d.total + " 則"
                : "最新 " + d.rows.length + " / " + d.total + " 則"}
            </small>
            {(query.isError || d.message) && (
              <p role="status">
                {query.isError ? "更新失敗，以下為先前結果。" : d.message}
                {d.failedDaysUTC.length > 0 &&
                  " 缺少 UTC 索引日 " + d.failedDaysUTC.join("、")}
                {d.discarded > 0 && " 略過 " + d.discarded + " 筆。"}
              </p>
            )}
            <ol className="news-list">
              {d.rows.map((row) => (
                <li key={row.url}>
                  <time dateTime={row.publishedAt}>
                    {row.publishedAt.slice(5, 10)}　
                    {row.publishedAt.slice(11, 16)}
                  </time>
                  <div>
                    <small>
                      {labels[row.kind]} · {row.source}
                    </small>
                    <a
                      href={row.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                    >
                      {row.title} ↗
                    </a>
                  </div>
                </li>
              ))}
            </ol>
            <small>
              {d.source}
              {d.receivedAt && " · " + received(d.receivedAt) + " 接收"}
              。依代號索引，分類與時間可能有誤，請以原文為準。
            </small>
          </>
        ))}
    </section>
  );
}
