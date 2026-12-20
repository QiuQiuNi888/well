/**
 * 认证管理
 */

import { api } from './api.js';
import { setUser, clearUser, getState, setState } from './state.js';
import { navigate } from './router.js';
import { showToast } from './ui.js';

export async function checkAuth() {
  try {
    const user = await api.get('/auth/me');
    setUser(user);
    return user;
  } catch {
    clearUser();
    return null;
  }
}

export async function login(username, password) {
  const data = await api.post('/auth/login', { username, password });
  setUser(data.user);
  return data;
}

export async function register(username, email, password, nickname) {
  const data = await api.post('/auth/register', { username, email, password, nickname });
  return data;
}

export async function logout() {
  try {
    await api.post('/auth/logout');
  } catch {}
  clearUser();
  navigate('/login');
}

export function requireAuth() {
  const state = getState();
  if (!state.user) {
    navigate('/login');
    return false;
  }
  return true;
}

export function requireAdmin() {
  const state = getState();
  if (!state.user) {
    navigate('/login');
    return false;
  }
  if (!state.user.is_admin) {
    showToast('需要管理员权限', 'error');
    navigate('/');
    return false;
  }
  return true;
}
