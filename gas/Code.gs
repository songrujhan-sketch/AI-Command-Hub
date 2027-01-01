/**
 * AI Command Hub — Google Apps Script Web App API
 * 綁定於 Google Sheet「AI_Command_Hub_Log」，提供手機 Widget / PWA 與本機採集器讀寫介面。
 *
 * 部署前請於「專案設定 -> 指令碼屬性」新增：
 *   HUB_TOKEN = <你自訂的高強度隨機密鑰>
 */

var SHEET_NAMES = {
  STATUS: 'status_feed',
  QUOTA: 'quota_snapshot',
  CONFIG: 'config'
};

var VALID_STATUSES = {
  waiting: 0,
  in_progress: 1,
  done: 2
};

function getHubToken_() {
  return PropertiesService.getScriptProperties().getProperty('HUB_TOKEN') || '';
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function nowTaipeiIso_() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm:ss'+08:00'");
}

function parseBool_(val) {
  if (typeof val === 'boolean') return val;
  if (val === null || val === undefined) return false;
  var s = String(val).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

function parseEpoch_(isoStr) {
  if (!isoStr) return 0;
  var t = Date.parse(String(isoStr));
  return isNaN(t) ? 0 : t;
}

/**
 * PHI（病人識別資料）防呆檢測：命中即拒絕寫入。
 * 規則與 collector/phi-guard.mjs 相同，修改時兩邊一起改（tests/phi-guard.test.mjs 會比對）。
 * 純姓名無法用格式判斷，這裡只是第二道防線。
 */
function containsSuspectedPhi(text) {
  if (!text) return false;
  // 全形轉半形；UUID（Claude session id）是隨機值，先排除以免誤判
  var s = String(text).normalize('NFKC')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ' ');
  // 身分證字號（1、2）與新式居留證號（8、9）
  if (/[A-Z][1289]\d{8}/i.test(s)) return true;
  if (/病歷號|身分證|出生年月日|檢查單號|Chart\s*No\.?|Patient\s*Name|(?<![A-Z])(?:MRN|DOB)(?![A-Z])/i.test(s)) return true;
  if (/病歷\D{0,6}\d{4,}|(?:生日|出生)\D{0,6}\d/.test(s)) return true;
  if (/(?:patient|(?<![A-Z])pt(?![A-Z])|病患|病人|個案)\D{0,12}\d{7,10}/i.test(s)) return true;
  // 其餘 7 碼以上數字一律視為可疑；2020–2039 的日期（可接時分秒）與 PMID/PMCID 除外
  var rest = s
    .replace(/(?<![A-Z])PM(?:C|ID|CID)\s*:?\s*\d+/gi, ' ')
    .replace(/(?<!\d)20[23]\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:(?:[01]\d|2[0-3])[0-5]\d(?:[0-5]\d)?)?(?!\d)/g, ' ');
  return /\d{7,}/.test(rest);
}

function anySuspectedPhi_(values) {
  return values.some(function (v) { return containsSuspectedPhi(v); });
}

function readSheetRows_(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return { sheet: null, headers: [], rows: [] };
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) {
    return { sheet: sheet, headers: [], rows: [] };
  }
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0].map(function (h) {
    return String(h).trim();
  });
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var isEmpty = true;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var key = headers[c];
      if (!key) continue;
      var cell = row[c];
      if (cell !== '' && cell !== null && cell !== undefined) {
        isEmpty = false;
      }
      if (cell instanceof Date) {
        obj[key] = Utilities.formatDate(cell, 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm:ss'+08:00'");
      } else {
        obj[key] = cell === null || cell === undefined ? '' : cell;
      }
    }
    if (!isEmpty) {
      rows.push({ rowIndex: i + 1, data: obj });
    }
  }
  return { sheet: sheet, headers: headers, rows: rows };
}

function rowToArray_(headers, obj) {
  return headers.map(function (h) {
    var v = obj[h];
    if (v === undefined || v === null) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    // 避免外部文字被 Sheets 當成公式執行；前置單引號代表純文字，讀回時不會出現
    if (typeof v === 'string' && /^\s*[=+\-@]/.test(v)) return "'" + v;
    return v;
  });
}

function deriveItemKind_(taskRef, statusVal) {
  if (isTaskCard_(String(taskRef || ''))) {
    if (statusVal === 'waiting') return 'task_inbox';
    if (statusVal === 'in_progress') return 'task_running';
    return 'task_done';
  }
  return 'chat';
}

function ensureStatusHeaders_(sheet, headers) {
  if (!sheet || !headers || headers.length === 0) return headers;
  if (headers.indexOf('from_actor') === -1) {
    var col = headers.length + 1;
    sheet.getRange(1, col).setValue('from_actor');
    headers.push('from_actor');
  }
  return headers;
}

function normalizeActorLabel_(rawActor) {
  var trimmed = String(rawActor || '').trim();
  if (!trimmed) return '';
  var map = {
    claude: 'Claude',
    duet: 'Claude Duet',
    antigravity: 'AGY',
    agy: 'AGY',
    gemini: 'AGY',
    'gemini-app': 'Gemini App',
    gemini_app: 'Gemini App',
    'gemini app': 'Gemini App',
    muse: 'Muse',
    codex: 'Codex',
    user: '你'
  };
  return map[trimmed.toLowerCase()] || trimmed;
}

