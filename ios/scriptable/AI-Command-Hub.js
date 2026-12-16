// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: robot;

/**
 * AI Command Hub — iPhone 14 Large Widget (Scriptable)
 * 設定方式：免在「檔案」App 建檔！貼上本腳本後直接按右下角「▶」執行，
 * 系統會跳出視窗讓你填入 GAS 網址、HUB_TOKEN 與 PWA 網址並自動存檔。
 */

const CONFIG_FILENAME = 'ai-command-hub-config.json';
const CACHE_FILENAME = 'ai-command-hub-cache.json';

// 選填：也可直接填在這裡作為備援（本機公開專案保留空白即可）
const INLINE_CONFIG = {
  gasUrl: '',
  token: '',
  pwaUrl: ''
};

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
        },
        {
          ai_id: 'agy',
          display_name: 'AGY',
          status: 'done',
          summary: '已完成 AGY 額度與 AI_TaskQueue 同步測試',
          updated_at: new Date().toISOString()
        }
      ],
      quotas: [
        { key: 'claude_5h', provider: 'claude', bucket: '5h', remaining_pct: 84, stale: false },
        { key: 'claude_7d', provider: 'claude', bucket: 'weekly', remaining_pct: 68, stale: false },
        { key: 'agy_gemini_5h', provider: 'agy', bucket: '5h', remaining_pct: 98, stale: false },
        { key: 'agy_3p_weekly', provider: 'agy', bucket: 'weekly', remaining_pct: 56, stale: false }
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

function statusMeta(status) {
  if (status === 'waiting') {
    return { label: '等你回覆', symbol: 'bell.fill', fallbackText: '!', bg: new Color('#F29E74'), fg: new Color('#161B26') };
  }
  if (status === 'in_progress') {
    return { label: '進行中', symbol: 'arrow.triangle.2.circlepath', fallbackText: '↻', bg: new Color('#6FB1FC'), fg: new Color('#101724') };
  }
  return { label: '已完成', symbol: 'checkmark', fallbackText: '✓', bg: new Color('#586577', 0.85), fg: new Color('#F1F5F9') };
}

function findQuota(quotas, key) {
  return (quotas || []).find((q) => q.key === key) || null;
}

function quotaColor(pct, stale) {
  if (stale || pct === null || pct === undefined) return new Color('#94A3B8');
  if (pct < 20) return new Color('#FB7185');
  if (pct < 45) return new Color('#FBBF24');
  return new Color('#34D399');
}

function addQuotaCard(parent, title, leftLabel, leftQuota, rightLabel, rightQuota) {
  const box = parent.addStack();
  box.layoutVertically();
  box.backgroundColor = new Color('#FFFFFF', 0.08);
  box.cornerRadius = 10;
  box.setPadding(6, 8, 6, 8);

  const topRow = box.addStack();
  topRow.layoutHorizontally();
  topRow.centerAlignContent();

  const titleTxt = topRow.addText(title);
  titleTxt.font = Font.semiboldSystemFont(11);
  titleTxt.textColor = new Color('#E2E8F0');
  topRow.addSpacer();

  const isStale = (leftQuota && leftQuota.stale) || (rightQuota && rightQuota.stale);
  const dot = topRow.addText(isStale ? '快照' : '即時');
  dot.font = Font.mediumSystemFont(9);
  dot.textColor = isStale ? new Color('#94A3B8') : new Color('#6EE7B7');

  box.addSpacer(4);

  const lineRow = box.addStack();
  lineRow.layoutHorizontally();
  lineRow.centerAlignContent();

  const lValid = leftQuota && leftQuota.remaining_pct !== null && leftQuota.remaining_pct !== undefined;
  const rValid = rightQuota && rightQuota.remaining_pct !== null && rightQuota.remaining_pct !== undefined;
  const lPct = lValid ? `${leftQuota.remaining_pct}%` : '--';
  const rPct = rValid ? `${rightQuota.remaining_pct}%` : '--';

  const lTxt = lineRow.addText(`${leftLabel} ${lPct}`);
  lTxt.font = Font.boldSystemFont(11);
  lTxt.textColor = quotaColor(leftQuota?.remaining_pct, leftQuota?.stale);

  lineRow.addSpacer();

  const rTxt = lineRow.addText(`${rightLabel} ${rPct}`);
  rTxt.font = Font.boldSystemFont(11);
  rTxt.textColor = quotaColor(rightQuota?.remaining_pct, rightQuota?.stale);
}

function addCountPill(parent, label, count) {
  const pill = parent.addStack();
  pill.layoutHorizontally();
  pill.centerAlignContent();
  pill.backgroundColor = new Color('#FFFFFF', 0.07);
  pill.borderColor = new Color('#FFFFFF', 0.14);
  pill.borderWidth = 1;
  pill.cornerRadius = 10;
  pill.setPadding(5, 9, 5, 9);

  const l = pill.addText(label);
  l.font = Font.mediumSystemFont(11);
  l.textColor = new Color('#CBD5E1');
  pill.addSpacer();
  const c = pill.addText(String(count));
  c.font = Font.boldSystemFont(12);
  c.textColor = Color.white();
}

function addBadgeCircle(parent, meta, size = 24) {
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
  if (combined.length < 3) {
    pushUnique(data.items);
  }
  return combined;
}

function buildWidget(data, cfg) {
  const widget = new ListWidget();
  const grad = new LinearGradient();
  grad.locations = [0, 0.5, 1];
  grad.colors = [new Color('#1B2F4A'), new Color('#212C4A'), new Color('#2A214A')];
  grad.startPoint = new Point(0, 0);
  grad.endPoint = new Point(1, 1);
  widget.backgroundGradient = grad;
  widget.setPadding(14, 14, 12, 14);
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

  const counts = data.counts || { waiting: 0, in_progress: 0, done: 0 };
  const items = buildDisplayItems(data);

  // 頂部標題列
  const header = widget.addStack();
  header.layoutHorizontally();
  header.topAlignContent();

  const leftTitle = header.addStack();
  leftTitle.layoutVertically();
  const subLabel = leftTitle.addText('等你回覆的 AI');
  subLabel.font = Font.mediumSystemFont(12);
  subLabel.textColor = new Color('#CBD5E1');
  const bigNum = leftTitle.addText(`${counts.waiting || 0} 個`);
  bigNum.font = Font.boldSystemFont(24);
  bigNum.textColor = Color.white();

  header.addSpacer();

  const rightHeader = header.addStack();
  rightHeader.layoutVertically();
  rightHeader.bottomAlignContent();

  const badgesRow = rightHeader.addStack();
  badgesRow.layoutHorizontally();
  badgesRow.spacing = 4;
  const topFour = items.slice(0, 4);
  for (const it of topFour) {
    addBadgeCircle(badgesRow, statusMeta(it.status), 22);
  }

  rightHeader.addSpacer(4);
  const timeTag = rightHeader.addText(
    `${data.isDemo ? '範例' : data.isCached ? '快取' : '同步'} ${formatShortTime(data.generated_at)}`
  );
  timeTag.font = Font.regularSystemFont(10);
  timeTag.textColor = new Color('#94A3B8');

  widget.addSpacer(8);

  // 精簡額度雙欄列（Claude & AGY）
  const quotaRow = widget.addStack();
  quotaRow.layoutHorizontally();
  quotaRow.spacing = 8;

  const c5 = findQuota(data.quotas, 'claude_5h');
  const c7 = findQuota(data.quotas, 'claude_7d');
  const aGem = findQuota(data.quotas, 'agy_gemini_5h');
  const a3p = findQuota(data.quotas, 'agy_3p_weekly');

  addQuotaCard(quotaRow, 'Claude 額度', '5h', c5, '7d', c7);
  addQuotaCard(quotaRow, 'AGY 額度', 'Gem', aGem, '3P', a3p);

  widget.addSpacer(8);

  // 3 顆統計膠囊
  const pillsRow = widget.addStack();
  pillsRow.layoutHorizontally();
  pillsRow.spacing = 6;
  addCountPill(pillsRow, '等你回覆', counts.waiting || 0);
  addCountPill(pillsRow, '進行中', counts.in_progress || 0);
  addCountPill(pillsRow, '已完成', counts.done || 0);

  widget.addSpacer(8);

  const secTitle = widget.addText('各 AI 最新紀錄');
  secTitle.font = Font.semiboldSystemFont(12);
  secTitle.textColor = new Color('#E2E8F0');

  widget.addSpacer(6);

  // 最多顯示 3 張卡片，確保 iPhone 14 Large Widget 不截斷
  const visibleItems = items.slice(0, 3);
  for (let i = 0; i < visibleItems.length; i += 1) {
    const item = visibleItems[i];
    const meta = statusMeta(item.status);

    const card = widget.addStack();
    card.layoutHorizontally();
    card.centerAlignContent();
    card.backgroundColor = new Color('#FFFFFF', 0.08);
    card.borderColor = new Color('#FFFFFF', 0.14);
    card.borderWidth = 1;
    card.cornerRadius = 12;
    card.setPadding(7, 10, 7, 10);

    addBadgeCircle(card, meta, 28);
    card.addSpacer(10);

    const body = card.addStack();
    body.layoutVertically();

    const rowTop = body.addStack();
    rowTop.layoutHorizontally();
    rowTop.centerAlignContent();
    const nameTxt = rowTop.addText(`${item.display_name || item.ai_id} ${meta.label}`);
    nameTxt.font = Font.semiboldSystemFont(12);
    nameTxt.textColor = Color.white();
    rowTop.addSpacer();
    const dateTxt = rowTop.addText(formatShortDate(item.updated_at));
    dateTxt.font = Font.regularSystemFont(10);
    dateTxt.textColor = new Color('#CBD5E1');

    const sumTxt = body.addText(item.summary || '（無摘要）');
    sumTxt.font = Font.regularSystemFont(11);
    sumTxt.textColor = new Color('#E2E8F0', 0.9);
    sumTxt.lineLimit = 2;

    if (i < visibleItems.length - 1) {
      widget.addSpacer(6);
    }
  }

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
