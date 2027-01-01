// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: robot;

/**
 * AI Command Hub — iPhone 14 Large / Medium Widget (Scriptable)
 * 設定方式：貼上本腳本後直接按右下角「▶」執行，依視窗填入 GAS 網址、HUB_TOKEN 與 PWA 網址即可。
 * 提示：若加入 Medium 小工具（或在 Widget Parameter 輸入 quota），會只顯示 Claude 暖棕 + AGY 深藍額度進度條。
 */

const CONFIG_FILENAME = 'ai-command-hub-config.json';
const CACHE_FILENAME = 'ai-command-hub-cache.json';

const INLINE_CONFIG = {
  gasUrl: '',
  token: '',
  pwaUrl: ''
};

const STATUS_ORDER = { waiting: 0, in_progress: 1, done: 2 };

function getFileManager() {
  try {
    const icloud = FileManager.iCloud();
    icloud.documentsDirectory();
    return icloud;
  } catch {
    return FileManager.local();
  }
}

/**
 * 設定與快取在 App 本機另存一份：iCloud 檔案可能被系統移出手機，
 * 小工具在背景讀不到時會誤顯示範例或「無法連線」。
 */
function localPath(name) {
  const local = FileManager.local();
  return local.joinPath(local.documentsDirectory(), name);
}

function readLocalJson(name) {
  try {
    return JSON.parse(FileManager.local().readString(localPath(name)));
  } catch {
    return null;
  }
}

function writeLocalJson(name, data) {
  try {
    FileManager.local().writeString(localPath(name), JSON.stringify(data));
  } catch {
    // 寫不進去時仍可使用 iCloud 的設定
  }
}

async function loadConfig(fm) {
  const cfg = await loadSharedConfig(fm);
  if (cfg.gasUrl && cfg.token) {
    writeLocalJson(CONFIG_FILENAME, cfg);
    return cfg;
  }
  return readLocalJson(CONFIG_FILENAME) || cfg;
}

async function loadSharedConfig(fm) {
  const dir = fm.documentsDirectory();
  const cfgPath = fm.joinPath(dir, CONFIG_FILENAME);
  if (!fm.fileExists(cfgPath)) {
    return { ...INLINE_CONFIG };
  }
  try {
    try {
      if (fm.isFileStoredIniCloud(cfgPath) && !fm.isFileDownloaded(cfgPath)) {
        await fm.downloadFileFromiCloud(cfgPath);
      }
    } catch {
      // 本機 FileManager.local() 不需處理 iCloud 下載
    }
    const parsed = JSON.parse(fm.readString(cfgPath));
    return {
      gasUrl: parsed.gasUrl || INLINE_CONFIG.gasUrl || '',
      token: parsed.token || INLINE_CONFIG.token || '',
      pwaUrl: parsed.pwaUrl || INLINE_CONFIG.pwaUrl || ''
    };
  } catch {
    return { ...INLINE_CONFIG };
  }
}

function saveConfig(fm, cfg) {
  const dir = fm.documentsDirectory();
  if (!fm.fileExists(dir)) {
    fm.createDirectory(dir, true);
  }
  const cfgPath = fm.joinPath(dir, CONFIG_FILENAME);
  fm.writeString(cfgPath, JSON.stringify({
    gasUrl: String(cfg.gasUrl || '').trim(),
    token: String(cfg.token || '').trim(),
    pwaUrl: String(cfg.pwaUrl || '').trim()
  }, null, 2));
}

async function promptSetupDialog(existingCfg) {
  const alert = new Alert();
  alert.title = 'AI Command Hub 連線設定';
  alert.message = '貼上你的 Google Apps Script 網址、HUB_TOKEN 與 PWA 網址後按儲存（設定將自動存於 Scriptable）。';
  alert.addTextField('GAS Web App 網址（/exec 結尾）', existingCfg.gasUrl || '');
  alert.addTextField('HUB_TOKEN 密鑰', existingCfg.token || '');
  alert.addTextField('PWA 網址（點小工具開啟，可選）', existingCfg.pwaUrl || '');
  alert.addAction('儲存並預覽');
  alert.addCancelAction('取消／看範例');

  const choice = await alert.presentAlert();
  if (choice === -1) return null;

  return {
    gasUrl: alert.textFieldValue(0).trim(),
    token: alert.textFieldValue(1).trim(),
    pwaUrl: alert.textFieldValue(2).trim()
  };
}

