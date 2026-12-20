/**
 * 管理后台完整 UI v5.1
 * 11 个 tab 按四级权限过滤
 * 每个 tab：完整表格 + 搜索筛选 + 弹窗表单 + 确认框 + 骨架屏 + 空状态 + Toast
 */
import { api } from './api.js';
import { t, formatNumber, formatRelativeTime } from './i18n.js';
import { showToast, renderLoading, renderEmpty, escapeHtml } from './ui.js';
import { getState } from './state.js';

// ===== 四级权限定义 =====
export const ADMIN_TABS = [
  { key: 'dashboard', icon: '📊', labelKey: 'admin.dashboard', minRole: 3 },
  { key: 'approvals', icon: '👤', labelKey: 'admin.approvals', minRole: 2 },
  { key: 'users', icon: '👥', labelKey: 'admin.users', minRole: 3 },
  { key: 'admins', icon: '🔑', labelKey: 'admin.admins', minRole: 4 },
  { key: 'characters', icon: '🎭', labelKey: 'admin.characters', minRole: 2 },
  { key: 'bannedWords', icon: '🚫', labelKey: 'admin.bannedWords', minRole: 2 },
  { key: 'keys', icon: '🔐', labelKey: 'admin.keys', minRole: 3 },
  { key: 'settings', icon: '⚙️', labelKey: 'admin.settings', minRole: 3 },
  { key: 'features', icon: '🔄', labelKey: 'admin.features', minRole: 3 },
  { key: 'reports', icon: '📋', labelKey: 'admin.reports', minRole: 2 },
  { key: 'auditLogs', icon: '📝', labelKey: 'admin.auditLogs', minRole: 3 },
];

/** 按用户等级过滤可见 tab */
function filterVisibleTabs(roleLevel) {
  return ADMIN_TABS.filter((tab) => roleLevel >= tab.minRole);
}

/** 获取当前用户权限等级 */
function currentRoleLevel() {
  const user = getState().user;
  return user?.role_level || 1;
}

// ===== 主页面 =====
export function AdminPage() {
  const roleLevel = currentRoleLevel();
  const visible = filterVisibleTabs(roleLevel);
  if (visible.length === 0) {
    return `<div class="page-header"><h1 class="page-title">${escapeHtml(t('admin.title'))}</h1></div>
      <div class="error-state"><p>${escapeHtml(t('error.forbidden'))}</p></div>`;
  }
  const tabsHtml = visible.map((tab, i) => `
    <button class="admin-tab ${i === 0 ? 'active' : ''}" data-tab="${tab.key}">
      <span class="admin-tab-icon">${tab.icon}</span>
      <span class="admin-tab-label">${escapeHtml(t(tab.labelKey))}</span>
    </button>`).join('');

  return `
    <div>
      <div class="page-header">
        <div>
          <h1 class="page-title">${escapeHtml(t('admin.title'))}</h1>
          <p class="page-subtitle">${escapeHtml(t('admin.role' + roleLevel))}</p>
        </div>
      </div>
      <div class="admin-tabs tabs mb-4">${tabsHtml}</div>
      <div id="admin-content">${renderLoading('400px')}</div>
    </div>`;
}

// ===== Tab 分发 =====
const TAB_RENDERERS = {
  dashboard: renderDashboard,
  approvals: renderApprovals,
  users: renderUsers,
  admins: renderAdmins,
  characters: renderCharacters,
  bannedWords: renderBannedWords,
  keys: renderKeys,
  settings: renderSettings,
  features: renderFeatures,
  reports: renderReports,
  auditLogs: renderAuditLogs,
};

export async function mountAdminTab(tabKey) {
  const el = document.getElementById('admin-content');
  if (!el) return;
  const renderer = TAB_RENDERERS[tabKey];
  if (!renderer) { el.innerHTML = renderEmpty('❓', '未知页面'); return; }
  el.innerHTML = renderLoading('400px');
  try {
    await renderer(el);
  } catch (e) {
    el.innerHTML = `<div class="error-state">
      <p>${escapeHtml(e.message || '加载失败')}</p>
      <button class="btn btn-primary" onclick="mountAdminTab('${tabKey}')">${escapeHtml(t('common.retry'))}</button>
    </div>`;
  }
}

// ===== 通用工具 =====

/** 确认对话框（Promise） */
function confirmDialog(message, danger = false) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal modal-sm">
        <div class="modal-header"><h3>${escapeHtml(t('common.confirm'))}</h3></div>
        <div class="modal-body"><p>${escapeHtml(message)}</p></div>
        <div class="modal-footer">
          <button class="btn btn-ghost" data-act="cancel">${escapeHtml(t('common.cancel'))}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${escapeHtml(t('common.confirm'))}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'ok') { overlay.remove(); resolve(true); }
      else if (act === 'cancel' || e.target === overlay) { overlay.remove(); resolve(false); }
    });
  });
}

/** 打开模态框 */
function openModal(title, bodyHtml, footerHtml = '') {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <h3>${escapeHtml(title)}</h3>
        <button class="icon-btn modal-close">✕</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
    </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector('.modal-close')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  return overlay;
}

/** 分页条 */
function renderPager(total, page, size, fnName) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return '';
  return `<div class="pagination">
    <button class="btn btn-sm btn-ghost" ${page <= 1 ? 'disabled' : ''} onclick="${fnName}(${page - 1})">${escapeHtml(t('common.prev'))}</button>
    <span class="pagination-info">${page} / ${pages}</span>
    <button class="btn btn-sm btn-ghost" ${page >= pages ? 'disabled' : ''} onclick="${fnName}(${page + 1})">${escapeHtml(t('common.nextPage'))}</button>
  </div>`;
}

/** 角色等级徽章 */
function roleBadge(level) {
  const cls = level >= 4 ? 'danger' : level >= 3 ? 'warning' : level >= 2 ? 'info' : 'secondary';
  const label = level >= 4 ? t('admin.role4') : level >= 3 ? t('admin.role3') : level >= 2 ? t('admin.role2') : t('admin.role1');
  return `<span class="badge badge-${cls}">${escapeHtml(label)}</span>`;
}

/** 状态徽章 */
function statusBadge(status) {
  const map = {
    pending: ['warning', t('admin.pendingApprovals')],
    approved: ['success', t('admin.approve')],
    rejected: ['danger', t('admin.reject')],
    banned: ['danger', t('admin.bannedUsers')],
  };
  const [cls, label] = map[status] || ['secondary', status];
  return `<span class="badge badge-${cls}">${escapeHtml(label)}</span>`;
}

