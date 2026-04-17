# 網站下載工具 (Website Cloner)

將整個網站完整下載到本地，包含 HTML、CSS、JS、圖片、字型等所有資源，並自動改寫所有路徑為相對路徑，讓下載後的網站可以直接在瀏覽器離線開啟使用。

## 功能特色

- **完整抓取** — HTML、CSS、JS、圖片、字型、favicon 全部下載
- **智慧解析** — 支援 `srcset`、`data-src`（lazy load）、`onmouseover`（hover 換圖）、`<style>` 標籤內的背景圖
- **編碼偵測** — 自動偵測 Big5、Shift-JIS、UTF-8 等字元編碼，繁中/日文網站不亂碼
- **路徑改寫** — 所有絕對 URL 自動改寫為相對路徑，離線可用
- **並行下載** — 可調整並行數量，快速完成下載
- **自動重試** — 網路不穩時自動重試（指數退避），提升成功率
- **即時進度** — 網頁介面顯示即時下載狀態
- **取消功能** — 下載中途可隨時停止
- **歷史紀錄** — 列出所有已下載的網站，可直接開啟或刪除

## 系統需求

- [Node.js](https://nodejs.org) v18 以上

## 快速開始

### 一鍵啟動（推薦）

在專案目錄中雙擊 **`啟動.bat`**，瀏覽器會自動開啟操作介面。

### 手動啟動

```bash
# 安裝依賴（首次執行）
npm install

# 啟動網頁介面
npm run server
```

開啟瀏覽器前往 [http://localhost:3000](http://localhost:3000)

### CLI 模式

```bash
# 基本用法
npx tsx src/index.ts https://example.com

# 完整選項
npx tsx src/index.ts https://example.com \
  -o ./my-site       # 輸出目錄（預設 ./output）
  -d 3               # 爬取深度（預設 2）
  -p 50              # 最多頁面數（預設 100）
  -c 5               # 並行下載數（預設 5）
  --external-assets  # 也下載外部 CDN 資源
  -v                 # 顯示詳細日誌
```

## 使用說明

### 網頁介面

1. 啟動 server 後開啟 `http://localhost:3000`
2. 輸入目標網址，調整選項後按「開始下載」
3. 即時查看下載進度，完成後點「在瀏覽器中開啟」
4. 歷史紀錄區可管理所有已下載的網站

### 選項說明

| 選項 | 說明 | 預設值 |
|------|------|--------|
| 爬取深度 | 從首頁往內追蹤連結的層數，0 = 只抓首頁 | 2 |
| 最多頁面 | 單次下載的頁面數量上限 | 50 |
| 並行數量 | 同時下載的連線數 | 5 |
| 外部資源 | 是否下載 Google Fonts、CDN 等外部資源 | 關閉 |

## 注意事項

- 僅下載**同網域**的頁面，不會爬到其他網站
- 部分網站有 Cloudflare、登入牆等防護機制，可能無法完整抓取
- 下載後的網站透過 `http://localhost:3000/downloads/` 瀏覽效果最佳，直接雙擊 HTML 可能因 CORS 限制部分資源無法載入
- 請遵守目標網站的使用條款與 `robots.txt`

## 專案結構

```
website-crawling/
├── src/
│   ├── index.ts        # CLI 入口
│   ├── server.ts       # Express 網頁伺服器
│   ├── crawler.ts      # 爬取核心邏輯
│   ├── parser.ts       # HTML / CSS 解析與 URL 改寫
│   ├── downloader.ts   # HTTP 下載（含 retry）
│   └── utils.ts        # 工具函式
├── public/
│   └── index.html      # 網頁操作介面
├── downloads/          # 下載結果（自動建立）
├── 啟動.bat            # Windows 一鍵啟動
└── package.json
```

## 技術棧

| 套件 | 用途 |
|------|------|
| `express` | 網頁伺服器 |
| `axios` | HTTP 請求 |
| `cheerio` | HTML 解析 |
| `iconv-lite` | 多語言編碼轉換 |
| `p-limit` | 並行數量控制 |
| `commander` | CLI 參數解析 |
| `tsx` | TypeScript 執行 |
