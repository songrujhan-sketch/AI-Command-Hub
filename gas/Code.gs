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
  var counts = { waiting: 0, in_progress: 0, done: 0 };
  for (var j = 0; j < statusData.rows.length; j++) {
    var s = statusData.rows[j].data;
    var sAiId = String(s.ai_id || '').trim().toLowerCase();
    var cfg = configMap[sAiId];
    if (cfg && !cfg.enabled) continue;
    if (parseBool_(s.archived)) continue;

    var statusVal = String(s.status || 'done').trim().toLowerCase();
    if (!VALID_STATUSES.hasOwnProperty(statusVal)) statusVal = 'done';
    counts[statusVal] += 1;

    activeItems.push({
      id: String(s.id || ''),
      ai_id: sAiId,
      display_name: String(s.display_name || (cfg ? cfg.display_name : sAiId)),
      status: statusVal,
      summary: String(s.summary || ''),
      updated_at: String(s.updated_at || ''),
      source_host: String(s.source_host || ''),
      action_url: String(s.action_url || ''),
      task_ref: String(s.task_ref || ''),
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

function doGet(e) {
  var params = (e && e.parameter) ? e.parameter : {};
  var expectedToken = getHubToken_();
  if (!expectedToken || params.token !== expectedToken) {
    return jsonResponse_({ ok: false, error: 'UNAUTHORIZED' });
  }

  var action = String(params.action || 'dashboard').trim();
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (action === 'dashboard') {
    return jsonResponse_(buildDashboard_(ss));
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
  var headers = statusInfo.headers;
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
  var skipped = 0;
  var rejected = [];
  for (var j = 0; j < items.length; j++) {
    var item = items[j];
    if (!item || typeof item !== 'object') continue;

    var summary = String(item.summary || '').trim();
    var taskRef = String(item.task_ref || '').trim();
    var actionUrl = String(item.action_url || '').trim();
    if (anySuspectedPhi_([summary, taskRef, actionUrl, item.source_host, item.display_name])) {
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
      archived: archived
    };

    var rowArr = rowToArray_(headers, record);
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

  return { ok: true, upserted: upserted, skipped: skipped, rejected: rejected };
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
    if (action === 'upsert_status') {
      var isBatch = Array.isArray(payload.items);
      var result = handleUpsertStatus_(ss, isBatch ? payload.items : [payload.item || payload]);
      // 手機單筆新增時，被拒絕要讓畫面顯示錯誤
      if (!isBatch && result.ok && result.rejected.length > 0) {
        return jsonResponse_({ ok: false, error: 'PHI_REJECTED' });
      }
      return jsonResponse_(result);
    }
    if (action === 'upsert_quotas') {
      var quotas = Array.isArray(payload.quotas) ? payload.quotas : (Array.isArray(payload.items) ? payload.items : []);
      return jsonResponse_(handleUpsertQuotas_(ss, quotas));
    }
    if (action === 'mark_status') {
      return jsonResponse_(handleMarkStatus_(ss, payload));
    }
    if (action === 'toggle_ai') {
      return jsonResponse_(handleToggleAi_(ss, payload));
    }
    return jsonResponse_({ ok: false, error: 'UNKNOWN_ACTION' });
  } finally {
    try {
      SpreadsheetApp.flush(); // 先確實寫入，下一台電腦取得 Lock 後才不會讀到舊資料
    } finally {
      lock.releaseLock();
    }
  }
}
