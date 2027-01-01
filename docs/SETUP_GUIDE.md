# AI Command Hub 部署指南（混合方案 C）

> 提示：正式啟用前請先在 Google Drive 建立專屬試算表 `AI_Command_Hub_Log`（維持私人權限，**勿公開分享**），並確認 3 個分頁：`status_feed`、`quota_snapshot`、`config`。

---

## 一、部署 Google Apps Script API（約 3 分鐘）

1. 開啟你的 `AI_Command_Hub_Log` Google Sheet（維持私人權限）。
2. 點選上方選單：**擴充功能 → Apps Script**。
3. 將預設 `Code.gs` 內容全部清空，貼上本專案 [`gas/Code.gs`](../gas/Code.gs) 的完整程式碼並儲存。
4. 點選左側齒輪 **專案設定** → 拉到最下方 **指令碼屬性** → **新增指令碼屬性**：
   - 屬性名稱：`HUB_TOKEN`
   - 值：自訂一組高強度隨機字串（例如 32 字元英數混合）
5. 點選右上角 **部署 → 新增部署作業**：
   - 類型：**網頁應用程式**
   - 執行身分：**我**
   - 誰可以存取：**所有人**（API 本身透過 `HUB_TOKEN` 驗證，僅持有 Token 者可讀寫）
6. 複製產生的 **Web 應用程式網址**（`https://script.google.com/macros/s/.../exec`）。

### 更新既有部署
`gas/Code.gs` 有改動時，貼上新版並儲存，再到 **部署 → 管理部署作業 → 編輯（鉛筆）→ 版本選「新版本」→ 部署**。這樣網址不變；若改用「新增部署作業」會產生新網址，所有裝置都要重新設定。

排程間隔有改動時，還要在編輯器再執行一次 `setupCloudTaskQueueTrigger`，新間隔才會生效。

---

## 二、設定 Windows 本機自動採集器（每台電腦約 2 分鐘）

適用於你的主力電腦／工作站：

1. 建立本機設定檔 `%USERPROFILE%\.ai-command-hub\config.json`（可複製 [`collector/config.example.json`](../collector/config.example.json)）：
   ```json
   {
     "gasUrl": "https://script.google.com/macros/s/<YOUR_DEPLOYMENT_ID>/exec",
     "token": "<YOUR_HUB_TOKEN>",
     "hostName": "WORKSTATION-1",
     "taskQueueDir": "",
     "maxDoneAgeHours": 72,
     "codexEnabled": false
   }
   ```
   > 若有共享任務匣，請設定系統環境變數 `AI_TASKQUEUE` 指向任務匣路徑，或在 `taskQueueDir` 直接填入路徑。
2. 先執行乾跑測試（不上傳）：
   ```powershell
   node collector/sync.mjs --dry-run
   ```
3. 確認輸出無誤後，執行一次正式同步：
   ```powershell
   node collector/sync.mjs
   ```
   此時打開 `AI_Command_Hub_Log` 的 `quota_snapshot` 與 `status_feed`，應可見最新同步時間。
4. 註冊每 5 分鐘自動同步排程：
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\collector\install-scheduler.ps1
   ```
   > 採集器只上傳有變化的項目，紀錄存在 `%USERPROFILE%\.ai-command-hub\sync-state.json`。若手動刪了 Sheet 的列而想重新上傳，把這個檔案移走即可。
   > 如需解除安裝：`.\collector\install-scheduler.ps1 -Uninstall`

---

## 三、設定 iPhone 14（Scriptable Large Widget + Mobile PWA）

### A. 發佈 Mobile PWA（GitHub Pages）
1. 在 GitHub 建立新 repo（例如 `<YOUR_GITHUB_USER>/AI-Command-Hub`），將本分支 push 後開 PR 合併至 `main`。
2. 到 GitHub Repo 的 **Settings → Pages**，Source 選 `Deploy from a branch`，Branch 選 `main` / `/ (root)`。
3. 發佈完成後，用 iPhone Safari 開啟 `https://<YOUR_GITHUB_USER>.github.io/AI-Command-Hub/web/`：
   - 點右上角 ⚙ → 填入 `gasUrl`、`HUB_TOKEN`，取消勾選「Demo 展示模式」並儲存。
   - 按 Safari 分享鈕 → **加入主畫面**，即可當作原生 App 使用。

