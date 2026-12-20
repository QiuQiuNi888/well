// groupPolish.js — 精修1：群组交互界面完璧
// 投票面板 / 任务看板 / 公告卡片 / 相册画廊 / 成员列表
// 真正的交互界面，不是 API 控制台

import { api } from '../api.js';
import { showToast } from '../ui.js';
import { escapeHtml } from '../ui.js';

export function GroupPolishPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <h1 class="page-title">群组交互界面</h1>
        <p class="page-subtitle">投票 · 任务 · 公告 · 相册 · 成员</p>
      </div>
      <div class="input-row">
        <label>对话 ID：</label>
        <input type="text" id="gp-cid" placeholder="会话 ID（用于加载群组数据）" style="flex:1;max-width:400px;">
        <button class="btn btn-primary" id="gp-load">加载群组</button>
      </div>
      <div class="tabs" id="gp-tabs">
        <button class="tab-btn active" data-tab="0">📊 投票</button>
        <button class="tab-btn" data-tab="1">📋 任务</button>
        <button class="tab-btn" data-tab="2">📢 公告</button>
        <button class="tab-btn" data-tab="3">🖼️ 相册</button>
        <button class="tab-btn" data-tab="4">👥 成员</button>
      </div>
      <div id="gp-body" class="tab-content"></div>
    </div>
  `;
}

export async function mountGroupPolish() {
  const bodyEl = document.querySelector('#gp-body');
  const tabsEl = document.querySelector('#gp-tabs');
  const cidEl = document.querySelector('#gp-cid');
  if (!bodyEl) return;

  let activeTab = 0;
  let cid = localStorage.getItem('yhc_gp_cid') || '';
  if (cid && cidEl) cidEl.value = cid;

  const state = { votes: [], tasks: [], notices: [], albums: [], members: [] };

  // ---------- 投票面板 ----------
  function renderVotes() {
    const items = state.votes.map((v, i) => {
      const total = (v.options || []).reduce((s, o) => s + (o.votes || 0), 0) || 1;
      const opts = (v.options || []).map((o, oi) => {
        const pct = Math.round(((o.votes || 0) / total) * 100);
        const voted = v.user_vote === oi;
        return `
          <div class="vote-option ${voted ? 'voted' : ''}" data-vi="${i}" data-oi="${oi}">
            <div class="vote-opt-label">
              <span class="vote-opt-name">${escapeHtml(o.text || o.name || '选项' + (oi+1))}</span>
              <span class="vote-opt-count">${o.votes || 0} 票 · ${pct}%</span>
            </div>
            <div class="vote-bar"><div class="vote-bar-fill" style="width:${pct}%;${voted ? 'background:linear-gradient(90deg,#7c6af5,#4ecdc4);' : ''}"></div></div>
            ${voted ? '<div class="vote-voted-mark">✓ 已投</div>' : ''}
          </div>
        `;
      }).join('');

      return `
        <div class="card vote-card">
          <div class="vote-head">
            <span class="vote-title">📊 ${escapeHtml(v.title || '投票')}</span>
            <div class="vote-meta">
              <span>发起：${escapeHtml(v.creator_name || '未知')}</span>
              <span>剩余：${v.ends_at || '永久'}</span>
            </div>
          </div>
          <div class="vote-options">${opts}</div>
          <div class="vote-foot">
            <span>已有 ${total} 人参与</span>
            <button class="btn btn-sm btn-ghost" data-act="voters" data-vi="${i}">查看投票人</button>
            <button class="btn btn-sm btn-danger" data-act="del" data-vi="${i}">删除</button>
          </div>
        </div>
      `;
    }).join('');

    bodyEl.innerHTML = `
      <div class="section">
        <div class="section-head">
          <h3>投票（${state.votes.length}）</h3>
          <button class="btn btn-primary" id="add-vote">＋ 发起投票</button>
        </div>
        <div class="vote-form card" id="vote-form" style="display:none;">
          <div class="form-row"><label>投票标题</label><input type="text" id="vf-title" placeholder="如：下一步去哪？"></div>
          <div class="form-row"><label>选项（每行一个）</label><textarea id="vf-options" rows="4" placeholder="去森林&#10;去城堡"></textarea></div>
          <div class="form-row"><label>截止时间（可选）</label><input type="datetime-local" id="vf-ends"></div>
          <div class="form-actions">
            <button class="btn btn-primary" id="vf-save">发起</button>
            <button class="btn btn-ghost" id="vf-cancel">取消</button>
          </div>
        </div>
        <div class="vote-list">${items || '<div class="empty-state"><div class="empty-icon">📊</div><div class="empty-title">暂无投票</div></div>'}</div>
      </div>
    `;

    document.querySelector('#add-vote')?.addEventListener('click', () => {
      const f = document.querySelector('#vote-form');
      f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });
    document.querySelector('#vf-cancel')?.addEventListener('click', () => {
      document.querySelector('#vote-form').style.display = 'none';
    });

    document.querySelector('#vf-save')?.addEventListener('click', async () => {
      const title = document.querySelector('#vf-title').value.trim();
      const opts = document.querySelector('#vf-options').value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!title || opts.length < 2) { showToast('标题和至少2个选项', 'warning'); return; }
      try {
        await api.post('/votes', { conversation_id: cid, title, options: opts.map(t => ({text: t})) });
        showToast('投票已发起', 'success');
        document.querySelector('#vote-form').style.display = 'none';
        loadVotes();
      } catch (e) { showToast('发起失败: ' + e.message, 'error'); }
    });

    // 投票点击
    bodyEl.querySelectorAll('.vote-option').forEach(opt => {
      opt.addEventListener('click', async () => {
        const vi = Number(opt.dataset.vi);
        const oi = Number(opt.dataset.oi);
        const v = state.votes[vi];
        if (v.user_vote !== undefined && v.user_vote !== null) { showToast('你已投过票', 'warning'); return; }
        try {
          await api.post(`/votes/${v.id}/ballot`, { option_index: oi });
          showToast('投票成功', 'success');
          loadVotes();
        } catch (e) { showToast('投票失败: ' + e.message, 'error'); }
      });
    });

    bodyEl.querySelectorAll('[data-act="voters"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const vi = Number(btn.dataset.vi);
        try {
          const d = await api.get(`/votes/${state.votes[vi].id}/voters`);
          const voters = d.data || d || [];
          showToast(`投票人：${voters.map(v => v.nickname || v.username || v.user_id).join('、') || '暂无'}`, 'info');
        } catch (e) { showToast('获取失败', 'error'); }
      });
    });

    bodyEl.querySelectorAll('[data-act="del"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const vi = Number(btn.dataset.vi);
        if (!confirm('确定删除此投票？')) return;
        try {
          await api.del(`/votes/${state.votes[vi].id}`);
          showToast('已删除', 'success');
          loadVotes();
        } catch (e) { showToast('删除失败', 'error'); }
      });
    });
  }

  // ---------- 任务看板 ----------
  function renderTasks() {
    const cols = { todo: [], doing: [], done: [] };
    state.tasks.forEach((t, i) => {
      const st = t.status || 'todo';
      (cols[st] || cols.todo).push({...t, _i: i});
    });

    const col = (key, label, icon) => `
      <div class="task-col" data-col="${key}">
        <div class="task-col-head">${icon} ${label}（${cols[key].length}）</div>
        <div class="task-col-body" data-drop="${key}">
          ${cols[key].map(t => `
            <div class="task-card card" draggable="true" data-i="${t._i}">
              <div class="task-title">${escapeHtml(t.title || '未命名')}</div>
              ${t.description ? `<div class="task-desc">${escapeHtml(t.description)}</div>` : ''}
              <div class="task-progress">
                <div class="task-bar"><div class="task-bar-fill" style="width:${t.progress || 0}%"></div></div>
                <span class="task-pct">${t.progress || 0}%</span>
              </div>
              <div class="task-actions">
                ${key !== 'done' ? `<button class="btn btn-xs btn-primary" data-act="advance" data-i="${t._i}">${key === 'todo' ? '开始' : '完成'}</button>` : `<button class="btn btn-xs btn-danger" data-act="del" data-i="${t._i}">删除</button>`}
              </div>
            </div>
          `).join('') || `<div class="task-empty">空</div>`}
        </div>
      </div>
    `;

    bodyEl.innerHTML = `
      <div class="section">
        <div class="section-head">
          <h3>任务看板</h3>
          <button class="btn btn-primary" id="add-task">＋ 新建任务</button>
        </div>
        <div class="task-form card" id="task-form" style="display:none;">
          <div class="form-row"><label>标题</label><input type="text" id="tf-title" placeholder="任务标题"></div>
          <div class="form-row"><label>描述</label><textarea id="tf-desc" rows="2" placeholder="任务描述"></textarea></div>
          <div class="form-row"><label>奖励</label><input type="text" id="tf-reward" placeholder="如：100积分"></div>
          <div class="form-actions">
            <button class="btn btn-primary" id="tf-save">创建</button>
            <button class="btn btn-ghost" id="tf-cancel">取消</button>
          </div>
        </div>
        <div class="task-board">
          ${col('todo', '待办', '📋')}
          ${col('doing', '进行中', '🔄')}
          ${col('done', '已完成', '✅')}
        </div>
      </div>
    `;

    document.querySelector('#add-task')?.addEventListener('click', () => {
      const f = document.querySelector('#task-form');
      f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });
    document.querySelector('#tf-cancel')?.addEventListener('click', () => {
      document.querySelector('#task-form').style.display = 'none';
    });

    document.querySelector('#tf-save')?.addEventListener('click', async () => {
      const title = document.querySelector('#tf-title').value.trim();
      const description = document.querySelector('#tf-desc').value.trim();
      const reward = document.querySelector('#tf-reward').value.trim();
      if (!title) { showToast('请填写标题', 'warning'); return; }
      try {
        await api.post('/tasks', { conversation_id: cid, title, description, reward, priority: 1, status: 'todo', progress: 0 });
        showToast('任务已创建', 'success');
        document.querySelector('#task-form').style.display = 'none';
        loadTasks();
      } catch (e) { showToast('创建失败', 'error'); }
    });

    // 拖拽
    bodyEl.querySelectorAll('.task-card').forEach(card => {
      card.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/plain', card.dataset.i);
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
    });
    bodyEl.querySelectorAll('.task-col-body').forEach(zone => {
      zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('drag-over'); });
      zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
      zone.addEventListener('drop', async e => {
        e.preventDefault();
        zone.classList.remove('drag-over');
        const i = Number(e.dataTransfer.getData('text/plain'));
        const t = state.tasks[i];
        const newStatus = zone.dataset.drop;
        try {
          await api.put(`/tasks/${t.id}`, { status: newStatus, progress: newStatus === 'done' ? 100 : t.progress || 0 });
          showToast('已移动', 'success');
          loadTasks();
        } catch (err) { showToast('移动失败', 'error'); }
      });
    });

    // 推进/删除
    bodyEl.querySelectorAll('[data-act="advance"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const t = state.tasks[i];
        const next = t.status === 'todo' ? 'doing' : 'done';
        try {
          await api.put(`/tasks/${t.id}`, { status: next, progress: next === 'done' ? 100 : Math.max(t.progress || 0, 50) });
          showToast(next === 'done' ? '✅ 任务完成！' : '已开始', 'success');
          loadTasks();
        } catch (e) { showToast('操作失败', 'error'); }
      });
    });

    bodyEl.querySelectorAll('[data-act="del"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        if (!confirm('确定删除此任务？')) return;
        try {
          await api.del(`/tasks/${state.tasks[i].id}`);
          showToast('已删除', 'success');
          loadTasks();
        } catch (e) { showToast('删除失败', 'error'); }
      });
    });
  }

  // ---------- 公告卡片 ----------
  function renderNotices() {
    const items = state.notices.map((n, i) => `
      <div class="card notice-card ${n.is_pinned ? 'pinned' : ''}">
        <div class="notice-head">
          <span class="notice-title">${n.is_pinned ? '📌 ' : '📢 '}${escapeHtml(n.title || '公告')}</span>
          <div class="notice-actions">
            <button class="btn btn-sm btn-ghost" data-act="pin" data-i="${i}">${n.is_pinned ? '取消置顶' : '置顶'}</button>
            <button class="btn btn-sm btn-secondary" data-act="edit" data-i="${i}">编辑</button>
            <button class="btn btn-sm btn-danger" data-act="del" data-i="${i}">删除</button>
          </div>
        </div>
        <div class="notice-content">${escapeHtml(n.content || '').replace(/\n/g, '<br>')}</div>
        <div class="notice-meta">
          <span>发布：${escapeHtml(n.creator_name || '未知')}</span>
          <span>${n.created_at || ''}</span>
        </div>
      </div>
    `).join('');

    bodyEl.innerHTML = `
      <div class="section">
        <div class="section-head">
          <h3>公告（${state.notices.length}）</h3>
          <button class="btn btn-primary" id="add-notice">＋ 发布公告</button>
        </div>
        <div class="notice-form card" id="notice-form" style="display:none;">
          <div class="form-row"><label>标题</label><input type="text" id="nf-title" placeholder="公告标题"></div>
          <div class="form-row"><label>内容</label><textarea id="nf-content" rows="5" placeholder="公告内容..."></textarea></div>
          <div class="form-row"><label><input type="checkbox" id="nf-pin"> 置顶</label></div>
          <div class="form-actions">
            <button class="btn btn-primary" id="nf-save">发布</button>
            <button class="btn btn-ghost" id="nf-cancel">取消</button>
          </div>
        </div>
        <div class="notice-list">${items || '<div class="empty-state"><div class="empty-icon">📢</div><div class="empty-title">暂无公告</div></div>'}</div>
      </div>
    `;

    document.querySelector('#add-notice')?.addEventListener('click', () => {
      const f = document.querySelector('#notice-form');
      f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });
    document.querySelector('#nf-cancel')?.addEventListener('click', () => {
      document.querySelector('#notice-form').style.display = 'none';
    });

    document.querySelector('#nf-save')?.addEventListener('click', async () => {
      const title = document.querySelector('#nf-title').value.trim();
      const content = document.querySelector('#nf-content').value.trim();
      const is_pinned = document.querySelector('#nf-pin').checked;
      if (!title || !content) { showToast('请填写标题和内容', 'warning'); return; }
      try {
        await api.post('/notices', { conversation_id: cid, title, content, is_pinned });
        showToast('公告已发布', 'success');
        document.querySelector('#notice-form').style.display = 'none';
        loadNotices();
      } catch (e) { showToast('发布失败', 'error'); }
    });

    bodyEl.querySelectorAll('[data-act="pin"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const n = state.notices[i];
        try {
          await api.put(`/notices/${n.id}`, { is_pinned: !n.is_pinned });
          showToast('已更新', 'success');
          loadNotices();
        } catch (e) { showToast('操作失败', 'error'); }
      });
    });

    bodyEl.querySelectorAll('[data-act="del"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        if (!confirm('确定删除此公告？')) return;
        try {
          await api.del(`/notices/${state.notices[i].id}`);
          showToast('已删除', 'success');
          loadNotices();
        } catch (e) { showToast('删除失败', 'error'); }
      });
    });
  }

  // ---------- 相册画廊 ----------
  function renderAlbums() {
    const items = state.albums.map((a, i) => `
      <div class="album-item" data-i="${i}">
        <img src="${a.url || ''}" alt="${escapeHtml(a.caption || '')}" loading="lazy" onerror="this.style.display='none'">
        <div class="album-overlay">
          <span class="album-caption">${escapeHtml(a.caption || '')}</span>
          <button class="btn btn-xs btn-danger" data-act="del" data-i="${i}">删除</button>
        </div>
      </div>
    `).join('');

    bodyEl.innerHTML = `
      <div class="section">
        <div class="section-head">
          <h3>相册（${state.albums.length}）</h3>
          <button class="btn btn-primary" id="add-album">＋ 上传图片</button>
        </div>
        <div class="album-form card" id="album-form" style="display:none;">
          <div class="form-row"><label>图片 URL</label><input type="text" id="af-url" placeholder="图片链接"></div>
          <div class="form-row"><label>说明</label><input type="text" id="af-caption" placeholder="图片说明"></div>
          <div class="form-actions">
            <button class="btn btn-primary" id="af-save">添加</button>
            <button class="btn btn-ghost" id="af-cancel">取消</button>
          </div>
        </div>
        <div class="album-grid">${items || '<div class="empty-state"><div class="empty-icon">🖼️</div><div class="empty-title">暂无图片</div></div>'}</div>
      </div>
    `;

    document.querySelector('#add-album')?.addEventListener('click', () => {
      const f = document.querySelector('#album-form');
      f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });
    document.querySelector('#af-cancel')?.addEventListener('click', () => {
      document.querySelector('#album-form').style.display = 'none';
    });

    document.querySelector('#af-save')?.addEventListener('click', async () => {
      const url = document.querySelector('#af-url').value.trim();
      const caption = document.querySelector('#af-caption').value.trim();
      if (!url) { showToast('请填写图片 URL', 'warning'); return; }
      try {
        await api.post(`/conversations/${cid}/albums`, { url, caption });
        showToast('已添加', 'success');
        document.querySelector('#album-form').style.display = 'none';
        loadAlbums();
      } catch (e) { showToast('添加失败', 'error'); }
    });

    bodyEl.querySelectorAll('[data-act="del"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        if (!confirm('确定删除此图片？')) return;
        try {
          await api.del(`/albums/${state.albums[i].id}`);
          showToast('已删除', 'success');
          loadAlbums();
        } catch (e) { showToast('删除失败', 'error'); }
      });
    });
  }

  // ---------- 成员列表 ----------
  function renderMembers() {
    const roleBadge = { owner: '👑 群主', admin: '⭐ 管理员', member: '👤 成员' };
    const items = state.members.map((m, i) => `
      <div class="card member-card">
        <div class="member-avatar">${(m.nickname || m.username || 'U')[0].toUpperCase()}</div>
        <div class="member-info">
          <div class="member-name">${escapeHtml(m.nickname || m.username || '用户' + m.user_id)}</div>
          <div class="member-meta">
            <span class="role-badge ${m.role || 'member'}">${roleBadge[m.role] || m.role || '成员'}</span>
            <span class="online-dot ${m.is_online ? 'online' : ''}"></span>
            <span>${m.is_online ? '在线' : '离线'}</span>
          </div>
        </div>
        <div class="member-actions">
          <button class="btn btn-xs btn-secondary" data-act="role" data-i="${i}">设为管理员</button>
          <button class="btn btn-xs btn-danger" data-act="kick" data-i="${i}">踢出</button>
          <button class="btn btn-xs btn-ghost" data-act="transfer" data-i="${i}">转让群主</button>
        </div>
      </div>
    `).join('');

    bodyEl.innerHTML = `
      <div class="section">
        <div class="section-head">
          <h3>成员（${state.members.length}）</h3>
          <button class="btn btn-primary" id="add-member">＋ 邀请成员</button>
        </div>
        <div class="member-form card" id="member-form" style="display:none;">
          <div class="form-row"><label>用户 ID（逗号分隔）</label><input type="text" id="mf-ids" placeholder="1,2,3"></div>
          <div class="form-actions">
            <button class="btn btn-primary" id="mf-save">邀请</button>
            <button class="btn btn-ghost" id="mf-cancel">取消</button>
          </div>
        </div>
        <div class="member-list">${items || '<div class="empty-state"><div class="empty-icon">👥</div><div class="empty-title">暂无成员</div></div>'}</div>
      </div>
    `;

    document.querySelector('#add-member')?.addEventListener('click', () => {
      const f = document.querySelector('#member-form');
      f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });
    document.querySelector('#mf-cancel')?.addEventListener('click', () => {
      document.querySelector('#member-form').style.display = 'none';
    });

    document.querySelector('#mf-save')?.addEventListener('click', async () => {
      const ids = document.querySelector('#mf-ids').value.split(',').map(s => s.trim()).filter(Boolean);
      if (!ids.length) { showToast('请填写用户 ID', 'warning'); return; }
      try {
        await api.post(`/conversations/${cid}/members/batch`, { user_ids: ids });
        showToast('已邀请', 'success');
        document.querySelector('#member-form').style.display = 'none';
        loadMembers();
      } catch (e) { showToast('邀请失败', 'error'); }
    });

    bodyEl.querySelectorAll('[data-act="role"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const m = state.members[i];
        try {
          await api.put(`/conversations/${cid}/members/${m.user_id}`, { role: 'admin' });
          showToast('已设为管理员', 'success');
          loadMembers();
        } catch (e) { showToast('操作失败', 'error'); }
      });
    });

    bodyEl.querySelectorAll('[data-act="kick"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const m = state.members[i];
        if (!confirm(`确定踢出 ${m.nickname || m.username}？`)) return;
        try {
          await api.post(`/conversations/${cid}/members/${m.user_id}/remove`);
          showToast('已踢出', 'success');
          loadMembers();
        } catch (e) { showToast('操作失败', 'error'); }
      });
    });

    bodyEl.querySelectorAll('[data-act="transfer"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const m = state.members[i];
        if (!confirm(`确定将群主转让给 ${m.nickname || m.username}？`)) return;
        try {
          await api.post(`/conversations/${cid}/members/${m.user_id}/transfer`);
          showToast('已转让', 'success');
          loadMembers();
        } catch (e) { showToast('操作失败', 'error'); }
      });
    });
  }

  // ---------- 数据加载 ----------
  async function loadVotes() {
    try { const d = await api.get(`/conversations/${cid}/votes`); state.votes = d.data || d || []; renderVotes(); } catch (e) { showToast('加载失败', 'error'); }
  }
  async function loadTasks() {
    try { const d = await api.get(`/conversations/${cid}/tasks`); state.tasks = d.data || d || []; renderTasks(); } catch (e) { showToast('加载失败', 'error'); }
  }
  async function loadNotices() {
    try { const d = await api.get(`/conversations/${cid}/notices`); state.notices = d.data || d || []; renderNotices(); } catch (e) { showToast('加载失败', 'error'); }
  }
  async function loadAlbums() {
    try { const d = await api.get(`/conversations/${cid}/albums`); state.albums = d.data || d || []; renderAlbums(); } catch (e) { showToast('加载失败', 'error'); }
  }
  async function loadMembers() {
    try { const d = await api.get(`/conversations/${cid}/members`); state.members = d.data || d || []; renderMembers(); } catch (e) { showToast('加载失败', 'error'); }
  }

  // ---------- Tab 切换 ----------
  tabsEl?.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      tabsEl.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = Number(btn.dataset.tab);
      if (!cid) { showToast('请先输入对话 ID 并加载', 'warning'); return; }
      if (activeTab === 0) loadVotes();
      else if (activeTab === 1) loadTasks();
      else if (activeTab === 2) loadNotices();
      else if (activeTab === 3) loadAlbums();
      else loadMembers();
    });
  });

  // 加载按钮
  document.querySelector('#gp-load')?.addEventListener('click', () => {
    cid = (cidEl?.value || '').trim();
    if (!cid) { showToast('请输入对话 ID', 'warning'); return; }
    localStorage.setItem('yhc_gp_cid', cid);
    if (activeTab === 0) loadVotes();
    else if (activeTab === 1) loadTasks();
    else if (activeTab === 2) loadNotices();
    else if (activeTab === 3) loadAlbums();
    else loadMembers();
  });

  // 初始加载
  if (cid) {
    if (activeTab === 0) loadVotes();
    else loadVotes();
  } else {
    bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">💬</div><div class="empty-title">请输入对话 ID 加载群组数据</div></div>';
  }
}