// ===== 1. 数据看板 =====
async function renderDashboard(el) {
  const data = await api.get('/admin/stats');
  const s = data.stats || data;
  const cards = [
    { label: t('admin.totalUsers'), value: formatNumber(s.total_users || 0), icon: '👥', tone: 'info' },
    { label: t('admin.newUsers'), value: formatNumber(s.new_users_today || 0), icon: '🆕', tone: 'success' },
    { label: t('admin.totalMessages'), value: formatNumber(s.total_messages || 0), icon: '💬', tone: 'accent' },
    { label: t('admin.aiCalls'), value: formatNumber(s.ai_calls || 0), icon: '🤖', tone: 'warning' },
    { label: t('admin.tokenUsage'), value: formatNumber(s.total_tokens || 0), icon: '🪙', tone: 'accent' },
    { label: t('admin.pendingApprovals'), value: formatNumber(s.pending_approvals || 0), icon: '⏳', tone: 'warning' },
    { label: t('admin.pendingReports'), value: formatNumber(s.pending_reports || 0), icon: '🚨', tone: 'danger' },
    { label: t('admin.bannedUsers'), value: formatNumber(s.banned_users || 0), icon: '🔨', tone: 'danger' },
  ];

  // 近 7 天消息趋势（SVG 柱状图）
  const trend = (s.daily_messages || []).slice(-7);
  const maxVal = Math.max(1, ...trend.map((d) => d.count || 0));
  const barW = 40, gap = 12, chartH = 120;
  const bars = trend.map((d, i) => {
    const h = Math.round((d.count / maxVal) * chartH);
    const x = i * (barW + gap) + 10;
    const y = chartH - h + 20;
    const label = (d.day || '').slice(5);
    return `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="url(#barGrad)" class="chart-bar">
      <title>${escapeHtml(label)}: ${d.count}</title></rect>
    <text x="${x + barW / 2}" y="${chartH + 36}" text-anchor="middle" class="chart-label">${escapeHtml(label)}</text>`;
  }).join('');

  el.innerHTML = `
    <div class="grid grid-4 mb-4">
      ${cards.map((c) => `
        <div class="card stat-card tone-${c.tone}">
          <div class="stat-icon">${c.icon}</div>
          <div class="stat-value">${c.value}</div>
          <div class="stat-label">${escapeHtml(c.label)}</div>
        </div>`).join('')}
    </div>
    <div class="card mb-4">
      <div class="card-header"><h3>${escapeHtml(t('admin.totalMessages'))}（近 7 天）</h3></div>
      <div class="card-body">
        <svg viewBox="0 0 ${trend.length * (barW + gap) + 20} ${chartH + 50}" class="chart-svg">
          <defs><linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#7c6af5"/><stop offset="100%" stop-color="#4ecdc4"/>
          </linearGradient></defs>
          ${bars || `<text x="50%" y="50%" text-anchor="middle" class="chart-label">${escapeHtml(t('common.none'))}</text>`}
        </svg>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><h3>${escapeHtml(t('admin.pendingApprovals'))}</h3></div>
      <div class="card-body" id="dash-pending">${renderLoading('120px')}</div>
    </div>`;

  // 加载待审列表预览
  try {
    const ap = await api.get('/admin/approvals', { page: 1, size: 5 });
    const list = ap.list || [];
    const box = document.getElementById('dash-pending');
    if (box) {
      box.innerHTML = list.length === 0
        ? renderEmpty('✅', t('common.none'))
        : `<ul class="list">${list.map((u) => `
            <li class="list-item">
              <span class="avatar avatar-sm">${escapeHtml((u.nickname || u.username || '?').charAt(0))}</span>
              <span class="list-item-text">${escapeHtml(u.nickname || u.username)}</span>
              <span class="text-muted text-xs">${formatRelativeTime(u.created_at)}</span>
            </li>`).join('')}</ul>`;
    }
  } catch { /* 忽略 */ }
}

