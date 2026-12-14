import { useEffect, useRef, useState } from "react";

import type { simulate } from "../../../server/stock/analysis";
import type { Research } from "../../../server/stock/sources";
type Result = ReturnType<typeof simulate>;
export function Chart({
  data,
  simulation,
}: {
  data: Research;
  simulation?: Result;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [averages, toggle] = useState(["ma5", "ma20", "ma60"]);
  const [focus, point] = useState<Research["latest"]>(undefined);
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
          const chart = createChart(el, {
            autoSize: true,
            layout: {
              background: { type: ColorType.Solid, color: "transparent" },
              textColor: "#8796a9",
              fontSize: 12,
            },
            localization: { locale: "zh-TW" },
            grid: {
              vertLines: { visible: false },
              horzLines: { color: "#8094ac22" },
            },
            rightPriceScale: { borderVisible: false },
            timeScale: {
              borderVisible: false,
              rightOffset: 2,
              lockVisibleTimeRangeOnResize: true,
              fixLeftEdge: true,
              fixRightEdge: true,
            },
          });
          dispose = () => chart.remove();
          if (simulation) {
            const line = chart.addSeries(LineSeries, {
              color: "#4289f5",
              priceFormat: { type: "percent" },
              priceLineVisible: false,
            });
            line.setData(
              simulation.curve.map((r) => ({ time: r.date, value: r.value })),
            );
          } else {
            const candles = chart.addSeries(CandlestickSeries, {
              upColor: "#eb545c",
              downColor: "#12af8c",
              borderVisible: false,
              wickUpColor: "#eb545c",
              wickDownColor: "#12af8c",
            });
            candles.setData(data.rows.map((r) => ({ ...r, time: r.date })));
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
                        time: r.date,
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
                    r[key] === null ? [] : [{ time: r.date, value: r[key] }],
                  ),
                );
              }
            createSeriesMarkers(
              candles,
              data.events.map((e) =>
                e.signal === "黃金交叉"
                  ? {
                      time: e.date,
                      position: "belowBar",
                      shape: "arrowUp",
                      color: "#ef5350",
                    }
                  : {
                      time: e.date,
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
          chart.timeScale().fitContent();
        },
      )
      .catch(() => error(true));
    return () => {
      cancelled = true;
      dispose();
    };
  }, [data, averages, simulation]);
  const bar = focus ?? data.latest;
  return (
    <>
      {!simulation && bar && (
        <div className="chart-legend">
          <div>
            {bar.date}　開 {bar.open.toFixed(2)}　高 {bar.high.toFixed(2)}　低{" "}
            {bar.low.toFixed(2)}　收 {bar.close.toFixed(2)}　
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
        aria-label={simulation ? "累積報酬率走勢" : "日 K、均線與成交股數"}
      />
      {problem && <p role="alert">圖表載入失敗，請重新整理。</p>}
      <div className="chart-note">
        {simulation
          ? "累積報酬率（%）"
          : "↑ 黃金交叉　↓ 死亡交叉　·　拖曳平移，滾輪縮放"}
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
          Lightweight Charts™ © 2026 TradingView, Inc.
        </a>
      </div>
    </>
  );
}
