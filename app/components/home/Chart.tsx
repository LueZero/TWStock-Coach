import type { Simulation, Point } from "@shared/backtest";
import type { UTCTimestamp, Time, LogicalRange } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";

import type { Research } from "../../../server/stock/sources";
import { pct } from "./display";

export function Chart({
  data,
  simulation,
  simple,
  intraday,
}: {
  data: Pick<Research, "rows" | "latest" | "events">;
  intraday?: string;
  simple?: boolean;
  simulation?: Simulation;
}) {
  const range = useRef<{ visible: LogicalRange; count: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [averages, toggle] = useState(["ma5", "ma20", "ma60"]);
  const [focus, point] = useState<Research["latest"]>(undefined);
  const [performance, hover] = useState<Point>();
  const [problem, error] = useState(false);
  const tools = [
    ["ma5", "#e9a751"],
    ["ma20", "#549ffc"],
    ["ma60", "#a281eb"],
  ] as const;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false,
      dispose = () => {};
    point(undefined);
    hover(undefined);
    error(false);
    import("lightweight-charts")
      .then(
        ({
          createChart,
          ColorType,
          CandlestickSeries,
          HistogramSeries,
          LineSeries,
          createSeriesMarkers,
        }) => {
          if (cancelled) return;
          const time = (date: string) =>
            intraday ? ((Date.parse(date) / 1000) as UTCTimestamp) : date;
          const label = (t: Time, day: boolean) => {
            if (typeof t !== "number") return String(t);
            const text = new Date(t * 1000 + 28800000).toISOString();
            return day
              ? text.slice(5, 10) + " " + text.slice(11, 16)
              : text.slice(11, 16);
          };
          const chart = createChart(el, {
            autoSize: true,
            layout: {
              background: { type: ColorType.Solid, color: "transparent" },
              textColor: "#8796a9",
              fontSize: 12,
            },
            localization: {
              locale: "zh-TW",
              ...(intraday
                ? { timeFormatter: (t: Time) => label(t, true) }
                : {}),
            },
            grid: {
              vertLines: { visible: false },
              horzLines: { color: "#8094ac22" },
            },
            rightPriceScale: { borderVisible: false },
            timeScale: {
              ...(intraday
                ? {
                    timeVisible: true,
                    secondsVisible: false,
                    tickMarkFormatter: (t: Time) => {
                      const text = label(t, true);
                      return text.endsWith("09:00") || text.endsWith("00:00")
                        ? text.slice(0, 5)
                        : text.slice(-5);
                    },
                  }
                : {}),
              borderVisible: false,
              rightOffset: 2,
              lockVisibleTimeRangeOnResize: true,
              fixLeftEdge: true,
              fixRightEdge: true,
            },
          });
          dispose = () => {
            const visible = chart.timeScale().getVisibleLogicalRange();
            if (intraday && visible)
              range.current = { visible, count: data.rows.length };
            chart.remove();
          };
          if (simulation) {
            const baseline = chart.addSeries(LineSeries, {
              color: "#d59229",
              priceFormat: { type: "percent" },
              lineStyle: 2,
              lineWidth: 2,
              priceLineVisible: false,
            });
            baseline.setData(
              simulation.curve.map((r) => ({
                time: time(r.date),
                value: r.benchmark,
              })),
            );
            const line = chart.addSeries(LineSeries, {
              color: "#4289f5",
              priceFormat: { type: "percent" },
              priceLineVisible: false,
            });
            line.setData(
              simulation.curve.map((r) => ({
                time: time(r.date),
                value: r.value,
              })),
            );
            createSeriesMarkers(
              line,
              simulation.trades.map((t) =>
                t.side === "買入"
                  ? {
                      time: time(t.date),
                      position: "belowBar",
                      shape: "arrowUp",
                      color: "#ef5350",
                    }
                  : {
                      time: time(t.date),
                      position: "aboveBar",
                      shape: "arrowDown",
                      color: "#12af8c",
                    },
              ),
            );
            chart.subscribeCrosshairMove((p) =>
              hover(
                typeof p.logical === "number"
                  ? simulation.curve[Math.round(p.logical)]
                  : undefined,
              ),
            );
          } else if (simple) {
            const line = chart.addSeries(LineSeries, {
              color: "#1798a6",
              lineWidth: 3,
              priceLineVisible: false,
            });
            line.setData(
              data.rows
                .filter((r) => r.final)
                .map((r) => ({ time: time(r.date), value: r.close })),
            );
            const avg = chart.addSeries(LineSeries, {
              color: "#d79736",
              lineWidth: 2,
              lineStyle: 2,
              priceLineVisible: false,
              lastValueVisible: false,
            });
            avg.setData(
              data.rows.flatMap((r) =>
                r.final && r.ma20 !== null
                  ? [{ time: time(r.date), value: r.ma20 }]
                  : [],
              ),
            );
            const rows = data.rows.filter((r) => r.final);
            chart.subscribeCrosshairMove((p) =>
              point(
                typeof p.logical === "number"
                  ? rows[Math.round(p.logical)]
                  : undefined,
              ),
            );
          } else {
            const candles = chart.addSeries(CandlestickSeries, {
              upColor: "#eb545c",
              downColor: "#12af8c",
              borderVisible: false,
              wickUpColor: "#eb545c",
              wickDownColor: "#12af8c",
            });
            candles.setData(
              data.rows.map((r) => ({ ...r, time: time(r.date) })),
            );
            candles
              .priceScale()
              .applyOptions({ scaleMargins: { top: 0.1, bottom: 0.25 } });
            const volume = chart.addSeries(HistogramSeries, {
              priceScaleId: "volume",
              priceFormat: { type: "volume" },
              priceLineVisible: false,
              lastValueVisible: false,
            });
            volume
              .priceScale()
              .applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
            volume.setData(
              data.rows.flatMap((r) =>
                r.volume === null
                  ? []
                  : [
                      {
                        time: time(r.date),
                        value: r.volume,
                        color: r.close >= r.open ? "#eb545c75" : "#12af8c75",
                      },
                    ],
              ),
            );
            for (const [key, color] of tools)
              if (averages.includes(key)) {
                const line = chart.addSeries(LineSeries, {
                  color,
                  lineWidth: 2,
                  lastValueVisible: false,
                  priceLineVisible: false,
                  crosshairMarkerVisible: false,
                });
                line.setData(
                  data.rows.flatMap((r) =>
                    r[key] === null
                      ? []
                      : [{ time: time(r.date), value: r[key] }],
                  ),
                );
              }
            createSeriesMarkers(
              candles,
              data.events.map((e) =>
                e.signal === "黃金交叉"
                  ? {
                      time: time(e.date),
                      position: "belowBar",
                      shape: "arrowUp",
                      color: "#ef5350",
                    }
                  : {
                      time: time(e.date),
                      position: "aboveBar",
                      shape: "arrowDown",
                      color: "#12af8c",
                    },
              ),
            );
            chart.subscribeCrosshairMove((p) =>
              point(
                typeof p.logical === "number"
                  ? data.rows[Math.round(p.logical)]
                  : undefined,
              ),
            );
          }
          const saved = range.current;
          if (
            intraday &&
            saved &&
            saved.count <= data.rows.length &&
            saved.visible.to - saved.visible.from < saved.count - 2
          ) {
            const shift =
              saved.visible.to >= saved.count - 1.5
                ? data.rows.length - saved.count
                : 0;
            chart.timeScale().setVisibleLogicalRange({
              from: saved.visible.from + shift,
              to: saved.visible.to + shift,
            });
          } else chart.timeScale().fitContent();
        },
      )
      .catch(() => error(true));
    return () => {
      cancelled = true;
      dispose();
    };
  }, [data, averages, simulation, intraday, simple]);
  const bar =
    focus ?? (simple ? data.rows.filter((r) => r.final).at(-1) : data.latest);
  const active = performance ?? simulation?.curve.at(-1);
  return (
    <>
      {simulation && active && (
        <div className="chart-legend sim-legend">
          <time>{active.date}</time>
          <span>策略 {pct(active.value)}</span>
          <span>買入持有 {pct(active.benchmark)}</span>
        </div>
      )}
      {simple && bar && (
        <div className="chart-legend close-key">
          <time>{bar.date}</time>
          <b>收盤 {bar.close.toFixed(2)}</b>
          <b>月線 {bar.ma20?.toFixed(2) ?? "—"}</b>
        </div>
      )}
      {!simple && !simulation && bar && (
        <div className="chart-legend">
          <div>
            {intraday ? bar.date.slice(5, 16).replace("T", " ") : bar.date}　開{" "}
            {bar.open.toFixed(2)}　高 {bar.high.toFixed(2)}　低{" "}
            {bar.low.toFixed(2)}　收 {bar.close.toFixed(2)}　
            {intraday
              ? " 量 " +
                (bar.volume?.toLocaleString("zh-TW") ?? "—") +
                intraday +
                " "
              : ""}
            {bar.final ? "" : "形成中"}
          </div>
          <div>
            {tools.map(([key, color]) => (
              <button
                type="button"
                key={key}
                aria-pressed={averages.includes(key)}
                onClick={() =>
                  toggle((old) =>
                    old.includes(key)
                      ? old.filter((k) => k !== key)
                      : [...old, key],
                  )
                }
                style={{ color }}
              >
                {key.toUpperCase()} {bar[key]?.toFixed(2) ?? "—"}
              </button>
            ))}
          </div>
        </div>
      )}
      <div
        ref={ref}
        className="coach-plot"
        aria-label={
          simple
            ? "完成日線收盤價與月線"
            : simulation
              ? "累積報酬率走勢"
              : intraday
                ? "分 K、均線與成交量"
                : "日 K、均線與成交股數"
        }
      />
      {problem && <p role="alert">圖表載入失敗，請重新整理。</p>}
      <div className="chart-note">
        {simple
          ? "月線為 20 日平均收盤價 · 僅含完成日線"
          : simulation
            ? "累積報酬率（%）　↑ 模擬買入　↓ 模擬賣出"
            : intraday
              ? "均線以 K 棒根數計 · 台北時間 · 拖曳平移，滾輪縮放"
              : "↑ 黃金交叉　↓ 死亡交叉　·　拖曳平移，滾輪縮放"}
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
          Lightweight Charts™ © 2026 TradingView, Inc.
        </a>
      </div>
    </>
  );
}