async function fetchDashboard(cfg) {
  if (!cfg.gasUrl || !cfg.token) {
    return {
      ok: true,
      isDemo: true,
      generated_at: new Date().toISOString(),
      counts: {
        waiting: 2,
        in_progress: 0,
        done: 2,
        task_inbox: 1,
        task_running: 0,
        task_done: 2,
        chat_waiting: 1
      },
      latest_per_slot: [
        {
          ai_id: 'agy',
          display_name: 'AGY',
          status: 'waiting',
          item_kind: 'task_inbox',
          from_actor: 'AGY',
          source_host: 'PC-2',
          task_ref: 'taskq:demo_1',
          summary: '[待領任務] 在工作站前置安裝 AI-Command-Hub',
          updated_at: new Date().toISOString()
        },
        {
          ai_id: 'claude',
          display_name: 'Claude',
          status: 'waiting',
          item_kind: 'chat',
          from_actor: '',
          source_host: 'PC-1',
          task_ref: 'claude_code:PC-1:demo',
          summary: '請確認是否套用最新設定檔',
          updated_at: new Date(Date.now() - 10 * 60000).toISOString()
        },
        {
          ai_id: 'muse',
          display_name: 'Muse',
          status: 'done',
          item_kind: 'task_done',
          from_actor: 'Claude',
          source_host: 'CLOUD',
          task_ref: 'taskq:demo_2',
          summary: '[已完成] 每日排程巡檢清單回報',
          updated_at: new Date(Date.now() - 60 * 60000).toISOString()
        },
        {
          ai_id: 'gemini',
          display_name: 'Gemini App',
          status: 'done',
          item_kind: 'task_done',
          from_actor: 'Claude',
          source_host: 'CLOUD',
          task_ref: 'taskq:demo_3',
          summary: '[已完成] 文獻核對與摘要整理',
          updated_at: new Date(Date.now() - 120 * 60000).toISOString()
        }
      ],
      quotas: [
        {
          key: 'agy_gemini_5h',
          provider: 'agy',
          bucket: '5h',
          remaining_pct: 16,
          reset_at: new Date(Date.now() + 3 * 3600000).toISOString(),
          stale: false
        },
        {
          key: 'agy_gemini_weekly',
          provider: 'agy',
          bucket: 'weekly',
          remaining_pct: 75,
          reset_at: new Date(Date.now() + 4 * 86400000).toISOString(),
          stale: false
        },
        {
          key: 'agy_3p_weekly',
          provider: 'agy',
          bucket: 'weekly',
          remaining_pct: 56,
          reset_at: new Date(Date.now() + 3 * 86400000).toISOString(),
          stale: false
        }
      ]
    };
  }

  const sep = cfg.gasUrl.includes('?') ? '&' : '?';
  const url = `${cfg.gasUrl}${sep}action=dashboard&token=${encodeURIComponent(cfg.token)}`;
  let apiError = '';
  // GAS 冷啟動偶爾逾時，重試一次；總時間要短於 iOS 給小工具的執行時間
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const req = new Request(url);
      req.timeoutInterval = 10;
      const data = await req.loadJSON();
      if (data && data.ok) {
        writeLocalJson(CACHE_FILENAME, data);
        return data;
      }
      apiError = data && data.error ? String(data.error) : 'API 回傳異常';
      if (apiError === 'UNAUTHORIZED') break;
    } catch (err) {
      apiError = err && err.message ? String(err.message) : '網路連線逾時';
    }
  }

  const cached = readLocalJson(CACHE_FILENAME);
  if (cached) {
    return { ...cached, isCached: true };
  }
  return { ok: false, error: apiError || '無法連線' };
}

function formatShortDate(isoStr) {
  if (!isoStr) return '--/--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '--/--';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${m}/${day}`;
}

