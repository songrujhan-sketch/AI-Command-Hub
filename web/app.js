const STORAGE_CFG_KEY = 'ai_command_hub_cfg_v1';
const STORAGE_CACHE_KEY = 'ai_command_hub_cache_v1';

const DEMO_DATA = {
  ok: true,
  generated_at: new Date().toISOString(),
  counts: {
    waiting: 2,
    in_progress: 1,
    done: 3,
    task_inbox: 1,
    task_running: 1,
    task_done: 3,
    chat_waiting: 1
  },
  items: [
    {
      id: 'demo_1',
      ai_id: 'claude',
      display_name: 'Claude',
      status: 'waiting',
      item_kind: 'chat',
      from_actor: '',
      summary: '已完成規格審查，等待確認是否套用設定',
      updated_at: new Date(Date.now() - 12 * 60000).toISOString(),
      source_host: 'PC-1',
      task_ref: 'claude_code:PC-1:demo',
      action_url: 'claude://'
    },
    {
      id: 'demo_2',
      ai_id: 'agy',
      display_name: 'AGY',
      status: 'waiting',
      item_kind: 'task_inbox',
      from_actor: 'AGY',
      summary: '[待領任務] 本機工作站設定差異檢查',
      updated_at: new Date(Date.now() - 20 * 60000).toISOString(),
      source_host: 'PC-2',
      task_ref: 'taskq:demo_2',
      action_url: ''
    },
    {
      id: 'demo_3',
      ai_id: 'duet',
      display_name: 'Claude Duet',
      status: 'in_progress',
      item_kind: 'task_running',
      from_actor: 'Claude',
      summary: '[執行中] 整理今日郵件待辦與追蹤表更新摘要',
      updated_at: new Date(Date.now() - 28 * 60000).toISOString(),
      source_host: 'CLOUD',
      task_ref: 'taskq:demo_3',
      action_url: 'claude://'
    },
    {
      id: 'demo_4',
      ai_id: 'agy',
      display_name: 'AGY',
      status: 'done',
      item_kind: 'task_done',
      from_actor: 'Claude',
      summary: '[已完成] AI Command Hub 建置與自動化測試通過',
      updated_at: new Date(Date.now() - 45 * 60000).toISOString(),
      source_host: 'PC-1',
      task_ref: 'taskq:demo_4',
      action_url: ''
    },
    {
      id: 'demo_5',
      ai_id: 'gemini',
      display_name: 'Gemini App',
      status: 'done',
      item_kind: 'task_done',
      from_actor: 'Claude',
      summary: '[已完成] 定期文獻對照查核完成',
      updated_at: new Date(Date.now() - 90 * 60000).toISOString(),
      source_host: 'CLOUD',
      task_ref: 'taskq:demo_5',
      action_url: 'googlegemini://'
    },
    {
      id: 'demo_6',
      ai_id: 'muse',
      display_name: 'Muse',
      status: 'done',
      item_kind: 'task_done',
      from_actor: 'Claude',
      summary: '[已完成] 排程巡檢清單回報',
      updated_at: new Date(Date.now() - 120 * 60000).toISOString(),
      source_host: 'CLOUD',
      task_ref: 'taskq:demo_6',
      action_url: ''
    }
  ],
  quotas: [
    {
      key: 'claude_5h',
      provider: 'claude',
      bucket: '5h',
      label: '目前工作階段',
      remaining_pct: 18,
      reset_at: new Date(Date.now() + 2 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 10 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    },
    {
      key: 'claude_7d',
      provider: 'claude',
      bucket: 'weekly',
      label: '每週 · 所有模型',
      remaining_pct: 64,
      reset_at: new Date(Date.now() + 5 * 86400000).toISOString(),
      updated_at: new Date(Date.now() - 10 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    },
    {
      key: 'agy_gemini_5h',
      provider: 'agy',
      bucket: '5h',
      label: 'Gemini · 5 小時',
      remaining_pct: 84,
      reset_at: new Date(Date.now() + 3 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 5 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    },
    {
      key: 'agy_gemini_weekly',
      provider: 'agy',
      bucket: 'weekly',
      label: 'Gemini · 每週',
      remaining_pct: 75,
      reset_at: new Date(Date.now() + 4 * 86400000).toISOString(),
      updated_at: new Date(Date.now() - 5 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    },
    {
      key: 'agy_3p_weekly',
      provider: 'agy',
      bucket: 'weekly',
      label: 'Claude/GPT · 每週',
      remaining_pct: 56,
      reset_at: new Date(Date.now() + 3 * 86400000).toISOString(),
      updated_at: new Date(Date.now() - 5 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    }
  ],
  config: [
    { ai_id: 'claude', display_name: 'Claude', enabled: true, track_quota: true, app_scheme: 'claude://' },
    { ai_id: 'duet', display_name: 'Duet', enabled: true, track_quota: false, app_scheme: 'claude://' },
    { ai_id: 'agy', display_name: 'AGY', enabled: true, track_quota: true, app_scheme: '' },
    { ai_id: 'gemini', display_name: 'Gemini App', enabled: true, track_quota: false, app_scheme: 'googlegemini://' },
    { ai_id: 'muse', display_name: 'Muse', enabled: true, track_quota: false, app_scheme: '' },
    { ai_id: 'codex', display_name: 'Codex', enabled: false, track_quota: true, app_scheme: '' }
  ]
};

const AUTO_REFRESH_MS = 60 * 1000;
const EMPTY_DATA = { ok: true, generated_at: '', counts: {}, items: [], quotas: [], config: [] };

const initialCfg = loadLocalCfg();
const state = {
  cfg: initialCfg,
  dashboard: initialDashboard(initialCfg),
  offline: false,
  statusFilter: 'all',
  hostFilter: 'all',
  aiFilter: 'all',
  viewMode: 'grouped'
};

function isLiveCfg(cfg) {
  return !cfg.demoMode && Boolean(cfg.gasUrl && cfg.token);
}

/** 正式模式先顯示上次的資料，不必等雲端回應；絕不混入範例資料。 */
function initialDashboard(cfg) {
  if (!isLiveCfg(cfg)) return structuredClone(DEMO_DATA);
  try {
    return JSON.parse(localStorage.getItem(STORAGE_CACHE_KEY)) || structuredClone(EMPTY_DATA);
  } catch {
    return structuredClone(EMPTY_DATA);
  }
}

function loadLocalCfg() {
  try {
    const raw = localStorage.getItem(STORAGE_CFG_KEY);
    if (!raw) return { gasUrl: '', token: '', demoMode: true };
    const parsed = JSON.parse(raw);
    return {
      gasUrl: parsed.gasUrl || '',
      token: parsed.token || '',
      demoMode: parsed.demoMode !== undefined ? Boolean(parsed.demoMode) : !parsed.gasUrl
    };
  } catch {
    return { gasUrl: '', token: '', demoMode: true };
  }
}

function saveLocalCfg(cfg) {
  state.cfg = cfg;
  localStorage.setItem(STORAGE_CFG_KEY, JSON.stringify(cfg));
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.remove('show'), 2600);
}

function isSafeScheme(url) {
  if (!url) return false;
  return /^(https?:|claude:|googlegemini:)/i.test(String(url).trim());
}

function formatResetLabel(isoStr, remainingPct) {
  if (!isoStr) return remainingPct === 100 ? '滿額待機' : '尚未同步';
  const targetMs = Date.parse(isoStr);
  if (Number.isNaN(targetMs)) return '--';
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return '即將重設';
  const hours = Math.round(diffMs / 3600000);
  if (hours < 1) {
    const mins = Math.max(1, Math.round(diffMs / 60000));
    return `${mins} 分鐘後重設`;
  }
  if (hours < 24) return `${hours} 小時後重設`;
  const d = new Date(targetMs);
  return `${d.getMonth() + 1}月${d.getDate()}日重設`;
}

function resolveUsedPct(quota) {
  if (!quota || quota.remaining_pct === null || quota.remaining_pct === undefined || quota.remaining_pct === '') {
    return null;
  }
  const rem = Number(quota.remaining_pct);
  if (Number.isNaN(rem)) return null;
  return Math.max(0, Math.min(100, Math.round(100 - rem)));
}

function usedBarColorVar(usedPct, defaultColor, stale) {
  if (stale || usedPct === null) return 'var(--dim)';
  if (usedPct >= 80) return 'var(--accent-red)';
  if (usedPct >= 55) return 'var(--accent-orange)';
  return defaultColor;
}

function formatShortDateTime(isoStr) {
  if (!isoStr) return '--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '--';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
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
  const host = hostDisplayName(hostGroupKey(item.source_host));
  const agent = item.display_name || item.ai_id || '';
  const target = `${host} · ${agent}`;
  const from = String(item.from_actor || '').trim();

  if (kind === 'task_inbox') {
    return {
      tag: '待領',
      toneClass: 'tone-inbox',
      title: from ? `${from} → ${target}` : target,
      nextHint: `下一步：叫 ${host} 的 ${agent} 領任務`
    };
  }
  if (kind === 'task_running') {
    return {
      tag: '執行',
      toneClass: 'tone-running',
      title: from ? `${target}（← ${from}）` : target,
      nextHint: `執行中：${host} 的 ${agent} 處理中`
    };
  }
  if (kind === 'task_done') {
    return {
      tag: '已交回',
      toneClass: 'tone-done',
      title: from ? `${target} → ${from}` : target,
      nextHint: from ? `下一步：由 ${from} 收回覆（結果已存於 03_done）` : '結果已存於 03_done'
    };
  }
  if (item.status === 'waiting') {
    return {
      tag: '等你回',
      toneClass: 'tone-chat',
      title: target,
      nextHint: `下一步：回到 ${host} 的 ${agent} 回覆或核准`
    };
  }
  if (item.status === 'in_progress') {
    return {
      tag: '處理中',
      toneClass: 'tone-running',
      title: target,
      nextHint: ''
    };
  }
  return {
    tag: '本輪結束',
    toneClass: 'tone-done',
    title: target,
    nextHint: ''
  };
}

function applyDashboard(data) {
  state.dashboard = data;
  state.offline = false;
  try {
    localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(data));
  } catch {
    // 儲存空間不足不影響顯示
  }
  render();
}

async function requestDashboard(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
  const data = await res.json();
  if (!data?.ok) throw new Error(data?.error || 'API 回傳錯誤');
  return data;
}

// 每次讀取的序號：較慢的舊回應不能蓋掉之後的操作結果
let loadSeq = 0;
let autoRefreshing = false;

/** @returns {Promise<boolean>} 是否取得最新資料 */
async function fetchDashboard({ fresh = false, silent = false } = {}) {
  if (!isLiveCfg(state.cfg)) {
    render();
    return true;
  }

  const sep = state.cfg.gasUrl.includes('?') ? '&' : '?';
  const url = `${state.cfg.gasUrl}${sep}action=dashboard&token=${encodeURIComponent(state.cfg.token)}${fresh ? '&fresh=1' : ''}`;
  loadSeq += 1;
  const seq = loadSeq;
  try {
    let data;
    try {
      data = await requestDashboard(url);
    } catch (err) {
      if (err?.message === 'UNAUTHORIZED') throw err;
      data = await requestDashboard(url); // GAS 冷啟動偶爾逾時，重試一次
    }
    if (seq === loadSeq) applyDashboard(data);
    return true;
  } catch (err) {
    if (seq !== loadSeq) return false;
    state.offline = true;
    render();
    if (!silent) showToast(`讀取失敗，顯示上次資料：${err?.message || err}`);
    return false;
  }
}

/** 畫面在前景時才更新；iPhone 從背景切回 PWA 不會重新載入頁面，要自己補抓。 */
async function autoRefresh() {
  if (document.hidden || autoRefreshing || !isLiveCfg(state.cfg)) return;
  autoRefreshing = true;
  try {
    await fetchDashboard({ silent: true });
  } finally {
    autoRefreshing = false;
  }
}

async function postAction(bodyObj) {
  if (state.cfg.demoMode || !state.cfg.gasUrl || !state.cfg.token) {
    applyDemoMutation(bodyObj);
    render();
    return { ok: true };
  }

  const res = await fetch(state.cfg.gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...bodyObj, token: state.cfg.token, return_dashboard: true }),
    signal: AbortSignal.timeout(25000)
  });
  const json = await res.json();
  if (!json?.ok) {
    throw new Error(json?.error || '操作失敗');
  }
  if (json.dashboard) {
    loadSeq += 1; // 作廢還在路上的舊讀取
    applyDashboard(json.dashboard);
  } else {
    await fetchDashboard(); // 尚未部署新版 GAS
  }
  return json;
}

