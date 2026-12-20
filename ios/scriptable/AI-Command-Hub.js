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

async function loadConfig(fm) {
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

function loadCache(fm) {
  const dir = fm.documentsDirectory();
  const cachePath = fm.joinPath(dir, CACHE_FILENAME);
  if (!fm.fileExists(cachePath)) return null;
  try {
    return JSON.parse(fm.readString(cachePath));
  } catch {
    return null;
  }
}

function saveCache(fm, data) {
  try {
    const dir = fm.documentsDirectory();
    const cachePath = fm.joinPath(dir, CACHE_FILENAME);
    fm.writeString(cachePath, JSON.stringify(data));
  } catch {
    // 忽略快取寫入錯誤
  }
}

async function fetchDashboard(cfg, fm) {
  if (!cfg.gasUrl || !cfg.token) {
    return {
      ok: true,
      isDemo: true,
      generated_at: new Date().toISOString(),
      counts: { waiting: 1, in_progress: 1, done: 2 },
      latest_per_ai: [
        {
          ai_id: 'claude',
          display_name: 'Claude',
          status: 'waiting',
          summary: '請在 Scriptable 按 ▶ 填入連線設定',
          updated_at: new Date().toISOString()
        },
        {
          ai_id: 'duet',
          display_name: 'Duet',
          status: 'in_progress',
          summary: '每日整理排程追蹤與待辦摘要進行中',
          updated_at: new Date().toISOString()
        }
      ],
      quotas: [
        {
          key: 'claude_5h',
          provider: 'claude',
          bucket: '5h',
          remaining_pct: 18,
          reset_at: new Date(Date.now() + 2 * 3600000).toISOString(),
          stale: false
        },
        {
          key: 'claude_7d',
          provider: 'claude',
          bucket: 'weekly',
          remaining_pct: 64,
          reset_at: new Date(Date.now() + 5 * 86400000).toISOString(),
          stale: false
        },
        {
          key: 'agy_gemini_5h',
          provider: 'agy',
          bucket: '5h',
          remaining_pct: 84,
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
  try {
    const req = new Request(url);
    req.timeoutInterval = 12;
    const data = await req.loadJSON();
    if (data && data.ok) {
      saveCache(fm, data);
      return data;
    }
    apiError = data && data.error ? String(data.error) : 'API 回傳異常';
  } catch (err) {
    apiError = err && err.message ? String(err.message) : '網路連線逾時';
  }

  const cached = loadCache(fm);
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
  if (stale || usedPct === null) return '#64748B';
  if (usedPct >= 80) return '#EF4444';
  if (usedPct >= 55) return '#F59E0B';
  return defaultColorHex;
}

function drawProgressBarImage(usedPct, barColorHex, width = 300, height = 7) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const radius = height / 2;
  const trackPath = new Path();
  trackPath.addRoundedRect(new Rect(0, 0, width, height), radius, radius);
  ctx.setFillColor(new Color('#FFFFFF', 0.16));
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
  box.backgroundColor = new Color(opts.bgHex);
  box.borderColor = new Color(opts.borderHex, 0.55);
  box.borderWidth = 1;
  box.cornerRadius = 14;
  box.setPadding(9, 12, 9, 12);

  // 標題列
  const topRow = box.addStack();
  topRow.layoutHorizontally();
  topRow.centerAlignContent();

  const iconTxt = topRow.addText(opts.glyph);
  iconTxt.font = Font.boldSystemFont(13);
  iconTxt.textColor = new Color(opts.accentHex);

  topRow.addSpacer(5);

  const titleTxt = topRow.addText(opts.title);
  titleTxt.font = Font.boldSystemFont(13);
  titleTxt.textColor = Color.white();

  topRow.addSpacer();

  const rightTxt = topRow.addText(opts.statusText || '');
  rightTxt.font = Font.mediumSystemFont(10);
  rightTxt.textColor = new Color('#CBD5E1', 0.85);

  box.addSpacer(6);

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
    nameEl.font = Font.mediumSystemFont(11);
    nameEl.textColor = new Color('#F1F5F9');

    labelRow.addSpacer();

    const pctText = usedPct !== null ? `${usedPct}%` : '--';
    const metaEl = labelRow.addText(`${resetText} · ${pctText}`);
    metaEl.font = Font.semiboldSystemFont(11);
    metaEl.textColor = usedPct !== null && usedPct >= 80
      ? new Color('#FCA5A5')
      : new Color('#E2E8F0');

    box.addSpacer(3);

    const barColor = barColorForUsage(usedPct, opts.defaultBarHex, stale);
    const barImg = drawProgressBarImage(usedPct, barColor, 300, 6);
    const imgEl = box.addImage(barImg);
    imgEl.imageSize = new Size(300, 6);

    if (i < opts.rows.length - 1) {
      box.addSpacer(6);
    }
  }
}

function statusMeta(status) {
  if (status === 'waiting') {
    return { label: '等你回覆', symbol: 'bell.fill', fallbackText: '!', bg: new Color('#F29E74'), fg: new Color('#161B26') };
  }
  if (status === 'in_progress') {
    return { label: '進行中', symbol: 'arrow.triangle.2.circlepath', fallbackText: '↻', bg: new Color('#6FB1FC'), fg: new Color('#101724') };
  }
  return { label: '已完成', symbol: 'checkmark', fallbackText: '✓', bg: new Color('#586577', 0.85), fg: new Color('#F1F5F9') };
}

function addBadgeCircle(parent, meta, size = 22) {
  const circle = parent.addStack();
  circle.size = new Size(size, size);
  circle.cornerRadius = size / 2;
  circle.backgroundColor = meta.bg;
  circle.centerAlignContent();
  circle.addSpacer();
  const sym = typeof SFSymbol !== 'undefined' ? SFSymbol.named(meta.symbol) : null;
  if (sym && sym.image) {
    sym.applyFont(Font.semiboldSystemFont(Math.round(size * 0.48)));
    const img = circle.addImage(sym.image);
    img.imageSize = new Size(Math.round(size * 0.52), Math.round(size * 0.52));
    img.tintColor = meta.fg;
  } else {
    const txt = circle.addText(meta.fallbackText || '•');
    txt.font = Font.boldSystemFont(Math.round(size * 0.5));
    txt.textColor = meta.fg;
  }
  circle.addSpacer();
}

function buildDisplayItems(data) {
  const combined = [];
  const seen = new Set();
  const pushUnique = (list) => {
    for (const it of list || []) {
      if (!it) continue;
      const key = it.id || `${it.ai_id || ''}::${it.summary || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(it);
    }
  };
  pushUnique(data.latest_per_ai);
  if (combined.length < 4) {
    pushUnique(data.items);
  }
  combined.sort((a, b) => {
    const pa = STATUS_ORDER[a.status] ?? 9;
    const pb = STATUS_ORDER[b.status] ?? 9;
    if (pa !== pb) return pa - pb;
    const ta = Date.parse(a.updated_at || '') || 0;
    const tb = Date.parse(b.updated_at || '') || 0;
    return tb - ta;
  });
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
  const grad = new LinearGradient();
  grad.locations = [0, 1];
  grad.colors = [new Color('#121826'), new Color('#1A1D2E')];
  grad.startPoint = new Point(0, 0);
  grad.endPoint = new Point(1, 1);
  widget.backgroundGradient = grad;
  widget.setPadding(12, 12, 10, 12);
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  if (cfg.pwaUrl) {
    widget.url = cfg.pwaUrl;
  }

  if (!data || data.ok === false) {
    const errTitle = widget.addText('AI Command Hub 暫時無法連線');
    errTitle.font = Font.semiboldSystemFont(14);
    errTitle.textColor = Color.white();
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

  // 頂部精簡狀態列
  if (!quotaOnly) {
    const header = widget.addStack();
    header.layoutHorizontally();
    header.centerAlignContent();

    const waitTxt = header.addText(`等你回覆 ${counts.waiting || 0}`);
    waitTxt.font = Font.boldSystemFont(14);
    waitTxt.textColor = counts.waiting > 0 ? new Color('#F29E74') : Color.white();

    header.addSpacer(8);

    const subStats = header.addText(`進行中 ${counts.in_progress || 0} · 完成 ${counts.done || 0}`);
    subStats.font = Font.mediumSystemFont(11);
    subStats.textColor = new Color('#94A3B8');

    header.addSpacer();

    const syncTag = header.addText(
      `${data.isDemo ? '範例' : data.isCached ? '快取' : '更新'} ${formatShortTime(data.generated_at)}`
    );
    syncTag.font = Font.regularSystemFont(10);
    syncTag.textColor = new Color('#94A3B8');

    widget.addSpacer(7);
  }

  // 1. 方案一預設隱藏空白 Claude 額度卡（搭配官方 Claude 小工具）；
  //    僅當 Parameter 含 with-claude 且已有真實同步數值時才顯示暖炭棕卡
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
      bgHex: '#2C221E',
      borderHex: '#D97757',
      accentHex: '#F29E74',
      defaultBarHex: '#3B82F6',
      statusText: claudeStatus,
      rows: claudeRows
    });

    widget.addSpacer(7);
  }

  // 2. AGY 區塊（深海青藍底版，只顯示 Gemini 5h/7d 與 Claude/GPT 7d）
  const aG5 = findQuota(data.quotas, 'agy_gemini_5h');
  const aGw = findQuota(data.quotas, 'agy_gemini_weekly');
  const a3w = findQuota(data.quotas, 'agy_3p_weekly');
  const agyTime = getLatestQuotaTime([aG5, aGw, a3w]);
  const agyStatus = agyTime ? `更新於 ${formatShortTime(agyTime)}` : '等待同步';

  addQuotaSection(widget, {
    glyph: '◈',
    title: 'AGY',
    bgHex: '#142538',
    borderHex: '#38BDF8',
    accentHex: '#38BDF8',
    defaultBarHex: '#38BDF8',
    statusText: agyStatus,
    rows: [
      { label: 'Gemini · 5 小時', quota: aG5 },
      { label: 'Gemini · 每週', quota: aGw },
      { label: 'Claude/GPT · 每週', quota: a3w }
    ]
  });

  // 2.5 無公開 API 額度狀態條（Gemini App / Muse，僅在 config 啟用時顯示）
  const cfgList = data.config || [];
  const untrackedPills = [
    { ai_id: 'gemini', label: '✦ Gemini App', bgHex: '#142E24', borderHex: '#4ADE80', accentHex: '#4ADE80' },
    { ai_id: 'muse', label: '✦ Muse', bgHex: '#30182E', borderHex: '#F472B6', accentHex: '#F472B6' }
  ].filter((spec) => {
    const c = cfgList.find((row) => row.ai_id === spec.ai_id);
    return c ? (c.enabled && !c.track_quota) : false;
  });

  if (untrackedPills.length > 0) {
    widget.addSpacer(6);
    const pillRow = widget.addStack();
    pillRow.layoutHorizontally();
    pillRow.spacing = 6;

    for (const pill of untrackedPills) {
      const box = pillRow.addStack();
      box.layoutHorizontally();
      box.centerAlignContent();
      box.backgroundColor = new Color(pill.bgHex);
      box.borderColor = new Color(pill.borderHex, 0.5);
      box.borderWidth = 1;
      box.cornerRadius = 10;
      box.setPadding(5, 8, 5, 8);

      const n = box.addText(pill.label);
      n.font = Font.semiboldSystemFont(10);
      n.textColor = new Color(pill.accentHex);

      box.addSpacer();

      const s = box.addText('充裕(無API)');
      s.font = Font.mediumSystemFont(9);
      s.textColor = new Color('#CBD5E1');
    }
  }

  // 3. 下方各 AI 最新紀錄（確保加上無 API 狀態條後在 iPhone 14 上零截斷，橘色等你回覆置頂）
  if (!quotaOnly) {
    widget.addSpacer(7);
    const secTitle = widget.addText('各 AI 最新紀錄');
    secTitle.font = Font.semiboldSystemFont(11);
    secTitle.textColor = new Color('#CBD5E1');
    widget.addSpacer(5);

    const maxCards = showClaudeQuota ? 2 : (untrackedPills.length > 0 ? 3 : 4);
    const visibleItems = items.slice(0, maxCards);
    for (let i = 0; i < visibleItems.length; i += 1) {
      const item = visibleItems[i];
      const meta = statusMeta(item.status);

      const card = widget.addStack();
      card.layoutHorizontally();
      card.centerAlignContent();
      card.backgroundColor = new Color('#FFFFFF', 0.07);
      card.borderColor = new Color('#FFFFFF', 0.12);
      card.borderWidth = 1;
      card.cornerRadius = 11;
      card.setPadding(6, 9, 6, 9);

      addBadgeCircle(card, meta, 24);
      card.addSpacer(8);

      const body = card.addStack();
      body.layoutVertically();

      const rowTop = body.addStack();
      rowTop.layoutHorizontally();
      rowTop.centerAlignContent();
      const nameTxt = rowTop.addText(`${item.display_name || item.ai_id} ${meta.label}`);
      nameTxt.font = Font.semiboldSystemFont(11);
      nameTxt.textColor = Color.white();
      rowTop.addSpacer();
      const dateTxt = rowTop.addText(formatShortDate(item.updated_at));
      dateTxt.font = Font.regularSystemFont(10);
      dateTxt.textColor = new Color('#94A3B8');

      const sumTxt = body.addText(item.summary || '（無摘要）');
      sumTxt.font = Font.regularSystemFont(10);
      sumTxt.textColor = new Color('#E2E8F0', 0.9);
      sumTxt.lineLimit = showClaudeQuota ? 1 : 2;

      if (i < visibleItems.length - 1) {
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

  const data = await fetchDashboard(cfg, fm);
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