// ===== 2. 用户审核 =====
async function renderApprovals(el) {
  let page = 1, search = '';
  const size = 20;

  async function load() {
    el.innerHTML = renderLoading('400px');
    try {
      const data = await api.get('/admin/approvals', { page, size, q: search || undefined });
      const list = data.list || [];
      const total = data.total || list.length;

      if (list.length === 0) {
        el.innerHTML = `
          <div class="toolbar mb-4">
            <input class="input" id="ap-search" placeholder="${escapeHtml(t('admin.searchUser'))}" value="${escapeHtml(search)}" />
          </div>
          ${renderEmpty('✅', t('common.none'))}`;
        bindSearch();
        return;
      }

      el.innerHTML = `
        <div class="toolbar mb-4">
          <input class="input" id="ap-search" placeholder="${escapeHtml(t('admin.searchUser'))}" value="${escapeHtml(search)}" />
          <span class="text-muted">${formatNumber(total)}</span>
        </div>
        <div class="card">
          <div class="table-wrap">
            <table class="table">
              <thead><tr>
                <th>${escapeHtml(t('auth.username'))}</th>
                <th>${escapeHtml(t('auth.nickname'))}</th>
                <th>${escapeHtml(t('auth.dateOfBirth'))}</th>
                <th>${escapeHtml(t('auth.applyReason'))}</th>
                <th>${escapeHtml(t('common.created'))}</th>
                <th>${escapeHtml(t('common.actions'))}</th>
              </tr></thead>
              <tbody>
                ${list.map((u) => `
                  <tr class="row-highlight">
                    <td><strong>${escapeHtml(u.username)}</strong></td>
                    <td>${escapeHtml(u.nickname || '-')}</td>
                    <td>${escapeHtml(u.date_of_birth || '-')}</td>
                    <td class="text-muted text-sm">${escapeHtml((u.apply_reason || '-').slice(0, 60))}</td>
                    <td class="text-muted text-sm">${formatRelativeTime(u.created_at)}</td>
                    <td>
                      <div class="flex gap-2">
                        <button class="btn btn-sm btn-primary" onclick="adminApprove('${u.id}')">${escapeHtml(t('admin.approve'))}</button>
                        <button class="btn btn-sm btn-outline" onclick="adminReject('${u.id}')">${escapeHtml(t('admin.reject'))}</button>
                        <button class="btn btn-sm btn-danger" onclick="adminBan('${u.id}')">${escapeHtml(t('admin.ban'))}</button>
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ${renderPager(total, page, size, 'adminApprovalPage')}`;

      bindSearch();
      window.adminApprovalPage = (p) => { page = p; load(); };
    } catch (e) {
      el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
    }
  }

  function bindSearch() {
    const input = document.getElementById('ap-search');
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { search = input.value.trim(); page = 1; load(); }
      });
    }
  }

  await load();
}

// 审核操作（全局，供 onclick 调用）
window.adminApprove = async function (id) {
  if (!(await confirmDialog(t('admin.approve') + '?'))) return;
  try {
    await api.put(`/admin/approvals/${id}/approve`);
    showToast(t('common.success'), 'success');
    mountAdminTab('approvals');
  } catch (e) { showToast(e.message, 'error'); }
};

window.adminReject = async function (id) {
  const overlay = openModal(t('admin.reject'), `
    <div class="form-group">
      <label class="form-label">${escapeHtml(t('admin.rejectReason'))}</label>
      <textarea class="input" id="reject-reason" rows="3" placeholder="${escapeHtml(t('admin.rejectReason'))}"></textarea>
    </div>`,
    `<button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">${escapeHtml(t('common.cancel'))}</button>
     <button class="btn btn-danger" id="reject-confirm">${escapeHtml(t('admin.reject'))}</button>`);
  overlay.querySelector('#reject-confirm').addEventListener('click', async () => {
    const reason = overlay.querySelector('#reject-reason').value.trim();
    try {
      await api.put(`/admin/approvals/${id}/reject`, { reason });
      overlay.remove();
      showToast(t('common.success'), 'success');
      mountAdminTab('approvals');
    } catch (e) { showToast(e.message, 'error'); }
  });
};

window.adminBan = async function (id) {
  if (!(await confirmDialog(t('admin.ban') + '?', true))) return;
  try {
    await api.put(`/admin/users/${id}/ban`, { banned: true, reason: '管理员操作' });
    showToast(t('common.success'), 'success');
    mountAdminTab('approvals');
  } catch (e) { showToast(e.message, 'error'); }
};

// ===== 3. 用户管理 =====
async function renderUsers(el) {
  let page = 1, search = '', roleFilter = '';
  const size = 20;

  async function load() {
    el.innerHTML = renderLoading('400px');
    try {
      const data = await api.get('/admin/users', { page, size, q: search || undefined, role: roleFilter || undefined });
      const list = data.list || [];
      const total = data.total || list.length;

      el.innerHTML = `
        <div class="toolbar mb-4">
          <input class="input" id="usr-search" placeholder="${escapeHtml(t('admin.searchUser'))}" value="${escapeHtml(search)}" />
          <select class="input" id="usr-role" style="width:160px">
            <option value="">${escapeHtml(t('common.all'))}</option>
            <option value="1" ${roleFilter === '1' ? 'selected' : ''}>${escapeHtml(t('admin.role1'))}</option>
            <option value="2" ${roleFilter === '2' ? 'selected' : ''}>${escapeHtml(t('admin.role2'))}</option>
            <option value="3" ${roleFilter === '3' ? 'selected' : ''}>${escapeHtml(t('admin.role3'))}</option>
            <option value="4" ${roleFilter === '4' ? 'selected' : ''}>${escapeHtml(t('admin.role4'))}</option>
          </select>
          <span class="text-muted">${formatNumber(total)}</span>
        </div>
        ${list.length === 0 ? renderEmpty('👥', t('common.none')) : `
        <div class="card">
          <div class="table-wrap">
            <table class="table">
              <thead><tr>
                <th>${escapeHtml(t('auth.username'))}</th>
                <th>${escapeHtml(t('auth.nickname'))}</th>
                <th>${escapeHtml(t('admin.roleLevel'))}</th>
                <th>${escapeHtml(t('common.status'))}</th>
                <th>${escapeHtml(t('common.created'))}</th>
                <th>${escapeHtml(t('common.actions'))}</th>
              </tr></thead>
              <tbody>
                ${list.map((u) => `
                  <tr>
                    <td><strong>${escapeHtml(u.username)}</strong></td>
                    <td>${escapeHtml(u.nickname || '-')}</td>
                    <td>${roleBadge(u.role_level || 1)}</td>
                    <td>${statusBadge(u.account_status || 'approved')}</td>
                    <td class="text-muted text-sm">${formatRelativeTime(u.created_at)}</td>
                    <td>
                      <div class="flex gap-2">
                        <button class="btn btn-sm btn-outline" onclick="adminSetRole('${u.id}', ${u.role_level || 1})">${escapeHtml(t('admin.roleLevel'))}</button>
                        <button class="btn btn-sm ${u.is_banned ? 'btn-primary' : 'btn-danger'}" onclick="adminToggleBan('${u.id}', ${u.is_banned ? 0 : 1})">
                          ${escapeHtml(u.is_banned ? t('admin.unban') : t('admin.ban'))}
                        </button>
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ${renderPager(total, page, size, 'adminUserPage')}`} `;

      document.getElementById('usr-search')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { search = e.target.value.trim(); page = 1; load(); }
      });
      document.getElementById('usr-role')?.addEventListener('change', (e) => {
        roleFilter = e.target.value; page = 1; load();
      });
      window.adminUserPage = (p) => { page = p; load(); };
    } catch (e) {
      el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
    }
  }

  await load();
}

window.adminSetRole = async function (id, current) {
  const overlay = openModal(t('admin.roleLevel'), `
    <div class="form-group">
      <label class="form-label">${escapeHtml(t('admin.roleLevel'))}</label>
      <select class="input" id="role-select">
        <option value="1" ${current === 1 ? 'selected' : ''}>${escapeHtml(t('admin.role1'))}</option>
        <option value="2" ${current === 2 ? 'selected' : ''}>${escapeHtml(t('admin.role2'))}</option>
        <option value="3" ${current === 3 ? 'selected' : ''}>${escapeHtml(t('admin.role3'))}</option>
        <option value="4" ${current === 4 ? 'selected' : ''}>${escapeHtml(t('admin.role4'))}</option>
      </select>
    </div>`,
    `<button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">${escapeHtml(t('common.cancel'))}</button>
     <button class="btn btn-primary" id="role-confirm">${escapeHtml(t('common.save'))}</button>`);
  overlay.querySelector('#role-confirm').addEventListener('click', async () => {
    const level = parseInt(overlay.querySelector('#role-select').value, 10);
    try {
      await api.put(`/admin/users/${id}/role`, { role_level: level });
      overlay.remove();
      showToast(t('common.success'), 'success');
      mountAdminTab('users');
    } catch (e) { showToast(e.message, 'error'); }
  });
};

