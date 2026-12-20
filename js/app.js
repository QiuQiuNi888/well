/**
 * 应用入口 - 夜航船 SPA
 */

import { initRouter, navigate } from './router.js';
import { initTheme, getState, setState, subscribe, setUnreadCount } from './state.js';
import { checkAuth } from './auth.js';
import { showToast, renderSidebar, renderMobileNav, debounce } from './ui.js';
import { getRoutes } from './pages.js';
import { api } from './api.js';
import { registerServiceWorker } from './features.js';
import { initI18n, t } from './i18n.js';
import { initShortcuts } from './shortcuts.js';

// ========== 初始化 ==========
async function init() {
  // 初始化主题
  initTheme();

  // 初始化多语言
  initI18n();

  // 初始化快捷键
  initShortcuts();

  const pageContainer = document.getElementById('page-container');
  const sidebar = document.getElementById('sidebar');
  const mobileNav = document.getElementById('mobile-nav');

  // 检查登录状态
  const user = await checkAuth();

  // 侧边栏折叠
  const sidebarToggle = document.getElementById('sidebar-toggle');
  const state = getState();
  if (state.sidebarCollapsed) sidebar.classList.add('collapsed');

  sidebarToggle?.addEventListener('click', () => {
    sidebar.classList.toggle('collapsed');
    setState('sidebarCollapsed', sidebar.classList.contains('collapsed'));
    localStorage.setItem('yhc-sidebar-collapsed', String(sidebar.classList.contains('collapsed')));
  });

  // 渲染侧边栏和底部导航
  function renderNav() {
    const currentUser = getState().user;
    if (currentUser) {
      renderSidebar(sidebar.querySelector('.sidebar-nav')?.parentElement || sidebar, currentUser);
      // 重新渲染侧边栏内部
      const navEl = document.getElementById('sidebar-nav');
      const userEl = document.getElementById('sidebar-user');
      if (navEl && userEl) {
        renderSidebarNav(navEl, currentUser);
        renderSidebarUser(userEl, currentUser);
      }
      renderMobileNav(mobileNav, currentUser);
    }
  }

  // 简化的侧边栏渲染
  function renderSidebarNav(container, user) {
    const unread = getState().unreadCount;
    const navItems = [
      { icon: '🏠', label: t('nav.home'), path: '/' },
      { icon: '💬', label: t('nav.chat'), path: '/conversations', badge: unread },
      { icon: '🎭', label: t('nav.characters'), path: '/characters' },
      { icon: '📖', label: t('nav.discover'), path: '/worldbooks' },
      { icon: '👥', label: t('nav.friends'), path: '/friends' },
      { icon: '🔔', label: t('nav.notifications'), path: '/notifications' },
      { icon: '⚙️', label: t('nav.settings'), path: '/settings' },
    ];
    const currentPath = location.hash.slice(1) || '/';
    container.innerHTML = navItems.map(item => `
      <a href="#${item.path}" class="nav-item ${currentPath === item.path || (item.path !== '/' && currentPath.startsWith(item.path)) ? 'active' : ''}">
        <span class="nav-item-icon">${item.icon}</span>
        <span class="nav-item-text">${item.label}</span>
        ${item.badge ? `<span class="nav-item-badge">${item.badge > 99 ? '99+' : item.badge}</span>` : ''}
      </a>
    `).join('') + (user?.is_admin ? `
      <div class="nav-section-title">管理</div>
      <a href="#/admin" class="nav-item ${currentPath.startsWith('/admin') ? 'active' : ''}">
        <span class="nav-item-icon">🛡️</span>
        <span class="nav-item-text">${t('nav.admin')}</span>
      </a>
    ` : '');
  }

  function renderSidebarUser(container, user) {
    container.innerHTML = `
      <div class="avatar avatar-sm">${(user?.nickname || user?.username || '?').charAt(0).toUpperCase()}</div>
      <div class="sidebar-user-info">
        <div class="sidebar-user-name">${escapeHtmlLocal(user?.nickname || user?.username || '未登录')}</div>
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
    `;
    container.querySelector('#logout-btn')?.addEventListener('click', async () => {
      try { await api.post('/auth/logout'); } catch {}
      setState('user', null);
      navigate('/login');
    });
  }

  function escapeHtmlLocal(str) {
    const div = document.createElement('div');
    div.textContent = String(str ?? '');
    return div.innerHTML;
  }

  renderNav();

  // 订阅状态变化
  subscribe('user', renderNav);
  subscribe('unreadCount', renderNav);

  // 初始化路由
  initRouter(pageContainer, getRoutes());

  // 路由变化时更新导航高亮
  window.addEventListener('hashchange', renderNav);

  // 加载未读消息数
  async function loadUnread() {
    if (!getState().user) return;
    try {
      const data = await api.get('/notifications/unread-count');
      setUnreadCount(data.count || 0);
    } catch {}
  }
  loadUnread();
  // 定期刷新未读数
  setInterval(loadUnread, 60000);

  // 全局快捷键已由 shortcuts.js 处理
  // 监听快捷键事件
  window.addEventListener('shortcut:globalSearch', () => {
    showToast('全局搜索：' + t('common.search'), 'info');
  });

  // Toast 事件监听
  window.addEventListener('toast', (e) => {
    showToast(e.detail.message, e.detail.type);
  });

  // 移动端侧边栏
  const sidebarOverlay = document.createElement('div');
  sidebarOverlay.className = 'sidebar-overlay';
  sidebarOverlay.addEventListener('click', () => {
    sidebar.classList.remove('mobile-open');
    sidebarOverlay.classList.remove('visible');
  });
  document.body.appendChild(sidebarOverlay);

  // 在移动端点击导航时关闭侧边栏
  document.addEventListener('click', e => {
    if (e.target.closest('.mobile-nav-item') || e.target.closest('.nav-item')) {
      sidebar.classList.remove('mobile-open');
      sidebarOverlay.classList.remove('visible');
    }
  });

  // 注册 Service Worker（PWA）
  registerServiceWorker();

  console.log('🌙 夜航船已启动');
}

// 启动应用
init().catch(e => {
  console.error('应用初始化失败:', e);
  document.getElementById('page-container').innerHTML = `
    <div class="flex items-center justify-center" style="min-height:60vh">
      <div class="text-center">
        <div style="font-size:3rem">⚠️</div>
        <div class="text-bold mt-2">应用初始化失败</div>
        <div class="text-muted mt-1">${e.message}</div>
        <button class="btn btn-primary mt-4" onclick="location.reload()">重试</button>
      </div>
    </div>
  `;
});