function formatShortTime(isoStr) {
  if (!isoStr) return '--:--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '--:--';
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

function formatResetLabel(isoStr, remainingPct) {
  if (!isoStr) {
    return remainingPct === 100 ? '滿額待機' : '尚未同步';
  }
  const targetMs = Date.parse(isoStr);
  if (Number.isNaN(targetMs)) return '--';
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return '即將重設';

  const hours = Math.round(diffMs / 3600000);
  if (hours < 1) {
    const mins = Math.max(1, Math.round(diffMs / 60000));
    return `${mins} 分鐘後重設`;
  }
  if (hours < 24) {
    return `${hours} 小時後重設`;
  }
  const d = new Date(targetMs);
  return `${d.getMonth() + 1}月${d.getDate()}日重設`;
}

function findQuota(quotas, key) {
  return (quotas || []).find((q) => q.key === key) || null;
}

function resolveUsedPct(quota) {
  if (!quota || quota.remaining_pct === null || quota.remaining_pct === undefined || quota.remaining_pct === '') {
    return null;
  }
  const rem = Number(quota.remaining_pct);
  if (Number.isNaN(rem)) return null;
  return Math.max(0, Math.min(100, Math.round(100 - rem)));
}

function barColorForUsage(usedPct, defaultColorHex, stale) {
  if (stale || usedPct === null) return '#6B6A65';
  if (usedPct >= 80) return '#E5484D';
  if (usedPct >= 55) return '#D97757';
  return defaultColorHex;
}

function drawProgressBarImage(usedPct, barColorHex, width = 300, height = 5) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const radius = height / 2;
  const trackPath = new Path();
  trackPath.addRoundedRect(new Rect(0, 0, width, height), radius, radius);
  ctx.setFillColor(new Color('#3A3A37'));
  ctx.addPath(trackPath);
  ctx.fillPath();

  if (usedPct !== null && usedPct > 0) {
    const fillW = Math.max(height, Math.round((Math.min(100, usedPct) / 100) * width));
    const fillPath = new Path();
    fillPath.addRoundedRect(new Rect(0, 0, fillW, height), radius, radius);
    ctx.setFillColor(new Color(barColorHex));
    ctx.addPath(fillPath);
    ctx.fillPath();
  }

  return ctx.getImage();
}

function addQuotaSection(parent, opts) {
  const box = parent.addStack();
  box.layoutVertically();

  // 標題列（比照官方 Claude 用量小工具：左側圖示＋名稱，右側更新時間）
  const topRow = box.addStack();
  topRow.layoutHorizontally();
  topRow.centerAlignContent();

  const iconTxt = topRow.addText(opts.glyph);
  iconTxt.font = Font.semiboldSystemFont(14);
  iconTxt.textColor = new Color(opts.accentHex);

  topRow.addSpacer(5);

  const titleTxt = topRow.addText(opts.title);
  titleTxt.font = Font.boldSystemFont(15);
  titleTxt.textColor = new Color('#F5F4F0');

  topRow.addSpacer();

  const rightTxt = topRow.addText(opts.statusText || '');
  rightTxt.font = Font.regularSystemFont(10.5);
  rightTxt.textColor = new Color('#9B9A94');

  box.addSpacer(7);

  for (let i = 0; i < opts.rows.length; i += 1) {
    const r = opts.rows[i];
    const usedPct = resolveUsedPct(r.quota);
    const stale = Boolean(r.quota && r.quota.stale);
    const resetText = r.quota
      ? formatResetLabel(r.quota.reset_at, r.quota.remaining_pct)
      : '尚未同步';

    const labelRow = box.addStack();
    labelRow.layoutHorizontally();
    labelRow.centerAlignContent();

    const nameEl = labelRow.addText(r.label);
    nameEl.font = Font.mediumSystemFont(11.5);
    nameEl.textColor = new Color('#E8E6DF');

    labelRow.addSpacer();

    const resetEl = labelRow.addText(`${resetText} · `);
    resetEl.font = Font.regularSystemFont(10.5);
    resetEl.textColor = new Color('#9B9A94');

    const pctText = usedPct !== null ? `${usedPct}%` : '--';
    const pctEl = labelRow.addText(pctText);
    pctEl.font = Font.boldSystemFont(11);
    pctEl.textColor = usedPct !== null && usedPct >= 80
      ? new Color('#FCA5A5')
      : new Color('#FFFFFF');

    box.addSpacer(3);

    const barColor = barColorForUsage(usedPct, opts.defaultBarHex, stale);
    const barImg = drawProgressBarImage(usedPct, barColor, 300, 5);
    const imgEl = box.addImage(barImg);
    imgEl.imageSize = new Size(300, 5);

    if (i < opts.rows.length - 1) {
      box.addSpacer(6);
    }
  }
}

