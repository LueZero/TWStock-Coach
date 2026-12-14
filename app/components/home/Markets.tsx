import { useActionQuery } from "@agent-native/core/client/hooks";
import type { Selection } from "@shared/market";
import { IconSearch } from "@tabler/icons-react";
import { useState, useEffect } from "react";

import type { Discovery } from "../../../server/stock/discovery";
import type { Markets } from "../../../server/stock/sources";
import { State, fmt, tone, pct, defaults, type Open } from "./display";
function Spark({ numbers }: { numbers: number[] }) {
  const lo = Math.min(...numbers),
    span = Math.max(...numbers) - lo;
  return (
    <svg viewBox="0 0 140 38" preserveAspectRatio="none" aria-hidden="true">
      <polyline
        points={numbers
          .map((n, i) =>
            [
              (140 * i) / (numbers.length - 1),
              34 - (30 * (n - lo)) / (span || 1),
            ].join(","),
          )
          .join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
export function World({ full, open }: { full: boolean; open: Open }) {
  const result = useActionQuery<Markets>(
    "global-markets",
    {},
    { ...defaults, method: "GET", refetchInterval: 180000 },
  );
  if (!result.data) return <State query={result} />;
  return (
    <>
      <div className={"markets " + (full ? "wide" : "")}>
        {result.data.map((m) => (
          <button
            key={m.code}
            disabled={full}
            onClick={() => open({}, "global")}
          >
            <span>
              {m.name}
              <small>{m.date?.slice(5) ?? "—"}</small>
            </span>
            {m.price != null ? (
              <>
                <b>{fmt(m.price)}</b>
                <strong className={m.code === "^VIX" ? "vol" : tone(m.change)}>
                  {pct(m.change)}
                </strong>
                <div className={m.code === "^VIX" ? "vol" : tone(m.change)}>
                  <Spark numbers={m.history!} />
                </div>
              </>
            ) : (
              <p>暫無報價</p>
            )}
            {full && (
              <p>
                {m.context}
                <br />
                {m.code} · {m.date ?? "未取得行情"}
              </p>
            )}
          </button>
        ))}
      </div>
      {full && (
        <aside className="coach-panel">
          <h3>怎麼解讀隔夜行情？</h3>
          <p>
            先比較美股大盤與半導體，再檢查台股是否同步。VIX
            反映市場預期的波動幅度，單看升降無法判斷台股方向。
          </p>
          <small>
            Yahoo Finance 日行情 ·
            各市場當地交易日，可能延遲或尚未收盤。折線顯示最近 22 筆。
          </small>
        </aside>
      )}
    </>
  );
}
export function Explorer({ open }: { open: Open }) {
  const [query, set] = useState(""),
    [search, apply] = useState("");
  const [board, select] = useState<"all" | "TWSE" | "TPEX">("all"),
    [sort, order] = useState<"volume" | "up" | "down">("volume");
  useEffect(() => {
    const t = setTimeout(() => apply(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);
  const result = useActionQuery<Discovery>(
    "find-stocks",
    { query: search, sort, board },
    { ...defaults, method: "GET" },
  );
  const data = result.data;
  return (
    <section className="coach-panel">
      <div className="coach-row">
        <input
          aria-label="公司名稱或代號"
          value={query}
          onChange={(e) => set(e.target.value)}
          placeholder="公司名稱或代號"
        />
        <select
          aria-label="市場"
          value={board}
          onChange={(e) => select(e.target.value as typeof board)}
        >
          <option value="all">上市＋上櫃</option>
          <option value="TWSE">上市</option>
          <option value="TPEX">上櫃</option>
        </select>
        <select
          aria-label="排行"
          value={sort}
          onChange={(e) => order(e.target.value as typeof sort)}
        >
          <option value="volume">成交量排行</option>
          <option value="up">漲幅排行</option>
          <option value="down">跌幅排行</option>
        </select>
      </div>
      {!data ? (
        <State query={result} />
      ) : (
        <>
          <p>
            {data.source} · {data.total} 筆，最多列出 30 筆　
            {data.missing.map((m) => m + " 無法連線")}
          </p>
          {data.dates.length > 1 && (
            <p className="vol">市場交易日不同，請分市場查看當日排行。</p>
          )}
          <div className="coach-table">
            <table>
              <thead>
                <tr>
                  {["標的", "市場", "交易日", "收盤", "漲跌", "成交股數"].map(
                    (x) => (
                      <th key={x}>{x}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {data.matches.map((r) => (
                  <tr key={r.market + r.symbol}>
                    <td>
                      <button
                        onClick={() =>
                          open({ symbol: r.symbol, market: r.market })
                        }
                      >
                        {r.name} · {r.symbol}
                      </button>
                    </td>
                    <td>{r.market === "TWSE" ? "上市" : "上櫃"}</td>
                    <td>{r.date}</td>
                    <td>{fmt(r.price)}</td>
                    <td className={tone(r.pct)}>{pct(r.pct)}</td>
                    <td>{fmt(r.volume, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
export function Search({ open }: { open: Open }) {
  const [term, set] = useState(""),
    [query, apply] = useState("");
  useEffect(() => {
    const t = setTimeout(() => apply(term.trim()), 260);
    return () => clearTimeout(t);
  }, [term]);
  const result = useActionQuery<Discovery>(
    "find-stocks",
    { query, sort: "volume", board: "all" },
    { ...defaults, method: "GET", enabled: !!query },
  );
  function pick(
    r: Selection | { market: Selection["market"]; symbol: string },
  ) {
    open({ market: r.market, symbol: r.symbol });
    set("");
    apply("");
  }
  return (
    <div
      className="symbol-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          set("");
          apply("");
        }
      }}
    >
      <IconSearch size={18} />
      <input
        type="search"
        placeholder="輸入名稱或代號"
        aria-label="搜尋台股"
        value={term}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") set("");
          const first = result.data?.matches[0];
          if (
            !e.nativeEvent.isComposing &&
            e.key === "Enter" &&
            first &&
            query === term.trim()
          )
            pick(first);
        }}
      />
      {term.trim() && (
        <div className="coach-pop">
          {query !== term.trim() ? (
            "搜尋中…"
          ) : !result.data ? (
            <State query={result} />
          ) : result.data.matches.length === 0 ? (
            "未找到相符標的"
          ) : (
            result.data.matches.slice(0, 7).map((r) => (
              <button key={r.market + r.symbol} onClick={() => pick(r)}>
                {r.name}　{r.symbol}
                <small>{r.market}</small>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
