/**
 * 全局状态管理
 */

const state = {
  user: null,
  theme: localStorage.getItem('yhc-theme') || 'dark',
  sidebarCollapsed: localStorage.getItem('yhc-sidebar-collapsed') === 'true',
  conversations: [],
  activeConversation: null,
  unreadCount: 0,
  notifications: [],
  worldbookEntries: [],
  aiConfig: null,
  drafts: [],
};

const listeners = new Map();

export function getState() {
  return { ...state };
}

export function setState(key, value) {
  state[key] = value;
  notifyListeners(key, value);
}

export function subscribe(key, callback) {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key).add(callback);
  return () => listeners.get(key)?.delete(callback);
}

function notifyListeners(key, value) {
  listeners.get(key)?.forEach(cb => {
    try { cb(value); } catch (e) { console.error('State listener error:', e); }
  });
}

// 主题
export function setTheme(theme) {
  state.theme = theme;
  localStorage.setItem('yhc-theme', theme);
  document.documentElement.setAttribute('data-theme', theme);
  notifyListeners('theme', theme);
}

export function initTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
}

// 侧边栏
export function toggleSidebar() {
  state.sidebarCollapsed = !state.sidebarCollapsed;
  localStorage.setItem('yhc-sidebar-collapsed', String(state.sidebarCollapsed));
  notifyListeners('sidebarCollapsed', state.sidebarCollapsed);
}

// 用户
export function setUser(user) {
  state.user = user;
  notifyListeners('user', user);
}

export function clearUser() {
  state.user = null;
  notifyListeners('user', null);
}

// 未读消息
export function setUnreadCount(count) {
  state.unreadCount = count;
  notifyListeners('unreadCount', count);
}

// 通知
export function setNotifications(list) {
  state.notifications = list;
  notifyListeners('notifications', list);
}

export function addNotification(n) {
  state.notifications.unshift(n);
  notifyListeners('notifications', state.notifications);
}
