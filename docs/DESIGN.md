# 架構設計

本文件說明 2.0 本機研究版的服務邊界。[功能規格](FEATURES.md) 集中記錄每項 Action、可用資料及限制。

```mermaid
flowchart LR
  User[使用者] --> App[React Router 工作台]
  App --> Chat[Agent Native 原生對話]
  Chat --> Engine[使用者選定的模型引擎]
  App --> Actions[共享 Actions]
  Chat --> Actions
  Actions --> Domain[市場來源與計算]
  Domain --> RAM[短期快取及並行查詢合併]
  RAM --> Feeds[TWSE / TPEx / Yahoo Finance]
  Actions --> State[使用者的自選及持股]
  State --> PG[(PGlite / PostgreSQL)]
  Chat --> PG
```

## 執行方式

單一 Agent Native 應用提供 React 介面、Server 及原生對話。沿用框架的登入、工具註冊、串流、聊天歷史與不同對話。開發時啟用個人帳戶範圍，不啟用外部 coding harness。無需額外啟動 Codex CLI、Fastify、MCP 或舊專案的 Docker Compose。

- `app/` 負責介面，`/home` 由網址參數保存分頁、代號、市場及區間。使用框架的 navigation 將畫面選擇傳給同頁助手，價格由 Action 重新查詢。
- `actions/` 是對外契約。帳戶資訊由框架提供，請求不能指定其他使用者。持股變更只開放已登入的 UI，更新前檢查版本，避免兩個分頁覆蓋。
- `server/stock/` 取得行情及計算分析。外部網址由伺服器指定，僅接受已驗證的市場、股票代號及期間。快取限制 160 個鍵，失敗時移除，沒有行情資料庫與背景收集工作。
- `shared/` 集中定義資料型別與驗證。伺服器直接呼叫計算函式，不透過模型做算術。

## 儲存與部署

`pnpm local` 透過 `scripts/local.mjs` 啟動建置後的 Nitro，只監聽 127.0.0.1。啟動時產生並沿用本機登入密鑰。伺服器在本機模式使用框架嵌入式設定，保留個人帳戶驗證及直接連線的 ChatGPT 方案檢查。模型授權、更新及對話由 Agent Native 管理。

| 用途 | PGlite 目錄 |
| --- | --- |
| 本機使用 | `data/desktop/postgres` |
| Vite 開發預設 | `data/pglite` |
| 整合測試 | `.tmp/desktop-qa/postgres` |

不同目錄的帳戶與對話不會同步。正式共用環境需獨立 PostgreSQL、正式登入設定與相應的模型使用授權。資料庫保存框架狀態及個人清單，聊天內容可能包含使用者提供或助手引用的行情及持股。行情查詢不將對話紀錄作為行情來源。

此分支從 main 建立。舊版對話、報告、環境設定及資料庫均未轉換為新版帳戶。舊檔應保留備份，切換版本時不要重用同一個資料庫目錄。