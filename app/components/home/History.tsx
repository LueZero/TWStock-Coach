import { useActionQuery } from "@agent-native/core/client/hooks";
import { coverageView } from "@shared/coverage";
import {
  historyView,
  sections,
  quarterCount,
  tradingDays,
  reportType,
  type Section,
  type HistoryView,
} from "@shared/history";
import type { Selection } from "@shared/market";
import { useState } from "react";
import { useSearchParams } from "react-router";

import type { HistoryReport } from "../../../server/stock/history";
import { State, defaults, fmt, tone } from "./display";

type Column = {
  key: string;
  title: string;
  unit: "元" | "億元" | "張" | "%";
  signed?: boolean;
};
const columns: Record<Section, Column[]> = {
  income: [
    { key: "eps", title: "每股盈餘", unit: "元", signed: true },
    { key: "revenue", title: "營業收入／淨收益", unit: "億元" },
    { key: "net", title: "稅後淨利", unit: "億元", signed: true },
  ],
  balance: [
    { key: "debtPct", title: "負債比率", unit: "%" },
    { key: "assets", title: "總資產", unit: "億元" },
    { key: "debt", title: "總負債", unit: "億元" },
    { key: "equity", title: "權益", unit: "億元" },
  ],
  cash: [
    { key: "quarterOperating", title: "單季營業", unit: "億元", signed: true },
    { key: "operating", title: "累計營業", unit: "億元", signed: true },
    { key: "investing", title: "累計投資", unit: "億元", signed: true },
    { key: "financing", title: "累計籌資", unit: "億元", signed: true },
  ],
  flows: [
    { key: "total", title: "三大法人", unit: "張", signed: true },
    { key: "foreign", title: "外陸資", unit: "張", signed: true },
    { key: "trust", title: "投信", unit: "張", signed: true },
    { key: "dealer", title: "自營商", unit: "張", signed: true },
  ],
};
const hints: Record<Section, string> = {
  income:
    "看同季每股盈餘與收入是否一起成長，季節性可能影響相鄰季度。金融業收入可能為淨收益。",
  balance: "各季末負債占總資產的比例。金融業資產結構特殊，宜與同業比較。",
  cash: "單季營業現金流為本季累計減同年上季累計，第一季直接取值。沒有前季時留白。投資流出可能包含擴廠。",
  flows:
    "外陸資不含外資自營商，自營商含自行買賣和避險。某日缺任一分項，該日及全區間的合計都留白。",
};
function val(row: object, column: Column) {
  const n = (row as Record<string, unknown>)[column.key];
  return typeof n === "number"
    ? n / (column.unit === "億元" ? 1e8 : column.unit === "張" ? 1000 : 1)
    : null;
}
function amount(n: number | null, column: Column) {
  if (n === null) return "—";
  return column.unit === "張"
    ? n.toLocaleString("zh-TW", { maximumFractionDigits: 3 })
    : fmt(n);
}
export function HistoryNav({ symbol }: { symbol: string }) {
  const [params, set] = useSearchParams();
  const section = historyView(params)?.section ?? coverageView(params)?.report;
  return (
    <div className="coach-row history-nav" aria-label="研究資料">
      {(
        [
          "snapshot",
          "checkup",
          ...reportType.options,
          "holdings",
          "news",
        ] as const
      )
        .filter((k) =>
          symbol.startsWith("00")
            ? ["snapshot", "checkup", "holdings", "flows", "news"].includes(k)
            : k !== "holdings",
        )
        .map((k) => (
          <button
            key={k}
            className="coach-btn"
            aria-pressed={k === (section ?? "snapshot")}
            onClick={() => {
              const p = new URLSearchParams(params);
              if (k === "snapshot") p.delete("report");
              else p.set("report", k);
              set(p);
            }}
          >
            {k === "snapshot"
              ? "最新快照"
              : k === "checkup"
                ? "綜合健診"
                : k === "news"
                  ? "相關新聞"
                  : k === "holdings"
                    ? "ETF 持股"
                    : sections[k]}
          </button>
        ))}
    </div>
  );
}
export function HistoryPanel({
  stock,
  view,
}: {
  stock: Selection;
  view: HistoryView;
}) {
  const [params, set] = useSearchParams();
  const { section, days, quarters } = view;
  const query = useActionQuery<HistoryReport>(
    "stock-history",
    { market: stock.market, symbol: stock.symbol, section, days, quarters },
    { ...defaults, method: "POST" },
  );
  const d = query.data;
  const [metric, select] = useState(0);
  const [chosen, choose] = useState("");
  const flow = section === "flows";
  const list = columns[section],
    column = list[metric] ?? list[0]!;
  const rows = d?.rows ?? [];
  const points = rows.map((r) => ({
    date: r.date,
    label: "period" in r ? r.period : r.date.slice(5),
    n: val(r, column),
  }));
  const current = points.find((p) => p.date === chosen) ?? points.at(-1);
  const max = Math.max(0.000001, ...points.map((p) => Math.abs(p.n ?? 0)));
  const totals = d?.totals;
  const hasNegative = points.some((p) => p.n !== null && p.n < 0);
  const height = hasNegative ? 50 : 100;
  return (
    <section className="coach-panel history-panel">
      <div className="coach-title">
        <h3>
          {d && "name" in d && d.name ? d.name + " · " : ""}
          {sections[section]}{" "}
          <small>
            {rows.length > 0
              ? rows[0]!.date +
                " — " +
                rows.at(-1)!.date +
                " · " +
                rows.length +
                (flow ? " 日" : " 季")
              : ""}
          </small>
        </h3>
        <div className="seg">
          {(flow ? tradingDays.options : quarterCount.options).map((t) => (
            <button
              key={t}
              aria-pressed={(flow ? days : quarters) === t}
              onClick={() => {
                const p = new URLSearchParams(params);
                p.set(flow ? "days" : "quarters", t);
                set(p);
              }}
            >
              近 {t} {flow ? "日" : "季"}
            </button>
          ))}
        </div>
      </div>
      {!d ? (
        <State query={query} />
      ) : d.status !== "ready" ? (
        <p role="status">
          {d.message}{" "}
          <button className="coach-btn" onClick={() => void query.refetch()}>
            重試
          </button>
        </p>
      ) : (
        <>
          {(d.message || query.isError) && (
            <p role="alert">
              {d.message} {query.isError ? "更新失敗，以下為先前資料。" : ""}
            </p>
          )}
          {totals && (
            <div className="stock-facts">
              {list.map((c) => (
                <div key={c.key}>
                  <small>{c.title}淨額（張）</small>
                  <b className={tone(val(totals, c))}>
                    {amount(val(totals, c), c)}
                  </b>
                </div>
              ))}
            </div>
          )}
          <div className="coach-row history-pick">
            {list.map((c, i) => (
              <button
                key={c.key}
                aria-pressed={i === metric}
                onClick={() => select(i)}
              >
                {c.title}
              </button>
            ))}
            <small>單位 · {column.unit}</small>
          </div>
          {current && (
            <div className="coach-row history-value">
              <span>
                {flow ? current.date : current.label} · {column.title}
              </span>
              <b className={column.signed ? tone(current.n) : ""}>
                {amount(current.n, column)}{" "}
                {current.n === null ? "" : column.unit}
              </b>
              <button
                className="coach-btn"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                重新查詢
              </button>
            </div>
          )}
          {points.every((p) => p.n === null) ? (
            <p>這份資料未提供此欄位，可切換其他指標。</p>
          ) : (
            <div
              className="history-bars"
              aria-label={column.title + "歷史趨勢"}
              role="group"
            >
              {points.map(({ date, label, n }, i) => (
                <button
                  key={date}
                  aria-pressed={current?.date === date}
                  onClick={() => choose(date)}
                  aria-label={
                    date +
                    " " +
                    column.title +
                    " " +
                    amount(n, column) +
                    column.unit
                  }
                  title={
                    date +
                    "　" +
                    column.title +
                    " " +
                    amount(n, column) +
                    column.unit
                  }
                >
                  <span
                    className="bar-range"
                    style={{ backgroundPosition: "0 " + height + "%" }}
                  >
                    {n === null ? (
                      <span>—</span>
                    ) : (
                      <i
                        className={column.signed ? tone(n) : ""}
                        style={{
                          height:
                            Math.max(
                              n === 0 ? 0 : 0.8,
                              (Math.abs(n) * height) / max,
                            ) + "%",
                          bottom: n >= 0 ? 100 - height + "%" : undefined,
                          top: n < 0 ? height + "%" : undefined,
                        }}
                      />
                    )}
                  </span>
                  <small>
                    {(points.length - 1 - i) %
                      Math.ceil(points.length / (flow ? 5 : 4)) ===
                    0
                      ? label
                      : null}
                  </small>
                </button>
              ))}
            </div>
          )}
          <p>
            {hints[section]}
            {flow && totals
              ? " 已取得 " +
                rows.length +
                " 個有資料日，分項完整 " +
                totals.complete +
                " 日，可能缺交易日。"
              : ""}
          </p>
          <div className="coach-table">
            <table>
              <thead>
                <tr>
                  <th>{flow ? "交易日期" : "財報季度"}</th>
                  {list.map((c) => (
                    <th key={c.key}>
                      {c.title}（{c.unit}）
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((r) => (
                  <tr
                    key={r.date}
                    aria-current={current?.date === r.date ? "true" : undefined}
                  >
                    <td>{"period" in r ? r.period : r.date}</td>
                    {list.map((c) => (
                      <td
                        key={c.key}
                        className={c.signed ? tone(val(r, c)) : ""}
                      >
                        {amount(val(r, c), c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            {d.source} ·{" "}
            {d.receivedAt &&
              new Date(d.receivedAt).toLocaleString("zh-TW", {
                timeZone: "Asia/Taipei",
              })}{" "}
            接收。{flow ? "每張以 1,000 股換算。" : "期末日期不等於公告日期。"}
          </small>
        </>
      )}
    </section>
  );
}
