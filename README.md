# TWStock Coach · 股票智能助手

![Version](https://img.shields.io/badge/version-2.0.0--alpha.1-286de0)
![Agent Native](https://img.shields.io/badge/Agent%20Native-0.241.1-152940)
![Node](https://img.shields.io/badge/Node.js-%E2%89%A522.22-43853d)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

繁體中文台股研究工作台。用同一組 [Agent Native](https://github.com/BuilderIO/agent-native) Actions 查詢行情、解讀日 K、檢驗均線策略及管理自選與持股。股票助手可以參照目前畫面繼續研究。

本分支是從 main 重建的 2.0 開發版。支援日行情、六項跨市場指數、上市櫃搜尋與排行、MA／RSI、雙均線回測、自選與持股快照。本版僅涵蓋部分舊版看盤功能，請先看[功能範圍與限制](docs/FEATURES.md)。

## 在本機使用

Windows x64 已安裝 npm 時，可在專案根目錄以 PowerShell 啟動。腳本把指定版本的 Node 與 pnpm 安裝在專案內，首次使用會安裝依賴並建置，不更動全域版本。更新程式後加上 `-Rebuild` 重新建置。

```powershell
.\scripts\start-local.ps1
```

已備妥 Node.js 22.22.0 以上及 pnpm 10.33.0 時，也可依序執行下列指令。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm local
```

開啟 [http://127.0.0.1:8080](http://127.0.0.1:8080)，建立本機應用帳戶後即可看盤。若埠號已被佔用，可執行 `pnpm local 8181` 後改用該埠。首次啟動會初始化 PGlite。無需另啟 Docker、股票 API 或 Codex CLI。

本機帳戶、對話、自選與持股儲存在 `data/desktop/`，請連同其中的亂數登入密鑰一起妥善保管。請勿將此資料夾或 `.env` 提交到 Git。從 1.x 切換前先備份舊資料，建議在乾淨目錄安裝。舊版登入、持股及對話不會自動匯入。

## 連接 ChatGPT 個人訂閱

1. 開啟 [本機首頁](http://127.0.0.1:8080/)，選「Create account」建立個人帳戶。登入頁可切換繁體中文。請勿用共用的「Continue as local dev」保存持股或連接訂閱。使用 127.0.0.1 直連，避免透過代理或區網網址。
2. 點「啟用 ChatGPT」進入實驗室，開啟「ChatGPT 方案存取」。
3. 前往「設定 → 模型」，選擇連接 ChatGPT，在官方授權頁同意使用方案額度，回到應用確認聊天所用的模型。
4. 在「研究總覽」搜尋 00927，開啟右側「股票助手」，試問「請用畫面上的區間解釋最近一次均線交叉，列出資料日和限制」。

這條路徑使用框架原生授權，不需要自寫登入、模型 API Key 或本機 Codex 服務。可用性與額度取決於帳戶及模型，未連接時仍可使用研究工具。股票助手的原生設定也會列出其他供應商。本機授權有別於公開部署，詳見 [Agent Native 方案存取](https://www.agent-native.com/docs/toolkit-settings/#sign-in-with-chatgpt-for-open-source-apps) 和 [OpenAI 預覽限制](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)。

## 開發與驗證

| 指令 | 用途 |
| --- | --- |
| `pnpm dev` | 熱更新開發服務。Windows 下 Vite 代理可能無法通過本機方案檢查，測試訂閱請用 `pnpm local` |
| `pnpm test` | 離線測試交易日期、來源、指標、回測與持股 |
| `pnpm typecheck` | 檢查 TypeScript 與生成的 Actions |
| `pnpm exec agent-native doctor` | 框架診斷 |
| `pnpm build` | 產生瀏覽器與 Nitro 伺服器產物 |
| `pnpm verify:local` | 建置後用獨立測試帳戶檢查登入、持股權限及方案支援狀態 |
| `pnpm verify:local --live` | 另以本機 Chrome 檢查持股表單、跨帳戶隔離、真實日線、指數與回測。需連網 |

測試使用 `.tmp/desktop-qa/`，不登入 ChatGPT。

若開發時大量修改設定後顯示 PGlite 等待釋放，請正常停止該開發服務再重啟，勿共用同一資料目錄同時執行兩個實例。正式部署需設定持久 PostgreSQL 與穩定的 `BETTER_AUTH_SECRET`，另確認驗證、資料授權及模型連線方式。

[架構設計](docs/DESIGN.md) · [功能與工具](docs/FEATURES.md) · [參與開發](CONTRIBUTING.md) · [MIT 授權](LICENSE)

行情可能延遲或缺漏。分析及模擬結果供研究使用，無代客交易功能。走勢圖使用 [TradingView Lightweight Charts™](https://www.tradingview.com/)，© 2026 TradingView, Inc.