function addHairline(parent, alpha = 0.1) {
  const line = parent.addStack();
  line.backgroundColor = new Color('#FFFFFF', alpha);
  line.size = new Size(0, 1);
  line.addSpacer();
}

function deriveItemKind(item) {
  if (item.item_kind) return item.item_kind;
  const isTask = String(item.task_ref || '').startsWith('taskq:');
  if (isTask) {
    if (item.status === 'waiting') return 'task_inbox';
    if (item.status === 'in_progress') return 'task_running';
    return 'task_done';
  }
  return 'chat';
}

function stripTaskPrefix(summary) {
  return String(summary || '')
    .replace(/^\[(待領任務|執行中|已完成)\]\s*/, '')
    .trim();
}

function formatFlowDisplay(item) {
  const kind = deriveItemKind(item);
  const host = formatHostLabel(item.source_host);
  const agent = item.display_name || item.ai_id || '';
  const target = `${host} · ${agent}`;
  const from = String(item.from_actor || '').trim();

  if (kind === 'task_inbox') {
    return {
      tag: '待領',
      dot: '●',
      tagColor: new Color('#D97757'),
      title: from ? `${from} → ${target}` : target
    };
  }
  if (kind === 'task_running') {
    return {
      tag: '執行',
      dot: '●',
      tagColor: new Color('#3B82F6'),
      title: from ? `${target}（← ${from}）` : target
    };
  }
  if (kind === 'task_done') {
    return {
      tag: '已交回',
      dot: '✓',
      tagColor: new Color('#9B9A94'),
      title: from ? `${target} → ${from}` : target
    };
  }
  if (item.status === 'waiting') {
    return {
      tag: '等你回',
      dot: '●',
      tagColor: new Color('#E5A93B'),
      title: target
    };
  }
  if (item.status === 'in_progress') {
    return {
      tag: '處理中',
      dot: '●',
      tagColor: new Color('#3B82F6'),
      title: target
    };
  }
  return {
    tag: '本輪結束',
    dot: '✓',
    tagColor: new Color('#9B9A94'),
    title: target
  };
}

function formatHostLabel(sourceHost) {
  const s = String(sourceHost || '').trim();
  if (!s) return '不限';
  const lower = s.toLowerCase();
  if (lower === 'cloud' || lower === 'geminiapp' || lower === 'web' || lower === 'schedule') return '雲端';
  if (lower === 'any' || lower === 'shared') return '不限';
  return s;
}

function buildDisplayItems(data) {
  const combined = [];
  const seenIds = new Set();
  const seenSlots = new Set();

  const sortCmp = (a, b) => {
    const pa = STATUS_ORDER[a.status] ?? 9;
    const pb = STATUS_ORDER[b.status] ?? 9;
    if (pa !== pb) return pa - pb;
    const ta = Date.parse(a.updated_at || '') || 0;
    const tb = Date.parse(b.updated_at || '') || 0;
    return tb - ta;
  };

  // 優先使用 GAS 回傳的 latest_per_slot；若尚未部署新版則由 items 依 (環境::ai_id) 去重
  const slotSource = (data.latest_per_slot && data.latest_per_slot.length > 0)
    ? data.latest_per_slot
    : [...(data.items || [])].sort(sortCmp);

  for (const it of slotSource) {
    if (!it) continue;
    const slotKey = `${formatHostLabel(it.source_host)}::${it.ai_id || ''}`;
    if (seenSlots.has(slotKey)) continue;
    seenSlots.add(slotKey);
    const idKey = it.id || `${slotKey}::${it.summary || ''}`;
    seenIds.add(idKey);
    combined.push(it);
  }

  if (combined.length < 4) {
    for (const it of [...(data.items || [])].sort(sortCmp)) {
      if (!it) continue;
      const idKey = it.id || `${it.ai_id || ''}::${it.summary || ''}`;
      if (seenIds.has(idKey)) continue;
      seenIds.add(idKey);
      combined.push(it);
    }
  }

  combined.sort(sortCmp);
  return combined;
}

function getLatestQuotaTime(quotas) {
  let latest = '';
  let latestMs = 0;
  for (const q of quotas || []) {
    if (!q || !q.updated_at) continue;
    const ms = Date.parse(q.updated_at) || 0;
    if (ms > latestMs) {
      latestMs = ms;
      latest = q.updated_at;
    }
  }
  return latest;
}

