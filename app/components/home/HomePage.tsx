import { useActionQuery } from "@agent-native/core/client/hooks";
import { AgentToggleButton } from "@agent-native/toolkit/app/chat";
import { strategyParams } from "@shared/backtest";
import type { Checkup } from "@shared/checkup";
import {
  currentView,
  screens,
  type Screen,
  type Selection,
} from "@shared/market";
import { IconStar } from "@tabler/icons-react";
import { Link, useSearchParams } from "react-router";

import { usageUrl } from "@/lib/subscription-limit";

import type { Research } from "../../../server/stock/sources";
import { Company } from "./Company";
import { State, fmt, tone, pct, defaults, type Open } from "./display";
import { IntradayPage } from "./Intraday";
import { Investments } from "./Investments";
import { Explorer, World, Search } from "./Markets";
import { Overview } from "./Overview";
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
  const report = useActionQuery<Checkup>(
    "stock-checkup",
    { ...stock, review: true },
    {
      ...defaults,
      method: "POST",
      enabled: screen === "overview",
      retry: false,
      refetchInterval: 120000,
    },
  );
  if (screen === "positions") return <Investments stock={stock} open={open} />;
  const d = query.data;
  if (!d && screen === "strategy") return <State query={query} />;
  const links = (
    <>
      {screen === "strategy" && d && (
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
      )}
      <div className="coach-row">
        <button className="coach-btn" onClick={() => open({}, "intraday")}>
          分 K 與五檔
        </button>
        <button className="coach-btn" onClick={() => open({}, "company")}>
          財務與籌碼
        </button>
        <Link
          className="coach-btn"
          to={
            "/home?" +
            new URLSearchParams({
              ...stock,
              tab: "company",
              report: "checkup",
            })
          }
        >
          綜合健診
        </Link>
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
    </>
  );
  if (screen === "overview")
    return (
      <Overview
        key={stock.market + stock.symbol + stock.period}
        stock={stock}
        daily={query}
        report={report}
        open={open}
        links={links}
      />
    );
  return (
    <>
      {" "}
      <div className="coach-title">{links}</div>
      {query.isError && (
        <p role="alert">更新失敗，目前仍為上次成功取得的資料。</p>
      )}
      {d && <Strategy data={d} stock={stock} />}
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
            ? "ChatGPT 已授權"
            : "連接 ChatGPT";
  return (
    <div className="coach-row">
      <Link
        to={labs ? "/settings/labs" : "/settings/model"}
        className="coach-config"
        title={
          local
            ? "執行 pnpm build 和 pnpm local，再從 http://127.0.0.1:8080 進入"
            : data?.connected
              ? "已完成登入授權，可用額度請至 ChatGPT 用量頁確認"
              : "在實驗室啟用 ChatGPT 方案存取，再到模型設定連接個人訂閱"
        }
      >
        {title}
      </Link>
      {data?.connected && !data.reconnectRequired && (
        <a
          className="coach-config"
          target="_blank"
          rel="noopener noreferrer"
          href={usageUrl}
          aria-label="查看 ChatGPT 用量"
        >
          用量 ↗
        </a>
      )}
    </div>
  );
}
export default function HomePage() {
  const [params, set] = useSearchParams();
  const { screen, stock, compare, intraday, history, coverage, strategy } =
    currentView(params);
  const open: Open = (next, tab = "overview") =>
    set({
      ...stock,
      ...next,
      tab,
      ...(tab === "strategy" && strategy ? strategyParams(strategy) : {}),
    });
  return (
    <div className="coach">
      <header>
        <div>
          <small>TWSTOCK　/　COACH</small>
          <h1>{screens[screen]}</h1>
        </div>
        <Search
          open={(next) =>
            screen === "company" &&
            coverage &&
            (coverage.report !== "holdings" || next.symbol?.startsWith("00"))
              ? set({ ...stock, ...next, tab: "company", ...coverage })
              : screen === "company" &&
                  history &&
                  (!next.symbol?.startsWith("00") ||
                    history.section === "flows")
                ? set({
                    ...stock,
                    ...next,
                    tab: "company",
                    report: history.section,
                    quarters: history.quarters,
                    days: history.days,
                  })
                : screen === "intraday" && intraday
                  ? set({
                      ...stock,
                      ...next,
                      tab: "intraday",
                      instrument: "stock",
                      minutes: intraday.minutes,
                      days: intraday.days,
                    })
                  : open(
                      next,
                      screen === "company" ||
                        screen === "positions" ||
                        screen === "strategy"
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
      {screen === "global" && <World full open={open} />}
      {screen === "global" && (
        <div className="coach-row" style={{ marginTop: 14 }}>
          {(["day", "night"] as const).map((k) => (
            <button
              key={k}
              className="coach-btn"
              onClick={() => set({ ...stock, tab: "intraday", instrument: k })}
            >
              台指期{k === "day" ? "日盤" : "夜盤"}與五檔
            </button>
          ))}
        </div>
      )}
      {screen === "scan" ? (
        <Explorer open={open} />
      ) : screen === "global" ? null : stock ? (
        screen === "intraday" && intraday ? (
          <IntradayPage stock={stock} view={intraday} open={open} />
        ) : screen === "company" ? (
          <Company
            view={history ?? null}
            coverage={coverage ?? null}
            key={stock.market + stock.symbol}
            compare={compare}
            choose={(ids) =>
              set({
                ...stock,
                tab: "company",
                ...(ids.length ? { compare: ids.join(",") } : {}),
              })
            }
            stock={stock}
            open={open}
          />
        ) : (
          <Stock stock={stock} screen={screen} open={open} />
        )
      ) : (
        <p>
          股票代號、市場或區間無效，請重新搜尋。{" "}
          <Link to="/home">回到預設畫面</Link>
        </p>
      )}
    </div>
  );
}
