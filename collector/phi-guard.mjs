/**
 * PHI（病人識別資料）防呆檢測器
 * 上傳雲端前一律檢查，命中任何敏感特徵立即攔截。
 */

const TAIWAN_ID_RE = /[A-Z][12]\d{8}/i;
const PHI_KEYWORD_RE = /(病歷號|身分證|出生年月日|檢查單號|Chart\s*No\.?|Patient\s*Name|\bMRN\b|\bDOB\b)/i;
const PATIENT_NUMERIC_ID_RE = /(patient|pt|病患|病人|個案)[^\d]{0,12}\d{7,10}/i;

/**
 * @param {string} text
 * @returns {{ safe: boolean, reason: string | null }}
 */
export function checkPhi(text) {
  if (!text) return { safe: true, reason: null };
  const s = String(text);

  if (TAIWAN_ID_RE.test(s)) {
    return { safe: false, reason: '疑似包含台灣身分證字號格式' };
  }
  if (PHI_KEYWORD_RE.test(s)) {
    return { safe: false, reason: '疑似包含病歷或病人識別關鍵字' };
  }
  if (PATIENT_NUMERIC_ID_RE.test(s)) {
    return { safe: false, reason: '疑似包含病患與連續數字編號' };
  }
  return { safe: true, reason: null };
}

/**
 * 清理並裁切摘要文字；若偵測到 PHI 則回傳 null。
 * @param {string} text
 * @param {number} [maxLen=120]
 * @returns {string | null}
 */
export function sanitizeSummary(text, maxLen = 120) {
  if (!text) return '';
  const cleaned = String(text)
    .replace(/^#+\s*/gm, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const check = checkPhi(cleaned);
  if (!check.safe) {
    return null;
  }
  if (cleaned.length <= maxLen) {
    return cleaned;
  }
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}
