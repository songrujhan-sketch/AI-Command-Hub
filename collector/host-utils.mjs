const CLOUD_NAMES = new Set(['cloud', 'geminiapp', 'web', 'schedule']);
const ANY_NAMES = new Set(['any', 'shared']);

/**
 * 將原始 host 字串正規化為一致的環境識別符：
 * - 先比對使用者自訂別名（忽略大小寫）
 * - 雲端來源統一為 'CLOUD'
 * - 未指定或不限電腦統一為 'ANY'
 * @param {string} rawHost
 * @param {Record<string, string>} [hostAliases]
 * @returns {string}
 */
export function normalizeHost(rawHost, hostAliases = {}) {
  const trimmed = String(rawHost || '').trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (hostAliases && typeof hostAliases === 'object') {
    for (const [aliasKey, aliasTarget] of Object.entries(hostAliases)) {
      if (String(aliasKey).trim().toLowerCase() === lower) {
        const mapped = String(aliasTarget || '').trim();
        if (mapped) return mapped;
      }
    }
  }

  if (CLOUD_NAMES.has(lower)) return 'CLOUD';
  if (ANY_NAMES.has(lower)) return 'ANY';
  return trimmed;
}
