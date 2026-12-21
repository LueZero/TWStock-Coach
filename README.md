# TWStock Coach · 股票智能助手

![Version](https://img.shields.io/badge/version-2.0.0--alpha.1-286de0)
![Agent Native](https://img.shields.io/badge/Agent%20Native-0.241.1-152940)
![Node](https://img.shields.io/badge/Node.js-%E2%89%A522.22-43853d)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

繁體中文台股研究工作台。用同一組 [Agent Native](https://github.com/BuilderIO/agent-native) Actions 查詢行情、解讀日 K、檢驗均線與 RSI 策略及管理自選與持股。股票助手可以參照目前畫面繼續研究。

本分支是從 main 重建的 2.0 開發版。支援日線、盤中分 K、五檔、台指期日夜盤、六項跨市場指數、上市櫃搜尋與排行、MA／RSI、多季財報與估值、區間法人與資券、同業比較、ETF 主要部位與新聞索引、三種策略分段回測、自選、逐筆買賣、現金股利與含息損益。本版僅涵蓋部分舊版看盤功能，請先看[功能範圍與限制](docs/FEATURES.md)。

## 在本機使用

Windows x64 已安裝 npm 時，可在專案根目錄以 PowerShell 啟動。腳本把指定版本的 Node 與 pnpm 安裝在專案內，首次使用會安裝依賴並建置，不更動全域版本。更新程式前先等執行中的回覆結束，在原服務視窗按 Ctrl+C 停止服務，再執行 `.\scripts\start-local.ps1 -Rebuild`。直接在舊程序運作中覆寫建置檔案，可能導致瀏覽器無法載入舊版引用的檔案。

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

本機帳戶、對話、自選、期初持股、買賣與股利紀錄儲存在 `data/desktop/`，請連同其中的亂數登入密鑰一起妥善保管。請勿將此資料夾或 `.env` 提交到 Git。從 1.x 切換前先備份舊資料，建議在乾淨目錄安裝。舊版登入、持股及對話不會自動匯入。

## 研究總覽與盤中看盤

[研究總覽](http://127.0.0.1:8080/home?tab=overview&market=TWSE&symbol=2330&period=3m) 會整理完成日線、月線位置、加權指數對照與近期法人方向。點「待核對」確認資料限制，切到「日 K 與指標」查細節。在「解讀依據」可下載 Markdown 報告，無需連接模型。

在走勢圖下方點「追蹤這次收盤」，可在本機瀏覽器保存當時的報告。下次開啟時核對月線、5 日均價和相對大盤表現。第一次使用可直接查看最近兩次收盤的差異。詳見[收盤追蹤](docs/FEATURES.md#收盤追蹤)。

從研究總覽點「分 K 與五檔」，可切換 1、5、15、30 分或 1 小時 K。個股可看最近一日或近五日，台指期可選日盤、夜盤及契約月份。勾選「每 15 秒查詢」才會定時更新。公開快照和圖表可能延遲或缺漏，請核對各自的時間與單位。

[個股分 K](http://127.0.0.1:8080/home?tab=intraday&market=TWSE&symbol=2330) · [台指期夜盤](http://127.0.0.1:8080/home?tab=intraday&instrument=night)

## 策略回測

從「研究總覽」點「驗證交叉策略」，或直接開啟 [00927 的一年回測](http://127.0.0.1:8080/home?tab=strategy&market=TWSE&symbol=00927&period=1y)。選擇 MA5 × MA20、MA20 × MA60 或 RSI 14 反轉，輸入買賣成本與單側滑價後按「重新回測」。

藍色實線是策略累積報酬，橘色虛線是同期買入持有。可以比較前 70% 與後 30% 的報酬、回撤和已平倉筆數，展開成交明細或下載 CSV。樣本較短時部分策略可能無訊號，請先看實際交易次數。[計算與分段限制](docs/FEATURES.md#策略比較與分段驗證)

## 綜合健診與研究紀錄

從「研究總覽」或「個股研究」點「綜合健診」。可直接試看[景碩](http://127.0.0.1:8080/home?tab=company&report=checkup&market=TWSE&symbol=3189&period=6m)及 [00927](http://127.0.0.1:8080/home?tab=company&report=checkup&market=TWSE&symbol=00927&period=6m)。先看完成日線日期及觀察摘要，再核對法人、公司或 ETF 與跨市場資料。工作台依公開資料計算，無需連接模型。

點「下載 Markdown」保留可閱讀的文字報告。點「儲存 JSON」保留比較用檔案，日後選相同股票、市場與期間，點「匯入舊紀錄」查看差異。檔案留在本機，請自行保管。[健診規則及限制](docs/FEATURES.md#綜合健診與紀錄比較)

## 個股研究

搜尋股票後點「財務與籌碼」，可同時查看月營收、累計 EPS、估值、法人與融資融券。比較表會選出同產業、同月份且營收規模相近的公司，也能指定最多五檔同市場股票。各報表分別標示資料期間。

切換「單季損益」「資產負債」「現金流量」可查近 4、8 或 12 季的主要欄位。「區間法人」可看近 5、20 或 60 個有資料日。切換指標或點選圖上的柱子就能核對數字。[查看計算方式與缺漏限制](docs/FEATURES.md#歷史趨勢)。

- [我的投資](http://127.0.0.1:8080/home?tab=positions&market=TWSE&symbol=00927) 登記買賣後自動更新庫存與自選，出清仍保留損益及成交。移除自選只取消追蹤。到「現金股利」登記實收金額，可按股票、年度與月份查看入帳紀錄。既有 2.0 持股視為期初，請勿再登記同一筆買入。詳見[記帳方式](docs/FEATURES.md#我的投資)。
- [00927 的 ETF 持股](http://127.0.0.1:8080/home?tab=company&market=TWSE&symbol=00927&report=holdings) 分開列出前十大部位與資產配置的資料日。點選可辨識的台股名稱可進入該股研究。
- [景碩的相關新聞](http://127.0.0.1:8080/home?tab=company&market=TWSE&symbol=3189&report=news) 可切換媒體、社群、全部，或指定最多七天的日期區間。點標題開啟原文。

## 連接 ChatGPT 個人訂閱

1. 開啟 [本機首頁](http://127.0.0.1:8080/)，選「Create account」建立個人帳戶。登入頁可切換繁體中文。請勿用共用的「Continue as local dev」保存持股或連接訂閱。使用 127.0.0.1 直連，避免透過代理或區網網址。
2. 點「啟用 ChatGPT」進入實驗室，開啟「ChatGPT 方案存取」。
3. 前往「設定 → 模型」，選擇連接 ChatGPT，在官方授權頁同意使用方案額度，回到應用確認聊天所用的模型。
4. 在「研究總覽」搜尋 00927，開啟右側「股票助手」，試問「請用畫面上的區間解釋最近一次均線交叉，列出資料日和限制」。

這條路徑使用框架原生授權，不需要自寫登入、模型 API Key 或本機 Codex 服務。可用性與額度取決於帳戶及模型，未連接時仍可使用研究工具。股票助手的原生設定也會列出其他供應商。本機授權有別於公開部署，詳見 [Agent Native 方案存取](https://www.agent-native.com/docs/toolkit-settings/#sign-in-with-chatgpt-for-open-source-apps) 和 [OpenAI 預覽限制](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)。

「ChatGPT 已授權」僅表示已連接帳號。若出現訂閱分享用量上限，點工作台的「用量 ↗」或開啟 [ChatGPT 用量](https://chatgpt.com/settings/usage)，確認額度恢復後再送出問題。不必刪除對話、重新授權或填入 API Key。看盤與回測可照常使用。

若舊對話遇到 `threadSnapshot.suggestions[0].label`，更新後請用 `.\scripts\start-local.ps1 -Rebuild` 重新安裝並建置，再強制重新整理瀏覽器。無需刪除聊天或重設個人資料。

## 開發與驗證

| 指令 | 用途 |
| --- | --- |
| `pnpm dev` | 熱更新開發服務。Windows 下 Vite 代理可能無法通過本機方案檢查，測試訂閱請用 `pnpm local` |
| `pnpm test` | 離線測試交易日期、來源、指標、財報、健診、紀錄比對、回測、持股與聊天快照 |
| `pnpm typecheck` | 檢查 TypeScript 與生成的 Actions |
| `pnpm exec agent-native doctor` | 框架診斷 |
| `pnpm build` | 產生瀏覽器與 Nitro 伺服器產物 |
| `pnpm verify:local` | 建置後用獨立測試帳戶檢查登入、持股權限及方案支援狀態 |
| `pnpm verify:local --live` | 另以本機 Chrome 檢查買賣登記、交易更正、股利入帳與匯出、跨帳戶隔離、舊對話重開、真實日線、指數、財務、籌碼、同業及回測。需連網 |

測試使用 `.tmp/desktop-qa/`，不登入 ChatGPT。

若開發時大量修改設定後顯示 PGlite 等待釋放，請正常停止該開發服務再重啟，勿共用同一資料目錄同時執行兩個實例。正式部署需設定持久 PostgreSQL 與穩定的 `BETTER_AUTH_SECRET`，另確認驗證、資料授權及模型連線方式。

[架構設計](docs/DESIGN.md) · [功能與工具](docs/FEATURES.md) · [參與開發](CONTRIBUTING.md) · [MIT 授權](LICENSE)

行情可能延遲或缺漏。分析及模擬結果供研究使用，無代客交易功能。走勢圖使用 [TradingView Lightweight Charts™](https://www.tradingview.com/)，© 2026 TradingView, Inc.
