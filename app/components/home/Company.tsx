import { useActionQuery } from "@agent-native/core/client/hooks";
import type { Coverage } from "@shared/coverage";
import type { HistoryView } from "@shared/history";
import { ticker, type Selection } from "@shared/market";
import { IconArrowLeft, IconRefresh } from "@tabler/icons-react";
import { useState, type ReactNode } from "react";

import type { CompanyReport } from "../../../server/stock/company";
import type { FlowReport } from "../../../server/stock/flows";
import { CheckupPanel } from "./Checkup";
import { ETFPanel, NewsPanel } from "./Coverage";
import { defaults, fmt, pct, State, tone, type Open } from "./display";
import { HistoryNav, HistoryPanel } from "./History";

type Part = { status: string; source: string; receivedAt: string | null };
function Source({ part, children }: { part: Part; children: ReactNode }) {
  if (part.status === "notApplicable") return <p>本商品不套用公司財報。</p>;
  return (
    <div className="report-source">
      <a
        href={part.source}
        target="_blank"
        rel="noopener noreferrer"
        title={
          part.receivedAt
            ? "接收時間 " +
              new Date(part.receivedAt).toLocaleString("zh-TW", {
                timeZone: "Asia/Taipei",
              })
            : "開啟原始資料"
        }
      >
        {children} ↗
      </a>
      {part.status !== "ready" && (
        <p role="status">
          {part.status === "missing"
            ? "這份資料未列此代號，無法判定數值。"
            : "目前無法讀取或解析來源，請稍後重試。"}
        </p>
      )}
    </div>
  );
}
function Money({ n }: { n?: number | null }) {
  return <>{n == null ? "—" : fmt(n / 100000) + " 億"}</>;
}
function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl>
      {rows.map(([label, v]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
function value(n?: number | null, unit = "") {
  return n == null ? "—" : fmt(n) + unit;
}
function growth(n?: number | null) {
  return <span className={tone(n)}>{pct(n)}</span>;
}
function Financials({ report: r }: { report: CompanyReport }) {
  const m = r.revenue.value,
    i = r.income.value,
    v = r.valuation.value;
  return (
    <div className="metrics-grid">
      <article className="coach-panel">
        <h3>月營收</h3>
        <Source part={r.revenue}>{m?.period ?? "營收彙總表"}</Source>
        {m && (
          <>
            <h2>
              <Money n={m.revenueThousands} />
            </h2>
            <Facts
              rows={[
                ["年增率", growth(m.yoyPct)],
                ["月增率", growth(m.momPct)],
                ["累計年增", growth(m.ytdYoyPct)],
              ]}
            />
            <p>
              去年同月 <Money n={m.lastYearThousands} />
              ，上月 <Money n={m.previousThousands} />
              。留意營收和獲利的期間差異。
            </p>
          </>
        )}
      </article>
      <article className="coach-panel">
        <h3>獲利能力</h3>
        <Source part={r.income}>{i?.period ?? "綜合損益表"}</Source>
        {i && (
          <>
            <h2>
              EPS{" "}
              <span className={tone(i.epsTwd)}>{value(i.epsTwd, " 元")}</span>
            </h2>
            <Facts
              rows={[
                ["稅後淨利", <Money n={i.netThousands} />],
                ...(i.category === "一般業"
                  ? ([
                      ["毛利率", value(i.grossMarginPct, "%")],
                      ["營業利益率", value(i.operatingMarginPct, "%")],
                      ["淨利率", value(i.netMarginPct, "%")],
                    ] as [string, string][])
                  : []),
              ]}
            />
            <p>
              {i.category} · 基本每股盈餘自年初累計至當季。
              {i.category !== "一般業" && "不套用一般業利潤率。"}
            </p>
          </>
        )}
      </article>
      <article className="coach-panel">
        <h3>市場估值</h3>
        <Source part={r.valuation}>{v?.date ?? "估值日報"}</Source>
        {v && (
          <>
            <h2>本益比 {value(v.pe, " 倍")}</h2>
            <Facts
              rows={[
                ["股價淨值比", value(v.pb, " 倍")],
                ["殖利率", value(v.yieldPct, "%")],
              ]}
            />
            <p>
              {v.pe === null
                ? "本益比無有效值，請先確認獲利與財報完整度。"
                : "本益比要與獲利趨勢、同業一起看。低倍數也可能反映成長放緩。"}
            </p>
          </>
        )}
      </article>
    </div>
  );
}
function Flows({ data }: { data: FlowReport }) {
  const [lots, change] = useState(true);
  const f = data.institutions.value,
    c = data.credit.value;
  const counts: [string, number | null][] = [
    ["外陸資", f?.foreign ?? null],
    ["投信", f?.trust ?? null],
    ["自營商", f?.dealer ?? null],
  ];
  const max = Math.max(1, ...counts.map(([, n]) => Math.abs(n ?? 0)));
  const quantity = (n: number | null) =>
    n === null
      ? "—"
      : (n > 0 ? "+" : "") +
        (lots ? n / 1000 : n).toLocaleString("zh-TW", {
          maximumFractionDigits: 3,
        });
  return (
    <section className="coach-panel flow-panel">
      <div className="coach-row">
        <h3>三大法人</h3>
        <div className="seg">
          {["張", "股"].map((label, k) => (
            <button
              key={label}
              aria-pressed={lots === (k === 0)}
              onClick={() => change(k === 0)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <Source part={data.institutions}>{f?.date ?? "法人日報"}</Source>
      {f && (
        <>
          <small>單日淨買賣超 · {lots ? "張" : "股"}</small>
          <h2 className={tone(f.total)}>{quantity(f.total)}</h2>
          {f.mismatch && <p role="alert">來源分項合計不符，暫停顯示總數。</p>}
          {counts.map(([label, n]) => (
            <div className="flow-bar" key={label}>
              <span>{label}</span>
              <span className={"flow-axis " + tone(n)}>
                <i
                  style={{
                    width: (Math.abs(n ?? 0) / max) * 50 + "%",
                    [(n ?? 0) > 0 ? "left" : "right"]: "50%",
                  }}
                />
              </span>
              <b className={tone(n)}>{quantity(n)}</b>
            </div>
          ))}
          <p>
            外陸資不含外資自營商。紅色為買超，綠色為賣超。
            {lots && "以 1,000 股換算一張。"}
          </p>
        </>
      )}
      <h3>融資融券</h3>
      <Source part={data.credit}>{c?.date ?? "資券日報"}</Source>
      {c && (
        <>
          <div className="balance">
            <span>單位為張</span>
            <span>餘額</span>
            <span>較前日</span>
            {(
              [
                ["融資", c.margin],
                ["融券", c.short],
              ] as const
            ).map(([label, b]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{fmt(b.current, 0)}</b>
                <span>
                  {(b.change ?? 0) > 0 ? "+" : ""}
                  {fmt(b.change, 0)}
                </span>
              </div>
            ))}
          </div>
          <p>
            融資反映借款買股餘額，融券反映借股賣出餘額。兩者增減都無法單獨判定明日漲跌。
          </p>
        </>
      )}
    </section>
  );
}
function Comparison({
  report,
  open,
  choose,
}: {
  report: CompanyReport;
  open: Open;
  choose: (ids: string[]) => void;
}) {
  const [text, set] = useState(
      report.comparison.custom
        ? report.comparison.rows.map((row) => row.symbol).join(",")
        : "",
    ),
    [error, fail] = useState("");
  const { comparison } = report;
  return (
    <section className="coach-panel compare-panel">
      <div className="coach-row">
        <h3>同業比較</h3>
        <small>{comparison.mode}</small>
      </div>
      <form
        className="coach-row"
        onSubmit={(e) => {
          e.preventDefault();
          const ids = [
            ...new Set(
              text
                .toUpperCase()
                .split(/[\s,，、]+/)
                .filter(Boolean),
            ),
          ].filter((id) => id !== report.symbol);
          if (
            !ids.length ||
            ids.length > 5 ||
            !ids.every(
              (id) => ticker.safeParse(id).success && !id.startsWith("00"),
            )
          ) {
            fail("請輸入其他公司代號，限同一市場 1 至 5 檔。");
            return;
          }
          fail("");
          choose(ids);
        }}
      >
        <input
          value={text}
          onChange={(e) => set(e.currentTarget.value)}
          aria-label="指定比較代號"
          placeholder="指定代號，以逗號分隔（最多五檔）"
        />
        <button className="solid">套用比較</button>
        <button
          type="button"
          className="coach-btn"
          onClick={() => {
            set("");
            fail("");
            choose([]);
          }}
        >
          自動挑選
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {!comparison.rows.length ? (
        <p>尚無同月同業可比較，可自行輸入同市場公司代號。</p>
      ) : (
        <div className="coach-table">
          <table>
            <thead>
              <tr>
                {[
                  "公司",
                  "產業",
                  "營收月份",
                  "月營收",
                  "年增率",
                  "估值日期",
                  "本益比",
                  "股淨比",
                  "殖利率",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[comparison.target, ...comparison.rows].map((r) => (
                <tr key={r.symbol}>
                  <td>
                    {r.symbol === report.symbol ? (
                      <strong>
                        {report.name} {r.symbol}
                      </strong>
                    ) : r.name ? (
                      <button
                        onClick={() => open({ symbol: r.symbol }, "company")}
                      >
                        {r.name} {r.symbol}
                      </button>
                    ) : (
                      r.symbol + " 未取得"
                    )}
                  </td>
                  <td>{r.industry ?? "—"}</td>
                  <td>{r.month ?? "—"}</td>
                  <td>
                    <Money n={r.revenueThousands} />
                  </td>
                  <td>{growth(r.yoyPct)}</td>
                  <td>{r.valuationDate ?? "—"}</td>
                  <td>{value(r.pe)}</td>
                  <td>{value(r.pb)}</td>
                  <td>{value(r.yieldPct, "%")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <small>
        同產業可能涵蓋不同產品。先核對月份和估值日期，再比較成長與估值。
      </small>
    </section>
  );
}
export function Company({
  coverage,
  view,
  stock,
  open,
  compare,
  choose,
}: {
  stock: Selection;
  open: Open;
  compare: string[];
  view: HistoryView | null;
  coverage: Coverage | null;
  choose: (ids: string[]) => void;
}) {
  const { symbol, market } = stock;

  const report = useActionQuery<CompanyReport>(
    "company-research",
    { symbol, market, compare },
    { ...defaults, method: "POST", enabled: !view && !coverage },
  );
  const flows = useActionQuery<FlowReport>(
    "stock-flows",
    { symbol, market },
    { ...defaults, method: "POST", enabled: !view && !coverage },
  );
  const r = report.data,
    f = flows.data;
  const name = r?.name || f?.institutions.value?.name || f?.credit.value?.name;
  return (
    <div className="research-report">
      <div className="coach-title">
        <div>
          <small>
            {market === "TWSE" ? "上市 · TWSE" : "上櫃 · TPEx"}　
            {r?.revenue.value?.industry ?? r?.income.value?.category}
          </small>
          <h2>
            {name} {symbol}
          </h2>
        </div>
        <div className="coach-row">
          <button className="coach-btn" onClick={() => open({})}>
            <IconArrowLeft size={16} />
            看日 K
          </button>
          {!view && !coverage && (
            <button
              className="coach-btn"
              disabled={report.isFetching || flows.isFetching}
              onClick={() => {
                void report.refetch();
                void flows.refetch();
              }}
            >
              <IconRefresh size={16} />
              重新查詢
            </button>
          )}
        </div>
      </div>
      <HistoryNav symbol={symbol} />
      {coverage?.report === "checkup" ? (
        <CheckupPanel key={stock.period} stock={stock} />
      ) : coverage?.report === "news" ? (
        <NewsPanel
          stock={stock}
          view={coverage}
          key={[coverage.from, coverage.to, coverage.kind].join(":")}
        />
      ) : coverage?.report === "holdings" ? (
        <ETFPanel stock={stock} open={open} />
      ) : view ? (
        <HistoryPanel key={view.section} stock={stock} view={view} />
      ) : (
        <>
          {((report.isError && r) || (flows.isError && f)) && (
            <p role="alert">部分更新失敗，仍顯示上次成功資料。</p>
          )}
          <div
            className={
              r?.revenue.status === "notApplicable"
                ? "research-layout fund-layout"
                : "research-layout"
            }
          >
            <div className="company-column">
              {!r ? (
                <State query={report} />
              ) : r.revenue.status === "notApplicable" ? (
                <section className="coach-panel">
                  <h3>此商品不適用公司財報</h3>
                  <p>
                    00
                    開頭商品不套用單一公司的營收、每股盈餘及同業估值。可切換至
                    ETF 持股、相關新聞，或查閱法人、資券與日 K 資料。
                  </p>
                </section>
              ) : (
                <>
                  <Financials report={r} />
                  <Comparison
                    key={compare.join(",")}
                    report={r}
                    open={open}
                    choose={choose}
                  />
                </>
              )}
            </div>
            {f ? <Flows data={f} /> : <State query={flows} />}
          </div>
          <small>
            各表採交易所最新可得快照，日期連結可查原始資料。金額以新台幣計，空白或「—」不代表零。日
            K 區間不影響這些快照。
          </small>
        </>
      )}
    </div>
  );
}
