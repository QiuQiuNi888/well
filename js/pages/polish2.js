// polish2.js - 精修2: 成就卡片墙 + 签到日历 + 心情仪表盘 + 记忆图谱 + 关系图谱

import { api } from '../api.js';
import { showToast } from '../ui.js';
import { escapeHtml } from '../ui.js';

export function Polish2Page() {
  return `
    <div class="page-container">
      <div class="page-header">
        <h1 class="page-title">精修2 · 成就与图谱</h1>
        <p class="page-subtitle">成就卡片墙 · 签到日历 · 心情仪表盘 · 记忆图谱 · 关系图谱</p>
      </div>
      <div class="tabs" id="p2-tabs">
        <button class="tab-btn active" data-tab="0">🏆 成就</button>
        <button class="tab-btn" data-tab="1">📅 签到</button>
        <button class="tab-btn" data-tab="2">😊 心情</button>
        <button class="tab-btn" data-tab="3">🧠 记忆图谱</button>
        <button class="tab-btn" data-tab="4">🕸️ 关系图谱</button>
      </div>
      <div id="p2-body" class="tab-content"></div>
    </div>
  `;
}

export async function mountPolish2() {
  const bodyEl = document.querySelector('#p2-body');
  const tabsEl = document.querySelector('#p2-tabs');
  if (!bodyEl) return;

  let activeTab = 0;

  // 成就卡片墙
  function renderAchievements(items) {
    const catFilter = { all: '全部', chat: '对话', social: '社交', game: '游戏', explore: '探索' };
    let filter = 'all';
    function renderList() {
      const list = filter === 'all' ? items : items.filter(a => a.category === filter);
      bodyEl.innerHTML = `
        <div class="section">
          <div class="section-head">
            <h3>成就（${items.filter(a=>a.unlocked).length}/${items.length} 已解锁）</h3>
            <div class="ach-filters">
              ${Object.entries(catFilter).map(([k,v]) => `<button class="btn btn-xs ${filter===k?'btn-primary':'btn-ghost'}" data-f="${k}">${v}</button>`).join('')}
            </div>
          </div>
          <div class="ach-grid">
            ${list.map(a => {
              const rarity = a.rarity || 'common';
              const unlocked = a.unlocked;
              return `
                <div class="ach-card ${unlocked?'unlocked':''} rarity-${rarity}">
                  <div class="ach-icon">${a.icon || '🏆'}</div>
                  <div class="ach-body">
                    <div class="ach-name">${escapeHtml(a.name || a.key)}</div>
                    <div class="ach-desc">${escapeHtml(a.description || '')}</div>
                    <div class="ach-foot">
                      <span class="rarity-badge ${rarity}">${rarity === 'common' ? '普通' : rarity === 'rare' ? '稀有' : rarity === 'epic' ? '史诗' : '传说'}</span>
                      ${unlocked ? `<span class="ach-time">${(a.unlocked_at||'').slice(0,10)}</span>` : `<span class="ach-progress">${a.progress||0}/${a.total||1}</span>`}
                    </div>
                  </div>
                  ${unlocked ? '<div class="ach-glow"></div>' : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
      bodyEl.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; renderList(); }));
    }
    renderList();
  }

  // 签到日历
  function renderCheckin(status, calendar) {
    const now = new Date();
    const year = now.getFullYear(), month = now.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = now.getDate();
    const signedDays = new Set((calendar || []).map(d => d.day || d));
    let calHtml = '';
    for (let i = 0; i < firstDay; i++) calHtml += '<div class="cal-cell empty"></div>';
    for (let d = 1; d <= daysInMonth; d++) {
      const signed = signedDays.has(d);
      const isToday = d === today;
      calHtml += `<div class="cal-cell ${signed?'signed':''} ${isToday?'today':''}">${signed?'✓':d}</div>`;
    }
    bodyEl.innerHTML = `
      <div class="section">
        <div class="checkin-hero card">
          <div class="checkin-streak">
            <span class="streak-num">${status.streak || 0}</span>
            <span class="streak-label">🔥 连续签到</span>
          </div>
          <div class="checkin-info">
            <div>今日已签到：${status.today ? '✅' : '❌'}</div>
            <div>累计签到：${status.total || 0} 天</div>
            <div>今日奖励：${status.reward || '+10 积分'}</div>
          </div>
          <button class="btn btn-primary btn-lg" id="do-checkin" ${status.today?'disabled':''}>
            ${status.today ? '今日已签到' : '📅 立即签到'}
          </button>
        </div>
        <div class="cal-card card">
          <div class="cal-title">${year}年${month+1}月</div>
          <div class="cal-grid">
            ${['日','一','二','三','四','五','六'].map(d => `<div class="cal-head">${d}</div>`).join('')}
            ${calHtml}
          </div>
        </div>
      </div>
    `;
    document.querySelector('#do-checkin')?.addEventListener('click', async () => {
      try {
        const r = await api.post('/checkin');
        showToast(`签到成功！${r.reward || '+10 积分'}`, 'success');
        const st = await api.get('/checkin/status');
        const cal = await api.get('/checkin/calendar');
        renderCheckin(st.data || st, cal.data || cal);
      } catch (e) { showToast('签到失败: ' + e.message, 'error'); }
    });
  }

  // 心情仪表盘
  function renderMood(data) {
    const moods = ['happy','calm','sad','angry','excited','anxious'];
    const moodLabel = { happy:'😊 开心', calm:'😌 平静', sad:'😢 低落', angry:'😠 生气', excited:'🤩 兴奋', anxious:'😰 焦虑' };
    const dims = data.dimensions || {};
    const dimKeys = Object.keys(dims).length ? Object.keys(dims) : ['joy','energy','calm','focus'];
    const curve = data.curve || [];
    let svg = '';
    if (curve.length > 1) {
      const w = 360, h = 140, pad = 20;
      const maxV = Math.max(...curve.map(c => c.value), 10);
      const pts = curve.map((c, i) => {
        const x = pad + (i / (curve.length - 1)) * (w - 2 * pad);
        const y = h - pad - (c.value / maxV) * (h - 2 * pad);
        return `${x},${y}`;
      }).join(' ');
      svg = `
        <svg viewBox="0 0 ${w} ${h}" class="mood-curve">
          <polyline points="${pts}" fill="none" stroke="url(#moodGrad)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          ${curve.map((c,i) => {
            const x = pad + (i / (curve.length - 1)) * (w - 2 * pad);
            const y = h - pad - (c.value / maxV) * (h - 2 * pad);
            return `<circle cx="${x}" cy="${y}" r="4" fill="#7c6af5"><title>${c.date}: ${c.value}</title></circle>`;
          }).join('')}
          <defs><linearGradient id="moodGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#7c6af5"/><stop offset="100%" stop-color="#4ecdc4"/></linearGradient></defs>
        </svg>
      `;
    }
    bodyEl.innerHTML = `
      <div class="section">
        <div class="mood-hero card">
          <div class="mood-current">${moodLabel[data.mood] || '😊 心情'}</div>
          <div class="mood-score">心情指数：${data.score || 75}</div>
          <div class="mood-dims">
            ${dimKeys.map(k => {
              const v = dims[k] || 50;
              return `
                <div class="mood-dim">
                  <span class="dim-label">${k}</span>
                  <div class="dim-bar"><div class="dim-fill" style="width:${v}%;background:linear-gradient(90deg,#7c6af5,#4ecdc4)"></div></div>
                  <span class="dim-val">${v}</span>
                </div>
              `;
            }).join('')}
          </div>
          <div class="mood-manual">
            <span>手动设置：</span>
            ${moods.map(m => `<button class="btn btn-xs btn-ghost" data-mood="${m}">${moodLabel[m]}</button>`).join('')}
          </div>
        </div>
        ${curve.length > 1 ? `<div class="card mood-chart-card"><div class="card-title">心情曲线</div>${svg}</div>` : ''}
      </div>
    `;
    bodyEl.querySelectorAll('[data-mood]').forEach(b => {
      b.addEventListener('click', async () => {
        try {
          await api.post('/conversations/' + (localStorage.getItem('yhc_gp_cid')||'1') + '/mood/log', { mood: b.dataset.mood, score: 75 });
          showToast('心情已更新', 'success');
        } catch (e) { showToast('更新失败', 'error'); }
      });
    });
  }

  // 记忆图谱
  function renderMemoryGraph(nodes) {
    if (!nodes.length) { bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">🧠</div><div class="empty-title">暂无记忆数据</div></div>'; return; }
    const w = 600, h = 400;
    const cx = w/2, cy = h/2;
    const positions = nodes.map((n, i) => {
      const angle = (i / nodes.length) * Math.PI * 2;
      const r = 120 + (n.importance || 1) * 15;
      return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, ...n };
    });
    let svg = `<svg viewBox="0 0 ${w} ${h}" class="graph-svg">`;
    positions.forEach(a => {
      (a.related || []).forEach(rid => {
        const b = positions.find(p => p.id === rid);
        if (b) svg += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="rgba(212,162,78,0.2)" stroke-width="${Math.max(1, (a.importance||1)+(b.importance||1))/3}"/>`;
      });
    });
    positions.forEach(p => {
      const size = 18 + (p.importance || 1) * 8;
      const color = p.type === 'core' ? '#d4a24e' : p.type === 'recent' ? '#4ecdc4' : '#7c6af5';
      svg += `
        <g class="graph-node" data-id="${p.id}">
          <circle cx="${p.x}" cy="${p.y}" r="${size}" fill="${color}" opacity="0.9" stroke="#fff" stroke-width="1.5"/>
          <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" font-size="10" fill="#fff" pointer-events="none">${(p.title||'').slice(0,3)}</text>
        </g>
      `;
    });
    svg += '</svg>';
    bodyEl.innerHTML = `
      <div class="section">
        <div class="graph-card card">
          <div class="graph-legend">
            <span class="legend-dot" style="background:#d4a24e"></span> 核心记忆
            <span class="legend-dot" style="background:#4ecdc4"></span> 近期记忆
            <span class="legend-dot" style="background:#7c6af5"></span> 关联记忆
          </div>
          ${svg}
          <div id="graph-detail" class="graph-detail" style="display:none;"></div>
        </div>
      </div>
    `;
    bodyEl.querySelectorAll('.graph-node').forEach(node => {
      node.addEventListener('click', () => {
        const n = nodes.find(x => x.id === node.dataset.id);
        if (!n) return;
        const detail = document.querySelector('#graph-detail');
        detail.style.display = 'block';
        detail.innerHTML = `
          <div class="detail-title">${escapeHtml(n.title || '记忆')}</div>
          <div class="detail-content">${escapeHtml(n.content || '')}</div>
          <div class="detail-meta">重要度：${n.importance||1} · 类型：${n.type||'关联'} · ${n.created_at||''}</div>
        `;
      });
    });
  }

  // 关系图谱
  function renderRelationGraph(relations, characters) {
    if (!relations.length) { bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">🕸️</div><div class="empty-title">暂无关系数据</div></div>'; return; }
    const w = 600, h = 400;
    const charMap = {};
    (characters || []).forEach(c => charMap[c.id] = c);
    const charIds = new Set();
    relations.forEach(r => { charIds.add(r.source_id); charIds.add(r.target_id); });
    const ids = [...charIds];
    const cx = w/2, cy = h/2;
    const posMap = {};
    ids.forEach((id, i) => {
      const angle = (i / ids.length) * Math.PI * 2;
      posMap[id] = { x: cx + Math.cos(angle) * 140, y: cy + Math.sin(angle) * 140 };
    });
    const typeColor = { friend: '#2ed573', enemy: '#ff6b6b', lover: '#ff6b9d', master: '#54a0ff' };
    let svg = `<svg viewBox="0 0 ${w} ${h}" class="graph-svg">`;
    relations.forEach(r => {
      const a = posMap[r.source_id], b = posMap[r.target_id];
      if (!a || !b) return;
      const color = typeColor[r.type] || '#a0a0b8';
      svg += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${color}" stroke-width="${Math.max(1, (r.strength||1)/2)}" opacity="0.7"><title>${r.type} (${r.strength||1})</title></line>`;
    });
    ids.forEach(id => {
      const p = posMap[id];
      const c = charMap[id] || {};
      svg += `
        <g class="graph-node">
          <circle cx="${p.x}" cy="${p.y}" r="24" fill="#1e222e" stroke="#7c6af5" stroke-width="2"/>
          <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" font-size="11" fill="#e8e8f0">${(c.name||'角色').slice(0,3)}</text>
          <text x="${p.x}" y="${p.y + 40}" text-anchor="middle" font-size="10" fill="#a0a0b8">${c.name||''}</text>
        </g>
      `;
    });
    svg += '</svg>';
    bodyEl.innerHTML = `
      <div class="section">
        <div class="graph-card card">
          <div class="graph-legend">
            <span class="legend-dot" style="background:#2ed573"></span> 朋友
            <span class="legend-dot" style="background:#ff6b6b"></span> 敌人
            <span class="legend-dot" style="background:#ff6b9d"></span> 恋人
            <span class="legend-dot" style="background:#54a0ff"></span> 师徒
          </div>
          ${svg}
        </div>
      </div>
    `;
  }

  // 数据加载
  async function loadAchievements() {
    try { const d = await api.get('/achievements'); renderAchievements(d.data || d || []); } catch (e) { bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">🏆</div><div class="empty-title">加载失败</div></div>'; }
  }
  async function loadCheckin() {
    try {
      const st = await api.get('/checkin/status');
      const cal = await api.get('/checkin/calendar');
      renderCheckin(st.data || st, cal.data || cal);
    } catch (e) { bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">📅</div><div class="empty-title">加载失败</div></div>'; }
  }
  async function loadMood() {
    try { const d = await api.get('/conversations/' + (localStorage.getItem('yhc_gp_cid')||'1') + '/mood'); renderMood(d.data || d || {}); } catch (e) { bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">😊</div><div class="empty-title">加载失败</div></div>'; }
  }
  async function loadMemoryGraph() {
    try { const d = await api.get('/conversations/' + (localStorage.getItem('yhc_gp_cid')||'1') + '/memory-graph'); renderMemoryGraph(d.data || d || []); } catch (e) { bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">🧠</div><div class="empty-title">加载失败</div></div>'; }
  }
  async function loadRelationGraph() {
    try {
      const d = await api.get('/conversations/' + (localStorage.getItem('yhc_gp_cid')||'1') + '/relationships');
      const chars = await api.get('/characters');
      renderRelationGraph(d.data || d || [], chars.data || chars || []);
    } catch (e) { bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">🕸️</div><div class="empty-title">加载失败</div></div>'; }
  }

  // Tab 切换
  tabsEl?.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      tabsEl.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = Number(btn.dataset.tab);
      if (activeTab === 0) loadAchievements();
      else if (activeTab === 1) loadCheckin();
      else if (activeTab === 2) loadMood();
      else if (activeTab === 3) loadMemoryGraph();
      else loadRelationGraph();
    });
  });

  loadAchievements();
}