window.adminToggleBan = async function (id, ban) {
  const msg = ban ? t('admin.ban') + '?' : t('admin.unban') + '?';
  if (!(await confirmDialog(msg, !!ban))) return;
  try {
    await api.put(`/admin/users/${id}/ban`, { banned: !!ban, reason: ban ? '管理员操作' : '' });
    showToast(t('common.success'), 'success');
    mountAdminTab('users');
  } catch (e) { showToast(e.message, 'error'); }
};

// ===== 4. 管理员管理（仅 level 4） =====
async function renderAdmins(el) {
  el.innerHTML = renderLoading('400px');
  try {
    // 获取所有用户，筛选 role_level >= 2
    const data = await api.get('/admin/users', { page: 1, size: 100 });
    const list = (data.list || []).filter((u) => (u.role_level || 1) >= 2);

    el.innerHTML = `
      <div class="card mb-4">
        <div class="card-header"><h3>${escapeHtml(t('admin.admins'))}</h3></div>
        <div class="card-body">
          ${list.length === 0 ? renderEmpty('🔑', t('common.none')) : `
          <div class="table-wrap">
            <table class="table">
              <thead><tr>
                <th>${escapeHtml(t('auth.username'))}</th>
                <th>${escapeHtml(t('auth.nickname'))}</th>
                <th>${escapeHtml(t('admin.roleLevel'))}</th>
                <th>${escapeHtml(t('common.actions'))}</th>
              </tr></thead>
              <tbody>
                ${list.map((u) => {
                  const isSelf = u.id === getState().user?.id;
                  const isSuper = (u.role_level || 1) >= 4;
                  return `
                  <tr ${isSuper ? 'class="row-highlight"' : ''}>
                    <td><strong>${escapeHtml(u.username)}</strong> ${isSelf ? '⭐' : ''}</td>
                    <td>${escapeHtml(u.nickname || '-')}</td>
                    <td>${roleBadge(u.role_level || 1)}</td>
                    <td>
                      <div class="flex gap-2">
                        ${!isSelf && (u.role_level || 1) < 4 ? `
                          <button class="btn btn-sm btn-primary" onclick="adminPromote('${u.id}')">${escapeHtml(t('admin.promote'))}</button>` : ''}
                        ${!isSelf && (u.role_level || 1) > 1 ? `
                          <button class="btn btn-sm btn-outline" onclick="adminDemote('${u.id}')">${escapeHtml(t('admin.demote'))}</button>` : ''}
                        ${!isSelf && (u.role_level || 1) < 4 ? `
                          <button class="btn btn-sm btn-danger" onclick="adminRevoke('${u.id}')">${escapeHtml(t('admin.demote'))} → ${escapeHtml(t('admin.role1'))}</button>` : ''}
                      </div>
                    </td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>`}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h3>${escapeHtml(t('admin.promote'))}</h3></div>
        <div class="card-body">
          <div class="flex gap-3 items-center">
            <input class="input" id="promote-username" placeholder="${escapeHtml(t('admin.searchUser'))}" style="flex:1" />
            <select class="input" id="promote-level" style="width:160px">
              <option value="2">${escapeHtml(t('admin.role2'))}</option>
              <option value="3">${escapeHtml(t('admin.role3'))}</option>
              <option value="4">${escapeHtml(t('admin.role4'))}</option>
            </select>
            <button class="btn btn-primary" id="promote-btn">${escapeHtml(t('admin.promote'))}</button>
          </div>
        </div>
      </div>`;

    document.getElementById('promote-btn')?.addEventListener('click', async () => {
      const username = document.getElementById('promote-username').value.trim();
      const level = parseInt(document.getElementById('promote-level').value, 10);
      if (!username) { showToast(t('error.validation'), 'error'); return; }
      try {
        // 先搜索用户
        const search = await api.get('/admin/users', { q: username, size: 5 });
        const target = (search.list || []).find((u) => u.username === username);
        if (!target) { showToast(t('error.notFound'), 'error'); return; }
        await api.put(`/admin/users/${target.id}/role`, { role_level: level });
        showToast(t('common.success'), 'success');
        mountAdminTab('admins');
      } catch (e) { showToast(e.message, 'error'); }
    });
  } catch (e) {
    el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

window.adminPromote = async function (id) {
  try {
    const users = await api.get('/admin/users', { size: 100 });
    const u = (users.list || []).find((x) => x.id === id);
    const next = Math.min(4, (u?.role_level || 1) + 1);
    await api.put(`/admin/users/${id}/role`, { role_level: next });
    showToast(t('common.success'), 'success');
    mountAdminTab('admins');
  } catch (e) { showToast(e.message, 'error'); }
};

window.adminDemote = async function (id) {
  try {
    const users = await api.get('/admin/users', { size: 100 });
    const u = (users.list || []).find((x) => x.id === id);
    const next = Math.max(1, (u?.role_level || 1) - 1);
    await api.put(`/admin/users/${id}/role`, { role_level: next });
    showToast(t('common.success'), 'success');
    mountAdminTab('admins');
  } catch (e) { showToast(e.message, 'error'); }
};

window.adminRevoke = async function (id) {
  if (!(await confirmDialog(t('admin.demote') + '?', true))) return;
  try {
    await api.put(`/admin/users/${id}/role`, { role_level: 1 });
    showToast(t('common.success'), 'success');
    mountAdminTab('admins');
  } catch (e) { showToast(e.message, 'error'); }
};

// ===== 5. 角色管理 =====
async function renderCharacters(el) {
  let page = 1, search = '', ratingFilter = '';
  const size = 20;

  async function load() {
    el.innerHTML = renderLoading('400px');
    try {
      const params = { page, size, admin: 1 };
      if (search) params.q = search;
      if (ratingFilter) params.rating = ratingFilter;
      const data = await api.get('/admin/characters', params);
      const list = data.list || [];
      const total = data.total || list.length;

      el.innerHTML = `
        <div class="toolbar mb-4">
          <input class="input" id="chr-search" placeholder="${escapeHtml(t('common.search'))}..." value="${escapeHtml(search)}" />
          <select class="input" id="chr-rating" style="width:160px">
            <option value="">${escapeHtml(t('common.all'))}</option>
            <option value="safe" ${ratingFilter === 'safe' ? 'selected' : ''}>Safe</option>
            <option value="mild" ${ratingFilter === 'mild' ? 'selected' : ''}>Mild</option>
            <option value="mature" ${ratingFilter === 'mature' ? 'selected' : ''}>Mature</option>
            <option value="explicit" ${ratingFilter === 'explicit' ? 'selected' : ''}>Explicit</option>
          </select>
          <span class="text-muted">${formatNumber(total)}</span>
        </div>
        ${list.length === 0 ? renderEmpty('🎭', t('common.none')) : `
        <div class="card">
          <div class="table-wrap">
            <table class="table">
              <thead><tr>
                <th>${escapeHtml(t('char.name'))}</th>
                <th>${escapeHtml(t('auth.username'))}</th>
                <th>${escapeHtml(t('char.contentRating'))}</th>
                <th>${escapeHtml(t('char.useCount'))}</th>
                <th>${escapeHtml(t('char.featured'))}</th>
                <th>${escapeHtml(t('common.actions'))}</th>
              </tr></thead>
              <tbody>
                ${list.map((c) => `
                  <tr>
                    <td><strong>${escapeHtml(c.name)}</strong></td>
                    <td class="text-muted">${escapeHtml(c.creator_name || '-')}</td>
                    <td><span class="badge badge-${c.content_rating === 'explicit' ? 'danger' : c.content_rating === 'mature' ? 'warning' : 'success'}">${escapeHtml(c.content_rating || 'safe')}</span></td>
                    <td>${formatNumber(c.use_count || 0)}</td>
                    <td>${c.is_featured ? '⭐' : '-'}</td>
                    <td>
                      <div class="flex gap-2">
                        <button class="btn btn-sm btn-outline" onclick="adminFeatureChar('${c.id}', ${c.is_featured ? 0 : 1})">
                          ${escapeHtml(c.is_featured ? t('admin.unfeature') : t('admin.feature'))}
                        </button>
                        <button class="btn btn-sm btn-outline" onclick="adminCharRating('${c.id}', '${escapeHtml(c.content_rating || 'safe')}')">${escapeHtml(t('char.contentRating'))}</button>
                        <button class="btn btn-sm ${c.is_archived ? 'btn-primary' : 'btn-danger'}" onclick="adminTakedownChar('${c.id}', ${c.is_archived ? 0 : 1})">
                          ${escapeHtml(c.is_archived ? t('admin.restore') : t('admin.takedown'))}
                        </button>
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ${renderPager(total, page, size, 'adminCharPage')}`} `;

      document.getElementById('chr-search')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { search = e.target.value.trim(); page = 1; load(); }
      });
      document.getElementById('chr-rating')?.addEventListener('change', (e) => {
        ratingFilter = e.target.value; page = 1; load();
      });
      window.adminCharPage = (p) => { page = p; load(); };
    } catch (e) {
      el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
    }
  }

  await load();
}