function applyDemoMutation(bodyObj) {
  if (bodyObj.action === 'mark_status') {
    const target = state.dashboard.items.find((x) => x.id === bodyObj.id);
    if (target) {
      if (bodyObj.archived) {
        state.dashboard.items = state.dashboard.items.filter((x) => x.id !== bodyObj.id);
      } else if (bodyObj.status) {
        target.status = bodyObj.status;
        target.updated_at = new Date().toISOString();
      }
    }
  } else if (bodyObj.action === 'upsert_status' && bodyObj.item) {
    state.dashboard.items.unshift({
      ...bodyObj.item,
      id: `demo_${Date.now()}`,
      updated_at: new Date().toISOString()
    });
  } else if (bodyObj.action === 'toggle_ai') {
    const mod = state.dashboard.config.find((c) => c.ai_id === bodyObj.ai_id);
    if (mod) mod.enabled = Boolean(bodyObj.enabled);
  }

  const counts = { waiting: 0, in_progress: 0, done: 0 };
  for (const item of state.dashboard.items) {
    if (counts[item.status] !== undefined) counts[item.status] += 1;
  }
  state.dashboard.counts = counts;
  state.dashboard.generated_at = new Date().toISOString();
}

function render() {
  const data = state.dashboard;
  const items = data.items || [];
  const counts = data.counts || { waiting: 0, in_progress: 0, done: 0 };
  const total = (counts.waiting || 0) + (counts.in_progress || 0) + (counts.done || 0);
  const taskInboxCnt = counts.task_inbox !== undefined
    ? counts.task_inbox
    : items.filter((it) => deriveItemKind(it) === 'task_inbox').length;
  const chatWaitCnt = counts.chat_waiting !== undefined
    ? counts.chat_waiting
    : items.filter((it) => deriveItemKind(it) === 'chat' && it.status === 'waiting').length;

  document.getElementById('waitingCount').textContent = `${counts.waiting || 0} 個`;
  document.getElementById('pillAll').textContent = String(total);
  document.getElementById('pillInbox').textContent = String(taskInboxCnt);
  document.getElementById('pillChatWaiting').textContent = String(chatWaitCnt);
  document.getElementById('pillProgress').textContent = String(counts.in_progress || 0);
  document.getElementById('pillDone').textContent = String(counts.done || 0);

  const badge = document.getElementById('modeBadge');
  const isLive = isLiveCfg(state.cfg);
  badge.textContent = !isLive ? 'Demo' : state.offline ? '離線' : 'Live';
  badge.classList.toggle('live', isLive && !state.offline);

  document.getElementById('syncMeta').textContent = `${state.offline ? '連線失敗，顯示上次資料' : '最後更新'}：${formatShortDateTime(data.generated_at)}`;

  renderQuotas(data.quotas || []);
  renderHostFilters(data.items || []);
  renderAiFilters(data.config || []);
  renderFeed(data.items || [], data.config || []);
}

