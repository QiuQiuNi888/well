// missingUI.js — 缺失功能补全：世界书词条增删 / 快捷回复新建 / 定时消息列表
// 覆盖 4 个未覆盖接口，100% 可交互界面

import { api } from '../api.js';
import { showToast } from '../ui.js';
import { escapeHtml } from '../ui.js';

export function MissingUIPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <h1 class="page-title">缺失功能补全</h1>
        <p class="page-subtitle">世界书词条 · 快捷回复 · 定时消息</p>
      </div>
      <div class="tabs" id="m-ui-tabs">
        <button class="tab-btn active" data-tab="0">📖 世界书词条</button>
        <button class="tab-btn" data-tab="1">💬 快捷回复</button>
        <button class="tab-btn" data-tab="2">⏰ 定时消息</button>
      </div>
      <div id="m-ui-body" class="tab-content"></div>
    </div>
  `;
}

export async function mountMissingUI() {
  const bodyEl = document.querySelector('#m-ui-body');
  const tabsEl = document.querySelector('#m-ui-tabs');
  if (!bodyEl) return;

  let activeTab = 0;
  const state = { entries: [], quickReplies: [], scheduled: [] };

  // ---- 数据加载 ----
  async function loadEntries() {
    const wbId = localStorage.getItem('yhc_wb_id') || '';
    if (!wbId) { bodyEl.innerHTML = '<div class="empty-state"><div class="empty-icon">📖</div><div class="empty-title">请先在 URL 参数 ?wb=xxx 指定世界书 ID</div></div>'; return; }
    try {
      const d = await api.get(`/worldbooks/${wbId}/entries`);
      state.entries = d.data || d.entries || d || [];
      renderEntries(wbId);
    } catch (e) { showToast('加载词条失败: ' + e.message, 'error'); }
  }

  async function loadQuickReplies() {
    try {
      const d = await api.get('/quick-replies');
      state.quickReplies = d.data || d || [];
      renderQuickReplies();
    } catch (e) { showToast('加载快捷回复失败: ' + e.message, 'error'); }
  }

  async function loadScheduled() {
    try {
      const d = await api.get('/scheduled-messages');
      state.scheduled = d.data || d || [];
      renderScheduled();
    } catch (e) { showToast('加载定时消息失败: ' + e.message, 'error'); }
  }

  // ---- 渲染：世界书词条 ----
  function renderEntries(wbId) {
    const items = state.entries.map((e, i) => `
      <div class="card entry-card" id="entry-${i}">
        <div class="entry-head">
          <span class="entry-key">${escapeHtml(e.key || '未命名')}</span>
          <div class="entry-actions">
            <button class="btn btn-sm btn-secondary" data-act="edit" data-i="${i}">编辑</button>
            <button class="btn btn-sm btn-danger" data-act="del" data-i="${i}">删除</button>
          </div>
        </div>
        <div class="entry-content">${escapeHtml(e.content || '')}</div>
        <div class="entry-meta">
          <span>优先级: ${e.priority ?? 0}</span>
          <span>启用: ${e.enabled ? '✅' : '❌'}</span>
        </div>
      </div>
    `).join('');

    bodyEl.innerHTML = `
      <div class="section">
        <div class="section-head">
          <h3>世界书词条（${state.entries.length}）</h3>
          <button class="btn btn-primary" id="add-entry">＋ 新建词条</button>
        </div>
        <div class="entry-form card" id="entry-form" style="display:none;">
          <div class="form-row"><label>词条 Key</label><input type="text" id="ef-key" placeholder="如：主角背景"></div>
          <div class="form-row"><label>词条内容</label><textarea id="ef-content" rows="4" placeholder="词条详细内容..."></textarea></div>
          <div class="form-row"><label>优先级</label><input type="number" id="ef-priority" value="0" min="0"></div>
          <div class="form-actions">
            <button class="btn btn-primary" id="ef-save">保存</button>
            <button class="btn btn-ghost" id="ef-cancel">取消</button>
          </div>
        </div>
        <div class="entry-list">${items || '<div class="empty-state"><div class="empty-icon">📝</div><div class="empty-title">暂无词条</div></div>'}</div>
      </div>
    `;

    document.querySelector('#add-entry')?.addEventListener('click', () => {
      const f = document.querySelector('#entry-form');
      f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });

    document.querySelector('#ef-cancel')?.addEventListener('click', () => {
      document.querySelector('#entry-form').style.display = 'none';
    });

    document.querySelector('#ef-save')?.addEventListener('click', async () => {
      const key = document.querySelector('#ef-key').value.trim();
      const content = document.querySelector('#ef-content').value.trim();
      const priority = Number(document.querySelector('#ef-priority').value || 0);
      if (!key || !content) { showToast('请填写 key 和内容', 'warning'); return; }
      try {
        await api.post(`/worldbooks/${wbId}/entries`, { key, content, priority, enabled: true });
        showToast('词条已创建', 'success');
        document.querySelector('#entry-form').style.display = 'none';
        loadEntries();
      } catch (e) { showToast('创建失败: ' + e.message, 'error'); }
    });

    bodyEl.querySelectorAll('.entry-card [data-act="del"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const e = state.entries[i];
        if (!confirm(`确定删除词条「${e.key}」？`)) return;
        try {
          await api.del(`/worldbooks/${wbId}/entries/${e.id || i}`);
          showToast('词条已删除', 'success');
          loadEntries();
        } catch (err) { showToast('删除失败: ' + err.message, 'error'); }
      });
    });

    bodyEl.querySelectorAll('.entry-card [data-act="edit"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const e = state.entries[i];
        const f = document.querySelector('#entry-form');
        f.style.display = 'block';
        document.querySelector('#ef-key').value = e.key || '';
        document.querySelector('#ef-content').value = e.content || '';
        document.querySelector('#ef-priority').value = e.priority ?? 0;
      });
    });
  }

  // ---- 渲染：快捷回复 ----
  function renderQuickReplies() {
    const items = state.quickReplies.map((q, i) => `
      <div class="card qr-card">
        <div class="qr-head">
          <span class="qr-shortcut">${escapeHtml(q.shortcut || '')}</span>
          <button class="btn btn-sm btn-danger" data-i="${i}">删除</button>
        </div>
        <div class="qr-content">${escapeHtml(q.content || '')}</div>
        <div class="qr-meta"><span>分组: ${escapeHtml(q.group_name || '默认')}</span></div>
      </div>
    `).join('');

    bodyEl.innerHTML = `
      <div class="section">
        <div class="section-head">
          <h3>快捷回复（${state.quickReplies.length}）</h3>
          <button class="btn btn-primary" id="add-qr">＋ 新建</button>
        </div>
        <div class="qr-form card" id="qr-form" style="display:none;">
          <div class="form-row"><label>快捷指令</label><input type="text" id="qf-shortcut" placeholder="/greet"></div>
          <div class="form-row"><label>回复内容</label><textarea id="qf-content" rows="3" placeholder="触发后发送的内容..."></textarea></div>
          <div class="form-row"><label>分组名</label><input type="text" id="qf-group" placeholder="默认"></div>
          <div class="form-actions">
            <button class="btn btn-primary" id="qf-save">保存</button>
            <button class="btn btn-ghost" id="qf-cancel">取消</button>
          </div>
        </div>
        <div class="qr-list">${items || '<div class="empty-state"><div class="empty-icon">💬</div><div class="empty-title">暂无快捷回复</div></div>'}</div>
      </div>
    `;

    document.querySelector('#add-qr')?.addEventListener('click', () => {
      const f = document.querySelector('#qr-form');
      f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });
    document.querySelector('#qf-cancel')?.addEventListener('click', () => {
      document.querySelector('#qr-form').style.display = 'none';
    });

    document.querySelector('#qf-save')?.addEventListener('click', async () => {
      const shortcut = document.querySelector('#qf-shortcut').value.trim();
      const content = document.querySelector('#qf-content').value.trim();
      const group_name = document.querySelector('#qf-group').value.trim() || '默认';
      if (!shortcut || !content) { showToast('请填写快捷指令和内容', 'warning'); return; }
      try {
        await api.post('/quick-replies', { shortcut, content, group_name, sort_order: 0 });
        showToast('快捷回复已创建', 'success');
        document.querySelector('#qr-form').style.display = 'none';
        loadQuickReplies();
      } catch (e) { showToast('创建失败: ' + e.message, 'error'); }
    });

    bodyEl.querySelectorAll('.qr-card [data-i]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const q = state.quickReplies[i];
        if (!confirm(`确定删除快捷回复「${q.shortcut}」？`)) return;
        try {
          await api.del(`/quick-replies/${q.id || i}`);
          showToast('已删除', 'success');
          loadQuickReplies();
        } catch (err) { showToast('删除失败: ' + err.message, 'error'); }
      });
    });
  }

  // ---- 渲染：定时消息 ----
  function renderScheduled() {
    const items = state.scheduled.map((m, i) => `
      <div class="card sched-card">
        <div class="sched-head">
          <span class="sched-time">${escapeHtml(m.send_at || '')}</span>
          <div class="sched-actions">
            <button class="btn btn-sm btn-secondary" data-act="edit" data-i="${i}">编辑</button>
            <button class="btn btn-sm btn-danger" data-act="del" data-i="${i}">删除</button>
          </div>
        </div>
        <div class="sched-content">${escapeHtml(m.content || '')}</div>
        <div class="sched-meta">
          <span>状态: ${m.status || 'pending'}</span>
          <span>对话: ${m.conversation_id || '-'}</span>
        </div>
      </div>
    `).join('');

    bodyEl.innerHTML = `
      <div class="section">
        <div class="section-head">
          <h3>定时消息（${state.scheduled.length}）</h3>
        </div>
        <div class="sched-form card" id="sched-form" style="display:none;">
          <div class="form-row"><label>对话 ID</label><input type="text" id="sf-cid" placeholder="会话 ID"></div>
          <div class="form-row"><label>消息内容</label><textarea id="sf-content" rows="3" placeholder="定时发送的内容..."></textarea></div>
          <div class="form-row"><label>发送时间</label><input type="datetime-local" id="sf-time"></div>
          <div class="form-actions">
            <button class="btn btn-primary" id="sf-save">保存</button>
            <button class="btn btn-ghost" id="sf-cancel">取消</button>
          </div>
        </div>
        <div class="sched-list">${items || '<div class="empty-state"><div class="empty-icon">⏰</div><div class="empty-title">暂无定时消息</div></div>'}</div>
      </div>
    `;

    document.querySelector('#sf-cancel')?.addEventListener('click', () => {
      document.querySelector('#sched-form').style.display = 'none';
    });

    document.querySelector('#sf-save')?.addEventListener('click', async () => {
      const cid = document.querySelector('#sf-cid').value.trim();
      const content = document.querySelector('#sf-content').value.trim();
      const send_at = document.querySelector('#sf-time').value;
      if (!cid || !content || !send_at) { showToast('请填写完整信息', 'warning'); return; }
      try {
        await api.put(`/scheduled-messages`, { conversation_id: cid, content, send_at });
        showToast('定时消息已创建', 'success');
        document.querySelector('#sched-form').style.display = 'none';
        loadScheduled();
      } catch (e) { showToast('创建失败: ' + e.message, 'error'); }
    });

    bodyEl.querySelectorAll('.sched-card [data-act="del"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const m = state.scheduled[i];
        if (!confirm('确定删除这条定时消息？')) return;
        try {
          await api.del(`/scheduled-messages/${m.id || i}`);
          showToast('已删除', 'success');
          loadScheduled();
        } catch (err) { showToast('删除失败: ' + err.message, 'error'); }
      });
    });

    bodyEl.querySelectorAll('.sched-card [data-act="edit"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.i);
        const m = state.scheduled[i];
        const f = document.querySelector('#sched-form');
        f.style.display = 'block';
        document.querySelector('#sf-cid').value = m.conversation_id || '';
        document.querySelector('#sf-content').value = m.content || '';
        document.querySelector('#sf-time').value = (m.send_at || '').slice(0, 16);
      });
    });
  }

  // ---- Tab 切换 ----
  tabsEl?.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      tabsEl.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = Number(btn.dataset.tab);
      if (activeTab === 0) loadEntries();
      else if (activeTab === 1) loadQuickReplies();
      else loadScheduled();
    });
  });

  // 初始加载
  loadEntries();
}