function sortStatusItems_(a, b) {
  var pa = VALID_STATUSES.hasOwnProperty(a.status) ? VALID_STATUSES[a.status] : 9;
  var pb = VALID_STATUSES.hasOwnProperty(b.status) ? VALID_STATUSES[b.status] : 9;
  if (pa !== pb) return pa - pb;
  return parseEpoch_(b.updated_at) - parseEpoch_(a.updated_at);
}

function buildDashboard_(ss) {
  var nowMs = Date.now();
  var configData = readSheetRows_(ss, SHEET_NAMES.CONFIG);
  var statusData = readSheetRows_(ss, SHEET_NAMES.STATUS);
  var quotaData = readSheetRows_(ss, SHEET_NAMES.QUOTA);

  var configList = [];
  var configMap = {};
  for (var i = 0; i < configData.rows.length; i++) {
    var c = configData.rows[i].data;
    var aiId = String(c.ai_id || '').trim().toLowerCase();
    if (!aiId) continue;
    var item = {
      ai_id: aiId,
      display_name: String(c.display_name || aiId),
      enabled: parseBool_(c.enabled),
      track_quota: parseBool_(c.track_quota),
      icon_color: String(c.icon_color || '#38BDF8'),
      app_scheme: String(c.app_scheme || ''),
      notes: String(c.notes || '')
    };
    configList.push(item);
    configMap[aiId] = item;
  }

  var activeItems = [];
  var counts = {
    waiting: 0,
    in_progress: 0,
    done: 0,
    task_inbox: 0,
    task_running: 0,
    task_done: 0,
    chat_waiting: 0
  };
  for (var j = 0; j < statusData.rows.length; j++) {
    var s = statusData.rows[j].data;
    var sAiId = String(s.ai_id || '').trim().toLowerCase();
    var cfg = configMap[sAiId];
    if (cfg && !cfg.enabled) continue;
    if (parseBool_(s.archived)) continue;

    var statusVal = String(s.status || 'done').trim().toLowerCase();
    if (!VALID_STATUSES.hasOwnProperty(statusVal)) statusVal = 'done';
    counts[statusVal] += 1;

    var taskRefVal = String(s.task_ref || '');
    var itemKind = deriveItemKind_(taskRefVal, statusVal);
    if (itemKind === 'task_inbox') counts.task_inbox += 1;
    else if (itemKind === 'task_running') counts.task_running += 1;
    else if (itemKind === 'task_done') counts.task_done += 1;
    else if (statusVal === 'waiting') counts.chat_waiting += 1;

    activeItems.push({
      id: String(s.id || ''),
      ai_id: sAiId,
      display_name: String(s.display_name || (cfg ? cfg.display_name : sAiId)),
      status: statusVal,
      item_kind: itemKind,
      from_actor: String(s.from_actor || ''),
      summary: String(s.summary || ''),
      updated_at: String(s.updated_at || ''),
      source_host: String(s.source_host || ''),
      action_url: String(s.action_url || ''),
      task_ref: taskRefVal,
      archived: false
    });
  }

  activeItems.sort(sortStatusItems_);

  // 每個已啟用的 AI 挑出最新（或優先度最高）的一筆
  var latestByAi = {};
  var latestBySlot = {};
  for (var k = 0; k < activeItems.length; k++) {
    var rec = activeItems[k];
    var existing = latestByAi[rec.ai_id];
    if (!existing) {
      latestByAi[rec.ai_id] = rec;
    } else {
      // 同一個 AI 內依 updated_at 最新為準；若同時間則依狀態優先度
      var diff = parseEpoch_(rec.updated_at) - parseEpoch_(existing.updated_at);
      if (diff > 0 || (diff === 0 && sortStatusItems_(rec, existing) < 0)) {
        latestByAi[rec.ai_id] = rec;
      }
    }

    var slotHost = String(rec.source_host || 'ANY').trim().toUpperCase() || 'ANY';
    var slotKey = slotHost + '::' + rec.ai_id;
    var existingSlot = latestBySlot[slotKey];
    if (!existingSlot) {
      latestBySlot[slotKey] = rec;
    } else {
      // 同一 (環境, Agent) 槽位內依狀態優先度 (waiting > in_progress > done)，同狀態依時間降冪
      if (sortStatusItems_(rec, existingSlot) < 0) {
        latestBySlot[slotKey] = rec;
      }
    }
  }
  var latestPerAi = Object.keys(latestByAi).map(function (key) {
    return latestByAi[key];
  });
  latestPerAi.sort(sortStatusItems_);

  var latestPerSlot = Object.keys(latestBySlot).map(function (key) {
    return latestBySlot[key];
  });
  latestPerSlot.sort(sortStatusItems_);

  var quotas = [];
  for (var q = 0; q < quotaData.rows.length; q++) {
    var qr = quotaData.rows[q].data;
    var provider = String(qr.provider || '').trim().toLowerCase();
    var pCfg = configMap[provider];
    if (!pCfg || !pCfg.enabled || !pCfg.track_quota) continue;

    var updatedMs = parseEpoch_(qr.updated_at);
    var stale = !updatedMs || (nowMs - updatedMs > 60 * 60 * 1000);
    var pctRaw = qr.remaining_pct;
    var pct = pctRaw === '' || pctRaw === null || pctRaw === undefined ? null : Number(pctRaw);
    if (pct !== null && isNaN(pct)) pct = null;

    quotas.push({
      key: String(qr.key || ''),
      provider: provider,
      bucket: String(qr.bucket || ''),
      label: String(qr.label || qr.key || ''),
      remaining_pct: pct,
      reset_at: String(qr.reset_at || ''),
      updated_at: String(qr.updated_at || ''),
      source_host: String(qr.source_host || ''),
      note: String(qr.note || ''),
      stale: stale
    });
  }

  return {
    ok: true,
    generated_at: nowTaipeiIso_(),
    counts: counts,
    latest_per_ai: latestPerAi,
    latest_per_slot: latestPerSlot,
    items: activeItems.slice(0, 60),
    quotas: quotas,
    config: configList
  };
}

