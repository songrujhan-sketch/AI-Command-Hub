/**
 * Codex 可插拔預留模組（目前使用者已暫停訂閱）。
 *
 * 恢復訂閱後的啟用步驟：
 * 1. 於 Google Sheet「config」分頁（或 PWA 設定頁）將 codex 的 enabled 改為 TRUE。
 * 2. 在此模組實作讀取本機 Codex CLI session/usage log（如 %USERPROFILE%\.codex\sessions），
 *    並套用 phi-guard.mjs 過濾後回傳 quotas 與 items。
 */
export async function collectCodexStub(options = {}) {
  if (!options.enabled) {
    return { enabled: false, quotas: [], items: [] };
  }
  return {
    enabled: true,
    quotas: [],
    items: []
  };
}