window.adminFeatureChar = async function (id, feature) {
  try {
    await api.put(`/admin/characters/${id}/feature`, { featured: !!feature });
    showToast(t('common.success'), 'success');
    mountAdminTab('characters');
  } catch (e) { showToast(e.message, 'error'); }
};

window.adminCharRating = async function (id, current) {
  const overlay = openModal(t('char.contentRating'), `
    <div class="form-group">
      <label class="form-label">${escapeHtml(t('char.contentRating'))}</label>
      <select class="input" id="rating-select">
        <option value="safe" ${current === 'safe' ? 'selected' : ''}>Safe</option>
        <option value="mild" ${current === 'mild' ? 'selected' : ''}>Mild</option>
        <option value="mature" ${current === 'mature' ? 'selected' : ''}>Mature</option>
        <option value="explicit" ${current === 'explicit' ? 'selected' : ''}>Explicit</option>
      </select>
    </div>`,
    `<button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">${escapeHtml(t('common.cancel'))}</button>
     <button class="btn btn-primary" id="rating-confirm">${escapeHtml(t('common.save'))}</button>`);
  overlay.querySelector('#rating-confirm').addEventListener('click', async () => {
    const rating = overlay.querySelector('#rating-select').value;
    try {
      await api.put(`/admin/characters/${id}/rating`, { content_rating: rating });
      overlay.remove();
      showToast(t('common.success'), 'success');
      mountAdminTab('characters');
    } catch (e) { showToast(e.message, 'error'); }
  });
};

window.adminTakedownChar = async function (id, archive) {
  const msg = archive ? t('admin.takedown') + '?' : t('admin.restore') + '?';
  if (!(await confirmDialog(msg, !!archive))) return;
  try {
    await api.put(`/admin/characters/${id}/takedown`, { archived: !!archive });
    showToast(t('common.success'), 'success');
    mountAdminTab('characters');
  } catch (e) { showToast(e.message, 'error'); }
};

