import { useActionQuery } from "@agent-native/core/client/hooks";
import { AgentToggleButton } from "@agent-native/toolkit/app/chat";
import {
  currentView,
  screens,
  type Screen,
  type Selection,
} from "@shared/market";
import { IconArrowUpRight, IconRefresh, IconStar } from "@tabler/icons-react";
import { Link, useSearchParams } from "react-router";

import type { Research } from "../../../server/stock/sources";
import { Chart } from "./Chart";
import { State, fmt, tone, pct, defaults, type Open } from "./display";
import { Investments } from "./Investments";
import { Explorer, World, Search } from "./Markets";
import { Strategy } from "./Strategy";
function Stock({
  stock,
  open,
  screen,
}: {
  stock: Selection;
  open: Open;
  screen: Screen;
}) {
  const query = useActionQuery<Research>(
    "stock-research",
    { ...stock, detail: true },
    {
      ...defaults,
      method: "POST",
      enabled: screen !== "positions",
      refetchInterval: 120000,
    },
  );
  if (screen === "positions") return <Investments stock={stock} open={open} />;
  const d = query.data;
  if (!d) return <State query={query} />;
  const last = d.confirmed;
  return (
    <>
      <div className="coach-title">
        <div>
          <small>
            {stock.market === "TWSE" ? "上市" : "上櫃"}　{stock.symbol}　/　
            {d.latest?.date} {d.latest?.final ? "日線" : "形成中"}
          </small>
          <h2>
            {d.name} <span>{fmt(d.latest?.close)}</span>{" "}
            <strong className={tone(d.change)}>{pct(d.change)}</strong>
          </h2>
        </div>
        <div className="coach-row">
          <button className="coach-btn" onClick={() => open({}, "positions")}>
            <IconStar size={16} />
            自選與持股
          </button>
          <div className="seg">
            {(["1m", "3m", "6m", "1y", "2y"] as const).map((p, i) => (
              <button
                key={p}
                aria-pressed={p === stock.period}
                onClick={() => open({ period: p }, screen)}
              >
                {["1月", "3月", "6月", "1年", "2年"][i]}
              </button>
            ))}
          </div>
        </div>
      </div>
      {query.isError && (
        <p role="alert">更新失敗，目前仍為上次成功取得的資料。</p>
      )}
      {screen === "strategy" ? (
        <Strategy data={d} stock={stock} />
      ) : (
        <>
          <div className="study">
            <section className="coach-panel candles">
              <div className="coach-row">
                <h3>日 K 走勢</h3>
                <small>
                  {d.rows[0]?.date} — {d.latest?.date}
                </small>
                <button
                  title="重新查詢"
                  aria-label="重新查詢"
                  disabled={query.isFetching}
                  onClick={() => query.refetch()}
                >
                  <IconRefresh size={16} />
                </button>
              </div>
              <Chart data={d} />
            </section>
            <aside className="coach-panel signals">
              <small>完成日線　{last?.date ?? "—"}</small>
              <h2>{d.trend}</h2>
              <p>
                {d.trend === "多頭排列"
                  ? "短期均價高於中長期。先看成交量與回檔，這個排列無法保證續漲。"
                  : d.trend === "空頭排列"
                    ? "短期均價低於中長期。留意反彈能否重新站上月線。"
                    : "短、中、長期均價未形成一致方向，或樣本不足。"}{" "}
              </p>
              <dl>
                {[
                  ["20 日均價", fmt(last?.ma20)],
                  ["RSI 14", fmt(last?.rsi)],
                  ["20 日高點", fmt(d.range20?.high)],
                  ["20 日低點", fmt(d.range20?.low)],
                  ["成交股數", fmt(last?.volume, 0)],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <p>
                {d.events.length
                  ? d.events[d.events.length - 1]?.date +
                    " · " +
                    d.events[d.events.length - 1]?.signal
                  : "區間內無已確認交叉"}
              </p>
              <button className="solid" onClick={() => open({}, "strategy")}>
                驗證交叉策略 <IconArrowUpRight size={16} />
              </button>
            </aside>
          </div>
          <small>
            {d.source} · {d.basis}　接收{" "}
            {new Date(d.receivedAt).toLocaleString("zh-TW", {
              timeZone: "Asia/Taipei",
            })}
          </small>
        </>
      )}
    </>
  );
}
function SubscriptionLink() {
  const { data } = useActionQuery<{
    supported: boolean;
    connected: boolean;
    supportReason?: string;
    reconnectRequired: boolean;
  }>(
    "get-chatgpt-subscription-status",
    {},
    { method: "GET", staleTime: 0, retry: false },
  );
  const labs = data?.supportReason === "requires_lab";
  const local = data?.supportReason === "requires_local_loopback";
  const title = labs
    ? "啟用 ChatGPT"
    : local
      ? "需本機模式"
      : !data?.supported
        ? "助手設定"
        : data.reconnectRequired
          ? "重新連接 ChatGPT"
          : data.connected
            ? "ChatGPT 已連線"
            : "連接 ChatGPT";
  return (
    <Link
      to={labs ? "/settings/labs" : "/settings/model"}
      className="coach-config"
      title={
        local
          ? "執行 pnpm build 和 pnpm local，再從 http://127.0.0.1:8080 進入"
          : "在實驗室啟用 ChatGPT 方案存取，再到模型設定連接個人訂閱"
      }
    >
      {title}
    </Link>
  );
}
export default function HomePage() {
  const [params, set] = useSearchParams();
  const { screen, stock } = currentView(params);
  const open: Open = (next, tab = "overview") =>
    set({ ...stock, ...next, tab });
  return (
    <div className="coach">
      <header>
        <div>
          <small>TWSTOCK　/　COACH</small>
          <h1>{screens[screen]}</h1>
        </div>
        <Search
          open={(next) =>
            open(
              next,
              screen === "positions" || screen === "strategy"
                ? screen
                : "overview",
            )
          }
        />
        <SubscriptionLink />
        <AgentToggleButton
          showWhenOpen
          className="coach-agent"
          icon={<span>股票助手</span>}
        />
      </header>
      {(screen === "overview" || screen === "global") && (
        <World full={screen === "global"} open={open} />
      )}
      {screen === "scan" ? (
        <Explorer open={open} />
      ) : screen === "global" ? null : stock ? (
        <Stock stock={stock} screen={screen} open={open} />
      ) : (
        <p>
          股票代號、市場或區間無效，請重新搜尋。{" "}
          <Link to="/home">回到預設畫面</Link>
        </p>
      )}
    </div>
  );
}
