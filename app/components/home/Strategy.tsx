import { useActionQuery } from "@agent-native/core/client/hooks";
import type { Selection } from "@shared/market";
import { useState } from "react";

import type { simulate } from "../../../server/stock/analysis";
import type { Research } from "../../../server/stock/sources";
import { Chart } from "./Chart";
import { State, fmt, pct, defaults } from "./display";
export function Strategy({
  data,
  stock,
}: {
  data: Research;
  stock: Selection;
}) {
  const [costs, set] = useState({ buyBps: 15, sellBps: 45 });
  const result = useActionQuery<ReturnType<typeof simulate>>(
    "test-strategy",
    { ...stock, ...costs },
    { ...defaults, method: "POST" },
  );
  const sim = result.data;
  return (
    <section className="coach-panel">
      <h3>雙均線交叉　MA5 × MA20</h3>
      <p>
        短均線向上穿越時買進，向下穿越時賣出。訊號確認後，下一交易日開盤模擬成交。
      </p>
      <form
        className="coach-row"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          set({ buyBps: Number(f.get("buy")), sellBps: Number(f.get("sell")) });
        }}
      >
        <label>
          買入成本{" "}
          <input
            name="buy"
            type="number"
            min="0"
            step="0.01"
            max="500"
            required
            defaultValue={costs.buyBps}
          />
        </label>
        <label>
          賣出成本{" "}
          <input
            name="sell"
            type="number"
            min="0"
            step="0.01"
            max="500"
            required
            defaultValue={costs.sellBps}
          />
        </label>
        <button className="solid">重新回測</button>
        <small>自訂假設 · 1 基點＝0.01%</small>
      </form>
      {!sim ? (
        <State query={result} />
      ) : (
        <>
          <p>
            {sim.start} — {sim.end}　買 {sim.buyBps}／賣 {sim.sellBps} 基點
          </p>
          <div className="stock-facts">
            {[
              ["策略報酬", pct(sim.total)],
              ["同期買入持有", pct(sim.benchmark)],
              ["最大回撤", pct(sim.maxDrawdown)],
              ["成交次數", sim.trades.length],
            ].map(([k, v]) => (
              <div key={k}>
                {k}
                <b>{v}</b>
              </div>
            ))}
          </div>
          <Chart data={data} simulation={sim} />
          <small>{sim.assumptions} 回測不代表未來報酬。</small>
          <details>
            <summary>
              成交明細 · {sim.holding ? "期末持有" : "期末空手"}
            </summary>
            {sim.trades.length
              ? sim.trades.map((t) => (
                  <p key={t.date}>
                    {t.signalDate} 訊號 → {t.date} {t.side}　{fmt(t.price)} 元
                  </p>
                ))
              : "此區間無成交"}
          </details>
        </>
      )}
    </section>
  );
}