var DASHBOARD_CACHE_KEY_ = 'dashboard_v1';
// 要長於雲端排程間隔（5 分鐘），兩次寫入之間的讀取才會命中
var DASHBOARD_CACHE_SECONDS_ = 600;

/**
 * 重建看板並放進快取，讓手機讀取時不必開試算表。
 * 只在持有 Lock 的寫入流程呼叫：讀取端若也寫快取，可能用舊資料蓋掉剛寫入的新資料。
 */
function refreshDashboardCache_(ss) {
  var cache = CacheService.getScriptCache();
  try {
    var dashboard = buildDashboard_(ss);
    cache.put(DASHBOARD_CACHE_KEY_, JSON.stringify(dashboard), DASHBOARD_CACHE_SECONDS_);
    return dashboard;
  } catch (err) {
    // 例如超過快取單筆 100KB 上限：清掉舊快取，改由讀取端直接讀試算表
    try { cache.remove(DASHBOARD_CACHE_KEY_); } catch (ignore) {}
    return null;
  }
}

function readDashboardCache_() {
  try {
    return JSON.parse(CacheService.getScriptCache().get(DASHBOARD_CACHE_KEY_) || 'null');
  } catch (err) {
    return null;
  }
}

function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var expectedToken = getHubToken_();
  if (!expectedToken || params.token !== expectedToken) {
    return jsonResponse_({ ok: false, error: 'UNAUTHORIZED' });
  }

  var action = String(params.action || 'dashboard').trim();

  if (action === 'dashboard') {
    // fresh=1：使用者手動重新整理，略過快取（例如剛直接改過試算表）
    var cached = params.fresh === '1' ? null : readDashboardCache_();
    return jsonResponse_(cached || buildDashboard_(SpreadsheetApp.getActiveSpreadsheet()));
  }
  if (action === 'ping') {
    return jsonResponse_({ ok: true, pong: nowTaipeiIso_() });
  }
  return jsonResponse_({ ok: false, error: 'UNKNOWN_ACTION' });
}

/** 任務卡以檔名識別（同一張卡可能更正 ai_id）；其他項目以 AI + task_ref 識別。 */
function refKey_(aiId, taskRef) {
  return isTaskCard_(taskRef) ? taskRef : aiId + '::' + taskRef;
}

function isTaskCard_(taskRef) {
  return taskRef.indexOf('taskq:') === 0;
}

function handleUpsertStatus_(ss, items) {
  var statusInfo = readSheetRows_(ss, SHEET_NAMES.STATUS);
  var sheet = statusInfo.sheet;
  var headers = ensureStatusHeaders_(sheet, statusInfo.headers);
  if (!sheet || headers.length === 0) {
    return { ok: false, error: 'MISSING_STATUS_SHEET' };
  }

  var byId = {};
  var byRef = {};
  for (var i = 0; i < statusInfo.rows.length; i++) {
    var rowWrap = statusInfo.rows[i];
    var rId = String(rowWrap.data.id || '').trim();
    var rAi = String(rowWrap.data.ai_id || '').trim().toLowerCase();
    var rTask = String(rowWrap.data.task_ref || '').trim();
    if (rId) byId[rId] = rowWrap;
    if (rAi && rTask) byRef[refKey_(rAi, rTask)] = rowWrap;
  }

  var upserted = 0;
  var unchanged = 0;
  var skipped = 0;
  var rejected = [];
  for (var j = 0; j < items.length; j++) {
    var item = items[j];
    if (!item || typeof item !== 'object') continue;

    var summary = String(item.summary || '').trim();
    var taskRef = String(item.task_ref || '').trim();
    var actionUrl = String(item.action_url || '').trim();
    if (anySuspectedPhi_([summary, taskRef, actionUrl, item.source_host, item.display_name, item.from_actor])) {
      rejected.push({ index: j, error: 'PHI_REJECTED' });
      continue;
    }

    var aiId = String(item.ai_id || '').trim().toLowerCase();
    if (!aiId) continue;

    var statusVal = String(item.status || 'waiting').trim().toLowerCase();
    if (!VALID_STATUSES.hasOwnProperty(statusVal)) statusVal = 'waiting';

    var idVal = String(item.id || '').trim();
    var existing = (idVal && byId[idVal]) || (taskRef && byRef[refKey_(aiId, taskRef)]) || null;
    var updatedAt = String(item.updated_at || nowTaipeiIso_());
    var wasArchived = existing ? parseBool_(existing.data.archived) : false;

    if (existing) {
      var oldMs = parseEpoch_(existing.data.updated_at);
      var newMs = parseEpoch_(updatedAt);
      var isOlder = oldMs > 0 && newMs > 0 && newMs < oldMs;
      // 任務卡只會往前走，先比狀態再比時間：倒退代表那台電腦的 Drive 同步落後，
      // 前進則一律接受，因為各電腦偵測到的時間可能比結果檔的時間還晚
      var step = isTaskCard_(taskRef)
        ? VALID_STATUSES[statusVal] - VALID_STATUSES[existing.data.status]
        : 0;
      if (step < 0 || (isOlder && !(step > 0))) {
        skipped += 1;
        continue;
      }
      if (isOlder) updatedAt = String(existing.data.updated_at);
    }

    // 沒有明確指定時，狀態不變就保留使用者的歸檔
    var archived = item.archived !== undefined
      ? parseBool_(item.archived)
      : wasArchived && existing.data.status === statusVal;

    if (!idVal) {
      idVal = existing ? existing.data.id : (aiId + '_' + Date.now() + '_' + j);
    }

    var record = {
      id: idVal,
      ai_id: aiId,
      display_name: String(item.display_name || (existing ? existing.data.display_name : aiId)),
      status: statusVal,
      summary: summary || (existing ? existing.data.summary : ''),
      updated_at: updatedAt,
      source_host: String(item.source_host || (existing ? existing.data.source_host : '')),
      action_url: actionUrl || (existing ? existing.data.action_url : ''),
      task_ref: taskRef || (existing ? existing.data.task_ref : ''),
      archived: archived,
      from_actor: String(item.from_actor !== undefined ? item.from_actor : (existing ? (existing.data.from_actor || '') : ''))
    };

    var rowArr = rowToArray_(headers, record);
    // 雲端排程每次都送出全部任務卡，沒變的列不重寫，才不會長時間占住 Lock
    if (existing && JSON.stringify(rowArr.map(String)) === JSON.stringify(rowToArray_(headers, existing.data).map(String))) {
      unchanged += 1;
      continue;
    }
    if (existing) {
      sheet.getRange(existing.rowIndex, 1, 1, headers.length).setValues([rowArr]);
      existing.data = record;
      byId[idVal] = existing;
    } else {
      sheet.appendRow(rowArr);
      var newRowIdx = sheet.getLastRow();
      var newWrap = { rowIndex: newRowIdx, data: record };
      byId[idVal] = newWrap;
      if (taskRef) byRef[refKey_(aiId, taskRef)] = newWrap;
    }
    upserted += 1;
  }

  return { ok: true, upserted: upserted, unchanged: unchanged, skipped: skipped, rejected: rejected };
}

