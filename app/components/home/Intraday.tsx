import { useActionQuery } from "@agent-native/core/client/hooks";
import { minutes, type View } from "@shared/intraday";
import type { Selection } from "@shared/market";
import { IconRefresh } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import type { Futures } from "../../../server/stock/futures";
import type { Intraday } from "../../../server/stock/intraday";
import { Chart } from "./Chart";
import { type Open, fmt, pct, State, tone } from "./display";

type Data = Intraday | Futures;
type Snapshot = NonNullable<Data["snapshot"]>;
function OrderBook({ q }: { q: Snapshot }) {
  const scale = Math.max(1, ...[...q.bids, ...q.asks].map((x) => x.size ?? 0));
  const price = (v: number | null) => (
    <b className={tone(v && q.reference ? v - q.reference : null)}>
      {fmt(v, q.unit === "口" ? 0 : 2)}
    </b>
  );
  const size = (v: number | null, side: string) => (
    <span className={side}>
      <i style={{ width: (100 * (v ?? 0)) / scale + "%" }} />
      {fmt(v, 0)}
    </span>
  );
  return (
    <section className="coach-panel depth">
      <div className="coach-title">
        <h3>五檔委買賣</h3>
        <small>單位 · {q.unit}</small>
      </div>
      <div role="table" aria-label="五檔委買賣">
        <div className="depth-row depth-label" role="row">
          {["買量", "買價", "賣價", "賣量"].map((label) => (
            <span role="columnheader" key={label}>
              {label}
            </span>
          ))}
        </div>
        {q.bids.map((bid, i) => {
          const ask = q.asks[i]!;
          return (
            <div key={i} role="row" className="depth-row">
              <div role="cell">{size(bid.size, "bid-size")}</div>
              <div role="cell">{price(bid.price)}</div>
              <div role="cell">{price(ask.price)}</div>
              <div role="cell">{size(ask.size, "ask-size")}</div>
            </div>
          );
        })}
      </div>
      <p>
        {q.unit === "口"
          ? "一口代表一份期貨契約。"
          : "一般交易委託，數量以張顯示。"}
        最上方為最佳買賣價，底色長度表示相對委託量。空檔不補價。
      </p>
      <small>
        {q.source} · {q.state}
      </small>
    </section>
  );
}
function Tape({ data }: { data: Data }) {
  const q = data.snapshot;
  const chart = useMemo(
    () => ({ rows: data.rows, latest: data.latest ?? undefined, events: [] }),
    [data.rows, data.latest],
  );
  const decimals = q?.unit === "口" ? 0 : 2;
  return (
    <>
      <div className="coach-title tape-head">
        <div>
          <small>
            {data.instrument === "stock"
              ? data.market
              : "TAIFEX · " + data.month}{" "}
            / {data.symbol}　{q?.state ?? "快照未取得"}
          </small>
          <h2>
            {q?.name ?? data.symbol} <span>{fmt(q?.price, decimals)}</span>{" "}
            <strong className={tone(q?.change)}>
              {(q?.change ?? 0) > 0 ? "+" : ""}
              {fmt(q?.change, decimals)}　{pct(q?.pct)}
            </strong>
          </h2>
        </div>
        {q && (
          <div className="tape-ohlc">
            {[
              ["參考", q.reference],
              ["開盤", q.open],
              ["最高", q.high],
              ["最低", q.low],
              ["總量（" + q.unit + "）", q.volume],
            ].map(([k, v], i) => (
              <div key={k}>
                <small>{k}</small>
                <b>{fmt(v as number | null, i === 4 ? 0 : decimals)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
      {data.warnings.map((t) => (
        <p className="vol" role="status" key={t}>
          {t}
        </p>
      ))}
      <div className="tape-grid">
        <section className="coach-panel intraday-chart">
          <div className="coach-row">
            <h3>{data.minutes} 分 K</h3>
            <small>
              {data.start?.slice(0, 10)} —{" "}
              {data.latest?.date.slice(0, 16).replace("T", " ")} ·{" "}
              {data.samples} 根
            </small>
          </div>
          {data.samples ? (
            <Chart
              key={data.symbol + data.minutes + data.start}
              data={chart}
              intraday={data.volumeUnit}
            />
          ) : (
            <p>此時段沒有可顯示的分 K。</p>
          )}
        </section>
        {q ? (
          <OrderBook q={q} />
        ) : (
          <section className="coach-panel">
            <h3>五檔委買賣</h3>
            <p>本次未取得委託資訊。</p>
          </section>
        )}
      </div>
      <div className="chart-note">
        <span>
          {q?.source} 行情時間 {q?.time?.slice(0, 19).replace("T", " ") ?? "—"}
          　
          {q
            ? "接收 " +
              new Date(q.receivedAt).toLocaleTimeString("zh-TW", {
                timeZone: "Asia/Taipei",
              })
            : ""}
        </span>
        <span>
          {data.chartSource} 分 K · {data.volumeUnit}　
          {data.chartReceivedAt
            ? "接收 " +
              new Date(data.chartReceivedAt).toLocaleString("zh-TW", {
                timeZone: "Asia/Taipei",
              })
            : ""}
        </span>
      </div>
      <p>
        {data.instrument === "stock"
          ? "公開快照和分 K 可能延遲或缺筆，盤前與收盤前可能為試算委託。近五日限來源可得日期，逐日可能缺收盤撮合。"
          : "漲跌依當盤參考價。夜盤依台北時間跨日排列，期交所盤別日期 " +
            q?.date +
            "。"}{" "}
        分 K 僅供觀察，不產生日線訊號。
      </p>
    </>
  );
}
export function IntradayPage({
  stock,
  view,
  open,
}: {
  stock: Selection;
  view: View;
  open: Open;
}) {
  const [, set] = useSearchParams();
  const [auto, monitor] = useState(false);
  const { instrument, minutes: interval, days, month } = view;
  const isStock = instrument === "stock";
  function navigate(change: Partial<View>) {
    const next = { ...view, ...change };
    set({
      ...stock,
      tab: "intraday",
      instrument: next.instrument,
      minutes: next.minutes,
      ...(next.instrument === "stock"
        ? { days: next.days }
        : next.month
          ? { month: next.month }
          : {}),
    });
  }
  const query = useActionQuery<Data>(
    isStock ? "stock-intraday" : "taiwan-futures",
    {
      minutes: interval,
      detail: true,
      ...(isStock
        ? { symbol: stock.symbol, market: stock.market, days }
        : { session: instrument, ...(month ? { month } : {}) }),
    },
    {
      method: "POST",
      staleTime: 10000,
      retry: 1,
      refetchInterval: auto ? 15000 : false,
      refetchOnWindowFocus: true,
    },
  );
  const data = query.data;
  return (
    <div className="tape">
      <div className="coach-title">
        <div className="seg">
          {(["stock", "day", "night"] as const).map((s, i) => (
            <button
              key={s}
              aria-pressed={instrument === s}
              onClick={() => navigate({ instrument: s, month: undefined })}
            >
              {["個股", "台指期日盤", "台指期夜盤"][i]}
            </button>
          ))}
        </div>
        {isStock ? (
          <div className="coach-row">
            <button className="coach-btn" onClick={() => open({})}>
              日 K
            </button>
            <button className="coach-btn" onClick={() => open({}, "company")}>
              財務與籌碼
            </button>
          </div>
        ) : (
          <select
            aria-label="契約月份"
            value={month ?? ""}
            onChange={(e) =>
              navigate({ month: e.currentTarget.value || undefined })
            }
          >
            <option value="">自動近月</option>
            {(data && data.instrument !== "stock"
              ? data.months
              : month
                ? [month]
                : []
            ).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        )}
        <div className="coach-row">
          <label>
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => monitor(e.target.checked)}
            />{" "}
            每 15 秒查詢
          </label>
          <button
            type="button"
            className="coach-btn"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <IconRefresh size={16} />
            更新
          </button>
        </div>
      </div>
      <div className="coach-row">
        <div className="seg">
          {minutes.options.map((m) => (
            <button
              key={m}
              aria-pressed={m === interval}
              onClick={() => navigate({ minutes: m })}
            >
              {m === "60" ? "1 小時" : m + " 分"}
            </button>
          ))}
        </div>
        {isStock && (
          <div className="seg">
            {(["1", "5"] as const).map((d) => (
              <button
                key={d}
                aria-pressed={days === d}
                onClick={() => navigate({ days: d })}
              >
                {d === "1" ? "最近一日" : "近五日"}
              </button>
            ))}
          </div>
        )}
      </div>
      {query.isError && (
        <p className="vol" role="alert">
          {data
            ? "更新失敗，以下是先前快照。"
            : "目前無法取得行情，請核對盤別和契約月份。"}
        </p>
      )}
      {data ? <Tape data={data} /> : <State query={query} />}
    </div>
  );
}
