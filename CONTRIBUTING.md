# 參與 TWStock Coach

使用 Node.js 22.22 以上與 pnpm 10.33.0。請先閱讀 [架構](docs/DESIGN.md) 與 [功能規格](docs/FEATURES.md)。

1. 從指定基準建立分支，執行 `pnpm install --frozen-lockfile`。
2. 查詢與畫面共用 Action。交易日期、幣別、來源、成本、未完成日線及缺值需有明確處理。
3. 使用合成資料補充測試，執行 `pnpm test`、`pnpm typecheck` 和 `pnpm build`。
4. 提交前確認沒有加入帳戶、權杖、個人持股、聊天記錄、資料庫及未取得散布權的行情。