function handleUpsertQuotas_(ss, quotas) {
  var quotaInfo = readSheetRows_(ss, SHEET_NAMES.QUOTA);
  var sheet = quotaInfo.sheet;
  var headers = quotaInfo.headers;
  if (!sheet || headers.length === 0) {
    return { ok: false, error: 'MISSING_QUOTA_SHEET' };
  }

  var byKey = {};
  for (var i = 0; i < quotaInfo.rows.length; i++) {
    var rw = quotaInfo.rows[i];
    var k = String(rw.data.key || '').trim();
    if (k) byKey[k] = rw;
  }

  var updated = 0;
  var rejected = [];
  for (var j = 0; j < quotas.length; j++) {
    var q = quotas[j];
    if (!q || typeof q !== 'object') continue;
    var key = String(q.key || '').trim();
    if (!key) continue;

    var note = String(q.note || '').trim();
    var label = String(q.label || '').trim();
    if (anySuspectedPhi_([note, label, q.source_host])) {
      rejected.push({ index: j, error: 'PHI_REJECTED' });
      continue;
    }

    var newUpdatedAt = String(q.updated_at || nowTaipeiIso_());
    var existing = byKey[key] || null;
    if (existing) {
      var oldMs = parseEpoch_(existing.data.updated_at);
      var newMs = parseEpoch_(newUpdatedAt);
      if (oldMs > 0 && newMs > 0 && newMs < oldMs) {
        continue; // 避免舊快照覆蓋較新的資料
      }
    }

    var record = {
      key: key,
      provider: String(q.provider || (existing ? existing.data.provider : '')).trim().toLowerCase(),
      bucket: String(q.bucket || (existing ? existing.data.bucket : '')).trim(),
      label: label || (existing ? existing.data.label : key),
      remaining_pct: q.remaining_pct !== undefined && q.remaining_pct !== null && q.remaining_pct !== '' ? Number(q.remaining_pct) : '',
      reset_at: String(q.reset_at !== undefined ? q.reset_at : (existing ? existing.data.reset_at : '')),
      updated_at: newUpdatedAt,
      source_host: String(q.source_host || (existing ? existing.data.source_host : '')),
      note: note || (existing ? existing.data.note : '')
    };

    var rowArr = rowToArray_(headers, record);
    if (existing) {
      sheet.getRange(existing.rowIndex, 1, 1, headers.length).setValues([rowArr]);
      existing.data = record;
    } else {
      sheet.appendRow(rowArr);
      byKey[key] = { rowIndex: sheet.getLastRow(), data: record };
    }
    updated += 1;
  }

  return { ok: true, updated: updated, rejected: rejected };
}