function hostGroupKey(sourceHost) {
  const s = String(sourceHost || '').trim();
  if (!s) return 'ANY';
  const lower = s.toLowerCase();
  if (lower === 'cloud' || lower === 'geminiapp' || lower === 'web' || lower === 'schedule') return 'CLOUD';
  if (lower === 'any' || lower === 'shared') return 'ANY';
  return s;
}

function hostDisplayName(key) {
  if (key === 'CLOUD') return '雲端';
  if (key === 'ANY') return '不限';
  return key;
}

function hostSortOrder(a, b) {
  const rank = (k) => (k === 'CLOUD' ? 1 : k === 'ANY' ? 2 : 0);
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  return a.localeCompare(b);
}

function renderHostFilters(items) {
  const wrap = document.getElementById('hostFilters');
  wrap.replaceChildren();

  const keys = Array.from(new Set(items.map((it) => hostGroupKey(it.source_host)))).sort(hostSortOrder);
  if (state.hostFilter !== 'all' && !keys.includes(state.hostFilter)) {
    state.hostFilter = 'all';
  }

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `chip${state.hostFilter === 'all' ? ' active' : ''}`;
  allBtn.textContent = '全部環境';
  allBtn.addEventListener('click', () => {
    state.hostFilter = 'all';
    render();
  });
  wrap.appendChild(allBtn);

  for (const key of keys) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip${state.hostFilter === key ? ' active' : ''}`;
    btn.textContent = hostDisplayName(key);
    btn.addEventListener('click', () => {
      state.hostFilter = key;
      render();
    });
    wrap.appendChild(btn);
  }
}

function buildQuotaGroupCard(opts, quotas) {
  const card = document.createElement('div');
  card.className = `quota-group ${opts.className}`;

  const head = document.createElement('div');
  head.className = 'quota-group-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'quota-group-title';
  const glyph = document.createElement('span');
  glyph.className = opts.glyphClass;
  glyph.textContent = opts.glyph;
  const titleTxt = document.createElement('span');
  titleTxt.textContent = opts.title;
  titleWrap.append(glyph, titleTxt);

  const latestRow = quotas.reduce((best, q) => {
    if (!q?.updated_at) return best;
    return !best || Date.parse(q.updated_at) > Date.parse(best.updated_at) ? q : best;
  }, null);
  const meta = document.createElement('span');
  meta.className = 'quota-group-meta';
  meta.textContent = latestRow
    ? `${latestRow.stale ? '快照 ' : '更新於 '}${formatShortDateTime(latestRow.updated_at)} · ${latestRow.source_host || '--'}`
    : '等待本機同步';
  head.append(titleWrap, meta);

  const rowsWrap = document.createElement('div');
  rowsWrap.className = 'quota-rows';

  for (const spec of opts.rows) {
    const q = quotas.find((item) => item.key === spec.key) || null;
    const usedPct = resolveUsedPct(q);
    if (spec.optional && usedPct === null) continue;

    const stale = Boolean(q && q.stale);
    const row = document.createElement('div');
    row.className = `quota-row${stale ? ' stale' : ''}`;

    const top = document.createElement('div');
    top.className = 'quota-row-top';
    const label = document.createElement('span');
    label.className = 'quota-label';
    label.textContent = spec.label;

    const right = document.createElement('span');
    right.className = 'quota-meta-right';
    const resetStr = q ? formatResetLabel(q.reset_at, q.remaining_pct) : '尚未同步';
    const resetSpan = document.createElement('span');
    resetSpan.className = 'quota-reset';
    resetSpan.textContent = `${resetStr} · `;
    const pctSpan = document.createElement('span');
    pctSpan.className = `quota-pct${usedPct !== null && usedPct >= 80 ? ' high' : ''}`;
    pctSpan.textContent = usedPct !== null ? `${usedPct}%` : '--';
    right.append(resetSpan, pctSpan);
    top.append(label, right);

    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${usedPct !== null ? usedPct : 0}%`;
    fill.style.background = usedBarColorVar(usedPct, opts.defaultBarColor, stale);
    track.appendChild(fill);

    row.append(top, track);
    rowsWrap.appendChild(row);
  }

  card.append(head, rowsWrap);
  return card;
}

