# Claude iOS 原生 Widget 專屬提示詞（方案 C 混合搭配）

> ⚠️ **使用前提醒（避免踩坑）**：
> 1. 需 **iPhone iOS 26.4+** 與最新版 Claude iOS App（Pro / Max / Ultra 方案）。
> 2. Claude 原生 Widget 每 15–60 分鐘在背景自動更新時，**會計入你的 Claude 方案額度**。
> 3. 若想完全不消耗 Claude 額度並看到進度條，日常建議以 **Scriptable Large Widget + PWA** 為主力，Claude 原生 Widget 當成備用或第二頁面即可。
> 4. 建立時請使用**一般對話**（非無痕模式），生成後務必打開一次 Claude App 同步資料。

---

## 可直接貼給 Claude iOS App 的提示詞

請將下方 `<YOUR_SPREADSHEET_ID>` 換成你的私人 Google Sheet ID 後，複製貼到 Claude App（確保已連接 Google Drive / Google Sheets 權限）：

```text
請幫我建立一個 iPhone 主畫面的 Large（大型）Widget，作為我的「AI Command Hub」即時儀表板。

【資料來源】
請讀取我 Google Drive 中的 Google Sheet「AI_Command_Hub_Log」（Spreadsheet ID：<YOUR_SPREADSHEET_ID>）三個分頁：
1. `config`：只顯示 `enabled` 為 TRUE 的 AI（目前包含 Claude、Duet、AGY、Gemini；排除 Muse，並隱藏停用中的 Codex）。
2. `status_feed`：略過 `archived` 為 TRUE 的列，統計 `waiting`（等你回覆）、`in_progress`（進行中）、`done`（已完成）的數量，並依每個已啟用的 AI 取出最新一筆紀錄（優先順序：waiting > in_progress > done）。
3. `quota_snapshot`：只顯示 `track_quota` 為 TRUE 的項目（Claude 5h/7d 與 AGY Gemini/3P 5h/7d 剩餘 %；Gemini 主線用量充足不需顯示進度條）。若 `updated_at` 超過 60 分鐘前，請在旁邊標註「快照」。

【畫面排版要求（Large Widget）】
- 整體視覺：深藍至深紫漸層暗色毛玻璃風格，圓角半透明卡片。
- 頂部左側：標題「等你回覆的 AI」，下方大字顯示 waiting 總數（例如「1 個」）；右側顯示前 4 個狀態圓形徽章與最後同步時間。
- 額度精簡雙欄列：左欄顯示「Claude 5h % / 7d %」，右欄顯示「AGY Gem % / 3P %」，低於 20% 請用橘紅色醒目標示。
- 統計膠囊 3 顆：「等你回覆 N」、「進行中 N」、「已完成 N」。
- 下方列表標題「各 AI 最新紀錄」，最多顯示 3 張卡片：左側為圓形狀態圖示，右側第一行顯示「AI 名稱 + 狀態」與「MM/DD」，下方最多 2 行摘要。

請確保文字在 iPhone 14 上清晰且不被截斷。
```
