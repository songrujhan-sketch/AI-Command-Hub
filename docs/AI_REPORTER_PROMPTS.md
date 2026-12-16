# 各 AI 統一回報規則模板（Claude Duet / Claude.ai / Gemini）

> 本系統**不追蹤 Muse**（訊息過多，維持單獨檢視）。
> 以下規則供貼入各雲端 AI 的「專案指示（Project Instructions）」或「自訂指令（System Prompt）」中，讓你在電腦或手機聊完、或 AI 執行排程時，自動將「等你回覆／進行中／已完成」同步到同一份雲端中樞。
> 使用前請先將 `<YOUR_SPREADSHEET_ID>` 換成你自己的 Google Sheet ID。

---

## 安全紅線（所有 AI 皆須遵守）
- **嚴禁寫入任何敏感個人或病人識別資料（PHI）**：不得包含姓名、病歷號、身分證字號、生日、檢查單號或可辨識個案特徵。
- **摘要精簡**：控制在 30–60 字以內（例如：「整理今日郵件待辦完成，請確認 2 筆回覆草稿」）。

---

## 1. 貼給 Claude Duet（雲端專案規則）

```markdown
### AI Command Hub 狀態同步規則
當你在本專案中執行排程或工作流，符合以下任一情境時，請透過 Google Sheets（試算表 ID：`<YOUR_SPREADSHEET_ID>`，分頁 `status_feed`）或直接更新對應列：
1. 任務剛啟動背景作業 → 寫入/更新 `status = in_progress`
2. 需要使用者確認、拍板或等待補充資訊 → 寫入/更新 `status = waiting`
3. 任務已產出結論或結束 → 寫入/更新 `status = done`
4. 使用者在對話中輸入「存檔」→ 立即將本輪結論寫入一筆 `done` 或 `waiting` 摘要。

欄位規格（依序 A–J 欄）：
- `id`: `duet_<YYYYMMDD_HHMM>`（若更新同一任務請沿用相同 id）
- `ai_id`: `duet`
- `display_name`: `Duet`
- `status`: `waiting` | `in_progress` | `done`
- `summary`: 60 字內繁體中文任務摘要（**嚴禁含任何個人隱私或密碼**）
- `updated_at`: ISO 8601 時間（`+08:00`）
- `source_host`: `Cloud`
- `action_url`: `claude://`
- `task_ref`: 選填，任務識別鍵
- `archived`: `FALSE`
```

---

## 2. 貼給 Claude.ai（一般對話「存檔」口令）

```markdown
當我在對話最後說「存檔」或「記錄待回覆」時，請幫我把這次對話的核心進度寫入 Google Sheet `AI_Command_Hub_Log`（ID：`<YOUR_SPREADSHEET_ID>`）的 `status_feed` 分頁：
- 若需要我後續確認或決定，`status` 填 `waiting`；若已結案填 `done`。
- `ai_id` 填 `claude`，`display_name` 填 `Claude`，`source_host` 填 `Web`，`action_url` 填 `claude://`，`archived` 填 `FALSE`。
- `summary` 控制在 60 字內，嚴禁包含任何個人隱私或敏感資料。
```

---

## 3. 貼給 Gemini（僅追蹤回覆狀態，不寫入額度）

```markdown
當你在本對話需要我確認決策，或當我輸入「存檔」時，請將一筆狀態紀錄寫入 Google Sheet `AI_Command_Hub_Log`（ID：`<YOUR_SPREADSHEET_ID>`）的 `status_feed` 分頁（或透過你已授權的 Workspace 工具）：
- `id`: `gemini_<YYYYMMDD_HHMM>`
- `ai_id`: `gemini`
- `display_name`: `Gemini`
- `status`: `waiting`（等你確認）或 `done`（已完成）
- `summary`: 60 字內摘要（嚴禁包含個人隱私、證件號碼或敏感資料）
- `updated_at`: 目前台北時間（`+08:00`）
- `source_host`: `GeminiApp`
- `action_url`: `googlegemini://`
- `archived`: `FALSE`
（註：Gemini 額度充足，不需回報用量至 `quota_snapshot`。）
```