function renderQuotas(quotas) {
  const wrap = document.getElementById('quotaGrid');
  wrap.replaceChildren();

  const filtered = (quotas || []).filter((q) => q && q.key !== 'agy_3p_5h');
  const claudeQuotas = filtered.filter((q) => q.provider === 'claude' && resolveUsedPct(q) !== null);
  const agyQuotas = filtered.filter((q) => q.provider === 'agy');

  if (claudeQuotas.length === 0 && agyQuotas.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '尚無額度快照，請等待電腦排程同步。';
    wrap.appendChild(empty);
    return;
  }

  if (claudeQuotas.length > 0) {
    const claudeCard = buildQuotaGroupCard({
      className: 'quota-group-claude',
      glyph: '✳',
      glyphClass: 'quota-glyph-claude',
      title: 'Claude',
      defaultBarColor: '#3b82f6',
      rows: [
        { key: 'claude_5h', label: '目前工作階段', optional: true },
        { key: 'claude_7d', label: '每週 · 所有模型', optional: true },
        { key: 'claude_duet_7d', label: '每週 · Duet / Fable', optional: true }
      ]
    }, claudeQuotas);
    wrap.appendChild(claudeCard);
  }

  if (agyQuotas.length > 0) {
    const agyCard = buildQuotaGroupCard({
      className: 'quota-group-agy',
      glyph: '◈',
      glyphClass: 'quota-glyph-agy',
      title: 'AGY',
      defaultBarColor: '#3b82f6',
      rows: [
        { key: 'agy_gemini_5h', label: 'Gemini · 5 小時' },
        { key: 'agy_gemini_weekly', label: 'Gemini · 每週' },
        { key: 'agy_3p_weekly', label: 'Claude/GPT · 每週' }
      ]
    }, agyQuotas);
    wrap.appendChild(agyCard);
  }
}

