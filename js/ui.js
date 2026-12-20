/**
 * UI 组件库 - 渲染工具
 */

import { getState, subscribe, setTheme, toggleSidebar, setUser, clearUser } from './state.js';
import { navigate } from './router.js';

// ========== Toast ==========
export function showToast(message, type = 'info', duration = 3000) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const id = 'toast-' + Date.now();
  const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
  const el = document.createElement('div');
  el.id = id;
  el.className = `toast toast-${type}`;
  el.innerHTML = `
    <span class="toast-icon">${icons[type] || 'ℹ️'}</span>
    <div class="toast-content">
      <div class="toast-message">${escapeHtml(message)}</div>
    </div>
    <button class="toast-close" onclick="this.parentElement.remove()">×</button>
  `;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, duration);
}

// ========== Modal ==========
export function showModal({ title, content, footer, onClose, width }) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal" ${width ? `style="max-width:${width}"` : ''}>
      <div class="modal-header">
        <div class="modal-title">${escapeHtml(title)}</div>
        <button class="modal-close" data-close>×</button>
      </div>
      <div class="modal-body">${content}</div>
      ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
    </div>
  `;
  overlay.addEventListener('click', e => {
    if (e.target === overlay || e.target.closest('[data-close]')) {
      overlay.remove();
      onClose?.();
    }
  });
  root.appendChild(overlay);
  return overlay;
}

export function hideModal(overlay) {
  overlay?.remove();
}

// ========== Confirm ==========
export function showConfirm(message, title = '确认操作') {
  return new Promise(resolve => {
    const overlay = showModal({
      title,
      content: `<p style="color:var(--text-secondary)">${escapeHtml(message)}</p>`,
      footer: `
        <button class="btn btn-secondary" data-close>取消</button>
        <button class="btn btn-danger" data-confirm>确认</button>
      `,
      onClose: () => resolve(false),
    });
    overlay.querySelector('[data-confirm]')?.addEventListener('click', () => {
      overlay.remove();
      resolve(true);
    });
  });
}

// ========== Avatar ==========
export function renderAvatar(user, size = 'md') {
  const name = user?.nickname || user?.username || '?';
  const initial = name.charAt(0).toUpperCase();
  if (user?.avatar) {
    return `<div class="avatar avatar-${size}"><img src="${escapeAttr(user.avatar)}" alt="${escapeAttr(name)}"></div>`;
  }
  return `<div class="avatar avatar-${size}">${escapeHtml(initial)}</div>`;
}

// ========== Escape ==========
export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = String(str ?? '');
  return div.innerHTML;
}

export function escapeAttr(str) {
  return String(str ?? '').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ========== Format ==========
export function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const diff = now - d;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}小时前`;
  if (diff < 604800000) return `${Math.floor(diff / 86400000)}天前`;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function formatDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatNumber(n) {
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}

// ========== Tags ==========
export function renderTags(tags, clickable = false) {
  if (!tags?.length) return '';
  return tags.map(t =>
    `<span class="tag ${clickable ? 'tag-clickable' : ''}" ${clickable ? `data-tag="${escapeAttr(t)}"` : ''}>${escapeHtml(t)}</span>`
  ).join('');
}

// ========== Empty State ==========
export function renderEmpty(icon, title, desc, actionHtml = '') {
  return `
    <div class="empty-state">
      <div class="empty-state-icon">${icon}</div>
      <div class="empty-state-title">${escapeHtml(title)}</div>
      <div class="empty-state-desc">${escapeHtml(desc)}</div>
      ${actionHtml ? `<div class="mt-4">${actionHtml}</div>` : ''}
    </div>
  `;
}

// ========== Loading ==========
export function renderLoading(height = '200px') {
  return `<div class="flex items-center justify-center" style="min-height:${height}"><div class="spinner spinner-lg"></div></div>`;
}

// ========== Skeleton ==========
export function renderSkeletonCards(count = 6) {
  let html = '';
  for (let i = 0; i < count; i++) {
    html += `<div class="card"><div class="skeleton skeleton-card"></div><div class="card-body"><div class="skeleton skeleton-title"></div><div class="skeleton skeleton-text"></div><div class="skeleton skeleton-text" style="width:80%"></div></div></div>`;
  }
  return html;
}

// ========== Debounce ==========
export function debounce(fn, ms = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// ========== Throttle ==========
export function throttle(fn, ms = 200) {
  let last = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last >= ms) { last = now; fn(...args); }
  };
}