function handleMarkStatus_(ss, payload) {
  var id = String(payload.id || '').trim();
  if (!id) return { ok: false, error: 'MISSING_ID' };

  var statusInfo = readSheetRows_(ss, SHEET_NAMES.STATUS);
  var sheet = statusInfo.sheet;
  var headers = statusInfo.headers;
  var target = null;
  for (var i = 0; i < statusInfo.rows.length; i++) {
    if (String(statusInfo.rows[i].data.id || '').trim() === id) {
      target = statusInfo.rows[i];
      break;
    }
  }
  if (!target) return { ok: false, error: 'NOT_FOUND' };
  // 採集器自動歸檔時帶 if_status：別台電腦已回報其他狀態，就不歸檔
  if (payload.if_status !== undefined && payload.if_status !== target.data.status) {
    return { ok: true, id: id, skipped: true };
  }

  if (payload.status !== undefined) {
    var nextStatus = String(payload.status).trim().toLowerCase();
    if (!VALID_STATUSES.hasOwnProperty(nextStatus)) {
      return { ok: false, error: 'INVALID_STATUS' };
    }
    target.data.status = nextStatus;
  }
  if (payload.archived !== undefined) {
    target.data.archived = parseBool_(payload.archived);
  }
  // 一併更新時間，讓之後才送到的舊快照不會還原這次操作
  target.data.updated_at = nowTaipeiIso_();

  sheet.getRange(target.rowIndex, 1, 1, headers.length).setValues([rowToArray_(headers, target.data)]);
  return { ok: true, id: id, status: target.data.status, archived: parseBool_(target.data.archived) };
}

function handleToggleAi_(ss, payload) {
  var aiId = String(payload.ai_id || '').trim().toLowerCase();
  if (!aiId) return { ok: false, error: 'MISSING_AI_ID' };

  var cfgInfo = readSheetRows_(ss, SHEET_NAMES.CONFIG);
  var sheet = cfgInfo.sheet;
  var headers = cfgInfo.headers;
  var target = null;
  for (var i = 0; i < cfgInfo.rows.length; i++) {
    if (String(cfgInfo.rows[i].data.ai_id || '').trim().toLowerCase() === aiId) {
      target = cfgInfo.rows[i];
      break;
    }
  }
  if (!target) return { ok: false, error: 'AI_NOT_FOUND' };

  var nextEnabled = payload.enabled !== undefined
    ? parseBool_(payload.enabled)
    : !parseBool_(target.data.enabled);
  target.data.enabled = nextEnabled;

  sheet.getRange(target.rowIndex, 1, 1, headers.length).setValues([rowToArray_(headers, target.data)]);
  return { ok: true, ai_id: aiId, enabled: nextEnabled };
}

function handlePostAction_(ss, action, payload) {
  if (action === 'upsert_status') {
    var isBatch = Array.isArray(payload.items);
    var result = handleUpsertStatus_(ss, isBatch ? payload.items : [payload.item || payload]);
    // 手機單筆新增時，被拒絕要讓畫面顯示錯誤
    if (!isBatch && result.ok && result.rejected.length > 0) {
      return { ok: false, error: 'PHI_REJECTED' };
    }
    return result;
  }
  if (action === 'upsert_quotas') {
    return handleUpsertQuotas_(ss, Array.isArray(payload.quotas) ? payload.quotas : (Array.isArray(payload.items) ? payload.items : []));
  }
  if (action === 'mark_status') return handleMarkStatus_(ss, payload);
  if (action === 'toggle_ai') return handleToggleAi_(ss, payload);
  return { ok: false, error: 'UNKNOWN_ACTION' };
}

function doPost(e) {
  var payload = {};
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : (e && e.parameter && e.parameter.payload ? e.parameter.payload : '');
    if (raw) payload = JSON.parse(raw);
  } catch (err) {
    return jsonResponse_({ ok: false, error: 'INVALID_JSON' });
  }

  var token = (payload && payload.token) || (e && e.parameter && e.parameter.token) || '';
  var expectedToken = getHubToken_();
  if (!expectedToken || token !== expectedToken) {
    return jsonResponse_({ ok: false, error: 'UNAUTHORIZED' });
  }

  var action = String((payload && payload.action) || (e && e.parameter && e.parameter.action) || '').trim();
  var lock = LockService.getScriptLock();
  // 等待時間要短於採集器與手機的 15 秒逾時
  if (!lock.tryLock(10000)) {
    return jsonResponse_({ ok: false, error: 'LOCK_TIMEOUT' });
  }
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var result = handlePostAction_(ss, action, payload);
    if (result.ok) {
      var dashboard = refreshDashboardCache_(ss);
      // 手機操作後直接用這份更新畫面，省一次往返
      if (payload.return_dashboard && dashboard) result.dashboard = dashboard;
    }
    return jsonResponse_(result);
  } finally {
    try {
      SpreadsheetApp.flush(); // 先確實寫入，下一台電腦取得 Lock 後才不會讀到舊資料
    } finally {
      lock.releaseLock();
    }
  }
}

/* ============================================================================
 * 24/7 Google Drive 雲端 AI_TaskQueue 自動掃描（不依賴任何電腦開機）
 * 指令碼屬性（專案設定 -> 指令碼屬性）：
 *   TASKQUEUE_FOLDER_ID     = Google Drive 中 AI_TaskQueue 資料夾 ID（必填）
 *   HOST_ALIASES            = 選填 JSON，例如 {"RAW-HOST":"ShortName"}
 *   TASKQUEUE_MAX_DONE_HOURS = 選填，預設 72
 * ============================================================================ */

var GOOGLE_DOC_MIME_ = 'application/vnd.google-apps.document';
var CLOUD_MAX_MD_BYTES_ = 512 * 1024;
var CLOUD_TASK_FOLDERS_ = {
  '01_inbox': { status: 'waiting', kind: 'task_inbox', prefix: '[待領任務] ' },
  '02_in_progress': { status: 'in_progress', kind: 'task_running', prefix: '[執行中] ' },
  '03_done': { status: 'done', kind: 'task_done', prefix: '[已完成] ' }
};

