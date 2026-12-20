/**
 * API 客户端 v4.0 - 统一网络请求层
 * 变更：
 * 1. JWT 自动刷新（401 时自动用 refresh_token 刷新并重试）
 * 2. 统一 token 管理（localStorage）
 * 3. SSE 流式支持
 * 4. 全局错误事件（供 UI 层处理）
 */

const BASE_URL = '/api';

// ===== Token 管理 =====
const TOKEN_KEY = 'yhc_tokens';
const USER_KEY = 'yhc_user';

function getTokens() {
  try { return JSON.parse(localStorage.getItem(TOKEN_KEY) || '{}'); }
  catch { return {}; }
}

function setTokens(tokens) {
  localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens || {}));
}

function getStoredUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); }
  catch { return null; }
}

function setStoredUser(user) {
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

class ApiError extends Error {
  constructor(status, data) {
    super(data?.message || `请求失败 (${status})`);
    this.status = status;
    this.code = data?.code;
    this.data = data;
  }
}

// ===== 全局事件 =====
function emit(event, detail) {
  window.dispatchEvent(new CustomEvent(event, { detail }));
}

// ===== 核心请求 =====
async function request(method, path, body, options = {}) {
  const url = path.startsWith('/api') ? path : BASE_URL + path;
  const tokens = getTokens();
  const headers = { 'Content-Type': 'application/json' };
  if (tokens.access_token) {
    headers['Authorization'] = `Bearer ${tokens.access_token}`;
  }

  const opts = {
    method,
    headers,
    credentials: 'include',
    ...options,
  };
  if (body !== undefined && body !== null) {
    opts.body = JSON.stringify(body);
  }

  let res = await fetch(url, opts);
  let data = await res.json().catch(() => null);

  // 401 → 尝试自动刷新 token
  if (res.status === 401 && data?.code === 40102 && tokens.refresh_token && !options._retried) {
    const refreshed = await tryRefresh(tokens.refresh_token);
    if (refreshed) {
      // 重试原请求
      opts.headers['Authorization'] = `Bearer ${refreshed.access_token}`;
      opts._retried = true;
      res = await fetch(url, opts);
      data = await res.json().catch(() => null);
    } else {
      // 刷新失败，登出
      clearAuth();
      emit('auth:expired');
    }
  }

  // 会话失效
  if (res.status === 401 && data?.code === 40101) {
    clearAuth();
    emit('auth:expired');
  }

  if (!res.ok) throw new ApiError(res.status, data);
  return data?.data !== undefined ? data.data : data;
}

// ===== Token 刷新 =====
async function tryRefresh(refreshToken) {
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.data?.access_token) {
      const tokens = getTokens();
      setTokens({ ...tokens, ...data.data });
      if (data.data.user) setStoredUser(data.data.user);
      return data.data;
    }
    return null;
  } catch {
    return null;
  }
}

// ===== 公开 API =====
export const api = {
  get: (path, opts) => request('GET', path, null, opts),
  post: (path, body, opts) => request('POST', path, body, opts),
  put: (path, body, opts) => request('PUT', path, body, opts),
  patch: (path, body, opts) => request('PATCH', path, body, opts),
  del: (path, body, opts) => request('DELETE', path, body, opts),

  /** 登录 */
  async login(username, password) {
    const data = await request('POST', '/auth/login', { username, password });
    if (data.access_token) {
      setTokens({ access_token: data.access_token, refresh_token: data.refresh_token });
      if (data.user) setStoredUser(data.user);
    }
    return data;
  },

  /** 注册（返回待审核状态） */
  async register(payload) {
    return request('POST', '/auth/register', payload);
  },

  /** 查询注册审核状态（公开） */
  registrationStatus() {
    return request('GET', '/auth/registration-status');
  },

  /** 查询账号审核状态（公开，用 username 查询） */
  approvalStatus(username) {
    return request('GET', `/auth/approval-status?username=${encodeURIComponent(username)}`);
  },

  /** 退出登录 */
  async logout() {
    try { await request('POST', '/auth/logout'); } catch {}
    clearAuth();
  },

  /** 获取当前用户 */
  async me() {
    const data = await request('GET', '/auth/me');
    if (data.user) setStoredUser(data.user);
    return data;
  },

  /** 获取存储的 token */
  getTokens,

  /** 获取存储的用户 */
  getStoredUser,

  /** 清除认证 */
  clearAuth,

  /** 上传文件 */
  async upload(path, formData, opts = {}) {
    const url = path.startsWith('/api') ? path : BASE_URL + path;
    const tokens = getTokens();
    const headers = {};
    if (tokens.access_token) headers['Authorization'] = `Bearer ${tokens.access_token}`;
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: formData,
      credentials: 'include',
      ...opts,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data);
    return data?.data !== undefined ? data.data : data;
  },

  /** SSE 流式请求 */
  stream(path, { onMessage, onDone, onError, body, signal } = {}) {
    const url = path.startsWith('/api') ? path : BASE_URL + path;
    const controller = new AbortController();
    const tokens = getTokens();
    const headers = { 'Content-Type': 'application/json' };
    if (tokens.access_token) headers['Authorization'] = `Bearer ${tokens.access_token}`;

    async function run() {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          credentials: 'include',
          body: body ? JSON.stringify(body) : undefined,
          signal: signal || controller.signal,
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new ApiError(res.status, data);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop();
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try {
                const payload = JSON.parse(line.slice(6));
                onMessage?.(payload);
              } catch {}
            }
            if (line.startsWith('event: error')) {
              // 下一行是 data
            }
          }
        }
        onDone?.();
      } catch (e) {
        if (e.name !== 'AbortError') onError?.(e);
      }
    }
    run();
    return { abort: () => controller.abort() };
  },
};

export { ApiError, getTokens, setTokens, getStoredUser, setStoredUser, clearAuth };