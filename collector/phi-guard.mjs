/**
 * PHI（病人識別資料）防呆檢測器
 * 上傳雲端前一律檢查，命中任何敏感特徵立即攔截。
 * 規則與 gas/Code.gs 的 containsSuspectedPhi 相同，修改時兩邊一起改（tests/phi-guard.test.mjs 會比對）。
 * 純姓名無法用格式判斷，任務標題與檔名仍不可寫入病人姓名。
 */

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
// 身分證字號（1、2）與新式居留證號（8、9）
const TAIWAN_ID_RE = /[A-Z][1289]\d{8}/i;
const PHI_KEYWORD_RE = /病歷號|身分證|出生年月日|檢查單號|Chart\s*No\.?|Patient\s*Name|(?<![A-Z])(?:MRN|DOB)(?![A-Z])/i;
const CHART_OR_BIRTH_RE = /病歷\D{0,6}\d{4,}|(?:生日|出生)\D{0,6}\d/;
const PATIENT_NUMERIC_ID_RE = /(?:patient|(?<![A-Z])pt(?![A-Z])|病患|病人|個案)\D{0,12}\d{7,10}/i;
// 7 碼以上數字的例外：2020–2039 的日期（可接時分秒）與 PMID/PMCID
const PUBMED_RE = /(?<![A-Z])PM(?:C|ID|CID)\s*:?\s*\d+/gi;
const RECENT_DATE_RE = /(?<!\d)20[23]\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:(?:[01]\d|2[0-3])[0-5]\d(?:[0-5]\d)?)?(?!\d)/g;
const LONG_NUMBER_RE = /\d{7,}/;

/**
 * @param {string} text
 * @returns {{ safe: boolean, reason: string | null }}
 */
export function checkPhi(text) {
  if (!text) return { safe: true, reason: null };
  // 全形轉半形；UUID（Claude session id）是隨機值，先排除以免誤判
  const s = String(text).normalize('NFKC').replace(UUID_RE, ' ');

  if (TAIWAN_ID_RE.test(s)) {
    return { safe: false, reason: '疑似包含台灣身分證字號格式' };
  }
  if (PHI_KEYWORD_RE.test(s)) {
    return { safe: false, reason: '疑似包含病歷或病人識別關鍵字' };
  }
  if (CHART_OR_BIRTH_RE.test(s)) {
    return { safe: false, reason: '疑似包含病歷號碼或生日' };
  }
  if (PATIENT_NUMERIC_ID_RE.test(s)) {
    return { safe: false, reason: '疑似包含病患與連續數字編號' };
  }
  if (LONG_NUMBER_RE.test(s.replace(PUBMED_RE, ' ').replace(RECENT_DATE_RE, ' '))) {
    return { safe: false, reason: '疑似包含 7 碼以上的編號' };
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