// ========== Virtual Scroll ==========
export function createVirtualScroll(container, items, renderItem, itemHeight = 80) {
  const spacer = document.createElement('div');
  spacer.style.height = items.length * itemHeight + 'px';
  container.innerHTML = '';
  container.style.position = 'relative';
  container.appendChild(spacer);

  function render() {
    const scrollTop = container.scrollTop;
    const viewportH = container.clientHeight;
    const start = Math.max(0, Math.floor(scrollTop / itemHeight) - 5);
    const end = Math.min(items.length, Math.ceil((scrollTop + viewportH) / itemHeight) + 5);

    spacer.innerHTML = '';
    for (let i = start; i < end; i++) {
      const el = renderItem(items[i], i);
      el.style.position = 'absolute';
      el.style.top = i * itemHeight + 'px';
      el.style.left = '0';
      el.style.right = '0';
      el.style.height = itemHeight + 'px';
      spacer.appendChild(el);
    }
  }

  container.addEventListener('scroll', throttle(render, 16));
  render();

  return {
    update(newItems) {
      items = newItems;
      spacer.style.height = items.length * itemHeight + 'px';
      render();
    },
  };
}

// ========== SSE Stream Handler ==========
export function createSSEStream(url, callbacks) {
  const eventSource = new EventSource(url, { withCredentials: true });

  eventSource.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data);
      callbacks.onMessage?.(data);
    } catch {}
  };

  eventSource.addEventListener('done', () => {
    eventSource.close();
    callbacks.onDone?.();
  });

  eventSource.addEventListener('error', () => {
    eventSource.close();
    callbacks.onError?.();
  });

  return {
    close: () => eventSource.close(),
  };
}

// ========== Render Sidebar ==========
export function renderSidebar(container, user) {
  const state = getState();
  const unread = state.unreadCount;

  const navItems = [
    { icon: '🏠', label: '首页', path: '/' },
    { icon: '💬', label: '对话', path: '/conversations', badge: unread },
    { icon: '🎭', label: '角色', path: '/characters' },
    { icon: '📖', label: '世界线', path: '/worldbooks' },
    { icon: '👥', label: '好友', path: '/friends' },
    { icon: '🔔', label: '通知', path: '/notifications' },
    { icon: '⚙️', label: '设置', path: '/settings' },
  ];

  const currentPath = location.hash.slice(1) || '/';

  container.innerHTML = `
    <div class="sidebar-nav">
      ${navItems.map(item => `
        <a href="#${item.path}" class="nav-item ${currentPath === item.path || (item.path !== '/' && currentPath.startsWith(item.path)) ? 'active' : ''}">
          <span class="nav-item-icon">${item.icon}</span>
          <span class="nav-item-text">${item.label}</span>
          ${item.badge ? `<span class="nav-item-badge">${item.badge > 99 ? '99+' : item.badge}</span>` : ''}
        </a>
      `).join('')}
      ${user?.is_admin ? `
        <div class="nav-section-title">管理</div>
        <a href="#/admin" class="nav-item ${currentPath.startsWith('/admin') ? 'active' : ''}">
          <span class="nav-item-icon">🛡️</span>
          <span class="nav-item-text">管理后台</span>
        </a>
      ` : ''}
    </div>
    <div class="sidebar-user">
      ${renderAvatar(user, 'sm')}
      <div class="sidebar-user-info">
        <div class="sidebar-user-name">${escapeHtml(user?.nickname || user?.username || '未登录')}</div>
        <div class="sidebar-user-status">
          <span class="status-dot"></span>
          <span>在线</span>
        </div>
      </div>
      <button class="icon-btn" id="logout-btn" title="退出登录">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>
        </svg>
      </button>
    </div>
  `;

  container.querySelector('#logout-btn')?.addEventListener('click', async () => {
    if (await showConfirm('确定要退出登录吗？')) {
      try {
        const { api } = await import('./api.js');
        await api.post('/auth/logout');
      } catch {}
      clearUser();
      navigate('/login');
    }
  });
}

// ========== Render Mobile Nav ==========
export function renderMobileNav(container, user) {
  const state = getState();
  const unread = state.unreadCount;
  const items = [
    { icon: '🏠', label: '首页', path: '/' },
    { icon: '💬', label: '对话', path: '/conversations', badge: unread },
    { icon: '🎭', label: '角色', path: '/characters' },
    { icon: '👤', label: '我的', path: '/settings' },
  ];
  const currentPath = location.hash.slice(1) || '/';
  container.innerHTML = items.map(item => `
    <a href="#${item.path}" class="mobile-nav-item ${currentPath === item.path || (item.path !== '/' && currentPath.startsWith(item.path)) ? 'active' : ''}">
      <span class="mobile-nav-item-icon">${item.icon}</span>
      <span>${item.label}</span>
      ${item.badge ? `<span class="mobile-nav-item-badge">${item.badge > 99 ? '99+' : item.badge}</span>` : ''}
    </a>
  `).join('');
}
