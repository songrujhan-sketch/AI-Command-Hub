# AI Command Hub

跨電腦、跨 AI 的個人狀態與額度監控中樞（iPhone 14 Large Widget + Mobile PWA + Google Sheets/Apps Script + Windows 本機同步）。

## 追蹤範圍
- **Claude**：對話狀態（等你回覆／進行中／已完成）與 5 小時／7 天額度（透過官方 Claude Code `statusLine` 與 Hooks）。
- **Claude Duet**：「ai協作」雲端任務狀態（與 Claude 共用額度池）。
- **AGY (Antigravity)**：官方 `agy usage --json` 額度（Gemini 模型組 & Claude/GPT 模型組）＋ `AI_TaskQueue` 任務狀態。
- **Gemini**：任務與回覆狀態（用量充足，不追蹤額度條）。
- **Codex**：可插拔預留模組（預設 `enabled: false`，恢復訂閱後開啟即可）。
- **Muse**：依個人需求排除，不納入本看板。

## 架構概覽
1. **雲端資料中樞**：Google Sheet `AI_Command_Hub_Log` ＋ Google Apps Script（[`gas/Code.gs`](gas/Code.gs)）。
2. **本機 Windows 採集器**：零相依 Node.js ESM 腳本（[`collector/`](collector/)），每 10 分鐘自動同步 AGY 額度、`AI_TaskQueue` 與 Claude Code 狀態，內建 PHI 敏感詞過濾。
3. **iPhone 14 呈現層（混合方案 C）**：
   - **Scriptable Large Widget**（[`ios/scriptable/AI-Command-Hub.js`](ios/scriptable/AI-Command-Hub.js)）：零 Claude 額度消耗、深色毛玻璃風格、整合額度條與最新 AI 回覆清單。
   - **Mobile PWA**（[`web/`](web/)）：支援 GitHub Pages 發佈，點選 Widget 即可標記已完成、歸檔、篩選或切換 Codex 開關。
   - **Claude 原生 Widget 提示詞**（[`docs/CLAUDE_WIDGET_PROMPT.md`](docs/CLAUDE_WIDGET_PROMPT.md)）：可直接連接同一份 Google Sheet 生成原廠 Widget。

## 快速開始
完整設定與部署步驟請見 [`docs/SETUP_GUIDE.md`](docs/SETUP_GUIDE.md)。