function renderAiFilters(configList) {
  const wrap = document.getElementById('aiFilters');
  wrap.replaceChildren();

  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `chip${state.aiFilter === 'all' ? ' active' : ''}`;
  allBtn.textContent = '全部';
  allBtn.addEventListener('click', () => {
    state.aiFilter = 'all';
    render();
  });
  wrap.appendChild(allBtn);

  for (const c of configList) {
    if (!c.enabled) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip${state.aiFilter === c.ai_id ? ' active' : ''}`;
    btn.textContent = c.display_name || c.ai_id;
    btn.addEventListener('click', () => {
      state.aiFilter = c.ai_id;
      render();
    });
    wrap.appendChild(btn);
  }
}

function createFeedCardElement(item, schemeMap) {
  const flow = formatFlowDisplay(item);

  const card = document.createElement('article');
  card.className = 'feed-card';

  const body = document.createElement('div');
  body.className = 'feed-body';

  const top = document.createElement('div');
  top.className = 'feed-top';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'feed-title-wrap';
  const tag = document.createElement('span');
  tag.className = `flow-tag ${flow.toneClass}`;
  tag.textContent = flow.tag;
  const title = document.createElement('span');
  title.className = 'feed-title';
  title.textContent = flow.title;
  titleWrap.append(tag, title);

  const dt = document.createElement('span');
  dt.className = 'feed-date';
  dt.textContent = formatShortDateTime(item.updated_at);
  top.append(titleWrap, dt);

  const summary = document.createElement('div');
  summary.className = 'feed-summary';
  summary.textContent = stripTaskPrefix(item.summary) || '（無摘要）';

  body.append(top, summary);

  if (flow.nextHint) {
    const next = document.createElement('div');
    next.className = 'feed-next';
    next.textContent = flow.nextHint;
    body.appendChild(next);
  }

  const actions = document.createElement('div');
  actions.className = 'feed-actions';

  if (item.status !== 'done') {
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'mini-btn';
    doneBtn.textContent = '標記已處理';
    doneBtn.addEventListener('click', async () => {
      try {
        await postAction({ action: 'mark_status', id: item.id, status: 'done' });
        showToast('已更新為已交回');
      } catch (e) {
        showToast(e.message);
      }
    });
    actions.appendChild(doneBtn);
  }

  const archiveBtn = document.createElement('button');
  archiveBtn.type = 'button';
  archiveBtn.className = 'mini-btn';
  archiveBtn.textContent = '歸檔';
  archiveBtn.addEventListener('click', async () => {
    try {
      await postAction({ action: 'mark_status', id: item.id, archived: true });
      showToast('已歸檔');
    } catch (e) {
      showToast(e.message);
    }
  });
  actions.appendChild(archiveBtn);

  const targetUrl = item.action_url || schemeMap.get(item.ai_id) || '';
  if (isSafeScheme(targetUrl)) {
    const openLink = document.createElement('a');
    openLink.className = 'mini-btn';
    openLink.href = targetUrl;
    openLink.textContent = '開啟 App';
    actions.appendChild(openLink);
  }

  body.appendChild(actions);
  card.appendChild(body);
  return card;
}

function matchesStatusFilter(item, filter) {
  if (filter === 'all') return true;
  const kind = deriveItemKind(item);
  if (filter === 'task_inbox') return kind === 'task_inbox';
  if (filter === 'chat_waiting') return kind === 'chat' && item.status === 'waiting';
  return item.status === filter;
}

function renderFeed(items, configList) {
  const list = document.getElementById('feedList');
  list.replaceChildren();

  const schemeMap = new Map(configList.map((c) => [c.ai_id, c.app_scheme || '']));
  const filtered = items.filter((it) => {
    if (!matchesStatusFilter(it, state.statusFilter)) return false;
    if (state.hostFilter !== 'all' && hostGroupKey(it.source_host) !== state.hostFilter) return false;
    if (state.aiFilter !== 'all' && it.ai_id !== state.aiFilter) return false;
    return true;
  });

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '目前篩選條件下沒有任何 AI 紀錄。';
    list.appendChild(empty);
    return;
  }

  if (state.viewMode === 'flat') {
    for (const item of filtered) {
      list.appendChild(createFeedCardElement(item, schemeMap));
    }
    return;
  }

  const groups = new Map();
  for (const item of filtered) {
    const key = hostGroupKey(item.source_host);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const sortedKeys = Array.from(groups.keys()).sort(hostSortOrder);

  for (const key of sortedKeys) {
    const groupItems = groups.get(key);
    const waitingCnt = groupItems.filter((x) => x.status === 'waiting').length;

    const section = document.createElement('div');
    section.className = 'host-section';

    const head = document.createElement('div');
    head.className = 'host-section-head';
    const badge = document.createElement('span');
    badge.className = 'host-badge';
    badge.textContent = hostDisplayName(key);

    const countSpan = document.createElement('span');
    countSpan.className = 'host-section-count';
    countSpan.textContent = waitingCnt > 0
      ? `待處理 ${waitingCnt} · 共 ${groupItems.length} 筆`
      : `共 ${groupItems.length} 筆`;
    head.append(badge, countSpan);
    section.appendChild(head);

    for (const item of groupItems) {
      section.appendChild(createFeedCardElement(item, schemeMap));
    }
    list.appendChild(section);
  }
}

function renderModuleToggles() {
  const wrap = document.getElementById('moduleToggles');
  wrap.replaceChildren();
  for (const mod of state.dashboard.config || []) {
    const row = document.createElement('label');
    row.className = 'toggle-row';
    const span = document.createElement('span');
    span.textContent = `${mod.display_name || mod.ai_id}${mod.ai_id === 'codex' ? '（預留模組）' : ''}`;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(mod.enabled);
    input.addEventListener('change', async () => {
      try {
        await postAction({ action: 'toggle_ai', ai_id: mod.ai_id, enabled: input.checked });
        showToast(`${mod.display_name} 已${input.checked ? '啟用' : '停用'}`);
      } catch (e) {
        input.checked = !input.checked;
        showToast(e.message);
      }
    });
    row.append(span, input);
    wrap.appendChild(row);
  }
}

function bindEvents() {
  document.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.statusFilter = btn.dataset.status || 'all';
      render();
    });
  });

  const groupedBtn = document.getElementById('viewGroupedBtn');
  const flatBtn = document.getElementById('viewFlatBtn');
  groupedBtn.addEventListener('click', () => {
    state.viewMode = 'grouped';
    groupedBtn.classList.add('active');
    flatBtn.classList.remove('active');
    render();
  });
  flatBtn.addEventListener('click', () => {
    state.viewMode = 'flat';
    flatBtn.classList.add('active');
    groupedBtn.classList.remove('active');
    render();
  });

  document.getElementById('refreshBtn').addEventListener('click', async () => {
    showToast('更新中…');
    if (await fetchDashboard({ fresh: true })) showToast('已更新');
  });

  const settingsDialog = document.getElementById('settingsDialog');
  document.getElementById('settingsBtn').addEventListener('click', () => {
    document.getElementById('gasUrlInput').value = state.cfg.gasUrl;
    document.getElementById('tokenInput').value = state.cfg.token;
    document.getElementById('demoModeInput').checked = state.cfg.demoMode;
    renderModuleToggles();
    settingsDialog.showModal();
  });
  document.getElementById('closeSettingsBtn').addEventListener('click', () => settingsDialog.close());

  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const gasUrl = document.getElementById('gasUrlInput').value.trim();
    const token = document.getElementById('tokenInput').value.trim();
    const demoMode = document.getElementById('demoModeInput').checked;
    saveLocalCfg({ gasUrl, token, demoMode });
    state.dashboard = initialDashboard(state.cfg);
    state.offline = false;
    settingsDialog.close();
    render();
    if (await fetchDashboard()) showToast('設定已儲存');
  });

  const addDialog = document.getElementById('addDialog');
  document.getElementById('addBtn').addEventListener('click', () => addDialog.showModal());
  document.getElementById('closeAddBtn').addEventListener('click', () => addDialog.close());

  document.getElementById('addForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const aiId = document.getElementById('addAiSelect').value;
    const sourceHost = document.getElementById('addHostSelect').value || 'iPhone';
    const status = document.getElementById('addStatusSelect').value;
    const summary = document.getElementById('addSummaryInput').value.trim();
    const displayMap = { claude: 'Claude', duet: 'Claude Duet', agy: 'AGY', gemini: 'Gemini App', muse: 'Muse' };

    try {
      await postAction({
        action: 'upsert_status',
        item: {
          ai_id: aiId,
          display_name: displayMap[aiId] || aiId,
          status,
          summary,
          source_host: sourceHost
        }
      });
      document.getElementById('addSummaryInput').value = '';
      addDialog.close();
      showToast('已寫入雲端中樞');
    } catch (err) {
      showToast(err.message);
    }
  });
}

bindEvents();
render();
fetchDashboard();
setInterval(autoRefresh, AUTO_REFRESH_MS);
document.addEventListener('visibilitychange', autoRefresh);
window.addEventListener('online', autoRefresh);
