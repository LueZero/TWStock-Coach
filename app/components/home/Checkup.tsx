import { useActionQuery } from "@agent-native/core/client/hooks";
import {
  comparisons,
  measures,
  numberText,
  periods,
  readSnapshot,
  reportMarkdown,
  type Checkup,
  type Snapshot,
} from "@shared/checkup";
import { taipei } from "@shared/intraday";
import { period, type Selection } from "@shared/market";
import { IconDownload, IconFileImport, IconRefresh } from "@tabler/icons-react";
import { useState } from "react";
import { useSearchParams } from "react-router";

import { State, defaults, tone, pct } from "./display";

const stamp = (s: string) =>
  taipei(Date.parse(s)).slice(0, 19).replace("T", " ");
export function download(data: Checkup, format: "md" | "json") {
  const { reviewDays: _, ...snapshot } = data;
  const name =
    [
      data.market,
      data.symbol,
      data.period,
      stamp(data.generatedAt).replace(/[: ]/g, "-"),
    ].join("_") +
    "." +
    format;
  downloadText(
    format === "json"
      ? JSON.stringify(snapshot, null, 2)
      : reportMarkdown(data),
    name,
    format === "json" ? "application/json" : "text/markdown;charset=utf-8",
  );
}
export function downloadText(content: string, name: string, type: string) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([content], { type }));
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

function Tracking({ report }: { report: Checkup }) {
  const [prior, setPrior] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const rows = prior ? comparisons(report, prior) : [];
  async function load(file: File) {
    setPrior(null);
    setError("");
    if (file.size > 256 * 1024) {
      setError("請選擇 256 KB 以內的健診 JSON。");
      return;
    }
    try {
      setPrior(readSnapshot(await file.text(), report));
    } catch (e) {
      setError(e instanceof Error ? e.message : "無法讀取檔案。");
    }
  }
  return (
    <section className="coach-panel review-save">
      <div className="coach-title">
        <div>
          <h3>研究紀錄</h3>
          <p>
            下載文字報告供閱讀，或保存
            JSON。日後可在此比較同一檔、同一期間的紀錄。檔案只在本機讀取。
          </p>
        </div>
        <div className="coach-row">
          <button className="coach-btn" onClick={() => download(report, "md")}>
            <IconDownload size={16} />
            下載 Markdown
          </button>
          <button
            className="coach-btn"
            onClick={() => download(report, "json")}
          >
            <IconDownload size={16} />
            儲存 JSON
          </button>
          <label className="coach-btn">
            <IconFileImport size={16} />
            匯入舊紀錄
            <input
              className="sr-only"
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void load(file);
              }}
            />
          </label>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {prior && (
        <div className="review-compare">
          <div className="coach-title">
            <strong>與 {stamp(prior.generatedAt)} 的紀錄比較</strong>
            <button className="coach-btn" onClick={() => setPrior(null)}>
              關閉比較
            </button>
          </div>
          {rows.length ? (
            <>
              <div className="coach-table">
                <table>
                  <thead>
                    <tr>
                      <th>項目</th>
                      <th>舊紀錄</th>
                      <th>本次</th>
                      <th>差值</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const digits = row.key === "flow" ? 3 : 2;
                      return (
                        <tr key={row.key}>
                          <td>{row.title}</td>
                          {[row.before, row.now].map((item, i) => (
                            <td key={i}>
                              {numberText(item.value, digits)}
                              {row.unit}
                              <small>{item.date}</small>
                            </td>
                          ))}
                          <td>
                            {numberText(row.delta, digits)}
                            {row.deltaUnit}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <small>
                僅列兩份都有的數值。各期起訖可能不同，差值為本次減舊紀錄。累計
                EPS 只比較相同季別。
              </small>
            </>
          ) : (
            <p>兩份紀錄沒有共同的有效數值。</p>
          )}
        </div>
      )}
    </section>
  );
}

export function CheckupPanel({ stock }: { stock: Selection }) {
  const [params, set] = useSearchParams();
  const query = useActionQuery<Checkup>(
    "stock-checkup",
    { ...stock },
    { ...defaults, method: "POST", retry: false },
  );
  const d = query.data;
  return (
    <div className="checkup">
      <section className="coach-panel review-first">
        <div className="coach-title">
          <h3>{d?.name ?? stock.symbol} · 綜合健診</h3>
          <div className="coach-row">
            <div className="seg" aria-label="日線期間">
              {period.options.map((p) => (
                <button
                  key={p}
                  aria-pressed={stock.period === p}
                  onClick={() => {
                    const next = new URLSearchParams(params);
                    next.set("period", p);
                    set(next);
                  }}
                >
                  {periods[p]}
                </button>
              ))}
            </div>
            <button
              className="coach-btn"
              aria-label="重新查詢健診"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <IconRefresh size={16} />
            </button>
          </div>
        </div>
        {!d ? (
          <State query={query} />
        ) : (
          <>
            {query.isError && (
              <p role="alert">更新失敗，以下為上次的健診紀錄。</p>
            )}
            <small>
              完成日線　{d.firstDate ?? "—"} 至 {d.confirmedDate ?? "—"} ·{" "}
              {d.count} 筆　／　產生於 {stamp(d.generatedAt)} 台北時間
            </small>
            <div className="review-summary">{d.summary}</div>
            <p>{d.watch}</p>
            <div className="stock-facts">
              {(["close", "change", "drawdown", "rsi"] as const).map((k) => {
                const value = d.metrics[k]?.value;
                return (
                  <div key={k}>
                    <small>{measures[k][0]}</small>
                    <b
                      className={
                        k === "change" || k === "drawdown" ? tone(value) : ""
                      }
                    >
                      {value === undefined
                        ? "—"
                        : numberText(value) + measures[k][1]}
                    </b>
                  </div>
                );
              })}
            </div>
            {!!d.issues.length && (
              <ul className="review-issues" role="status">
                {d.issues.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            )}
            <small>
              期間僅調整日線統計，其他項目採各自最新可得資料。健診按規則計算，未使用模型額度。
            </small>
          </>
        )}
      </section>
      {d && (
        <>
          <Tracking report={d} />
          <div className="review-grid">
            {d.sections.map((s) => (
              <section key={s.title} className="coach-panel">
                <div className="coach-title">
                  <h3>{s.title}</h3>
                  <small data-quality={s.status}>
                    {s.status === "ready"
                      ? ""
                      : s.status === "partial"
                        ? "需核對 · "
                        : "缺資料 · "}
                    {s.source}
                  </small>
                </div>
                <small>{s.date}</small>
                <strong>{s.text}</strong>
                <p>{s.note}</p>
              </section>
            ))}
          </div>
          <section className="coach-panel">
            <div className="coach-title">
              <h3>跨市場背景</h3>
              <small>當地資料日 · Yahoo Finance</small>
            </div>
            <div className="review-world">
              {d.markets.map((m) => (
                <div key={m.name}>
                  <small>{m.name}</small>
                  <b>{numberText(m.price)}</b>
                  <span
                    className={
                      m.name.startsWith("VIX") ? "vol" : tone(m.change)
                    }
                  >
                    {pct(m.change)}
                  </span>
                  <small>{m.date ?? "—"}</small>
                </div>
              ))}
            </div>
            <p>{d.basis}</p>
          </section>
        </>
      )}
    </div>
  );
}
