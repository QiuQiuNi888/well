/**
 * 特殊功能前端 v5.1
 * 对话分支 UI / 角色组合包管理 / 个人数据看板 / 分支选项（RPG）
 */
import { api } from './api.js';
import { t, formatNumber, formatRelativeTime } from './i18n.js';
import { showToast, escapeHtml, renderLoading, renderEmpty } from './ui.js';

// ========== 1. 对话分支 UI ==========
export function initBranchUI(messageEl, messageId) {
  // 在消息 hover 时显示分支按钮
  const actions = messageEl.querySelector('.msg-actions') || messageEl;
  const branchBtn = document.createElement('button');
  branchBtn.className = 'btn btn-sm btn-ghost branch-btn';
  branchBtn.title = '创建分支';
  branchBtn.innerHTML = '🌿 分支';
  branchBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    showBranchDialog(messageId);
  });
  actions.appendChild(branchBtn);
}

function showBranchDialog(messageId) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal modal-sm">
      <div class="modal-header">
        <h3>🌿 创建分支</h3>
        <button class="icon-btn branch-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">分支名称</label>
          <input class="input" id="branch-name" placeholder="例如：如果我选了另一条路..." />
        </div>
        <div class="form-group">
          <label class="form-label">分支内容（可选，留空则复制原消息）</label>
          <textarea class="input" id="branch-content" rows="3" placeholder="输入分叉点的新内容..."></textarea>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">取消</button>
        <button class="btn btn-primary" id="branch-create">创建分支</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  overlay.querySelector('.branch-close')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('#branch-create').addEventListener('click', async () => {
    const name = overlay.querySelector('#branch-name').value.trim();
    const content = overlay.querySelector('#branch-content').value.trim();
    try {
      await api.post(`/messages/${messageId}/branch`, { name, content: content || undefined });
      overlay.remove();
      showToast('分支已创建', 'success');
      window.dispatchEvent(new CustomEvent('yhc:branch-created'));
    } catch (e) {
      showToast(e.message, 'error');
    }
  });
}