function taskBaseName_(fileName) {
  return String(fileName || '')
    .replace(/^GEMINI_RESULT_/i, '')
    .replace(/(_result)?\.(md|gdoc)$/i, '');
}

function sha256Hex_(text) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(text || ''),
    Utilities.Charset.UTF_8
  );
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function cloudTaskItemId_(fileName) {
  return 'tq_' + sha256Hex_(taskBaseName_(fileName)).slice(0, 16);
}

function isDriveGoogleDoc_(fileName, mimeType) {
  return mimeType === GOOGLE_DOC_MIME_ || /\.gdoc$/i.test(String(fileName || ''));
}

function isCloudResultFile_(fileName, mimeType) {
  var name = String(fileName || '');
  var lower = name.toLowerCase();
  if (lower.indexOf('.bak') !== -1) return false;
  if (/_result\.md$/i.test(name)) return true;
  if (/^GEMINI_RESULT_/i.test(name) && (mimeType === GOOGLE_DOC_MIME_ || /\.(gdoc|md)$/i.test(name))) {
    return true;
  }
  return false;
}

function normalizeCloudHost_(rawHost, hostAliases) {
  var trimmed = String(rawHost || '').trim();
  if (!trimmed) return '';
  var lower = trimmed.toLowerCase();
  if (hostAliases && typeof hostAliases === 'object') {
    var keys = Object.keys(hostAliases);
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i]).trim().toLowerCase() === lower) {
        var mapped = String(hostAliases[keys[i]] || '').trim();
        if (mapped) return mapped;
      }
    }
  }
  if (lower === 'cloud' || lower === 'geminiapp' || lower === 'web' || lower === 'schedule') return 'CLOUD';
  if (lower === 'any' || lower === 'shared') return 'ANY';
  return trimmed;
}

function parseFrontmatterLines_(lines) {
  var fm = {};
  for (var i = 0; i < lines.length; i++) {
    var cleaned = String(lines[i]).replace(/\s+#.*$/, '').trim();
    var idx = cleaned.indexOf(':');
    if (idx === -1) continue;
    fm[cleaned.slice(0, idx).trim().toLowerCase()] = cleaned.slice(idx + 1).trim();
  }
  return fm;
}

function parseTaskFrontmatter_(raw) {
  var text = String(raw || '');
  var match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (match) {
    return { fm: parseFrontmatterLines_(match[1].split(/\r?\n/)), body: text.slice(match[0].length) };
  }
  var lines = text.split(/\r?\n/);
  var headerLines = [];
  var i = 0;
  while (i < lines.length) {
    var trimmed = lines[i].trim();
    if (!trimmed || trimmed.charAt(0) === '#') break;
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]*\s*:/.test(trimmed)) break;
    headerLines.push(lines[i]);
    i += 1;
  }
  if (headerLines.length > 0) {
    return { fm: parseFrontmatterLines_(headerLines), body: lines.slice(i).join('\n') };
  }
  return { fm: {}, body: text };
}

function parseCloudTaskTimestamp_(createdAt, fallbackIso) {
  if (createdAt) {
    var cleaned = String(createdAt).replace(/\s*\([^)]*\)\s*$/, '').trim();
    var normalized = cleaned.replace(' ', 'T');
    var candidate = /[+-]\d{2}:\d{2}|Z$/i.test(normalized)
      ? normalized
      : (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized) ? normalized + ':00+08:00' : normalized + '+08:00');
    if (!isNaN(Date.parse(candidate))) return candidate;
  }
  return fallbackIso || nowTaipeiIso_();
}

