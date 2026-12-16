# Claude Code 本機 Hooks 與 StatusLine 設定指南

透過 Claude Code 官方內建的 `statusLine` 與 `Hooks`，可在**完全不碰瀏覽器 Cookie / OAuth Token** 的合規前提下，自動把以下兩件事寫入 `%USERPROFILE%\.ai-command-hub\`（額度在 `claude-state.json`，各對話狀態在 `claude-sessions\`）：
1. Claude 的 **5 小時（5h）與 7 天（7d）剩餘額度％與重置時間**（來自官方 `statusLine` stdin JSON 的 `rate_limits`）。
2. Claude Code 何時進入 **等待使用者確認（`waiting`）**、**執行中（`in_progress`）**、**已完成（`done`）**。

> 建議把本文件交給你的 **Claude Code**，請它將下方設定合併至 `~/.claude/settings.json`（保留你原有的其他設定與 hooks）。

---

## 合併至 `~/.claude/settings.json` 的設定片段

請將路徑中的 `<PATH_TO_REPO>` 替換為該台電腦實際存放本 repo 的路徑（例如 `C:/Users/<USER>/Projects/AI-Command-Hub`）：

```json
{
  "statusLine": {
    "type": "command",
    "command": "node <PATH_TO_REPO>/collector/claude-hooks/statusline-hook.mjs"
  },
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node <PATH_TO_REPO>/collector/claude-hooks/notify-hook.mjs --event prompt",
            "timeout": 5
          }
        ]
      }
    ],
    "Notification": [
      {
        "matcher": "permission_prompt|elicitation_dialog|agent_needs_input",
        "hooks": [
          {
            "type": "command",
            "command": "node <PATH_TO_REPO>/collector/claude-hooks/notify-hook.mjs --event notification",
            "timeout": 5
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node <PATH_TO_REPO>/collector/claude-hooks/notify-hook.mjs --event stop",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

## 注意事項
- **`Notification` 的 matcher 不可省略**：少了它，Claude 答完約 60 秒後的閒置通知也會觸發 hook。
- **若原本已有 `statusLine`**：例如原本有接 `ccusage`，請勿直接覆蓋，可請 Claude Code 幫你用一個 wrapper script 同時呼叫兩者（或由 `statusline-hook.mjs` 讀取狀態後再輸出）。
- **隱私保證**：`notify-hook.mjs` 僅記錄資料夾名稱與事件狀態，不會擷取對話內容或檔案程式碼，且寫入前仍會經過 `phi-guard.mjs` 檢查。
- **跨機同步**：本機寫入上述檔案後，會由每 10 分鐘執行一次的 `collector/sync.mjs` 自動上傳至 Google Sheet。若整天只用手機版 Claude / Duet 而未開啟任何電腦的 Claude Code，手機會自動標註「快照」與最後同步時間。