/** 渲染消息分支列表 */
export async function renderBranches(messageId, container) {
  container.innerHTML = renderLoading('100px');
  try {
    const data = await api.get(`/messages/${messageId}/branches`);
    const branches = data.branches || [];
    if (branches.length === 0) {
      container.innerHTML = '<div class="text-muted text-sm py-2">暂无分支</div>';
      return;
    }
    container.innerHTML = branches.map((b) => `
      <div class="branch-item" data-branch-id="${b.id}">
        <div class="flex items-center gap-2">
          <span class="badge badge-info">${escapeHtml(b.branch_name)}</span>
          <span class="text-muted text-xs">${formatRelativeTime(b.created_at)}</span>
        </div>
        <div class="text-sm mt-1">${escapeHtml(b.content.slice(0, 100))}</div>
        <div class="flex gap-2 mt-2">
          <button class="btn btn-sm btn-primary branch-switch">切换到此分支</button>
          <button class="btn btn-sm btn-danger branch-delete">删除</button>
        </div>
      </div>`).join('');

    container.querySelectorAll('.branch-item').forEach((item) => {
      const branchId = item.dataset.branchId;
      item.querySelector('.branch-switch')?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('yhc:switch-branch', { detail: { branchId } }));
        showToast('已切换分支', 'success');
      });
      item.querySelector('.branch-delete')?.addEventListener('click', async () => {
        if (!confirm('确定删除此分支?')) return;
        try {
          await api.del(`/branches/${branchId}`);
          item.remove();
          showToast('分支已删除', 'success');
        } catch (e) { showToast(e.message, 'error'); }
      });
    });
  } catch (e) {
    container.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

/** 渲染消息树状图 */
export async function renderMessageTree(conversationId, container) {
  container.innerHTML = renderLoading('300px');
  try {
    const data = await api.get(`/conversations/${conversationId}/message-tree`);
    const messages = data.messages || [];
    container.innerHTML = renderTreeHTML(messages);
  } catch (e) {
    container.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

function renderTreeHTML(messages, parentId = null, depth = 0) {
  const children = messages.filter((m) => m.parent === parentId);
  if (children.length === 0) return '';
  return children.map((m) => `
    <div class="tree-node" style="margin-left:${depth * 24}px">
      <div class="tree-node-header">
        <span class="badge badge-${m.sender_type === 'user' ? 'info' : 'success'}">${escapeHtml(m.sender)}</span>
        <span class="text-xs text-muted">${new Date(m.created_at).toLocaleTimeString('zh-CN')}</span>
        ${m.branches.length ? `<span class="badge badge-warning">🌿${m.branches.length}</span>` : ''}
      </div>
      <div class="tree-node-content text-sm">${escapeHtml(m.content)}</div>
    </div>
    ${renderTreeHTML(messages, m.id, depth + 1)}
  `).join('');
}

// ========== 2. 角色组合包管理 ==========
export async function renderBundleManager(container) {
  container.innerHTML = renderLoading('300px');
  try {
    const [mine, pub] = await Promise.all([
      api.get('/bundles'),
      api.get('/bundles/public'),
    ]);

    container.innerHTML = `
      <div class="flex gap-2 mb-4">
        <button class="btn btn-primary" id="bundle-create">+ 创建组合包</button>
      </div>
      <div class="card mb-4">
        <div class="card-header"><h3>我的组合包</h3></div>
        <div class="card-body" id="my-bundles">
          ${(mine.list || []).length === 0 ? renderEmpty('🎁', '暂无组合包') : renderBundleList(mine.list, true)}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h3>公开组合包</h3></div>
        <div class="card-body" id="pub-bundles">
          ${(pub.list || []).length === 0 ? renderEmpty('🌍', '暂无公开组合包') : renderBundleList(pub.list, false)}
        </div>
      </div>`;

    container.querySelector('#bundle-create')?.addEventListener('click', () => showBundleForm());
    bindBundleEvents(container);
  } catch (e) {
    container.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

function renderBundleList(list, isMine) {
  return `<div class="grid grid-2">${list.map((b) => `
    <div class="card bundle-card" data-id="${b.id}">
      <div class="card-body">
        <div class="flex items-center justify-between">
          <h4 class="text-bold">${escapeHtml(b.name)}</h4>
          <span class="badge badge-${b.visibility === 'public' ? 'success' : 'secondary'}">${escapeHtml(b.visibility)}</span>
        </div>
        <p class="text-muted text-sm mt-1">${escapeHtml((b.description || '').slice(0, 80))}</p>
        <div class="text-xs text-muted mt-2">${formatRelativeTime(b.created_at)}</div>
        <div class="flex gap-2 mt-3">
          <button class="btn btn-sm btn-primary bundle-view">查看</button>
          ${isMine ? `
            <button class="btn btn-sm btn-outline bundle-edit">编辑</button>
            <button class="btn btn-sm btn-danger bundle-del">删除</button>` : `
            <button class="btn btn-sm btn-outline bundle-import">导入</button>`}
        </div>
      </div>
    </div>`).join('')}</div>`;
}

function bindBundleEvents(container) {
  container.querySelectorAll('.bundle-card').forEach((card) => {
    const id = card.dataset.id;
    card.querySelector('.bundle-view')?.addEventListener('click', () => showBundleDetail(id));
    card.querySelector('.bundle-import')?.addEventListener('click', async () => {
      if (!confirm('导入此组合包到你的账号?')) return;
      try {
        const r = await api.post(`/bundles/${id}/import`);
        showToast(r.message || '导入成功', 'success');
        renderBundleManager(container);
      } catch (e) { showToast(e.message, 'error'); }
    });
    card.querySelector('.bundle-del')?.addEventListener('click', async () => {
      if (!confirm('确定删除此组合包?')) return;
      try {
        await api.del(`/bundles/${id}`);
        card.remove();
        showToast('已删除', 'success');
      } catch (e) { showToast(e.message, 'error'); }
    });
  });
}

async function showBundleDetail(id) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal"><div class="modal-header"><h3>组合包详情</h3><button class="icon-btn">✕</button></div><div class="modal-body">${renderLoading('200px')}</div></div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('.icon-btn')) overlay.remove(); });

  try {
    const data = await api.get(`/bundles/${id}`);
    const b = data.bundle;
    overlay.querySelector('.modal-body').innerHTML = `
      <h3 class="text-bold">${escapeHtml(b.name)}</h3>
      <p class="text-muted">${escapeHtml(b.description || '')}</p>
      <div class="mt-4">
        <h4>角色 (${(data.characters || []).length})</h4>
        <div class="flex flex-wrap gap-2 mt-2">
          ${(data.characters || []).map((c) => `<span class="badge badge-info">${escapeHtml(c.name)}</span>`).join('') || '<span class="text-muted">无</span>'}
        </div>
      </div>
      <div class="mt-4">
        <h4>世界书 (${(data.worldbooks || []).length})</h4>
        <div class="flex flex-wrap gap-2 mt-2">
          ${(data.worldbooks || []).map((w) => `<span class="badge badge-success">${escapeHtml(w.name)}</span>`).join('') || '<span class="text-muted">无</span>'}
        </div>
      </div>`;
  } catch (e) {
    overlay.querySelector('.modal-body').innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

function showBundleForm() {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-header"><h3>创建组合包</h3><button class="icon-btn">✕</button></div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">名称 *</label>
          <input class="input" id="bnd-name" placeholder="组合包名称" />
        </div>
        <div class="form-group">
          <label class="form-label">描述</label>
          <textarea class="input" id="bnd-desc" rows="2"></textarea>
        </div>
        <div class="form-group">
          <label class="form-label">可见性</label>
          <select class="input" id="bnd-vis">
            <option value="private">私有</option>
            <option value="unlisted">不公开列出</option>
            <option value="public">公开</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">角色 ID（逗号分隔）</label>
          <input class="input" id="bnd-chars" placeholder="chr_xxx,chr_yyy" />
        </div>
        <div class="form-group">
          <label class="form-label">世界书 ID（逗号分隔）</label>
          <input class="input" id="bnd-wbs" placeholder="wbd_xxx,wbd_yyy" />
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">取消</button>
        <button class="btn btn-primary" id="bnd-save">创建</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('#bnd-save').addEventListener('click', async () => {
    const name = overlay.querySelector('#bnd-name').value.trim();
    if (!name) { showToast('请输入名称', 'error'); return; }
    try {
      await api.post('/bundles', {
        name,
        description: overlay.querySelector('#bnd-desc').value.trim(),
        visibility: overlay.querySelector('#bnd-vis').value,
        character_ids: overlay.querySelector('#bnd-chars').value.split(',').map((s) => s.trim()).filter(Boolean),
        worldbook_ids: overlay.querySelector('#bnd-wbs').value.split(',').map((s) => s.trim()).filter(Boolean),
      });
      overlay.remove();
      showToast('组合包已创建', 'success');
      window.dispatchEvent(new CustomEvent('yhc:bundle-created'));
    } catch (e) { showToast(e.message, 'error'); }
  });
}

// ========== 3. 个人数据看板 ==========
export async function renderPersonalDashboard(container, days = 30) {
  container.innerHTML = renderLoading('500px');
  try {
    const data = await api.get('/dashboard/personal', { days });
    const s = data.stats;

    // 统计卡片
    const cards = [
      { label: '消息数', value: formatNumber(s.messages_sent), icon: '💬', tone: 'info' },
      { label: 'AI 调用', value: formatNumber(s.ai_calls), icon: '🤖', tone: 'accent' },
      { label: 'Token 消耗', value: formatNumber(s.tokens_used), icon: '🪙', tone: 'warning' },
      { label: '活跃天数', value: formatNumber(s.active_days), icon: '📅', tone: 'success' },
      { label: '创建角色', value: formatNumber(s.characters_created), icon: '🎭', tone: 'accent' },
      { label: '参与会话', value: formatNumber(s.conversations_joined), icon: '🏠', tone: 'info' },
    ];

    // 每日活跃度 SVG 折线图
    const activity = data.daily_activity || [];
    const maxAct = Math.max(1, ...activity.map((a) => a.count));
    const chartW = 600, chartH = 150;
    const points = activity.map((a, i) => {
      const x = (i / Math.max(1, activity.length - 1)) * (chartW - 40) + 20;
      const y = chartH - 20 - (a.count / maxAct) * (chartH - 40);
      return `${x},${y}`;
    }).join(' ');

    // 好感度趋势
    const relTrend = data.relationship_trend || [];
    const relPoints = relTrend.map((r, i) => {
      const x = (i / Math.max(1, relTrend.length - 1)) * (chartW - 40) + 20;
      const y = chartH - 20 - ((r.total_after || 0) / 100) * (chartH - 40);
      return `${x},${y}`;
    }).join(' ');

    container.innerHTML = `
      <div class="grid grid-3 mb-4">
        ${cards.map((c) => `
          <div class="card stat-card tone-${c.tone}">
            <div class="stat-icon">${c.icon}</div>
            <div class="stat-value">${c.value}</div>
            <div class="stat-label">${c.label}</div>
          </div>`).join('')}
      </div>
      <div class="card mb-4">
        <div class="card-header"><h3>每日活跃度</h3></div>
        <div class="card-body">
          <svg viewBox="0 0 ${chartW} ${chartH}" class="chart-svg">
            <polyline points="${points}" fill="none" stroke="#7c6af5" stroke-width="2" />
            ${activity.map((a, i) => {
              const x = (i / Math.max(1, activity.length - 1)) * (chartW - 40) + 20;
              const y = chartH - 20 - (a.count / maxAct) * (chartH - 40);
              return `<circle cx="${x}" cy="${y}" r="3" fill="#7c6af5"><title>${a.day}: ${a.count}</title></circle>`;
            }).join('')}
          </svg>
        </div>
      </div>
      <div class="grid grid-2 mb-4">
        <div class="card">
          <div class="card-header"><h3>最常用角色</h3></div>
          <div class="card-body">
            ${(data.top_characters || []).length === 0 ? renderEmpty('🎭', '暂无数据') : `
            <div class="table-wrap"><table class="table">
              <thead><tr><th>角色</th><th>对话次数</th></tr></thead>
              <tbody>
                ${(data.top_characters || []).map((c) => `
                  <tr>
                    <td>${escapeHtml(c.name)}</td>
                    <td>${formatNumber(c.count)}</td>
                  </tr>`).join('')}
              </tbody>
            </table></div>`}
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3>好感度变化</h3></div>
          <div class="card-body">
            ${relTrend.length === 0 ? renderEmpty('💖', '暂无数据') : `
            <svg viewBox="0 0 ${chartW} ${chartH}" class="chart-svg">
              <polyline points="${relPoints}" fill="none" stroke="#ff6b9d" stroke-width="2" />
            </svg>`}
          </div>
        </div>
      </div>`;

    // 时间范围切换
    const rangeBar = document.createElement('div');
    rangeBar.className = 'flex gap-2 mb-4';
    rangeBar.innerHTML = [7, 30, 90].map((d) =>
      `<button class="btn btn-sm ${d === days ? 'btn-primary' : 'btn-ghost'}" data-days="${d}">${d} 天</button>`
    ).join('');
    container.prepend(rangeBar);
    rangeBar.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => renderPersonalDashboard(container, parseInt(btn.dataset.days, 10)));
    });
  } catch (e) {
    container.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

// ========== 4. 分支选项（RPG） ==========
export function renderBranchChoices(messageEl, messageId) {
  // 从消息 metadata 读取 choices 并渲染为按钮
  const choices = messageEl.dataset.choices ? JSON.parse(messageEl.dataset.choices) : null;
  if (!choices || !Array.isArray(choices) || choices.length < 2) return;

  const selected = messageEl.dataset.choicesSelected !== null
    ? parseInt(messageEl.dataset.choicesSelected, 10) : null;

  const container = document.createElement('div');
  container.className = 'branch-choices mt-2';
  container.innerHTML = choices.map((c, i) => `
    <button class="btn btn-sm ${i === selected ? 'btn-primary' : 'btn-outline'} branch-choice"
            data-index="${i}" ${selected !== null ? 'disabled' : ''}>
      ${String.fromCharCode(65 + i)}. ${escapeHtml(c)}
    </button>`).join('');

  messageEl.appendChild(container);

  if (selected === null) {
    container.querySelectorAll('.branch-choice').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const index = parseInt(btn.dataset.index, 10);
        try {
          await api.post(`/messages/${messageId}/choices/select`, { index });
          showToast('已选择分支', 'success');
          window.dispatchEvent(new CustomEvent('yhc:choice-selected', { detail: { messageId, index } }));
        } catch (e) { showToast(e.message, 'error'); }
      });
    });
  }
}

/** 保存 AI 回复中的分支选项（从文本提取 [选项1|选项2] 格式） */
export function extractChoicesFromText(text) {
  const match = text.match(/\[([^\]|]{2,80})(?:\|([^\]|]{2,80}))+(?:\|([^\]|]{2,80}))?\]/);
  if (!match) return null;
  const parts = text.match(/\[([^\]]+)\]/)[1].split('|').map((s) => s.trim()).filter(Boolean);
  return parts.length >= 2 ? parts : null;
}

/** 从 AI 回复中提取并保存分支选项 */
export async function saveChoicesFromReply(messageId, text) {
  const choices = extractChoicesFromText(text);
  if (!choices) return null;
  try {
    await api.post(`/messages/${messageId}/choices`, { choices });
    return choices;
  } catch {
    return null;
  }
}

// ========== 导出 ==========
export {
  initBranchUI,
  renderBranches,
  renderMessageTree,
  renderBundleManager,
  renderPersonalDashboard,
  renderBranchChoices,
  extractChoicesFromText,
  saveChoicesFromReply,
};
