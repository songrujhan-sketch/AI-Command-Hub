const STORAGE_CFG_KEY = 'ai_command_hub_cfg_v1';
const STORAGE_CACHE_KEY = 'ai_command_hub_cache_v1';

const DEMO_DATA = {
  ok: true,
  generated_at: new Date().toISOString(),
  counts: { waiting: 1, in_progress: 1, done: 2 },
  items: [
    {
      id: 'demo_1',
      ai_id: 'claude',
      display_name: 'Claude',
      status: 'waiting',
      summary: '已完成 AI Command Hub 規格審查，等待你確認是否套用 Hooks',
      updated_at: new Date(Date.now() - 12 * 60000).toISOString(),
      source_host: 'PC-1',
      action_url: 'claude://'
    },
    {
      id: 'demo_2',
      ai_id: 'duet',
      display_name: 'Duet',
      status: 'in_progress',
      summary: '整理今日郵件待辦與投資追蹤表更新摘要',
      updated_at: new Date(Date.now() - 28 * 60000).toISOString(),
      source_host: 'Cloud',
      action_url: 'claude://'
    },
    {
      id: 'demo_3',
      ai_id: 'agy',
      display_name: 'AGY',
      status: 'done',
      summary: '[已完成] AI Command Hub MVP 建置與自動化測試通過',
      updated_at: new Date(Date.now() - 45 * 60000).toISOString(),
      source_host: 'PC-1',
      action_url: ''
    },
    {
      id: 'demo_4',
      ai_id: 'gemini',
      display_name: 'Gemini',
      status: 'done',
      summary: '定期排程巡檢：目前無新異動項目',
      updated_at: new Date(Date.now() - 180 * 60000).toISOString(),
      source_host: 'Schedule',
      action_url: 'googlegemini://'
    }
  ],
  quotas: [
    {
      key: 'claude_5h',
      provider: 'claude',
      bucket: '5h',
      label: 'Claude (5h)',
      remaining_pct: 82,
      reset_at: new Date(Date.now() + 3.5 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 15 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    },
    {
      key: 'claude_7d',
      provider: 'claude',
      bucket: 'weekly',
      label: 'Claude (7d)',
      remaining_pct: 64,
      reset_at: new Date(Date.now() + 72 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 15 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    },
    {
      key: 'agy_gemini_5h',
      provider: 'agy',
      bucket: '5h',
      label: 'AGY Gemini (5h)',
      remaining_pct: 98,
      reset_at: new Date(Date.now() + 4.8 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 5 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    },
    {
      key: 'agy_3p_weekly',
      provider: 'agy',
      bucket: 'weekly',
      label: 'AGY Claude/GPT (7d)',
      remaining_pct: 56,
      reset_at: new Date(Date.now() + 83 * 3600000).toISOString(),
      updated_at: new Date(Date.now() - 5 * 60000).toISOString(),
      source_host: 'PC-1',
      stale: false
    }
  ],
  config: [
    { ai_id: 'claude', display_name: 'Claude', enabled: true, track_quota: true, app_scheme: 'claude://' },
    { ai_id: 'duet', display_name: 'Duet', enabled: true, track_quota: false, app_scheme: 'claude://' },
    { ai_id: 'agy', display_name: 'AGY', enabled: true, track_quota: true, app_scheme: '' },
    { ai_id: 'gemini', display_name: 'Gemini', enabled: true, track_quota: false, app_scheme: 'googlegemini://' },
    { ai_id: 'codex', display_name: 'Codex', enabled: false, track_quota: true, app_scheme: '' }
  ]
};

const state = {
  cfg: loadLocalCfg(),
  dashboard: structuredClone(DEMO_DATA),
  statusFilter: 'all',
  aiFilter: 'all'
};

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

function formatCountdown(isoStr) {
  if (!isoStr) return '滿額待機';
  const diff = Date.parse(isoStr) - Date.now();
  if (Number.isNaN(diff)) return '--';
  if (diff <= 0) return '即將重置';
  const mins = Math.floor(diff / 60000);
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const remMins = mins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${remMins}m`;
  return `${remMins}m`;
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

function quotaColorVar(pct, stale) {
  if (stale || pct === null || pct === undefined) return 'var(--dim)';
  if (pct < 20) return 'var(--danger)';
  if (pct < 45) return 'var(--warn)';
  return 'var(--ok)';
}

function statusDisplay(status) {
  if (status === 'waiting') return { label: '等你回覆', symbol: '!' };
  if (status === 'in_progress') return { label: '進行中', symbol: '↻' };
  return { label: '已完成', symbol: '✓' };
}

async function fetchDashboard() {
  if (state.cfg.demoMode || !state.cfg.gasUrl || !state.cfg.token) {
    render();
    return;
  }

  const sep = state.cfg.gasUrl.includes('?') ? '&' : '?';
  const url = `${state.cfg.gasUrl}${sep}action=dashboard&token=${encodeURIComponent(state.cfg.token)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const data = await res.json();
    if (!data?.ok) throw new Error(data?.error || 'API 回傳錯誤');
    state.dashboard = data;
    localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(data));
    render();
  } catch (err) {
    const cached = localStorage.getItem(STORAGE_CACHE_KEY);
    if (cached) {
      state.dashboard = JSON.parse(cached);
      render();
      showToast('連線逾時，已載入離線快取');
    } else {
      showToast(`讀取失敗：${err?.message || err}`);
    }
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
    body: JSON.stringify({ ...bodyObj, token: state.cfg.token }),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json();
  if (!json?.ok) {
    throw new Error(json?.error || '操作失敗');
  }
  await fetchDashboard();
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
  const counts = data.counts || { waiting: 0, in_progress: 0, done: 0 };
  const total = (counts.waiting || 0) + (counts.in_progress || 0) + (counts.done || 0);

  document.getElementById('waitingCount').textContent = `${counts.waiting || 0} 個`;
  document.getElementById('pillAll').textContent = String(total);
  document.getElementById('pillWaiting').textContent = String(counts.waiting || 0);
  document.getElementById('pillProgress').textContent = String(counts.in_progress || 0);
  document.getElementById('pillDone').textContent = String(counts.done || 0);

  const badge = document.getElementById('modeBadge');
  const isLive = !state.cfg.demoMode && Boolean(state.cfg.gasUrl && state.cfg.token);
  badge.textContent = isLive ? 'Live' : 'Demo';
  badge.classList.toggle('live', isLive);

  document.getElementById('syncMeta').textContent = `最後更新：${formatShortDateTime(data.generated_at)}`;

  renderQuotas(data.quotas || []);
  renderAiFilters(data.config || []);
  renderFeed(data.items || [], data.config || []);
}

function renderQuotas(quotas) {
  const grid = document.getElementById('quotaGrid');
  grid.replaceChildren();

  if (quotas.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '尚無額度快照，請等待電腦排程同步。';
    grid.appendChild(empty);
    return;
  }

  for (const q of quotas) {
    const pct = q.remaining_pct;
    const color = quotaColorVar(pct, q.stale);
    const card = document.createElement('div');
    card.className = `quota-card${q.stale ? ' stale' : ''}`;

    const top = document.createElement('div');
    top.className = 'quota-top';
    const label = document.createElement('span');
    label.className = 'quota-label';
    label.textContent = q.label || q.key;
    const pctEl = document.createElement('span');
    pctEl.className = 'quota-pct';
    pctEl.style.color = color;
    pctEl.textContent = pct !== null && pct !== undefined ? `${pct}%` : '--';
    top.append(label, pctEl);

    const track = document.createElement('div');
    track.className = 'progress-track';
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${pct !== null && pct !== undefined ? Math.max(0, Math.min(100, pct)) : 0}%`;
    fill.style.background = color;
    track.appendChild(fill);

    const foot = document.createElement('div');
    foot.className = 'quota-foot';
    const resetSpan = document.createElement('span');
    resetSpan.textContent = `重置 ${formatCountdown(q.reset_at)}`;
    const hostSpan = document.createElement('span');
    hostSpan.textContent = `${q.stale ? '快照 ' : ''}${q.source_host || '--'}`;
    foot.append(resetSpan, hostSpan);

    card.append(top, track, foot);
    grid.appendChild(card);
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

function renderFeed(items, configList) {
  const list = document.getElementById('feedList');
  list.replaceChildren();

  const schemeMap = new Map(configList.map((c) => [c.ai_id, c.app_scheme || '']));
  const filtered = items.filter((it) => {
    if (state.statusFilter !== 'all' && it.status !== state.statusFilter) return false;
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

  for (const item of filtered) {
    const meta = statusDisplay(item.status);
    const card = document.createElement('article');
    card.className = 'feed-card';

    const dot = document.createElement('div');
    dot.className = `status-dot ${item.status}`;
    dot.textContent = meta.symbol;

    const body = document.createElement('div');
    body.className = 'feed-body';

    const top = document.createElement('div');
    top.className = 'feed-top';
    const title = document.createElement('span');
    title.className = 'feed-title';
    title.textContent = `${item.display_name || item.ai_id} ${meta.label}`;
    const dt = document.createElement('span');
    dt.className = 'feed-date';
    dt.textContent = formatShortDateTime(item.updated_at);
    top.append(title, dt);

    const summary = document.createElement('div');
    summary.className = 'feed-summary';
    summary.textContent = item.summary || '（無摘要）';

    const sub = document.createElement('div');
    sub.className = 'feed-meta';
    sub.textContent = `來源：${item.source_host || '本機/雲端'}`;

    const actions = document.createElement('div');
    actions.className = 'feed-actions';

    if (item.status !== 'done') {
      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'mini-btn';
      doneBtn.textContent = '標記已完成';
      doneBtn.addEventListener('click', async () => {
        try {
          await postAction({ action: 'mark_status', id: item.id, status: 'done' });
          showToast('已更新為已完成');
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

    body.append(top, summary, sub, actions);
    card.append(dot, body);
    list.appendChild(card);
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

  document.getElementById('refreshBtn').addEventListener('click', () => {
    fetchDashboard();
    showToast('已重新同步');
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
    settingsDialog.close();
    await fetchDashboard();
    showToast('設定已儲存');
  });

  const addDialog = document.getElementById('addDialog');
  document.getElementById('addBtn').addEventListener('click', () => addDialog.showModal());
  document.getElementById('closeAddBtn').addEventListener('click', () => addDialog.close());

  document.getElementById('addForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const aiId = document.getElementById('addAiSelect').value;
    const status = document.getElementById('addStatusSelect').value;
    const summary = document.getElementById('addSummaryInput').value.trim();
    const displayMap = { claude: 'Claude', duet: 'Duet', agy: 'AGY', gemini: 'Gemini' };

    try {
      await postAction({
        action: 'upsert_status',
        item: {
          ai_id: aiId,
          display_name: displayMap[aiId] || aiId,
          status,
          summary,
          source_host: 'iPhone'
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
fetchDashboard();