// ===== 6. 敏感词管理 =====
async function renderBannedWords(el) {
  let page = 1, search = '', actionFilter = '';
  const size = 20;

  async function load() {
    el.innerHTML = renderLoading('400px');
    try {
      const params = { page, size };
      if (search) params.q = search;
      if (actionFilter) params.action = actionFilter;
      const data = await api.get('/admin/banned-words', params);
      const list = data.list || [];
      const total = data.total || list.length;

      el.innerHTML = `
        <div class="toolbar mb-4">
          <input class="input" id="bw-search" placeholder="${escapeHtml(t('admin.searchWord'))}" value="${escapeHtml(search)}" />
          <select class="input" id="bw-action" style="width:140px">
            <option value="">${escapeHtml(t('common.all'))}</option>
            <option value="block" ${actionFilter === 'block' ? 'selected' : ''}>${escapeHtml(t('admin.block'))}</option>
            <option value="replace" ${actionFilter === 'replace' ? 'selected' : ''}>${escapeHtml(t('admin.replace'))}</option>
            <option value="warn" ${actionFilter === 'warn' ? 'selected' : ''}>${escapeHtml(t('admin.warn'))}</option>
          </select>
          <button class="btn btn-primary btn-sm" id="bw-add">${escapeHtml(t('admin.addWord'))}</button>
          <span class="text-muted">${formatNumber(total)}</span>
        </div>
        ${list.length === 0 ? renderEmpty('🚫', t('common.none')) : `
        <div class="card">
          <div class="table-wrap">
            <table class="table">
              <thead><tr>
                <th>${escapeHtml(t('admin.word'))}</th>
                <th>${escapeHtml(t('admin.clearanceLevel'))}</th>
                <th>${escapeHtml(t('admin.action'))}</th>
                <th>${escapeHtml(t('admin.replacement'))}</th>
                <th>${escapeHtml(t('common.status'))}</th>
                <th>${escapeHtml(t('common.actions'))}</th>
              </tr></thead>
              <tbody>
                ${list.map((w) => `
                  <tr>
                    <td><strong>${escapeHtml(w.word)}</strong></td>
                    <td>≥ L${w.content_clearance ?? 0}</td>
                    <td><span class="badge badge-${w.action === 'block' ? 'danger' : w.action === 'replace' ? 'warning' : 'info'}">${escapeHtml(w.action || 'block')}</span></td>
                    <td class="text-muted">${escapeHtml(w.replacement || '-')}</td>
                    <td>${w.enabled ? '✅' : '❌'}</td>
                    <td>
                      <div class="flex gap-2">
                        <button class="btn btn-sm btn-outline" onclick="adminEditWord('${w.id}')">${escapeHtml(t('common.edit'))}</button>
                        <button class="btn btn-sm btn-outline" onclick="adminToggleWord('${w.id}', ${w.enabled ? 0 : 1})">${escapeHtml(w.enabled ? t('common.disable') : t('common.enable'))}</button>
                        <button class="btn btn-sm btn-danger" onclick="adminDeleteWord('${w.id}')">${escapeHtml(t('common.delete'))}</button>
                      </div>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ${renderPager(total, page, size, 'adminBwPage')}`} `;

      document.getElementById('bw-search')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { search = e.target.value.trim(); page = 1; load(); }
      });
      document.getElementById('bw-action')?.addEventListener('change', (e) => {
        actionFilter = e.target.value; page = 1; load();
      });
      document.getElementById('bw-add')?.addEventListener('click', () => showWordForm(null, load));
      window.adminBwPage = (p) => { page = p; load(); };
    } catch (e) {
      el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
    }
  }

  await load();
}

function showWordForm(word, onSaved) {
  const isEdit = !!word;
  const overlay = openModal(isEdit ? t('admin.editWord') : t('admin.addWord'), `
    <div class="form-group">
      <label class="form-label">${escapeHtml(t('admin.word'))} *</label>
      <input class="input" id="w-word" value="${escapeHtml(word?.word || '')}" placeholder="${escapeHtml(t('admin.word'))}" />
    </div>
    <div class="form-group">
      <label class="form-label">${escapeHtml(t('admin.clearanceLevel'))}</label>
      <select class="input" id="w-level">
        ${[0, 1, 2, 3].map((l) => `<option value="${l}" ${(word?.content_clearance ?? 0) === l ? 'selected' : ''}>Level ${l}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">${escapeHtml(t('admin.action'))}</label>
      <select class="input" id="w-action">
        <option value="block" ${word?.action === 'block' || !word ? 'selected' : ''}>${escapeHtml(t('admin.block'))}</option>
        <option value="replace" ${word?.action === 'replace' ? 'selected' : ''}>${escapeHtml(t('admin.replace'))}</option>
        <option value="warn" ${word?.action === 'warn' ? 'selected' : ''}>${escapeHtml(t('admin.warn'))}</option>
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">${escapeHtml(t('admin.replacement'))}</label>
      <input class="input" id="w-replacement" value="${escapeHtml(word?.replacement || '')}" placeholder="${escapeHtml(t('admin.replacement'))}" />
    </div>
    <div class="form-group">
      <label class="flex items-center gap-2">
        <input type="checkbox" id="w-enabled" ${word?.enabled !== 0 ? 'checked' : ''} />
        <span>${escapeHtml(t('common.enable'))}</span>
      </label>
    </div>`,
    `<button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">${escapeHtml(t('common.cancel'))}</button>
     <button class="btn btn-primary" id="w-save">${escapeHtml(t('common.save'))}</button>`);

  overlay.querySelector('#w-save').addEventListener('click', async () => {
    const data = {
      word: overlay.querySelector('#w-word').value.trim(),
      content_clearance: parseInt(overlay.querySelector('#w-level').value, 10),
      action: overlay.querySelector('#w-action').value,
      replacement: overlay.querySelector('#w-replacement').value.trim() || null,
      enabled: overlay.querySelector('#w-enabled').checked ? 1 : 0,
    };
    if (!data.word) { showToast(t('error.validation'), 'error'); return; }
    try {
      if (isEdit) await api.put(`/admin/banned-words/${word.id}`, data);
      else await api.post('/admin/banned-words', data);
      overlay.remove();
      showToast(t('common.success'), 'success');
      onSaved();
    } catch (e) { showToast(e.message, 'error'); }
  });
}

window.adminEditWord = async function (id) {
  try {
    const data = await api.get('/admin/banned-words', { size: 100 });
    const word = (data.list || []).find((w) => w.id === id);
    if (!word) { showToast(t('error.notFound'), 'error'); return; }
    showWordForm(word, () => mountAdminTab('bannedWords'));
  } catch (e) { showToast(e.message, 'error'); }
};

window.adminToggleWord = async function (id, enable) {
  try {
    await api.put(`/admin/banned-words/${id}`, { enabled: enable });
    showToast(t('common.success'), 'success');
    mountAdminTab('bannedWords');
  } catch (e) { showToast(e.message, 'error'); }
};

window.adminDeleteWord = async function (id) {
  if (!(await confirmDialog(t('common.delete') + '?', true))) return;
  try {
    await api.del(`/admin/banned-words/${id}`);
    showToast(t('common.success'), 'success');
    mountAdminTab('bannedWords');
  } catch (e) { showToast(e.message, 'error'); }
};

// ===== 7. 密钥管理 =====
async function renderKeys(el) {
  el.innerHTML = renderLoading('400px');
  try {
    const data = await api.get('/admin/clearance-keys');
    const list = data.list || [];

    el.innerHTML = `
      <div class="toolbar mb-4">
        <button class="btn btn-primary btn-sm" id="key-gen">${escapeHtml(t('admin.generateKey'))}</button>
        <span class="text-muted">${formatNumber(list.length)}</span>
      </div>
      ${list.length === 0 ? renderEmpty('🔐', t('common.none')) : `
      <div class="card">
        <div class="table-wrap">
          <table class="table">
            <thead><tr>
              <th>${escapeHtml(t('admin.keys'))}</th>
              <th>${escapeHtml(t('admin.roleLevel'))}</th>
              <th>${escapeHtml(t('admin.keyUsage'))}</th>
              <th>${escapeHtml(t('common.status'))}</th>
              <th>${escapeHtml(t('common.actions'))}</th>
            </tr></thead>
            <tbody>
              ${list.map((k) => `
                <tr>
                  <td><code class="text-xs">${escapeHtml((k.key_hash || k.id || '').slice(0, 16))}...</code></td>
                  <td>${k.clearance_level ?? '-'}</td>
                  <td>${formatNumber(k.usage_count || 0)} / ${k.max_uses ?? '∞'}</td>
                  <td>${k.is_active ? '✅' : '❌'}</td>
                  <td>
                    <button class="btn btn-sm ${k.is_active ? 'btn-danger' : 'btn-primary'}" onclick="adminToggleKey('${k.id}', ${k.is_active ? 0 : 1})">
                      ${escapeHtml(k.is_active ? t('admin.disableKey') : t('common.enable'))}
                    </button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>`}`;

    document.getElementById('key-gen')?.addEventListener('click', () => {
      const overlay = openModal(t('admin.generateKey'), `
        <div class="form-group">
          <label class="form-label">${escapeHtml(t('admin.roleLevel'))}</label>
          <select class="input" id="k-level">
            <option value="1">Level 1</option><option value="2">Level 2</option>
            <option value="3">Level 3</option><option value="4">Level 4</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">${escapeHtml(t('admin.keyUsage'))} (${escapeHtml(t('common.max') || 'Max')})</label>
          <input class="input" id="k-max" type="number" value="100" min="1" />
        </div>`,
        `<button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">${escapeHtml(t('common.cancel'))}</button>
         <button class="btn btn-primary" id="k-gen-confirm">${escapeHtml(t('admin.generateKey'))}</button>`);
      overlay.querySelector('#k-gen-confirm').addEventListener('click', async () => {
        try {
          const result = await api.post('/admin/clearance-keys', {
            clearance_level: parseInt(overlay.querySelector('#k-level').value, 10),
            max_uses: parseInt(overlay.querySelector('#k-max').value, 10),
          });
          overlay.remove();
          // 显示生成的密钥
          const keyOverlay = openModal(t('admin.generateKey'), `
            <div class="form-group">
              <label class="form-label">Key</label>
              <input class="input" readonly value="${escapeHtml(result.key || '')}" onclick="this.select()" />
            </div>
            <p class="text-muted text-sm">${escapeHtml(t('common.copied'))}</p>`,
            `<button class="btn btn-primary" onclick="this.closest('.modal-overlay').remove()">${escapeHtml(t('common.close'))}</button>`);
          showToast(t('common.success'), 'success');
          mountAdminTab('keys');
        } catch (e) { showToast(e.message, 'error'); }
      });
    });
  } catch (e) {
    el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

window.adminToggleKey = async function (id, active) {
  try {
    await api.put(`/admin/clearance-keys/${id}`, { is_active: active });
    showToast(t('common.success'), 'success');
    mountAdminTab('keys');
  } catch (e) { showToast(e.message, 'error'); }
};

// ===== 8. 系统设置 =====
async function renderSettings(el) {
  el.innerHTML = renderLoading('400px');
  try {
    const data = await api.get('/admin/settings');
    const s = data.settings || {};

    el.innerHTML = `
      <div class="card mb-4">
        <div class="card-header"><h3>${escapeHtml(t('admin.settings'))}</h3></div>
        <div class="card-body">
          <div class="grid grid-2">
            <div class="form-group">
              <label class="form-label">${escapeHtml(t('admin.siteName'))}</label>
              <input class="input" id="set-site" value="${escapeHtml(s.site_name || '夜航船')}" />
            </div>
            <div class="form-group">
              <label class="form-label">${escapeHtml(t('admin.siteDescription'))}</label>
              <input class="input" id="set-desc" value="${escapeHtml(s.site_description || '')}" />
            </div>
            <div class="form-group">
              <label class="form-label">${escapeHtml(t('admin.defaultModel'))}</label>
              <input class="input" id="set-model" value="${escapeHtml(s.default_model || 'gpt-4o-mini')}" />
            </div>
            <div class="form-group">
              <label class="form-label">${escapeHtml(t('admin.defaultBaseUrl'))}</label>
              <input class="input" id="set-url" value="${escapeHtml(s.default_base_url || 'https://api.openai.com/v1')}" />
            </div>
          </div>
          <div class="form-group">
            <label class="flex items-center gap-2">
              <input type="checkbox" id="set-reg" ${s.enable_registration !== 'false' ? 'checked' : ''} />
              <span>${escapeHtml(t('admin.enableRegistration'))}</span>
            </label>
          </div>
          <div class="form-group">
            <label class="flex items-center gap-2">
              <input type="checkbox" id="set-approval" ${s.require_approval !== 'false' ? 'checked' : ''} />
              <span>${escapeHtml(t('admin.requireApproval'))}</span>
            </label>
          </div>
          <div class="form-group">
            <label class="form-label">${escapeHtml(t('admin.userAgreement'))}</label>
            <textarea class="input" id="set-agreement" rows="6">${escapeHtml(s.user_agreement || '')}</textarea>
          </div>
          <button class="btn btn-primary" id="set-save">${escapeHtml(t('admin.saveSettings'))}</button>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h3>${escapeHtml(t('common.detail'))}</h3></div>
        <div class="card-body">
          <div class="grid grid-3">
            ${Object.entries(s).map(([k, v]) => `
              <div class="kv-row">
                <span class="text-muted text-sm">${escapeHtml(k)}</span>
                <span class="text-xs">${escapeHtml(String(v).slice(0, 50))}</span>
              </div>`).join('')}
          </div>
        </div>
      </div>`;

    document.getElementById('set-save')?.addEventListener('click', async () => {
      const payload = {
        site_name: document.getElementById('set-site').value.trim(),
        site_description: document.getElementById('set-desc').value.trim(),
        default_model: document.getElementById('set-model').value.trim(),
        default_base_url: document.getElementById('set-url').value.trim(),
        enable_registration: document.getElementById('set-reg').checked ? 'true' : 'false',
        require_approval: document.getElementById('set-approval').checked ? 'true' : 'false',
        user_agreement: document.getElementById('set-agreement').value,
      };
      try {
        await api.put('/admin/settings', payload);
        showToast(t('common.success'), 'success');
        mountAdminTab('settings');
      } catch (e) { showToast(e.message, 'error'); }
    });
  } catch (e) {
    el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

// ===== 9. 功能开关 =====
async function renderFeatures(el) {
  el.innerHTML = renderLoading('400px');
  try {
    const data = await api.get('/admin/features');
    const list = data.list || [];

    el.innerHTML = `
      <div class="card">
        <div class="card-header"><h3>${escapeHtml(t('admin.features'))}</h3></div>
        <div class="card-body">
          ${list.length === 0 ? renderEmpty('🔄', t('common.none')) : `
          <div class="table-wrap">
            <table class="table">
              <thead><tr>
                <th>Key</th>
                <th>${escapeHtml(t('common.detail'))}</th>
                <th>${escapeHtml(t('common.status'))}</th>
                <th>${escapeHtml(t('common.actions'))}</th>
              </tr></thead>
              <tbody>
                ${list.map((f) => `
                  <tr>
                    <td><code>${escapeHtml(f.key)}</code></td>
                    <td class="text-muted text-sm">${escapeHtml(f.description || '-')}</td>
                    <td>${f.enabled ? '✅' : '❌'}</td>
                    <td>
                      <label class="switch">
                        <input type="checkbox" ${f.enabled ? 'checked' : ''} onchange="adminToggleFeature('${escapeHtml(f.key)}', this.checked)" />
                        <span class="switch-slider"></span>
                      </label>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}
        </div>
      </div>`;
  } catch (e) {
    el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
  }
}

window.adminToggleFeature = async function (key, enabled) {
  try {
    await api.put('/admin/features', { key, enabled });
    showToast(t('common.success'), 'success');
  } catch (e) { showToast(e.message, 'error'); mountAdminTab('features'); }
};

// ===== 10. 举报处理 =====
async function renderReports(el) {
  let page = 1, statusFilter = '';
  const size = 20;

  async function load() {
    el.innerHTML = renderLoading('400px');
    try {
      const params = { page, size };
      if (statusFilter) params.status = statusFilter;
      const data = await api.get('/admin/reports', params);
      const list = data.list || [];
      const total = data.total || list.length;

      el.innerHTML = `
        <div class="toolbar mb-4">
          <select class="input" id="rep-status" style="width:160px">
            <option value="">${escapeHtml(t('common.all'))}</option>
            <option value="pending" ${statusFilter === 'pending' ? 'selected' : ''}>${escapeHtml(t('admin.pendingReports'))}</option>
            <option value="resolved" ${statusFilter === 'resolved' ? 'selected' : ''}>${escapeHtml(t('common.success'))}</option>
            <option value="dismissed" ${statusFilter === 'dismissed' ? 'selected' : ''}>${escapeHtml(t('common.no'))}</option>
          </select>
          <span class="text-muted">${formatNumber(total)}</span>
        </div>
        ${list.length === 0 ? renderEmpty('📋', t('common.none')) : `
        <div class="card">
          <div class="table-wrap">
            <table class="table">
              <thead><tr>
                <th>${escapeHtml(t('common.status'))}</th>
                <th>${escapeHtml(t('common.detail'))}</th>
                <th>${escapeHtml(t('common.created'))}</th>
                <th>${escapeHtml(t('common.actions'))}</th>
              </tr></thead>
              <tbody>
                ${list.map((r) => `
                  <tr>
                    <td><span class="badge badge-${r.status === 'pending' ? 'warning' : r.status === 'resolved' ? 'success' : 'secondary'}">${escapeHtml(r.status)}</span></td>
                    <td class="text-sm">${escapeHtml((r.reason || r.content || '-').slice(0, 80))}</td>
                    <td class="text-muted text-sm">${formatRelativeTime(r.created_at)}</td>
                    <td>
                      ${r.status === 'pending' ? `
                      <div class="flex gap-2">
                        <button class="btn btn-sm btn-primary" onclick="adminResolveReport('${r.id}')">${escapeHtml(t('common.success'))}</button>
                        <button class="btn btn-sm btn-outline" onclick="adminDismissReport('${r.id}')">${escapeHtml(t('common.no'))}</button>
                      </div>` : '-'}
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ${renderPager(total, page, size, 'adminRepPage')}`} `;

      document.getElementById('rep-status')?.addEventListener('change', (e) => {
        statusFilter = e.target.value; page = 1; load();
      });
      window.adminRepPage = (p) => { page = p; load(); };
    } catch (e) {
      el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
    }
  }

  await load();
}

window.adminResolveReport = async function (id) {
  if (!(await confirmDialog(t('common.success') + '?'))) return;
  try {
    await api.put(`/admin/reports/${id}`, { status: 'resolved' });
    showToast(t('common.success'), 'success');
    mountAdminTab('reports');
  } catch (e) { showToast(e.message, 'error'); }
};

window.adminDismissReport = async function (id) {
  try {
    await api.put(`/admin/reports/${id}`, { status: 'dismissed' });
    showToast(t('common.success'), 'success');
    mountAdminTab('reports');
  } catch (e) { showToast(e.message, 'error'); }
};

// ===== 11. 审计日志 =====
async function renderAuditLogs(el) {
  let page = 1, search = '';
  const size = 30;

  async function load() {
    el.innerHTML = renderLoading('400px');
    try {
      const params = { page, size };
      if (search) params.q = search;
      const data = await api.get('/admin/audit-logs', params);
      const list = data.list || [];
      const total = data.total || list.length;

      el.innerHTML = `
        <div class="toolbar mb-4">
          <input class="input" id="log-search" placeholder="${escapeHtml(t('common.search'))}..." value="${escapeHtml(search)}" />
          <span class="text-muted">${formatNumber(total)}</span>
        </div>
        ${list.length === 0 ? renderEmpty('📝', t('common.none')) : `
        <div class="card">
          <div class="table-wrap">
            <table class="table">
              <thead><tr>
                <th>${escapeHtml(t('common.actions'))}</th>
                <th>${escapeHtml(t('auth.username'))}</th>
                <th>${escapeHtml(t('common.detail'))}</th>
                <th>${escapeHtml(t('common.created'))}</th>
              </tr></thead>
              <tbody>
                ${list.map((l) => `
                  <tr>
                    <td><span class="badge badge-${l.action.includes('delete') || l.action.includes('ban') ? 'danger' : l.action.includes('create') ? 'success' : 'info'}">${escapeHtml(l.action)}</span></td>
                    <td>${escapeHtml(l.actor_name || l.actor_id || '-')}</td>
                    <td class="text-muted text-xs">${escapeHtml(typeof l.detail === 'object' ? JSON.stringify(l.detail).slice(0, 60) : String(l.detail || '-').slice(0, 60))}</td>
                    <td class="text-muted text-sm">${formatRelativeTime(l.created_at)}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        ${renderPager(total, page, size, 'adminLogPage')}`} `;

      document.getElementById('log-search')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { search = e.target.value.trim(); page = 1; load(); }
      });
      window.adminLogPage = (p) => { page = p; load(); };
    } catch (e) {
      el.innerHTML = `<div class="error-state"><p>${escapeHtml(e.message)}</p></div>`;
    }
  }

  await load();
}

// ===== 挂载入口 =====
export async function mountAdmin() {
  const root = document.getElementById('admin-root');
  if (!root) return;
  root.innerHTML = AdminPage();
  const firstTab = document.querySelector('.admin-tab.active');
  if (firstTab) await mountAdminTab(firstTab.dataset.tab);
  document.querySelectorAll('.admin-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      mountAdminTab(btn.dataset.tab);
    });
  });
}