function buildWidget(data, cfg) {
  const widget = new ListWidget();
  widget.backgroundColor = new Color('#222220');
  widget.setPadding(12, 14, 10, 14);
  widget.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
  if (cfg.pwaUrl) {
    widget.url = cfg.pwaUrl;
  }

  if (!data || data.ok === false) {
    const errTitle = widget.addText('AI Command Hub 暫時無法連線');
    errTitle.font = Font.semiboldSystemFont(14);
    errTitle.textColor = new Color('#F5F4F0');
    if (data && data.error) {
      widget.addSpacer(6);
      const errDetail = widget.addText(`原因：${data.error}`);
      errDetail.font = Font.regularSystemFont(12);
      errDetail.textColor = new Color('#FCA5A5');
    }
    return widget;
  }

  const widgetFamily = typeof config !== 'undefined' && config.widgetFamily ? config.widgetFamily : 'large';
  const widgetParam = typeof args !== 'undefined' && args.widgetParameter ? String(args.widgetParameter).trim().toLowerCase() : '';
  const quotaOnly = widgetFamily === 'medium' || widgetParam === 'quota';

  const counts = data.counts || { waiting: 0, in_progress: 0, done: 0 };
  const items = buildDisplayItems(data);

  // 1. 選用：若 Parameter 含 with-claude 且已有真實同步數值，先顯示 Claude（炭黑無厚框）
  const c5 = findQuota(data.quotas, 'claude_5h');
  const c7 = findQuota(data.quotas, 'claude_7d');
  const cDuet = findQuota(data.quotas, 'claude_duet_7d');
  const hasClaudeValues = resolveUsedPct(c5) !== null || resolveUsedPct(c7) !== null;
  const showClaudeQuota = widgetParam.includes('with-claude') && hasClaudeValues;

  if (showClaudeQuota) {
    const claudeRows = [];
    if (resolveUsedPct(c5) !== null) claudeRows.push({ label: '目前工作階段', quota: c5 });
    if (resolveUsedPct(c7) !== null) claudeRows.push({ label: '每週 · 所有模型', quota: c7 });
    if (resolveUsedPct(cDuet) !== null) claudeRows.push({ label: '每週 · Duet / Fable', quota: cDuet });

    const claudeTime = getLatestQuotaTime([c5, c7, cDuet]);
    const claudeStatus = claudeTime ? `更新於 ${formatShortTime(claudeTime)}` : '等待同步';

    addQuotaSection(widget, {
      glyph: '✳',
      title: 'Claude',
      accentHex: '#D97757',
      defaultBarHex: '#3B82F6',
      statusText: claudeStatus,
      rows: claudeRows
    });

    widget.addSpacer(8);
    addHairline(widget, 0.1);
    widget.addSpacer(8);
  }

  // 2. AGY 額度區塊（比照官方 Claude 小工具暖炭黑極簡風）
  const aG5 = findQuota(data.quotas, 'agy_gemini_5h');
  const aGw = findQuota(data.quotas, 'agy_gemini_weekly');
  const a3w = findQuota(data.quotas, 'agy_3p_weekly');
  const agyTime = getLatestQuotaTime([aG5, aGw, a3w]);
  const syncPrefix = data.isDemo ? '範例' : data.isCached ? '離線' : '更新於';
  const agyStatus = agyTime
    ? `${syncPrefix} ${formatShortTime(agyTime)} ↻`
    : `${syncPrefix} ${formatShortTime(data.generated_at)} ↻`;

  addQuotaSection(widget, {
    glyph: '◈',
    title: 'AGY',
    accentHex: '#9B9A94',
    defaultBarHex: '#3B82F6',
    statusText: agyStatus,
    rows: [
      { label: 'Gemini · 5 小時', quota: aG5 },
      { label: 'Gemini · 每週', quota: aGw },
      { label: 'Claude/GPT · 每週', quota: a3w }
    ]
  });

  // 3. 下方任務流向區（1px 細線分隔，清楚區分「待領／執行／已交回」與「等你回」）
  if (!quotaOnly) {
    widget.addSpacer(9);
    addHairline(widget, 0.1);
    widget.addSpacer(7);

    const taskInboxCnt = counts.task_inbox !== undefined ? counts.task_inbox : (counts.waiting || 0);
    const chatWaitCnt = counts.chat_waiting || 0;
    const doneCnt = counts.task_done !== undefined ? counts.task_done : (counts.done || 0);
    const runningCnt = counts.task_running !== undefined ? counts.task_running : (counts.in_progress || 0);

    const secHeader = widget.addStack();
    secHeader.layoutHorizontally();
    secHeader.centerAlignContent();

    const secTitle = secHeader.addText('任務流向');
    secTitle.font = Font.mediumSystemFont(11);
    secTitle.textColor = new Color('#9B9A94');

    secHeader.addSpacer();

    const statsText = chatWaitCnt > 0
      ? `待領 ${taskInboxCnt} · 等你回 ${chatWaitCnt} · 已交回 ${doneCnt}`
      : `待領 ${taskInboxCnt} · 執行 ${runningCnt} · 已交回 ${doneCnt}`;
    const secStats = secHeader.addText(statsText);
    secStats.font = Font.regularSystemFont(10);
    secStats.textColor = new Color('#9B9A94');

    widget.addSpacer(6);

    const maxRows = showClaudeQuota ? 2 : 4;
    const visibleItems = items.slice(0, maxRows);
    for (let i = 0; i < visibleItems.length; i += 1) {
      const item = visibleItems[i];
      const flow = formatFlowDisplay(item);

      const row = widget.addStack();
      row.layoutVertically();

      const rowTop = row.addStack();
      rowTop.layoutHorizontally();
      rowTop.centerAlignContent();

      const dotEl = rowTop.addText(flow.dot);
      dotEl.font = Font.boldSystemFont(10);
      dotEl.textColor = flow.tagColor;

      rowTop.addSpacer(4);

      const tagEl = rowTop.addText(flow.tag);
      tagEl.font = Font.boldSystemFont(11);
      tagEl.textColor = flow.tagColor;

      rowTop.addSpacer(6);

      const titleEl = rowTop.addText(flow.title);
      titleEl.font = Font.semiboldSystemFont(11);
      titleEl.textColor = new Color('#F5F4F0');
      titleEl.lineLimit = 1;

      rowTop.addSpacer();

      const dateEl = rowTop.addText(formatShortDate(item.updated_at));
      dateEl.font = Font.regularSystemFont(10);
      dateEl.textColor = new Color('#9B9A94');

      const cleanSummary = stripTaskPrefix(item.summary) || '（無摘要）';
      const sumTxt = row.addText(cleanSummary);
      sumTxt.font = Font.regularSystemFont(10);
      sumTxt.textColor = new Color('#B8B6AF');
      sumTxt.lineLimit = showClaudeQuota ? 1 : 2;

      if (i < visibleItems.length - 1) {
        widget.addSpacer(5);
        addHairline(widget, 0.07);
        widget.addSpacer(5);
      }
    }
  }

  widget.addSpacer();
  return widget;
}