### B. 設定 Scriptable Large Widget（零 Claude 額度消耗，免手動建檔）
1. iPhone 安裝免費 App **Scriptable**。
2. 在 Scriptable App 點右上角 **＋** 新增腳本，貼上 [`ios/scriptable/AI-Command-Hub.js`](../ios/scriptable/AI-Command-Hub.js) 的完整內容，命名為 `AI Command Hub`。
3. 直接點右下角 **`▶`** 執行，會自動跳出「AI Command Hub 連線設定」視窗：依序貼入你的 GAS Web App 網址（`/exec` 結尾）、`HUB_TOKEN` 與 PWA 網址，按 **「儲存並預覽」**（腳本會自動幫你把設定存到 Scriptable 資料夾內，之後隨時按 `▶` 也可選擇修改）。
4. 回到 iPhone 主畫面 → 長按空白處 → 左上角 **＋** → 選 **Scriptable** → 選 **大型（Large）** → 點小工具設定 → Script 選 `AI Command Hub`、`When Interacting` 選 `Open URL`。

### C. 混用 Claude 原生 Widget（選配）
若你仍想體驗 Claude App 內建的桌面 Widget（需 iOS 26.4+ 與 Pro/Max/Ultra），可直接參考 [`docs/CLAUDE_WIDGET_PROMPT.md`](./CLAUDE_WIDGET_PROMPT.md)。

---

## 四、啟用 Google 雲端 24/7 自動掃描 `AI_TaskQueue`（電腦關機也能更新）

若希望三台電腦都關機（例如週末）時，手機依然能每 5 分鐘自動更新任務匣（`Muse`、`Gemini App`、`Claude Duet` 與各機任務單）：

1. 打開 `AI_Command_Hub_Log` → **擴充功能 → Apps Script**，確認已貼上最新版 [`gas/Code.gs`](../gas/Code.gs) 並儲存。
2. 左側 **專案設定 → 指令碼屬性**，新增以下兩項屬性：
   - `TASKQUEUE_FOLDER_ID`：Google Drive 中 `AI_TaskQueue` 資料夾的 ID（網址 `/folders/` 後方那串）
   - `HOST_ALIASES`（選填）：主機簡稱對照 JSON（例 `{"WORKSTATION-2-RAW":"WORKSTATION-2"}`）
3. 回到程式碼編輯頁，在上方函式下拉選單選 **`setupCloudTaskQueueTrigger`**，按 **「執行」**（第一次執行會請你授權 Google Drive 讀取權限，同意即可）。
   - 執行完畢即自動建立每 5 分鐘雲端排程並立即跑完第一次掃描。
   - 如需停用雲端排程，選 `removeCloudTaskQueueTrigger` 按執行即可。
4. 電腦端預設不掃描任務匣（`"scanTaskQueue": false`），只上傳雲端拿不到的本機資料：AGY 額度與 Claude Code 對話狀態。舊的 `config.json` 若寫著 `true`，確認雲端排程正常後改成 `false`；沒有啟用雲端排程時才設 `true`。

---

## 五、日後恢復 Codex 訂閱時的啟用步驟
1. 在手機 PWA 的 ⚙ 設定視窗，將 **Codex（預留模組）** 開關打開（或於 Google Sheet `config` 分頁將 `codex` 的 `enabled` 改為 `TRUE`）。
2. 將各台電腦 `config.json` 的 `"codexEnabled"` 改為 `true`。
3. 依 [`collector/parsers/codex-stub.mjs`](../collector/parsers/codex-stub.mjs) 註解補上本機 Codex log 解析即可。