function sanitizeCloudSummary_(text, maxLen) {
  var limit = maxLen || 110;
  if (!text) return '';
  var cleaned = String(text)
    .replace(/^#+\s*/gm, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (containsSuspectedPhi(cleaned)) return null;
  if (cleaned.length <= limit) return cleaned;
  return cleaned.slice(0, Math.max(1, limit - 1)).replace(/\s+$/, '') + '…';
}

function parseCloudTaskItem_(content, fileName, folderName, mimeType, options) {
  var folderMeta = CLOUD_TASK_FOLDERS_[folderName];
  if (!folderMeta) return null;
  var lowerName = String(fileName || '').toLowerCase();
  if (lowerName.indexOf('.bak') !== -1) return null;
  if (folderName === '03_done') {
    if (!isCloudResultFile_(fileName, mimeType)) return null;
  } else if (!/\.md$/i.test(fileName)) {
    return null;
  }

  var parsed = parseTaskFrontmatter_(content);
  var origParsed = parseTaskFrontmatter_(options.originalContent || '');
  var fm = parsed.fm;
  var original = origParsed.fm;

  var isGeminiRes = /^GEMINI_RESULT_/i.test(fileName);
  var toVal = String(fm.to || original.to || '').toLowerCase();
  var rawHost = fm.host || original.host || '';
  var normalizedCardHost = normalizeCloudHost_(rawHost, options.hostAliases);
  var rawFrom = fm.from || original.from || '';
  var fromVal = String(rawFrom).toLowerCase();
  var fromActor = normalizeActorLabel_(rawFrom);

  if (toVal === 'codex' && !options.includeCodex) return null;

  var aiId = 'agy';
  var displayName = 'AGY';
  var isCloudAgent = false;
  if (toVal === 'muse') {
    aiId = 'muse';
    displayName = 'Muse';
    isCloudAgent = true;
  } else if (toVal === 'gemini-app' || toVal === 'gemini_app' || toVal === 'gemini app' || (isGeminiRes && !toVal)) {
    aiId = 'gemini';
    displayName = 'Gemini App';
    isCloudAgent = true;
  } else if (toVal === 'duet' || ((toVal === 'claude' || (folderName === '03_done' && fromVal === 'claude' && !toVal && !isGeminiRes)) && normalizedCardHost === 'CLOUD')) {
    aiId = 'duet';
    displayName = 'Claude Duet';
    isCloudAgent = true;
  } else if (toVal === 'claude' || (folderName === '03_done' && fromVal === 'claude' && !toVal && !isGeminiRes)) {
    aiId = 'claude';
    displayName = 'Claude';
  } else if (toVal === 'codex') {
    aiId = 'codex';
    displayName = 'Codex';
  } else if (toVal === 'gemini' || toVal === 'antigravity') {
    aiId = 'agy';
    displayName = 'AGY';
  }

  var sourceHost = isCloudAgent ? 'CLOUD' : (normalizedCardHost || 'ANY');
  var titleMatch = parsed.body.match(/^#\s+(.+)$/m) || origParsed.body.match(/^#\s+(.+)$/m);
  var base = taskBaseName_(fileName);
  var rawTitle = titleMatch ? titleMatch[1].trim() : base;

  if (anySuspectedPhi_([rawTitle, sourceHost, fromActor, base])) {
    return { phiBlocked: true, fileName: fileName };
  }

  var summary = sanitizeCloudSummary_(folderMeta.prefix + rawTitle, 110);
  if (summary === null) {
    return { phiBlocked: true, fileName: fileName };
  }

  var updatedAt = parseCloudTaskTimestamp_(
    fm.created_at || fm.created || original.created_at || original.created,
    options.mtimeIso
  );

  return {
    id: cloudTaskItemId_(fileName),
    ai_id: aiId,
    display_name: displayName,
    status: folderMeta.status,
    item_kind: folderMeta.kind,
    from_actor: fromActor,
    summary: summary,
    updated_at: updatedAt,
    source_host: sourceHost,
    action_url: '',
    task_ref: 'taskq:' + base
  };
}

/** 只留 frontmatter 與標題，任務卡其餘內容不放進快取。 */
function cardHeaderOnly_(content) {
  var fmBlock = content.match(/^---\r?\n[\s\S]*?\r?\n---/);
  var header = fmBlock ? fmBlock[0] : content.slice(0, content.length - parseTaskFrontmatter_(content).body.length);
  var title = content.slice(header.length).match(/^#\s+(.+)$/m);
  return header + '\n' + (title ? '\n' + title[0] : '');
}

/**
 * 檔案沒變就用快取，不重新下載：個人帳號的觸發器每天總執行時間有上限（90 分鐘），
 * 每 5 分鐘都重讀全部任務卡會用完額度，當天的雲端更新就會停掉。
 */
function readDriveMarkdownSafe_(file) {
  try {
    // 檔名可能是 .md，實際卻是 Google 文件；getBlob 會得到 PDF 亂碼，也違反不讀 Google 文件的規則
    if (isDriveGoogleDoc_(file.getName(), file.getMimeType())) return '';
    if (file.getSize && file.getSize() > CLOUD_MAX_MD_BYTES_) return '';
    var cache = CacheService.getScriptCache();
    var cacheKey = 'card_' + file.getId() + '_' + file.getLastUpdated().getTime();
    var hit = cache.get(cacheKey);
    if (hit !== null) return hit;
    var header = cardHeaderOnly_(file.getBlob().getDataAsString('UTF-8'));
    try { cache.put(cacheKey, header, 21600); } catch (ignore) {}
    return header;
  } catch (err) {
    return '';
  }
}

function findChildFolderByName_(parentFolder, name) {
  var iter = parentFolder.getFoldersByName(name);
  return iter.hasNext() ? iter.next() : null;
}

/**
 * 由 Google Apps Script 雲端每 5 分鐘自動執行，掃描 Google Drive 的 AI_TaskQueue，
 * 更新 status_feed 並自動歸檔已消失或逾期的任務卡（完全不依賴本機電腦開機）。
 */
function syncTaskQueueFromDrive() {
  var props = PropertiesService.getScriptProperties();
  var folderId = String(props.getProperty('TASKQUEUE_FOLDER_ID') || '').trim();
  if (!folderId) {
    return { ok: false, error: 'MISSING_TASKQUEUE_FOLDER_ID' };
  }

  var hostAliases = {};
  var rawAliases = props.getProperty('HOST_ALIASES');
  if (rawAliases) {
    try {
      hostAliases = JSON.parse(rawAliases) || {};
    } catch (ignore) {}
  }

  var maxDoneHours = Number(props.getProperty('TASKQUEUE_MAX_DONE_HOURS') || 72);
  if (isNaN(maxDoneHours) || maxDoneHours <= 0) maxDoneHours = 72;
  var maxDoneAgeMs = maxDoneHours * 3600000;
  var includeCodex = parseBool_(props.getProperty('CODEX_ENABLED'));

  var rootFolder;
  try {
    rootFolder = DriveApp.getFolderById(folderId);
  } catch (err) {
    return { ok: false, error: 'TASKQUEUE_FOLDER_NOT_FOUND' };
  }

  var folderOrder = ['01_inbox', '02_in_progress', '03_done'];
  var folderFiles = {};
  var origCardByFolderAndBase = { '03_done': {}, '02_in_progress': {}, '01_inbox': {} };
  var complete = true;

  for (var f = 0; f < folderOrder.length; f++) {
    var fname = folderOrder[f];
    var sub = findChildFolderByName_(rootFolder, fname);
    if (!sub) {
      complete = false;
      folderFiles[fname] = [];
      continue;
    }
    var list = [];
    var iter = sub.getFiles();
    while (iter.hasNext()) {
      var file = iter.next();
      var name = file.getName();
      var mime = file.getMimeType();
      list.push({ file: file, name: name, mime: mime, mtimeMs: file.getLastUpdated().getTime() });
      if (/\.md$/i.test(name) && !/_result\.md$/i.test(name) && !/^GEMINI_RESULT_/i.test(name) && name.toLowerCase().indexOf('.bak') === -1) {
        origCardByFolderAndBase[fname][taskBaseName_(name)] = file;
      }
    }
    folderFiles[fname] = list;
  }

  var nowMs = Date.now();
  var itemsById = {};
  var seenIds = {};
  var warnings = [];
  var origContentCache = {};

  function getOriginalContent_(base) {
    if (origContentCache.hasOwnProperty(base)) return origContentCache[base];
    var searchOrder = ['03_done', '02_in_progress', '01_inbox'];
    for (var s = 0; s < searchOrder.length; s++) {
      var origFile = origCardByFolderAndBase[searchOrder[s]][base];
      if (origFile) {
        origContentCache[base] = readDriveMarkdownSafe_(origFile);
        return origContentCache[base];
      }
    }
    origContentCache[base] = '';
    return '';
  }

  for (var fi = 0; fi < folderOrder.length; fi++) {
    var folderName = folderOrder[fi];
    var entries = folderFiles[folderName] || [];
    for (var ei = 0; ei < entries.length; ei++) {
      var entry = entries[ei];
      if (entry.name.toLowerCase().indexOf('.bak') !== -1) continue;
      if (folderName === '03_done') {
        if (!isCloudResultFile_(entry.name, entry.mime)) continue;
        if (nowMs - entry.mtimeMs > maxDoneAgeMs) continue;
      } else if (!/\.md$/i.test(entry.name)) {
        continue;
      }

      var id = cloudTaskItemId_(entry.name);
      seenIds[id] = true;

      // 絕不讀取 Google 文件內容（防個資／信箱），僅從原任務卡讀取標題與收件人
      var content = isDriveGoogleDoc_(entry.name, entry.mime) ? '' : readDriveMarkdownSafe_(entry.file);
      var originalContent = folderName === '03_done' ? getOriginalContent_(taskBaseName_(entry.name)) : '';
      var mtimeIso = Utilities.formatDate(new Date(entry.mtimeMs), 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm:ss'+08:00'");

      var item = parseCloudTaskItem_(content, entry.name, folderName, entry.mime, {
        includeCodex: includeCodex,
        hostAliases: hostAliases,
        mtimeIso: mtimeIso,
        originalContent: originalContent
      });
      if (!item) continue;
      if (item.phiBlocked) {
        warnings.push('PHI_SKIPPED:' + entry.name);
        continue;
      }
      itemsById[item.id] = item;
    }
  }

  var items = Object.keys(itemsById).map(function (k) { return itemsById[k]; });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return { ok: false, error: 'LOCK_TIMEOUT' };
  }

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var upsertRes = items.length > 0
      ? handleUpsertStatus_(ss, items)
      : { ok: true, upserted: 0, skipped: 0, rejected: [] };

    var archivedCount = 0;
    if (complete) {
      var statusInfo = readSheetRows_(ss, SHEET_NAMES.STATUS);
      var sheet = statusInfo.sheet;
      var headers = statusInfo.headers;
      if (sheet && headers.length > 0) {
        for (var r = 0; r < statusInfo.rows.length; r++) {
          var rowWrap = statusInfo.rows[r];
          var ref = String(rowWrap.data.task_ref || '').trim();
          var rowId = String(rowWrap.data.id || '').trim();
          if (!isTaskCard_(ref) || parseBool_(rowWrap.data.archived)) continue;
          if (!seenIds[rowId]) {
            rowWrap.data.archived = true;
            sheet.getRange(rowWrap.rowIndex, 1, 1, headers.length).setValues([rowToArray_(headers, rowWrap.data)]);
            archivedCount += 1;
          }
        }
      }
    }

    refreshDashboardCache_(ss);
    return {
      ok: true,
      scanned: items.length,
      upserted: upsertRes.upserted || 0,
      skipped: upsertRes.skipped || 0,
      archived: archivedCount,
      warnings: warnings
    };
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}

/**
 * 一鍵建立每 5 分鐘雲端排程並立即執行一次測試。
 * 在 Apps Script 編輯器上方下拉選取此函式並按「執行」即可。
 */
function setupCloudTaskQueueTrigger() {
  removeCloudTaskQueueTrigger();
  ScriptApp.newTrigger('syncTaskQueueFromDrive')
    .timeBased()
    .everyMinutes(5)
    .create();
  return syncTaskQueueFromDrive();
}

/** 一鍵移除雲端排程觸發器。 */
function removeCloudTaskQueueTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'syncTaskQueueFromDrive') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}