async function run() {
  const fm = getFileManager();
  let cfg = await loadConfig(fm);
  const inWidget = typeof config !== 'undefined' && config.runsInWidget;

  if (!inWidget && typeof Alert !== 'undefined') {
    if (!cfg.gasUrl || !cfg.token) {
      const updated = await promptSetupDialog(cfg);
      if (updated) {
        cfg = updated;
        saveConfig(fm, cfg);
      }
    } else {
      const menu = new Alert();
      menu.title = 'AI Command Hub';
      menu.message = '選擇要執行的操作：';
      menu.addAction('預覽最新 Widget');
      menu.addAction('修改連線設定');
      menu.addCancelAction('取消');
      const idx = await menu.presentAlert();
      if (idx === -1) {
        if (typeof Script !== 'undefined') Script.complete();
        return;
      }
      if (idx === 1) {
        const updated = await promptSetupDialog(cfg);
        if (updated) {
          cfg = updated;
          saveConfig(fm, cfg);
        }
      }
    }
  }

  const data = await fetchDashboard(cfg);
  const widget = buildWidget(data, cfg);

  if (inWidget) {
    Script.setWidget(widget);
  } else if (typeof widget.presentLarge === 'function') {
    await widget.presentLarge();
  }
  if (typeof Script !== 'undefined') {
    Script.complete();
  }
}

run();
