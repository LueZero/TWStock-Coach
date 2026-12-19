import {
  assumptions,
  backtest,
  defaults,
  samples,
  strategies,
  strategyParams,
  strategyView,
  splitNote,
  type Settings,
  type Simulation,
} from "@shared/backtest";
import type { Selection } from "@shared/market";
import { IconDownload } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import type { Research } from "../../../server/stock/sources";
import { Chart } from "./Chart";
import { fmt, pct, tone } from "./display";

type Props = { data: Research; stock: Selection };
const ratio = (v: number | null) => (v === null ? "—" : fmt(v) + "%");
const fields = [
  ["buyBps", "買入成本"],
  ["sellBps", "賣出成本"],
  ["slippageBps", "單側滑價"],
] as const;
type Change = (next: Partial<Settings>) => void;
function CostForm({ settings, apply }: { settings: Settings; apply: Change }) {
  const [dirty, setDirty] = useState(false);
  return (
    <form
      className="coach-row sim-form"
      onChange={() => setDirty(true)}
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        apply({
          buyBps: Number(form.get("buyBps")),
          sellBps: Number(form.get("sellBps")),
          slippageBps: Number(form.get("slippageBps")),
        });
        setDirty(false);
      }}
    >
      {fields.map(([key, title]) => (
        <label key={key}>
          {title}
          <input
            name={key}
            type="number"
            step="0.01"
            min={0}
            max={500}
            required
            defaultValue={settings[key]}
          />
        </label>
      ))}
      <button className="solid">重新回測</button>
      <small role="status">
        {dirty ? "尚未套用變更。" : "每項 0 至 500 基點，1 基點為 0.01%。"}
      </small>
    </form>
  );
}
function Results({ sim }: { sim: Simulation }) {
  const rule = strategies[sim.rule];
  const note =
    sim.closed === 0
      ? sim.holding
        ? "只有未平倉部位，還不能計算勝率。"
        : "這段期間沒有成交，策略保持現金。"
      : sim.closed < 5
        ? "已平倉少於五筆，勝率容易受單筆結果影響。"
        : "勝率只計已平倉交易，未計入期末持股。";
  return (
    <aside className="sim-aside">
      <h3>{rule.name}</h3>
      <div className="sim-lead">
        {!sim.orders
          ? "全期空手"
          : Math.abs(sim.excess) < 0.005
            ? "與買入持有表現相近"
            : (sim.excess > 0 ? "高於" : "低於") +
              "買入持有 " +
              fmt(Math.abs(sim.excess)) +
              " 個百分點"}
      </div>
      <dl>
        {[
          ["買入條件", rule.buy],
          ["賣出條件", rule.sell],
          ["已平倉", sim.closed + " 筆 · 獲利 " + sim.wins + " 筆"],
          ["歷史勝率", sim.winRate === null ? "無法計算" : ratio(sim.winRate)],
          ["持有天數占比", ratio(sim.exposurePct)],
          ["期末狀態", sim.holding ? "仍持有" : "空手"],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p>{note}</p>
    </aside>
  );
}
function downloadTrades(stock: Selection, settings: Settings, sim: Simulation) {
  const rows = [
    [
      "市場",
      "代號",
      "策略",
      "區段",
      "起日",
      "迄日",
      "買入成本基點",
      "賣出成本基點",
      "滑價基點",
      "訊號日",
      "成交日",
      "買賣",
      "開盤價",
      "滑價後成交價",
      "平倉淨報酬%",
    ],
    ...sim.trades.map((t) => [
      stock.market,
      stock.symbol,
      strategies[sim.rule].name,
      samples[settings.segment],
      sim.start,
      sim.end,
      sim.buyBps,
      sim.sellBps,
      sim.slippageBps,
      t.signalDate,
      t.date,
      t.side,
      t.open,
      t.price.toFixed(6),
      t.netPct?.toFixed(6) ?? "",
    ]),
  ];
  const blob = new Blob(
    ["\ufeff" + rows.map((r) => r.join(",")).join("\r\n")],
    { type: "text/csv;charset=utf-8" },
  );
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download =
    [stock.symbol, sim.rule, settings.segment, sim.start, sim.end].join("_") +
    ".csv";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
function SimulationPage({
  stock,
  data,
  settings,
  apply,
}: Props & { settings: Settings; apply: Change }) {
  const { buyBps, sellBps, slippageBps, rule, segment } = settings;
  const { groups, current, selected, assessment } = useMemo(
    () => backtest(data.rows, { buyBps, sellBps, slippageBps, rule, segment }),
    [data.rows, buyBps, sellBps, slippageBps, rule, segment],
  );
  const sim = selected.sim;
  const costKey = [buyBps, sellBps, slippageBps].join("/");
  return (
    <div className="sim-page">
      <section className="coach-panel sim-lab">
        <div className="coach-title">
          <h3>策略比較</h3>
          <div className="seg" aria-label="回測區段">
            {groups.map((g) => (
              <button
                key={g.segment}
                aria-pressed={segment === g.segment}
                onClick={() => apply({ segment: g.segment })}
              >
                {samples[g.segment]}
              </button>
            ))}
          </div>
        </div>
        <CostForm key={costKey} settings={settings} apply={apply} />
        <div className="sim-meta">
          <span>
            {current.start ?? "—"} 至 {current.end ?? "—"} · {current.count}{" "}
            筆完成日線
          </span>
          <span>
            已套用　買 {buyBps}／賣 {sellBps}／滑價 {slippageBps} 基點
          </span>
        </div>
        {!data.latest?.final && <p role="status">已排除尚未完成的日 K。</p>}
        {current.reason ? (
          <p role="status">{current.reason}</p>
        ) : (
          <>
            <div className="sim-picker">
              {current.results.map((r) => (
                <button
                  key={r.rule}
                  aria-pressed={rule === r.rule}
                  onClick={() => apply({ rule: r.rule })}
                >
                  <span>{r.name}</span>
                  {r.sim ? (
                    <>
                      <b className={tone(r.sim.total)}>{pct(r.sim.total)}</b>
                      <small>
                        回撤 {pct(r.sim.maxDrawdown)}
                        <span>平倉 {r.sim.closed} 筆</span>
                      </small>
                    </>
                  ) : (
                    <small>{r.issue}</small>
                  )}
                </button>
              ))}
            </div>
            {sim ? (
              <>
                <div className="sim-visual">
                  <div className="sim-plot">
                    <Chart data={data} simulation={sim} />
                  </div>
                  <Results sim={sim} />
                </div>
                <div className="sim-orders coach-title">
                  <details>
                    <summary>成交明細 · {sim.orders} 次</summary>
                    {sim.trades.length ? (
                      <div className="coach-table">
                        <table>
                          <thead>
                            <tr>
                              {[
                                "訊號日",
                                "成交日",
                                "買賣",
                                "開盤價",
                                "滑價後成交價",
                                "平倉淨報酬",
                              ].map((t) => (
                                <th key={t}>{t}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {sim.trades.map((t) => (
                              <tr key={t.date}>
                                <td>{t.signalDate}</td>
                                <td>{t.date}</td>
                                <td
                                  className={
                                    t.side === "買入" ? "rise" : "fall"
                                  }
                                >
                                  {t.side}
                                </td>
                                <td>{fmt(t.open)}</td>
                                <td>{fmt(t.price, 4)}</td>
                                <td className={tone(t.netPct)}>
                                  {pct(t.netPct)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p>區間內沒有符合成交條件的訊號。</p>
                    )}
                  </details>
                  {sim.orders > 0 && (
                    <button
                      className="coach-btn"
                      onClick={() => downloadTrades(stock, settings, sim)}
                    >
                      <IconDownload size={16} />
                      下載成交 CSV
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p role="status">{selected.issue}</p>
            )}
          </>
        )}
      </section>
      <section className="coach-panel sim-split">
        <h3>{strategies[rule].name} · 分段驗證</h3>
        <p>
          <strong>{assessment}</strong> {splitNote}
        </p>
        <div className="coach-table">
          <table>
            <thead>
              <tr>
                {[
                  "區段",
                  "交易期間",
                  "策略報酬",
                  "買入持有",
                  "超額（百分點）",
                  "策略回撤",
                  "持有回撤",
                  "已平倉",
                  "勝率",
                ].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => {
                const r = g.results.find((item) => item.rule === rule)!;
                const x = r.sim;
                return (
                  <tr
                    key={g.segment}
                    aria-current={g.segment === segment ? "true" : undefined}
                  >
                    <td>
                      <button onClick={() => apply({ segment: g.segment })}>
                        {samples[g.segment]}
                      </button>
                    </td>
                    <td>
                      {g.start ?? "—"} 至 {g.end ?? "—"}
                      <small>{g.count} 筆</small>
                    </td>
                    {x ? (
                      <>
                        <td className={tone(x.total)}>{pct(x.total)}</td>
                        <td>{pct(x.benchmark)}</td>
                        <td className={tone(x.excess)}>{fmt(x.excess)}</td>
                        <td>{pct(x.maxDrawdown)}</td>
                        <td>{pct(x.benchmarkDrawdown)}</td>
                        <td>{x.closed}</td>
                        <td>{ratio(x.winRate)}</td>
                      </>
                    ) : (
                      <td colSpan={7}>{r.issue}</td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p>{assumptions} 歷史績效無法預測明日漲跌。</p>
      </section>
    </div>
  );
}
export function Strategy(props: Props) {
  const [params, set] = useSearchParams();
  const settings = strategyView(params);
  function apply(next: Partial<Settings>) {
    const s = { ...(settings ?? defaults), ...next };
    set({ ...props.stock, tab: "strategy", ...strategyParams(s) });
  }
  if (!settings)
    return (
      <section className="coach-panel">
        <p role="alert">回測參數無效，請確認策略、區段和基點設定。</p>
        <button className="coach-btn" onClick={() => apply(defaults)}>
          恢復預設值
        </button>
      </section>
    );
  return <SimulationPage {...props} settings={settings} apply={apply} />;
}
