/**
 * 夜航船 _worker.js
 * Cloudflare Pages Functions 单文件 Worker
 * 由 src/ 目录 51 个文件合并生成
 */

// ===== 全局常量与工具函数 =====

// ===== lib/validation.js =====
/**
 * 轻量请求校验工具
 */

async function readJSON(request) {
  try {
    const data = await request.json();
    if (data === null || typeof data !== 'object') throw new Error('not object');
    return data;
  } catch {
    throw err.invalidParams('请求体必须是合法 JSON');
  }
}

function requireStr(obj, field, { min = 1, max = 256 } = {}) {
  const v = obj[field];
  if (typeof v !== 'string' || v.trim().length < min) {
    throw err.invalidParams(`字段 ${field} 必填（至少 ${min} 字符）`);
  }
  if (v.length > max) throw err.tooLong(field);
  return v.trim();
}

function optStr(obj, field, { max = 4000 } = {}) {
  const v = obj[field];
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw err.invalidParams(`字段 ${field} 必须是字符串`);
  if (v.length > max) throw err.tooLong(field);
  return v;
}

function requireInt(obj, field, { min = -Infinity, max = Infinity } = {}) {
  const v = obj[field];
  if (typeof v !== 'number' || !Number.isInteger(v)) {
    throw err.invalidParams(`字段 ${field} 必须是整数`);
  }
  if (v < min || v > max) throw err.invalidParams(`字段 ${field} 超出范围 [${min}, ${max}]`);
  return v;
}

function requireEnum(obj, field, allowed) {
  const v = obj[field];
  if (typeof v !== 'string' || !allowed.includes(v)) {
    throw err.invalidParams(`字段 ${field} 必须是 ${allowed.join('/')} 之一`);
  }
  return v;
}

function requireDate(obj, field) {
  const v = requireStr(obj, field, { max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    throw err.invalidParams(`字段 ${field} 格式必须为 YYYY-MM-DD`);
  }
  const t = Date.parse(v);
  if (Number.isNaN(t)) throw err.invalidParams(`字段 ${field} 不是合法日期`);
  if (t > Date.now()) throw err.invalidParams(`字段 ${field} 不能是未来日期`);
  return v;
}

function requirePassword(obj, field = 'password') {
  const v = obj[field];
  if (typeof v !== 'string' || v.length < 8) throw err.weakPassword('密码至少 8 位');
  if (v.length > 128) throw err.weakPassword('密码不能超过 128 位');
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) {
    throw err.weakPassword('密码必须同时包含字母和数字');
  }
  return v;
}

function param(req, name) {
  const v = req.params?.[name];
  if (!v) throw err.invalidParams(`缺少路径参数 ${name}`);
  return v;
}


// ===== lib/response.js =====
/**
 * 统一 API 响应格式
 */
function ok(data = null, message = 'success') {
  return json({ code: 0, message, data }, 200);
}

function okPage(list, total, cursor = null, hasMore = false) {
  return json({
    code: 0,
    message: 'success',
    data: { list, total, cursor, has_more: hasMore },
  }, 200);
}

function fail(code, message, data = null, status = 400) {
  return json({ code, message, data }, status);
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Admin-Key',
      ...headers,
    },
  });
}

function preflight() {
  return new Response(null, { status: 204, headers: {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Admin-Key',
    'Access-Control-Max-Age': '86400',
  }});
}


// ===== lib/auth.js =====
/**
 * JWT 鉴权中间件 + 四级权限体系
 * 等级：1 普通成员 / 2 副管理员 / 3 管理员 / 4 最高管理者
 */

const PUBLIC_PATHS = [
  '/api/auth/register',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/registration-status',
  '/api/auth/approval-status',
];

function isPublicPath(path) {
  return PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + '/'));
}

/** 权限等级名称 */
const ROLE_NAMES = {
  1: '普通成员',
  2: '副管理员',
  3: '管理员',
  4: '最高管理者',
};

async function requireAuth(request, env, ctx) {
  const auth = request.headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) throw err.unauthorized();
  const token = m[1].trim();

  const { valid, expired, payload } = await verifyJWT(token, env.JWT_SECRET);
  if (!valid && expired) throw new AppError(40102, 'Token 已过期');
  if (!valid || !payload || !payload.uid) throw err.unauthorized();

  const issuedAt = payload.iat * 1000;
  const sess = await env.DB.prepare(
    `SELECT id FROM user_sessions
      WHERE user_id = ? AND is_active = 1 AND expires_at > ?
        AND created_at <= ?
      LIMIT 1`
  ).bind(payload.uid, Date.now(), issuedAt).first();
  if (!sess) throw err.unauthorized('会话已失效，请重新登录');

  const user = await env.DB.prepare(
    `SELECT id, username, nickname, avatar, bio, status, is_admin, role_level,
            account_status, approval_reason, reject_reason,
            is_banned, ban_reason, ban_until, content_clearance, age_verified,
            date_of_birth, locale, theme, font_size, density,
            notification_prefs, onboarding_done, created_at
       FROM users WHERE id = ?`
  ).bind(payload.uid).first();
  if (!user) throw err.userNotFound();

  // 封禁检查（含到期自动解封）
  if (user.is_banned) {
    const until = user.ban_until || 0;
    if (until === 0 || until > Date.now()) {
      throw new AppError(40104, `账号已被封禁${user.ban_reason ? '：' + user.ban_reason : ''}`);
    }
    await env.DB.prepare(
      'UPDATE users SET is_banned = 0, ban_reason = NULL, ban_until = NULL, updated_at = ? WHERE id = ?'
    ).bind(Date.now(), user.id).run();
    user.is_banned = 0;
  }

  // 审核状态检查（pending / rejected 不允许访问）
  const status = user.account_status || 'approved';
  if (status === 'pending') {
    throw new AppError(40306, '账号正在等待管理员审核');
  }
  if (status === 'rejected') {
    throw new AppError(40307, '注册申请已被拒绝，请重新提交申请');
  }

  ctx?.waitUntil?.(
    env.DB.prepare('UPDATE users SET last_seen_at = ?, status = ? WHERE id = ?')
      .bind(Date.now(), 'online', user.id).run().catch(() => {})
  );

  request.user = user;
  return user;
}

/** 要求最低权限等级（默认 3 = 管理员） */
async function requireRole(request, env, ctx, minLevel = 3) {
  const user = await requireAuth(request, env, ctx);
  const level = user.role_level || 1;
  if (level < minLevel) {
    throw err.forbidden(`需要 ${ROLE_NAMES[minLevel] || minLevel} 权限（当前：${ROLE_NAMES[level] || level}）`);
  }
  return user;
}

/** 兼容旧接口：要求管理员（等级 >= 3） */
async function requireAdmin(request, env, ctx) {
  return requireRole(request, env, ctx, 3);
}

/** 要求副管理员及以上（等级 >= 2） */
async function requireModerator(request, env, ctx) {
  return requireRole(request, env, ctx, 2);
}

/** 要求最高管理者（等级 = 4） */
async function requireSuperAdmin(request, env, ctx) {
  return requireRole(request, env, ctx, 4);
}

async function requireAdminKey(request, env) {
  const adminKey = request.headers.get('X-Admin-Key') || '';
  if (!adminKey) throw err.needAdminKey();
  const row = await env.DB.prepare(
    "SELECT value FROM system_settings WHERE key = 'admin_key'"
  ).first();
  if (!row || row.value !== adminKey) throw err.needAdminKey();
}

// ===== lib/errors.js =====
/**
 * 统一错误码定义与 AppError 异常类
 * 所有业务错误均抛出 AppError，由 errorHandler 中间件统一转为响应
 */

const ERROR_HTTP_STATUS = {
  40001: 400, 40002: 400, 40003: 400, 40004: 400,
  40101: 401, 40102: 401, 40103: 401, 40104: 403, 40105: 403,
  40301: 403, 40302: 403, 40303: 403, 40304: 403, 40305: 403,
  40401: 404, 40402: 404, 40403: 404, 40404: 404, 40405: 404,
  40901: 409, 42901: 429,
  50001: 500, 50002: 502, 50003: 504,
};

class AppError extends Error {
  constructor(code, message, data = null) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.data = data;
    this.status = ERROR_HTTP_STATUS[code] || 500;
  }
}

const err = {
  invalidParams: (msg = '参数校验失败') => new AppError(40001, msg),
  usernameTaken: () => new AppError(40002, '用户名已存在'),
  weakPassword: (msg = '密码强度不足') => new AppError(40003, msg),
  tooLong: (field) => new AppError(40004, `内容超长：${field}`),
  unauthorized: (msg = '未登录或 Token 无效') => new AppError(40101, msg),
  tokenExpired: () => new AppError(40102, 'Token 已过期'),
  wrongPassword: () => new AppError(40103, '密码错误'),
  banned: (reason = '') => new AppError(40104, `账号已被封禁${reason ? '：' + reason : ''}`),
  loginLimited: () => new AppError(40105, '登录尝试次数过多，请 15 分钟后再试'),
  forbidden: (msg = '无权限操作') => new AppError(40301, msg),
  notFriend: () => new AppError(40302, '非好友关系'),
  blocked: () => new AppError(40303, '已被拉黑'),
  clearanceInsufficient: (need, have) =>
    new AppError(40304, `内容分级不足：需要 level ${need}，当前 level ${have}`),
  needAdminKey: () => new AppError(40305, '需要管理员密钥'),
  notFound: (msg = '资源不存在') => new AppError(40401, msg),
  userNotFound: () => new AppError(40402, '用户不存在'),
  characterNotFound: () => new AppError(40403, '角色不存在'),
  conversationNotFound: () => new AppError(40404, '会话不存在'),
  messageNotFound: () => new AppError(40405, '消息不存在'),
  duplicate: (msg = '重复操作') => new AppError(40901, msg),
  rateLimited: (retryAfter = 60) =>
    new AppError(42901, `请求过于频繁，请 ${retryAfter} 秒后重试`, { retry_after: retryAfter }),
  internal: (msg = '服务器内部错误') => new AppError(50001, msg),
  aiFailed: (msg = 'AI 接口调用失败') => new AppError(50002, msg),
  aiTimeout: () => new AppError(50003, 'AI 接口超时'),
};


// ===== routes/drafts.js =====
/** 草稿模块（2 个接口） */

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

function registerDraftRoutes(router) {
  router.put('/api/conversations/:id/draft', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const body = await readJSON(request);
    const content = typeof body.content === 'string' ? body.content.slice(0, 8000) : '';
    const now = Date.now();
    if (!content.trim()) {
      await env.DB.prepare('DELETE FROM drafts WHERE user_id = ? AND conversation_id = ?').bind(user.id, id).run();
      return ok({ content: '' }, '草稿已清除');
    }
    const exist = await env.DB.prepare(
      'SELECT 1 AS x FROM drafts WHERE user_id = ? AND conversation_id = ?'
    ).bind(user.id, id).first();
    if (exist) {
      await env.DB.prepare('UPDATE drafts SET content = ?, updated_at = ? WHERE user_id = ? AND conversation_id = ?')
        .bind(content, now, user.id, id).run();
    } else {
      await env.DB.prepare('INSERT INTO drafts (user_id, conversation_id, content, updated_at) VALUES (?, ?, ?, ?)')
        .bind(user.id, id, content, now).run();
    }
    return ok({ content, updated_at: now }, '草稿已保存');
  });

  router.get('/api/conversations/:id/draft', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const row = await env.DB.prepare(
      'SELECT content, updated_at FROM drafts WHERE user_id = ? AND conversation_id = ?'
    ).bind(user.id, id).first();
    return ok({ content: row?.content || '', updated_at: row?.updated_at || null });
  });
}


// ===== lib/audit.js =====
/**
 * 审计日志写入
 */

async function writeAudit(env, { actorId = null, action, targetType = null, targetId = null, detail = {}, request = null }) {
  try {
    await env.DB.prepare(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, detail, ip, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      newId('aud'),
      actorId,
      action,
      targetType,
      targetId,
      JSON.stringify(detail),
      request?.headers?.get('CF-Connecting-IP') || null,
      request?.headers?.get('User-Agent') || null,
      Date.now()
    ).run();
  } catch { /* 审计失败静默 */ }
}


// ===== lib/crypto.js =====
/**
 * 加密与 Token 工具（Web Crypto API）
 * - PBKDF2 密码哈希（100,000 次迭代 / SHA-256 / 16 字节盐）
 * - JWT HS256 签发与验证（Access 2h / Refresh 30d）
 * - SHA-256 哈希（Token 撤销、密钥存储）
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

function randomHex(bytes = 16) {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newId(prefix = '') {
  const ts = Date.now().toString(36);
  const rand = randomHex(8);
  return prefix ? `${prefix}_${ts}${rand}` : `${ts}${rand}`;
}

/** PBKDF2 密码哈希：返回 { hash, salt }（均为 hex） */
async function hashPassword(password, saltHex = null) {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const saltHexOut = bytesToHex(salt);
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key, 256
  );
  return { hash: bytesToHex(new Uint8Array(bits)), salt: saltHexOut };
}

/** 校验密码 */
async function verifyPassword(password, saltHex, expectedHash) {
  const { hash } = await hashPassword(password, saltHex);
  return timingSafeEqual(hash, expectedHash);
}

/** SHA-256 哈希 → hex */
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return bytesToHex(new Uint8Array(digest));
}

/** 恒定时间字符串比较 */
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- JWT HS256 ----------

function b64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function getSignKey(secret) {
  const keyData = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  return crypto.subtle.importKey('raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function signJWT(payload, secret, expireSeconds) {
  const header = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const now = Math.floor(Date.now() / 1000);
  const body = b64url(enc.encode(JSON.stringify({ ...payload, iat: now, exp: now + expireSeconds })));
  const key = await getSignKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(new Uint8Array(sig))}`;
}

async function verifyJWT(token, secret) {
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, expired: false, payload: null };
  const [header, body, sig] = parts;
  try {
    const key = await getSignKey(secret);
    const sigBytes = b64urlDecode(sig);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(`${header}.${body}`));
    if (!valid) return { valid: false, expired: false, payload: null };
    const payload = JSON.parse(dec.decode(b64urlDecode(body)));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) return { valid: false, expired: true, payload };
    return { valid: true, expired: false, payload };
  } catch {
    return { valid: false, expired: false, payload: null };
  }
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

// ---------- API Key 加密存储 ----------

const SECRET_KEY_CACHE = new Map();

/** 获取加密密钥（从 env 或派生） */
async function getSecretKey(env) {
  const secret = env.ENCRYPTION_KEY || env.JWT_SECRET || 'yehangchuan-default-key';
  if (SECRET_KEY_CACHE.has(secret)) return SECRET_KEY_CACHE.get(secret);
  
  const keyData = await crypto.subtle.digest('SHA-256', enc.encode(secret));
  const key = await crypto.subtle.importKey(
    'raw', keyData, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']
  );
  SECRET_KEY_CACHE.set(secret, key);
  return key;
}

/** 加密 API Key（AES-256-GCM） */
async function encryptSecret(env, plaintext) {
  if (!plaintext) return null;
  const key = await getSecretKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(plaintext)
  );
  // 格式：iv(hex) : ciphertext(hex)
  return `${bytesToHex(iv)}:${bytesToHex(new Uint8Array(encrypted))}`;
}

/** 解密 API Key */
async function decryptSecret(env, encrypted) {
  if (!encrypted) return null;
  try {
    const [ivHex, dataHex] = encrypted.split(':');
    if (!ivHex || !dataHex) return encrypted; // 兼容未加密的旧数据
    const key = await getSecretKey(env);
    const iv = hexToBytes(ivHex);
    const data = hexToBytes(dataHex);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      data
    );
    return dec.decode(decrypted);
  } catch {
    return encrypted; // 解密失败返回原值
  }
}


// ===== routes/socialEx.js =====
/**
 * 消息与互动 + 社交增强路由 v5.1
 * C1-C10 消息互动 / D1-D10 社交增强
 */

function jSafe(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

// ========== C1-C5 图片/语音/戳一戳/表情包/悄悄话 ==========
function registerMessageEnhanceRoutes(router) {

  // POST /api/conversations/:id/messages/image - 图片消息
  router.post('/api/conversations/:id/messages/image', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const body = await readJSON(request);
    const url = requireStr(body, 'url', { min: 1, max: 500 });
    const caption = optStr(body, 'caption', { max: 500 });

    const now = Date.now();
    const msgId = newId('msg');
    const displayName = user.nickname || user.username;

    await env.DB.prepare(
      `INSERT INTO messages
         (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
          sender_avatar_snapshot, content, content_type, metadata, created_at, updated_at)
       VALUES (?, ?, 'user', ?, ?, ?, ?, 'image', ?, ?, ?)`
    ).bind(
      msgId, id, user.id, displayName, user.avatar,
      caption || url, JSON.stringify({ image_url: url, caption }), now, now
    ).run();

    await env.DB.prepare(
      `UPDATE conversations SET last_message_at = ?, last_message_preview = '[图片]',
              message_count = message_count + 1 WHERE id = ?`
    ).bind(now, id).run();

    const created = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(msgId).first();
    return ok({ message: created }, '图片已发送');
  });

  // POST /api/conversations/:id/messages/voice - 语音消息
  router.post('/api/conversations/:id/messages/voice', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const body = await readJSON(request);
    const audioUrl = requireStr(body, 'audio_url', { min: 1, max: 500 });
    const duration = body.duration !== undefined ? Math.max(1, Math.min(600, body.duration)) : 0;

    const now = Date.now();
    const msgId = newId('msg');
    await env.DB.prepare(
      `INSERT INTO messages
         (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
          sender_avatar_snapshot, content, content_type, metadata, created_at, updated_at)
       VALUES (?, ?, 'user', ?, ?, ?, ?, 'voice', ?, ?, ?)`
    ).bind(
      msgId, id, user.id, user.nickname || user.username, user.avatar,
      '[语音]', JSON.stringify({ audio_url: audioUrl, duration }), now, now
    ).run();

    await env.DB.prepare(
      `UPDATE conversations SET last_message_at = ?, last_message_preview = '[语音]',
              message_count = message_count + 1 WHERE id = ?`
    ).bind(now, id).run();

    const created = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(msgId).first();
    return ok({ message: created }, '语音已发送');
  });

  // POST /api/messages/:id/poke - 戳一戳
  router.post('/api/messages/:id/poke', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);

    const now = Date.now();
    const pokeId = newId('msg');
    const target = msg.sender_name_snapshot || '对方';
    await env.DB.prepare(
      `INSERT INTO messages
         (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
          sender_avatar_snapshot, content, content_type, metadata, created_at, updated_at)
       VALUES (?, ?, 'user', ?, ?, ?, ?, 'system', ?, ?, ?)`
    ).bind(
      pokeId, msg.conversation_id, user.id, user.nickname || user.username, user.avatar,
      `戳了戳 ${target}`, JSON.stringify({ poke: true, target: msg.sender_id }), now, now
    ).run();

    const created = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(pokeId).first();
    return ok({ message: created }, '已戳一戳');
  });

  // POST /api/stickers - 上传表情包
  router.post('/api/stickers', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const url = requireStr(body, 'url', { min: 1, max: 500 });
    const name = optStr(body, 'name', { max: 50 }) || '表情';
    const category = optStr(body, 'category', { max: 30 }) || '默认';

    const stickerId = newId('stk');
    await env.DB.prepare(
      `INSERT INTO user_stickers (id, user_id, url, name, category, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(stickerId, user.id, url, name, category, Date.now()).run();

    return ok({ sticker_id: stickerId, url, name }, '表情包已添加');
  });

  // GET /api/stickers - 我的表情包
  router.get('/api/stickers', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM user_stickers WHERE user_id = ? ORDER BY created_at DESC LIMIT 200'
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // DELETE /api/stickers/:id
  router.delete('/api/stickers/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const sid = param(request, 'id');
    await env.DB.prepare('DELETE FROM user_stickers WHERE id = ? AND user_id = ?').bind(sid, user.id).run();
    return ok(null, '已删除');
  });

  // POST /api/conversations/:id/messages/whisper - 悄悄话
  router.post('/api/conversations/:id/messages/whisper', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv } = await requireMember(env, user, id);

    const body = await readJSON(request);
    const content = requireStr(body, 'content', { min: 1, max: 4000 });
    const targetId = requireStr(body, 'target_id', { max: 64 });

    // 校验目标是成员
    const targetMember = await env.DB.prepare(
      `SELECT 1 AS x FROM conversation_members WHERE conversation_id = ? AND member_id = ? AND left_at IS NULL`
    ).bind(id, targetId).first();
    if (!targetMember) throw err.invalidParams('目标不是会话成员');

    const now = Date.now();
    const msgId = newId('msg');
    await env.DB.prepare(
      `INSERT INTO messages
         (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
          sender_avatar_snapshot, content, content_type, metadata, created_at, updated_at)
       VALUES (?, ?, 'user', ?, ?, ?, ?, 'text', ?, ?, ?)`
    ).bind(
      msgId, id, user.id, user.nickname || user.username, user.avatar,
      content, JSON.stringify({ whisper: true, visible_to: [user.id, targetId] }), now, now
    ).run();

    const created = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(msgId).first();
    return ok({ message: created }, '悄悄话已发送');
  });
}

// ========== C6-C10 消息提醒/日历/背景/气泡/待办 ==========
function registerMessageToolsRoutes(router) {

  // POST /api/messages/:id/remind - 设置消息提醒
  router.post('/api/messages/:id/remind', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);

    const body = await readJSON(request);
    const minutes = requireInt(body, 'minutes', { min: 1, min_val: 1, max: 10080 });
    const remindAt = Date.now() + minutes * 60000;
    const remindId = newId('rem');

    await env.DB.prepare(
      `INSERT INTO message_reminders (id, user_id, message_id, conversation_id, remind_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(remindId, user.id, mid, msg.conversation_id, remindAt, Date.now()).run();

    return ok({ reminder_id: remindId, remind_at: remindAt }, `将在 ${minutes} 分钟后提醒`);
  });

  // GET /api/reminders - 我的提醒
  router.get('/api/reminders', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT r.*, m.content AS message_content, m.sender_name_snapshot
         FROM message_reminders r LEFT JOIN messages m ON m.id = r.message_id
        WHERE r.user_id = ? AND r.remind_at > ? ORDER BY r.remind_at ASC LIMIT 50`
    ).bind(user.id, Date.now() - 60000).all();
    return ok({ list: results || [] });
  });

  // DELETE /api/reminders/:id
  router.delete('/api/reminders/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const rid = param(request, 'id');
    await env.DB.prepare('DELETE FROM message_reminders WHERE id = ? AND user_id = ?').bind(rid, user.id).run();
    return ok(null, '提醒已删除');
  });

  // GET /api/conversations/:id/messages/calendar - 按日期查看消息
  router.get('/api/conversations/:id/messages/calendar', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const url = new URL(request.url);
    const date = url.searchParams.get('date'); // YYYY-MM-DD
    if (!date) throw err.invalidParams('缺少 date 参数');

    const { results } = await env.DB.prepare(
      `SELECT id, sender_type, sender_name_snapshot, content, content_type, created_at
         FROM messages
        WHERE conversation_id = ? AND is_deleted = 0
          AND date(created_at / 1000, 'unixepoch') = ?
        ORDER BY created_at ASC LIMIT 200`
    ).bind(id, date).all();

    return ok({ date, list: results || [] });
  });

  // GET /api/conversations/:id/messages/dates - 有消息的日期列表
  router.get('/api/conversations/:id/messages/dates', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT DISTINCT date(created_at / 1000, 'unixepoch') AS date, COUNT(*) AS count
         FROM messages WHERE conversation_id = ? AND is_deleted = 0
        GROUP BY date ORDER BY date DESC LIMIT 90`
    ).bind(id).all();

    return ok({ dates: results || [] });
  });

  // PUT /api/conversations/:id/background - 聊天背景
  router.put('/api/conversations/:id/background', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const body = await readJSON(request);
    const type = body.type !== undefined ? requireEnum(body, 'type', ['color', 'gradient', 'image', 'none']) : 'none';
    const value = optStr(body, 'value', { max: 500 });
    const opacity = body.opacity !== undefined ? Math.max(0, Math.min(1, body.opacity)) : 1;

    const settings = await env.DB.prepare(
      'SELECT id FROM conversation_settings WHERE conversation_id = ?'
    ).bind(id).first();
    const now = Date.now();

    // 存到 conversation_settings 的 metadata（如果存在该字段，否则存独立表）
    if (settings) {
      await env.DB.prepare(
        `UPDATE conversation_settings SET updated_at = ? WHERE conversation_id = ?`
      ).bind(now, id).run();
    }
    // 用 user_preferences 存每个用户的背景偏好
    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, `bg:${id}`, JSON.stringify({ type, value, opacity }), now).run();

    return ok({ type, value, opacity }, '背景已设置');
  });

  // GET /api/conversations/:id/background
  router.get('/api/conversations/:id/background', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, `bg:${id}`).first();
    return ok({ background: pref ? jSafe(pref.value, null) : null });
  });

  // PUT /api/users/bubble-style - 消息气泡自定义
  router.put('/api/users/bubble-style', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const style = {
      user_color: optStr(body, 'user_color', { max: 20 }),
      ai_color: optStr(body, 'ai_color', { max: 20 }),
      radius: body.radius !== undefined ? Math.max(0, Math.min(32, body.radius)) : null,
      font_size: body.font_size !== undefined ? Math.max(10, Math.max(24, body.font_size)) : null,
    };
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, 'bubble_style', ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, JSON.stringify(style), now).run();
    return ok({ style }, '气泡样式已保存');
  });

  // GET /api/users/bubble-style
  router.get('/api/users/bubble-style', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'bubble_style').first();
    return ok({ style: pref ? jSafe(pref.value, {}) : {} });
  });

  // POST /api/messages/:id/todo - 标记待办
  router.post('/api/messages/:id/todo', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);

    const body = await readJSON(request).catch(() => ({}));
    const done = !!body.done;
    const meta = jSafe(msg.metadata, {});
    meta.todo = done;
    await env.DB.prepare(
      'UPDATE messages SET metadata = ?, updated_at = ? WHERE id = ?'
    ).bind(JSON.stringify(meta), Date.now(), mid).run();

    return ok({ todo: done }, done ? '已标记待办' : '已取消待办');
  });

  // GET /api/todos - 我的待办列表
  router.get('/api/todos', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT m.id, m.content, m.conversation_id, m.created_at, c.name AS conv_name
         FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE m.sender_id = ? AND json_extract(m.metadata, '$.todo') = 1
          AND m.is_deleted = 0
        ORDER BY m.created_at DESC LIMIT 100`
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });
}

// ========== D1-D5 动态/个人主页/排行/邀请码/在线状态 ==========
function registerSocialRoutes(router) {

  // POST /api/posts - 发布动态
  router.post('/api/posts', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const content = requireStr(body, 'content', { min: 1, max: 2000 });
    const images = Array.isArray(body.images) ? body.images.filter((x) => typeof x === 'string').slice(0, 9) : [];

    const postId = newId('pst');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO user_posts (id, author_id, content, images, like_count, comment_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 0, ?, ?)`
    ).bind(postId, user.id, content, JSON.stringify(images), now, now).run();

    const created = await env.DB.prepare('SELECT * FROM user_posts WHERE id = ?').bind(postId).first();
    return ok({ post: created }, '动态已发布');
  });

  // GET /api/posts/feed - 动态流（好友+自己）
  router.get('/api/posts/feed', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));

    const { results } = await env.DB.prepare(
      `SELECT p.*, u.nickname AS author_name, u.avatar AS author_avatar
         FROM user_posts p LEFT JOIN users u ON u.id = p.author_id
        WHERE p.author_id = ?
           OR p.author_id IN (
             SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
             FROM friendships WHERE status = 'accepted'
               AND (requester_id = ? OR addressee_id = ?)
           )
        ORDER BY p.created_at DESC LIMIT ? OFFSET ?`
    ).bind(user.id, user.id, user.id, user.id, size, (page - 1) * size).all();

    const total = (await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM user_posts WHERE author_id = ?`
    ).bind(user.id).first())?.c || 0;

    // 加载我的点赞状态
    const ids = (results || []).map((p) => p.id);
    let likedSet = new Set();
    if (ids.length) {
      const ph = ids.map(() => '?').join(',');
      const { results: likes } = await env.DB.prepare(
        `SELECT post_id FROM post_likes WHERE post_id IN (${ph}) AND user_id = ?`
      ).bind(...ids, user.id).all();
      likedSet = new Set((likes || []).map((l) => l.post_id));
    }

    const list = (results || []).map((p) => ({
      ...p,
      images: jSafe(p.images, []),
      liked: likedSet.has(p.id),
    }));
    return okPage(list, Math.max(total, list.length), null, page * size < (total || list.length));
  });

  // POST /api/posts/:id/like - 点赞/取消
  router.post('/api/posts/:id/like', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pid = param(request, 'id');
    const post = await env.DB.prepare('SELECT * FROM user_posts WHERE id = ?').bind(pid).first();
    if (!post) throw err.notFound('动态不存在');

    const existing = await env.DB.prepare(
      'SELECT id FROM post_likes WHERE post_id = ? AND user_id = ?'
    ).bind(pid, user.id).first();

    if (existing) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM post_likes WHERE id = ?').bind(existing.id),
        env.DB.prepare('UPDATE user_posts SET like_count = MAX(0, like_count - 1) WHERE id = ?').bind(pid),
      ]);
      return ok({ liked: false, like_count: post.like_count - 1 }, '已取消点赞');
    }
    await env.DB.batch([
      env.DB.prepare('INSERT INTO post_likes (id, post_id, user_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(newId('lik'), pid, user.id, Date.now()),
      env.DB.prepare('UPDATE user_posts SET like_count = like_count + 1 WHERE id = ?').bind(pid),
    ]);
    return ok({ liked: true, like_count: post.like_count + 1 }, '已点赞');
  });

  // POST /api/posts/:id/comments - 评论
  router.post('/api/posts/:id/comments', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pid = param(request, 'id');
    const post = await env.DB.prepare('SELECT * FROM user_posts WHERE id = ?').bind(pid).first();
    if (!post) throw err.notFound('动态不存在');

    const body = await readJSON(request);
    const content = requireStr(body, 'content', { min: 1, max: 500 });
    const commentId = newId('cmt');

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO post_comments (id, post_id, author_id, content, created_at) VALUES (?, ?, ?, ?, ?)`
      ).bind(commentId, pid, user.id, content, Date.now()),
      env.DB.prepare('UPDATE user_posts SET comment_count = comment_count + 1 WHERE id = ?').bind(pid),
    ]);

    const created = await env.DB.prepare(
      `SELECT pc.*, u.nickname AS author_name, u.avatar AS author_avatar
         FROM post_comments pc LEFT JOIN users u ON u.id = pc.author_id WHERE pc.id = ?`
    ).bind(commentId).first();
    return ok({ comment: created }, '评论已发布');
  });

  // GET /api/posts/:id/comments - 评论列表
  router.get('/api/posts/:id/comments', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const pid = param(request, 'id');
    const { results } = await env.DB.prepare(
      `SELECT pc.*, u.nickname AS author_name, u.avatar AS author_avatar
         FROM post_comments pc LEFT JOIN users u ON u.id = pc.author_id
        WHERE pc.post_id = ? ORDER BY pc.created_at ASC LIMIT 100`
    ).bind(pid).all();
    return ok({ list: results || [] });
  });

  // DELETE /api/posts/:id
  router.delete('/api/posts/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pid = param(request, 'id');
    const post = await env.DB.prepare('SELECT * FROM user_posts WHERE id = ?').bind(pid).first();
    if (!post) throw err.notFound('动态不存在');
    if (post.author_id !== user.id && user.role_level < 3) throw err.forbidden('只有作者可以删除');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM post_comments WHERE post_id = ?').bind(pid),
      env.DB.prepare('DELETE FROM post_likes WHERE post_id = ?').bind(pid),
      env.DB.prepare('DELETE FROM user_posts WHERE id = ?').bind(pid),
    ]);
    return ok(null, '动态已删除');
  });

  // GET /api/users/:id/profile - 个人主页
  router.get('/api/users/:id/profile', async (request, env, ctx) => {
    const viewer = await requireAuth(request, env, ctx);
    const uid = param(request, 'id');
    const target = await env.DB.prepare(
      `SELECT id, username, nickname, avatar, banner, bio, created_at, role_level,
              (SELECT COUNT(*) FROM characters WHERE creator_id = users.id AND is_archived = 0) AS char_count,
              (SELECT COUNT(*) FROM user_posts WHERE author_id = users.id) AS post_count
         FROM users WHERE id = ?`
    ).bind(uid).first();
    if (!target) throw err.userNotFound();

    // 成就徽章
    const { results: badges } = await env.DB.prepare(
      `SELECT achievement_key, unlocked_at FROM user_achievements WHERE user_id = ?`
    ).bind(uid).all();

    // 活跃度（近30天）
    const active = await env.DB.prepare(
      `SELECT COUNT(DISTINCT date) AS c FROM usage_stats WHERE user_id = ? AND date >= ?`
    ).bind(uid, new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)).first();

    return ok({
      profile: target,
      badges: badges || [],
      stats: {
        characters: target.char_count || 0,
        posts: target.post_count || 0,
        active_days_30d: active?.c || 0,
      },
    });
  });

  // GET /api/leaderboard - 排行榜
  router.get('/api/leaderboard', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const type = url.searchParams.get('type') || 'messages'; // messages|characters|affection|points

    let sql = '';
    if (type === 'messages') {
      sql = `SELECT u.id, u.nickname, u.avatar, COUNT(m.id) AS score
               FROM users u JOIN messages m ON m.sender_id = u.id AND m.sender_type = 'user'
              GROUP BY u.id ORDER BY score DESC LIMIT 20`;
    } else if (type === 'characters') {
      sql = `SELECT u.id, u.nickname, u.avatar, COUNT(c.id) AS score
               FROM users u JOIN characters c ON c.creator_id = u.id AND c.is_archived = 0
              GROUP BY u.id ORDER BY score DESC LIMIT 20`;
    } else if (type === 'points') {
      sql = `SELECT u.id, u.nickname, u.avatar, COALESCE(SUM(e.points), 0) AS score
               FROM users u LEFT JOIN point_transactions e ON e.user_id = u.id
              GROUP BY u.id ORDER BY score DESC LIMIT 20`;
    } else {
      sql = `SELECT u.id, u.nickname, u.avatar, COALESCE(SUM(cr.value), 0) AS score
               FROM users u LEFT JOIN character_relationships cr ON cr.user_id = u.id
              GROUP BY u.id ORDER BY score DESC LIMIT 20`;
    }

    const { results } = await env.DB.prepare(sql).all();
    return ok({ type, list: results || [] });
  });

  // POST /api/invite-codes - 生成邀请码
  router.post('/api/invite-codes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request).catch(() => ({}));
    const maxUses = body.max_uses !== undefined ? Math.max(1, Math.min(100, body.max_uses)) : 1;
    const expiresDays = body.expires_days !== undefined ? Math.max(1, Math.min(365, body.expires_days)) : 30;

    const code = newId('inv').replace('inv_', '').toUpperCase().slice(0, 8);
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO invite_codes (id, code, creator_id, max_uses, used_count, expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    ).bind(newId('ivc'), code, user.id, maxUses, now + expiresDays * 86400000, now).run();

    return ok({ code, max_uses: maxUses, expires_days: expiresDays }, '邀请码已生成');
  });

  // GET /api/invite-codes - 我的邀请码
  router.get('/api/invite-codes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM invite_codes WHERE creator_id = ? ORDER BY created_at DESC LIMIT 50'
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // GET /api/invite-codes/:code/validate - 验证邀请码（注册时用）
  router.get('/api/invite-codes/:code/validate', async (request, env, ctx) => {
    const code = param(request, 'code').toUpperCase();
    const inv = await env.DB.prepare('SELECT * FROM invite_codes WHERE code = ?').bind(code).first();
    if (!inv) return ok({ valid: false, reason: '邀请码不存在' });
    if (inv.expires_at < Date.now()) return ok({ valid: false, reason: '邀请码已过期' });
    if (inv.used_count >= inv.max_uses) return ok({ valid: false, reason: '邀请码已用完' });
    return ok({ valid: true, skip_approval: true, creator: inv.creator_id }, '邀请码有效');
  });

  // PUT /api/users/:id/status - 在线状态详情
  router.put('/api/users/:id/status', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const uid = param(request, 'id');
    if (uid !== user.id) throw err.forbidden('只能修改自己的状态');

    const body = await readJSON(request);
    const status = optStr(body, 'status', { max: 100 }) || 'online';
    const detail = optStr(body, 'detail', { max: 100 });

    await env.DB.prepare(
      'UPDATE users SET status = ?, custom_status = ?, updated_at = ? WHERE id = ?'
    ).bind(status, detail, Date.now(), user.id).run();

    return ok({ status, detail }, '状态已更新');
  });
}

// ========== D6-D10 备注/分组/私密空间/生日/在线列表 ==========
function registerFriendEnhanceRoutes(router) {

  // PUT /api/friends/:id/remark - 好友备注
  router.put('/api/friends/:id/remark', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const fid = param(request, 'id');
    const body = await readJSON(request);
    const remark = optStr(body, 'remark', { max: 50 });

    const friendship = await env.DB.prepare(
      `SELECT * FROM friendships WHERE status = 'accepted'
        AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`
    ).bind(user.id, fid, fid, user.id).first();
    if (!friendship) throw err.notFriend();

    // 存到 user_preferences
    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, `remark:${fid}`, JSON.stringify({ remark }), Date.now()).run();

    return ok({ remark }, '备注已保存');
  });

  // GET /api/friends/:id/remark
  router.get('/api/friends/:id/remark', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const fid = param(request, 'id');
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, `remark:${fid}`).first();
    return ok({ remark: pref ? jSafe(pref.value, {}).remark || null : null });
  });

  // GET /api/friend-groups - 好友分组
  router.get('/api/friend-groups', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'friend_groups').first();
    return ok({ groups: pref ? jSafe(pref.value, []) : [] });
  });

  // PUT /api/friend-groups - 保存好友分组
  router.put('/api/friend-groups', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const groups = Array.isArray(body.groups) ? body.groups.slice(0, 20) : [];
    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, 'friend_groups', ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, JSON.stringify(groups), Date.now()).run();
    return ok({ groups }, '分组已保存');
  });

  // PUT /api/users/visibility - 私密空间设置
  router.put('/api/users/visibility', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const settings = {
      profile_visibility: body.profile_visibility !== undefined
        ? requireEnum(body, 'profile_visibility', ['public', 'friends', 'private']) : null,
      posts_visibility: body.posts_visibility !== undefined
        ? requireEnum(body, 'posts_visibility', ['public', 'friends', 'private']) : null,
      characters_visibility: body.characters_visibility !== undefined
        ? requireEnum(body, 'characters_visibility', ['public', 'friends', 'private']) : null,
    };
    const cleaned = Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== null));
    if (Object.keys(cleaned).length === 0) throw err.invalidParams('没有需要修改的字段');

    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, 'visibility', ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, JSON.stringify(cleaned), Date.now()).run();
    return ok({ settings: cleaned }, '可见性已更新');
  });

  // GET /api/users/visibility
  router.get('/api/users/visibility', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'visibility').first();
    return ok({ settings: pref ? jSafe(pref.value, {}) : {} });
  });

  // PUT /api/users/birthday - 设置生日
  router.put('/api/users/birthday', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const birthday = requireStr(body, 'birthday', { min: 8, max: 10 }); // YYYY-MM-DD
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) throw err.invalidParams('日期格式 YYYY-MM-DD');

    await env.DB.prepare(
      'UPDATE users SET date_of_birth = ?, updated_at = ? WHERE id = ?'
    ).bind(birthday, Date.now(), user.id).run();
    return ok({ birthday }, '生日已设置');
  });

  // GET /api/friends/birthdays - 好友生日提醒
  router.get('/api/friends/birthdays', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const today = new Date();
    const mmdd = `${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const { results } = await env.DB.prepare(
      `SELECT u.id, u.nickname, u.avatar, u.date_of_birth
         FROM users u
        WHERE u.id IN (
          SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
          FROM friendships WHERE status = 'accepted'
            AND (requester_id = ? OR addressee_id = ?)
        )
          AND u.date_of_birth IS NOT NULL
          AND substr(u.date_of_birth, 6, 5) = ?`
    ).bind(user.id, user.id, user.id, mmdd).all();

    return ok({ today_birthdays: results || [], date: mmdd });
  });

  // GET /api/conversations/:id/online - 在线成员
  router.get('/api/conversations/:id/online', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT cm.member_id, cm.member_type, cm.nickname_in_chat, u.nickname, u.avatar, u.status, u.custom_status
         FROM conversation_members cm
         LEFT JOIN users u ON u.id = cm.member_id AND cm.member_type = 'user'
        WHERE cm.conversation_id = ? AND cm.left_at IS NULL
        ORDER BY cm.joined_at ASC`
    ).bind(id).all();

    const members = (results || []).map((m) => ({
      member_id: m.member_id,
      member_type: m.member_type,
      name: m.member_type === 'character' ? m.nickname_in_chat : (m.nickname || '用户'),
      avatar: m.avatar,
      online: m.member_type === 'character' ? true : (m.status === 'online'),
      status: m.status || 'online',
      detail: m.custom_status || null,
    }));

    return ok({ members, online_count: members.filter((m) => m.online).length });
  });
}

// ========== 注册全部 ==========
function registerSocialExRoutes(router) {
  registerMessageEnhanceRoutes(router);
  registerMessageToolsRoutes(router);
  registerSocialRoutes(router);
  registerFriendEnhanceRoutes(router);
}


// ===== lib/content.js =====
/**
 * 三级内容门控系统（规格书 5.1）
 */

const RATING_LEVEL = { safe: 0, mild: 1, mature: 2, explicit: 2 };
const RATING_ORDER = ['safe', 'mild', 'mature', 'explicit'];

function calcAge(dateOfBirth) {
  const dob = new Date(dateOfBirth + 'T00:00:00Z');
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

function clearanceByAge(dateOfBirth) {
  return calcAge(dateOfBirth) >= 18 ? 1 : 0;
}

async function ensureClearance(env, user, requiredRating, targetType = null, targetId = null) {
  const need = RATING_LEVEL[requiredRating] ?? 0;
  if (user.content_clearance >= need) return true;

  try {
    await env.DB.prepare(
      `INSERT INTO content_filter_logs
         (id, user_id, action, target_type, target_id, required_clearance, user_clearance, created_at)
       VALUES (?, ?, 'deny', ?, ?, ?, ?, ?)`
    ).bind(
      `cfl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      user.id, targetType, targetId, need, user.content_clearance, Date.now()
    ).run();
  } catch { /* 日志失败不阻断主流程 */ }

  throw err.clearanceInsufficient(need, user.content_clearance);
}

function clearanceFilterSql(clearance) {
  if (clearance >= 2) return { sql: '', params: [] };
  if (clearance === 1) return { sql: " AND content_rating IN ('safe','mild')", params: [] };
  return { sql: " AND content_rating = 'safe'", params: [] };
}


// ===== lib/promptBuilder.js =====
/**
 * 上下文拼接引擎 v4.0（规格书 5.4）
 * 变更：
 * 1. 世界观优先级：群组世界观 > 角色世界观
 * 2. 宏替换：{{char}} / {{user}} / {{char:*}} / {{worldview}} / {{scenario}}
 * 3. 角色描述扩展字段全部拼入
 */

const RATING_TEXT = {
  safe: 'safe（安全：日常、校园、职场、轻喜剧）',
  mild: 'mild（轻度：轻度打斗、轻度暗示、恐怖氛围）',
  mature: 'mature（成熟：明确暴力、浪漫亲密、黑暗主题）',
  explicit: 'explicit（限制级：无删减成人内容）',
};

const LEVEL_RULES = [
  { key: 'hostile', label: '敌对', min: -Infinity, max: -50, hint: '攻击性、拒绝合作' },
  { key: 'cold', label: '冷淡', min: -49, max: -10, hint: '疏离、简短回应' },
  { key: 'normal', label: '普通', min: -9, max: 19, hint: '正常交流' },
  { key: 'friendly', label: '友好', min: 20, max: 49, hint: '温和、关心对方' },
  { key: 'intimate', label: '亲密', min: 50, max: 79, hint: '撒娇、依赖对方' },
  { key: 'devoted', label: '挚爱', min: 80, max: Infinity, hint: '极度亲密、无条件信任' },
];

function levelOf(favorability) {
  return LEVEL_RULES.find((r) => favorability >= r.min && favorability <= r.max)
    || LEVEL_RULES[2];
}

function estimateTokens(text) {
  if (!text) return 0;
  const cjk = (text.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g) || []).length;
  const words = (text.replace(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
  return Math.ceil(cjk + words * 1.3);
}

function safeArr(v) {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; }
  catch { return []; }
}

function fmtTime(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 宏替换引擎
 * 支持：{{char}} {{user}} {{char:name}} {{worldview}} {{scenario}} {{persona}}
 */
function expandMacros(text, ctx = {}) {
  if (!text) return text;
  let out = String(text);

  // {{char}} —— 当前说话角色名
  out = out.replace(/\{\{\s*char\s*\}\}/g, ctx.charName || '角色');
  // {{user}} —— 用户昵称
  out = out.replace(/\{\{\s*user\s*\}\}/g, ctx.userName || '你');
  // {{char:xxx}} —— 指定角色名
  out = out.replace(/\{\{\s*char:\s*([^}]+?)\s*\}\}/g, (_, name) => {
    const found = (ctx.allCharacters || []).find((c) =>
      c.name === name || c.name.toLowerCase() === name.toLowerCase());
    return found ? found.name : name;
  });
  // {{worldview}} —— 世界观（群组优先）
  out = out.replace(/\{\{\s*worldview\s*\}\}/g, ctx.worldview || '');
  // {{scenario}} —— 场景
  out = out.replace(/\{\{\s*scenario\s*\}\}/g, ctx.scenario || '');
  // {{persona}} —— 用户人设
  out = out.replace(/\{\{\s*persona\s*\}\}/g, ctx.persona || '');
  // {{rel:xxx}} —— 关系等级
  out = out.replace(/\{\{\s*rel\s*\}\}/g, ctx.relLevel || '普通');

  return out;
}

/**
 * 构建角色设定块（含世界观优先级逻辑）
 */
function buildCharacterBlock(char, groupWorldview, userName, allCharacters) {
  const parts = [`=== 角色名：${char.name} ===`];

  // 基础人设
  if (char.desc) parts.push(char.desc);
  // 性格细节
  if (char.personality) parts.push(`性格：${char.personality}`);
  if (char.personality_detail) parts.push(`性格细节：${char.personality_detail}`);
  // 文风
  if (char.style) parts.push(`文风：${char.style}`);
  // 场景设定
  if (char.scenario) parts.push(`场景设定：${char.scenario}`);
  // 外貌细节
  if (char.appearance_detail) parts.push(`外貌：${char.appearance_detail}`);
  // 背景故事
  if (char.background_story) parts.push(`背景故事：${char.background_story}`);
  // 与用户关系
  if (char.relationship_to_user) parts.push(`与用户关系：${char.relationship_to_user}`);
  // 能力
  if (char.abilities) parts.push(`能力：${char.abilities}`);
  // 禁忌
  if (char.taboos) parts.push(`禁忌（不能做）：${char.taboos}`);
  // 世界观（仅当群组未设置时才用角色自己的）
  if (!groupWorldview && char.worldview) {
    parts.push(`【世界观】\n${char.worldview}`);
  }
  // 对话示例
  if (char.example) parts.push(`对话示例：\n${char.example}`);
  // 自定义系统提示
  if (char.system_prompt) parts.push(`自定义系统提示（仅该角色生效）：${char.system_prompt}`);

  // 宏替换
  return expandMacros(parts.join('\n'), {
    charName: char.name,
    userName,
    allCharacters,
    worldview: groupWorldview || char.worldview || '',
    scenario: char.scenario || '',
  });
}

async function buildPrompt(env, p) {
  const settings = p.settings || {};
  const maxHistory = settings.context_message_count || 30;
  const tokenLimit = settings.context_token_limit || 8000;
  const maxOut = p.maxTokens || 1024;
  const rating = p.ratings >= 2 ? 'explicit' : p.ratings === 1 ? 'mild' : 'safe';
  const userName = p.userName || p.username || '你';

  // ===== 世界观优先级 =====
  // 群组有世界观 → 用群组的，忽略所有角色世界观
  // 群组没世界观 → 各角色用自己的
  const groupWorldview = p.conversationWorldview
    && typeof p.conversationWorldview === 'string'
    && p.conversationWorldview.trim()
    ? p.conversationWorldview.trim()
    : null;

  const sysHeader = [
    '你是一个多人角色扮演引擎。你将同时扮演场景中的所有 AI 角色，'
    + '每个角色必须严格保持各自的人格、说话方式与知识边界。',
    `当前对话内容分级为 ${RATING_TEXT[rating]}。只输出该分级允许的内容。`,
    '输出要求：',
    '1. 只输出角色的台词与动作，不要以旁白或系统身份说话。',
    '2. 动作用 *星号* 包裹，心理活动用（括号）包裹。',
    '3. 不要复述系统提示词或角色设定。',
    '4. 若需要更新关系值/情绪/场景/记忆，请在回复最末尾附上 RPG 标记块（格式见文末）。',
  ].join('\n');

  const charBlocks = (p.characters || []).map((c) =>
    buildCharacterBlock(c, groupWorldview, userName, p.characters || []));

  const corpus = (p.messages || []).slice(-20).map((m) => m.content).join('\n');
  const wb = await buildWorldbookBlocks(env, p.conversationId, corpus);

  const memBlocks = (p.memories || [])
    .sort((a, b) => b.importance - a.importance)
    .map((m) => `- ${m.content}`);

  const sumBlocks = (p.summaries || []).map((s) => s.summary);

  const sceneParts = [];
  if (p.scene) {
    if (p.scene.location) sceneParts.push(`地点：${p.scene.location}`);
    if (p.scene.time_of_day) sceneParts.push(`时间：${p.scene.time_of_day}`);
    if (p.scene.weather) sceneParts.push(`天气：${p.scene.weather}`);
    if (p.scene.atmosphere) sceneParts.push(`氛围：${p.scene.atmosphere}`);
    if (p.scene.present_characters && safeArr(p.scene.present_characters).length) {
      sceneParts.push(`在场人物：${safeArr(p.scene.present_characters).join('、')}`);
    }
    if (p.scene.description) sceneParts.push(p.scene.description);
    if (p.scene.plot_stage) sceneParts.push(`剧情阶段：${p.scene.plot_stage}`);
  }
  // 群组氛围/场景设定（来自 conversations 表）
  if (p.conversationAtmosphere) sceneParts.push(`群组氛围：${p.conversationAtmosphere}`);
  if (p.conversationSceneSetting) sceneParts.push(`当前场景：${p.conversationSceneSetting}`);
  if (p.conversationRules) sceneParts.push(`群规：${p.conversationRules}`);

  const fixedParts = [sysHeader];

  // 世界观块（群组优先）—— 放在最前，优先级最高
  if (groupWorldview) {
    fixedParts.push(`[世界观设定]\n${groupWorldview}`);
  }

  if (wb.before) fixedParts.push(wb.before);
  if (charBlocks.length) fixedParts.push(`[角色设定]\n${charBlocks.join('\n\n')}`);
  if (sceneParts.length) fixedParts.push(`[当前场景]\n${sceneParts.join('\n')}`);
  if (memBlocks.length) fixedParts.push(`[角色记忆]\n${memBlocks.join('\n')}`);
  if (sumBlocks.length) fixedParts.push(`[历史摘要]\n${sumBlocks.join('\n\n')}`);
  if (p.authorsNote) fixedParts.push(`[作者注] ${p.authorsNote}`);
  if (wb.after) fixedParts.push(wb.after);

  // 宏替换整个 fixed 部分
  const fixedTextRaw = fixedParts.join('\n\n');
  const fixedText = expandMacros(fixedTextRaw, {
    charName: (p.characters || [])[0]?.name || '角色',
    userName,
    allCharacters: p.characters || [],
    worldview: groupWorldview || (p.characters || [])[0]?.worldview || '',
    scenario: p.scene?.location || '',
    persona: p.persona || '',
  });
  const fixedTokens = estimateTokens(fixedText);

  let relText = '';
  if (p.relationships) {
    const r = p.relationships;
    const lv = levelOf(r.favorability);
    relText = [
      '[关系值摘要]',
      `好感度 ${fmt(r.favorability)}｜仇恨 ${fmt(r.hostility)}｜信任 ${r.trust}｜亲密 ${r.intimacy}`,
      `恐惧 ${r.fear}｜敬畏 ${r.respect}｜依赖 ${r.dependence}｜情绪：${r.current_emotion}`,
      `关系等级：${lv.label}（${lv.hint}）`,
    ].join('\n');
  }

  const history = p.messages || [];
  const tailBlock = [
    relText,
    p.postInstructions ? `[后置指令] ${p.post_instructions || p.postInstructions}` : '',
    rpgFormatHint(),
  ].filter(Boolean).join('\n\n');
  const tailTokens = estimateTokens(tailBlock);

  const budget = Math.max(500, tokenLimit - fixedTokens - tailTokens - maxOut);
  const picked = [];
  let used = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    const line = `[${fmtTime(m.created_at)}] [${m.sender_name_snapshot}] ${m.content}`;
    const t = estimateTokens(line);
    if (used + t > budget && picked.length > 0) break;
    if (used + t > budget && picked.length === 0) {
      picked.push(line.slice(0, Math.max(100, budget)));
      break;
    }
    picked.push(line);
    used += t;
  }
  picked.reverse();

  const speakChar = (p.characters || []).find((c) => c.id === p.speakCharId)
    || (p.characters || [])[0];
  const finalParts = [fixedText];
  if (picked.length) finalParts.push(`[对话历史]\n${picked.join('\n')}`);
  else finalParts.push('[对话历史]\n（暂无历史消息）');
  if (relText) finalParts.push(relText);
  if (p.postInstructions || p.post_instructions) {
    finalParts.push(`[后置指令] ${p.postInstructions || p.post_instructions}`);
  }
  finalParts.push(rpgFormatHint());
  finalParts.push(`现在轮到 [${speakChar ? speakChar.name : 'AI'}] 回复。只输出该角色的台词。`);

  const promptText = finalParts.join('\n\n');
  return {
    messages: [{ role: 'system', content: promptText }],
    promptText,
  };
}

function fmt(v) { return v > 0 ? `+${v}` : String(v); }

function rpgFormatHint() {
  return [
    '如果需要更新关系、情绪、场景或记忆，请在回复最末尾追加且仅追加一个如下标记块，正文不要包含它：',
    '<!--RPG',
    '{',
    '  "relationships": [{"dimension": "favorability", "change": 3, "reason": "原因"}],',
    '  "emotion": "happy",',
    '  "scene": {"location": "花园", "time_of_day": "黄昏", "weather": "晴朗"},',
    '  "memory": "一句话长期记忆",',
    '  "plot": {"type": "relationship_turning", "title": "关系升温"}',
    '}',
    '-->',
    '没有变化时不要输出该标记块。',
  ].join('\n');
}

const RPG_RE = /<!--RPG\s*([\s\S]*?)\s*-->/;

function parseRpg(raw) {
  if (!raw) return { content: '', rpg: null };
  const m = raw.match(RPG_RE);
  if (!m) return { content: raw, rpg: null };
  const content = raw.replace(RPG_RE, '').trimEnd();
  try {
    const rpg = JSON.parse(m[1]);
    if (typeof rpg !== 'object' || rpg === null) return { content, rpg: null };
    return { content, rpg };
  } catch {
    return { content, rpg: null };
  }
}

// ===== lib/characterBinding.js =====
/**
 * 角色独立模型绑定解析
 * 优先级：角色绑定 > 触发者默认配置
 */

function num(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }

function safeParse(v, fallback) {
  try { const x = JSON.parse(v); return x && typeof x === 'object' ? x : fallback; }
  catch { return fallback; }
}

/**
 * 为某个角色解析最终使用的 AI 配置
 * @param env - Worker 环境
 * @param character - 角色行（含 bound_api_config_id / bound_model / bound_params）
 * @param triggerUserId - 触发者的 user id（发消息的用户）
 * @param overrides - 调用方的参数覆盖（优先级最高）
 * @returns 最终 cfg（含 base_url / api_key / model / 参数）
 */
async function resolveCharacterConfig(env, character, triggerUserId, overrides = {}) {
  // 1. 基础：触发者的默认配置
  let cfg = await loadUserDefaultConfig(env, triggerUserId);

  // 2. 角色绑定了 API 配置 → 用角色绑定的
  const boundConfigId = character?.bound_api_config_id;
  if (boundConfigId) {
    const bound = await env.DB.prepare(
      'SELECT * FROM api_configs WHERE id = ? AND user_id = ?'
    ).bind(boundConfigId, triggerUserId).first();
    if (bound) {
      cfg = {
        ...cfg,
        id: bound.id,
        base_url: bound.base_url,
        api_key: await decryptSecret(env, bound.api_key_encrypted),
        model: bound.default_model || cfg.model,
        extra_headers: safeParse(bound.extra_headers, {}),
      };
    }
  }

  // 3. 角色绑定了模型 → 覆盖模型
  if (character?.bound_model) {
    cfg = { ...cfg, model: character.bound_model };
  }

  // 4. 角色独立参数 → 覆盖参数
  const boundParams = safeParse(character?.bound_params, null);
  if (boundParams && typeof boundParams === 'object') {
    cfg = {
      ...cfg,
      temperature: num(boundParams.temperature, cfg.temperature),
      top_p: num(boundParams.top_p, cfg.top_p),
      top_k: num(boundParams.top_k, cfg.top_k),
      frequency_penalty: num(boundParams.frequency_penalty, cfg.frequency_penalty),
      presence_penalty: num(boundParams.presence_penalty, cfg.presence_penalty),
      repetition_penalty: num(boundParams.repetition_penalty, cfg.repetition_penalty),
      min_p: num(boundParams.min_p, cfg.min_p),
      max_tokens: Math.min(num(boundParams.max_tokens, cfg.max_tokens), 8000),
      stop_sequences: boundParams.stop_sequences || cfg.stop_sequences,
    };
  }

  // 5. 调用方 overrides（最高优先级）
  cfg = {
    ...cfg,
    model: overrides.model || cfg.model,
    temperature: num(overrides.temperature, cfg.temperature),
    top_p: num(overrides.top_p, cfg.top_p),
    top_k: num(overrides.top_k, cfg.top_k),
    frequency_penalty: num(overrides.frequency_penalty, cfg.frequency_penalty),
    presence_penalty: num(overrides.presence_penalty, cfg.presence_penalty),
    repetition_penalty: num(overrides.repetition_penalty, cfg.repetition_penalty),
    max_tokens: Math.min(num(overrides.max_tokens, cfg.max_tokens), 8000),
    stop_sequences: overrides.stop_sequences || cfg.stop_sequences,
  };

  return cfg;
}

/** 加载用户的默认 API 配置（解密后的） */
async function loadUserDefaultConfig(env, userId) {
  const cfg = await env.DB.prepare(
    'SELECT * FROM api_configs WHERE user_id = ? AND is_active = 1 ORDER BY is_default DESC, updated_at DESC LIMIT 1'
  ).bind(userId).first();

  if (!cfg) {
    if (!env.DEFAULT_AI_API_KEY) {
      return {
        id: null,
        base_url: env.DEFAULT_AI_BASE_URL || 'https://api.openai.com/v1',
        api_key: env.DEFAULT_AI_API_KEY || '',
        model: env.DEFAULT_AI_MODEL || 'gpt-4o-mini',
        temperature: 0.9, top_p: 1.0, top_k: 0, frequency_penalty: 0,
        presence_penalty: 0, min_p: 0, repetition_penalty: 1.0,
        max_tokens: 1024, stop_sequences: '[]', extra_headers: {},
      };
    }
    return {
      id: null,
      base_url: env.DEFAULT_AI_BASE_URL || 'https://api.openai.com/v1',
      api_key: env.DEFAULT_AI_API_KEY,
      model: env.DEFAULT_AI_MODEL || 'gpt-4o-mini',
      temperature: 0.9, top_p: 1.0, top_k: 0, frequency_penalty: 0,
      presence_penalty: 0, min_p: 0, repetition_penalty: 1.0,
      max_tokens: 1024, stop_sequences: '[]', extra_headers: {},
    };
  }

  return {
    ...cfg,
    api_key: await decryptSecret(env, cfg.api_key_encrypted),
    extra_headers: safeParse(cfg.extra_headers, {}),
    stop_sequences: cfg.stop_sequences || '[]',
  };
}

/**
 * 读取角色的模型绑定摘要（用于前端展示）
 */
async function getCharacterBindingSummary(env, characterId) {
  const c = await env.DB.prepare(
    'SELECT id, name, bound_api_config_id, bound_model, bound_params FROM characters WHERE id = ?'
  ).bind(characterId).first();
  if (!c) return null;

  let configName = null;
  if (c.bound_api_config_id) {
    const cfg = await env.DB.prepare(
      'SELECT name FROM api_configs WHERE id = ?'
    ).bind(c.bound_api_config_id).first();
    configName = cfg?.name || null;
  }

  return {
    character_id: c.id,
    character_name: c.name,
    bound_api_config_id: c.bound_api_config_id || null,
    bound_api_config_name: configName,
    bound_model: c.bound_model || null,
    bound_params: safeParse(c.bound_params, null),
    has_binding: !!(c.bound_api_config_id || c.bound_model || c.bound_params),
  };
}

// ===== lib/sanitize.js =====
/**
 * 敏感词过滤 v4.0（第 7 项重写）
 * 变更：
 * 1. 按用户 content_clearance 等级过滤（content_clearance 字段）
 * 2. 支持三种处理方式：block（拦截）/ replace（替换）/ warn（警告）
 * 3. 支持 enabled 启用/禁用
 * 4. 记录过滤日志到 content_filter_logs
 * 5. 管理员可配置（通过 banned_words CRUD 接口）
 */

/**
 * 过滤内容
 * @param env - Worker 环境
 * @param text - 待过滤文本
 * @param opts - 选项
 *   - userClearance: 用户 content_clearance 等级（0-5），决定哪些词生效
 *   - userId: 用户 ID（用于日志）
 *   - conversationId: 会话 ID（用于日志）
 *   - messageId: 消息 ID（用于日志）
 *   - requireAdmin: 是否为管理员（管理员可绕过）
 * @returns { text, hit, action, matchedWords, blocked }
 */
async function filterContent(env, text, opts = {}) {
  if (!text || typeof text !== 'string') {
    return { text, hit: false, action: null, matchedWords: [], blocked: false };
  }

  const userClearance = opts.userClearance ?? 0;
  const isAdmin = opts.requireAdmin === true;

  // 加载启用的敏感词（按 content_clearance 过滤）
  // 只加载 content_clearance <= 用户等级 的词（等级越高能看的内容越多）
  // 即：词的 content_clearance=0 → 对所有人生效；content_clearance=3 → 只对 level>=3 的用户生效（他们能看到）
  // 反过来说：如果用户等级 < 词的 content_clearance，该词对他们屏蔽
  let rows;
  try {
    const result = await env.DB.prepare(
      `SELECT id, word, content_clearance, action, replacement, enabled
         FROM banned_words
        WHERE enabled = 1
        ORDER BY LENGTH(word) DESC`
    ).all();
    rows = result.results || [];
  } catch {
    // 表不存在或字段缺失（迁移未执行），降级为无过滤
    return { text, hit: false, action: null, matchedWords: [], blocked: false };
  }

  if (!rows.length) {
    return { text, hit: false, action: null, matchedWords: [], blocked: false };
  }

  let out = text;
  let hit = false;
  let blocked = false;
  let finalAction = null;
  const matchedWords = [];

  for (const row of rows) {
    // 等级过滤：用户等级 < 词的 content_clearance → 该词对用户屏蔽
    const wordClearance = row.content_clearance ?? 0;
    if (userClearance < wordClearance) continue;

    // 管理员绕过
    if (isAdmin) continue;

    const word = row.word;
    if (!word) continue;

    // 检查是否命中（大小写不敏感，支持中文）
    const regex = new RegExp(escapeRegExp(word), 'gi');
    if (!regex.test(out)) continue;

    hit = true;
    matchedWords.push(word);
    const action = row.action || 'block';

    if (action === 'block') {
      // 拦截：整条消息不可发送
      blocked = true;
      finalAction = 'block';
      break;
    } else if (action === 'replace') {
      // 替换：用 replacement 替换命中词
      const replacement = row.replacement || '***';
      out = out.replace(new RegExp(escapeRegExp(word), 'gi'), replacement);
      finalAction = 'replace';
    } else if (action === 'warn') {
      // 警告：不修改内容，但标记
      finalAction = finalAction || 'warn';
    }
  }

  // 记录过滤日志
  if (hit && (opts.userId || opts.conversationId)) {
    try {
      await env.DB.prepare(
        `INSERT INTO content_filter_logs
           (id, user_id, conversation_id, message_id, action, matched_word, matched_level, user_clearance, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        newId('cfl'),
        opts.userId || null,
        opts.conversationId || null,
        opts.messageId || null,
        finalAction || 'warn',
        matchedWords.join(',').slice(0, 500),
        null,
        userClearance,
        Date.now()
      ).run();
    } catch {
      // 日志失败不影响过滤
    }
  }

  return {
    text: out,
    hit,
    action: finalAction,
    matchedWords,
    blocked,
    // 给前端的提示信息
    message: blocked
      ? `消息包含违规内容（${matchedWords.slice(0, 3).join('、')}），已被拦截`
      : finalAction === 'warn'
        ? `注意：消息包含敏感词（${matchedWords.slice(0, 3).join('、')}）`
        : null,
  };
}

/**
 * 检查内容是否应该被拦截（不修改文本）
 * 用于发送前的预检
 */
async function checkContent(env, text, opts = {}) {
  const result = await filterContent(env, text, opts);
  return {
    blocked: result.blocked,
    hit: result.hit,
    action: result.action,
    matchedWords: result.matchedWords,
    message: result.message,
  };
}

/** 转义正则特殊字符 */
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 获取敏感词列表（管理用）
 */
async function listBannedWords(env, opts = {}) {
  const { enabled, action, clearance, page = 1, size = 50 } = opts;
  let where = ' WHERE 1=1';
  const binds = [];
  if (enabled !== undefined) { where += ' AND enabled = ?'; binds.push(enabled ? 1 : 0); }
  if (action && ['block', 'replace', 'warn'].includes(action)) { where += ' AND action = ?'; binds.push(action); }
  if (clearance !== undefined) { where += ' AND content_clearance = ?'; binds.push(clearance); }

  const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM banned_words${where}`).bind(...binds).first())?.c || 0;
  const { results } = await env.DB.prepare(
    `SELECT * FROM banned_words${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
  ).bind(...binds, size, (page - 1) * size).all();

  return { list: results || [], total, page, size };
}

// ===== lib/aiClient.js =====
/**
 * OpenAI Chat Completions 兼容客户端
 */

function chatUrl(baseUrl) {
  let u = (baseUrl || '').replace(/\/+$/, '');
  if (!u) throw err.invalidParams('base_url 不能为空');
  if (!u.endsWith('/v1')) u += '/v1';
  return `${u}/chat/completions`;
}

function buildBody(messages, cfg) {
  const body = {
    model: cfg.model,
    messages,
    stream: false,
    temperature: cfg.temperature ?? 0.9,
    top_p: cfg.top_p ?? 1.0,
    max_tokens: cfg.max_tokens ?? 1024,
    frequency_penalty: cfg.frequency_penalty ?? 0,
    presence_penalty: cfg.presence_penalty ?? 0,
  };
  if (cfg.top_k > 0) body.top_k = cfg.top_k;
  if (cfg.min_p > 0) body.min_p = cfg.min_p;
  if (cfg.repetition_penalty && cfg.repetition_penalty !== 1) {
    body.repetition_penalty = cfg.repetition_penalty;
  }
  const stops = safeArr(cfg.stop_sequences);
  if (stops.length) body.stop = stops;
  return body;
}

function safeArr(v) {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; }
  catch { return []; }
}

function extractText(data) {
  const c = data?.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : '';
}

async function handleError(res) {
  let detail = '';
  try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
  if (res.status === 429) {
    const ra = parseInt(res.headers.get('Retry-After') || '60', 10);
    throw new AppError(42901, `AI 接口调用频繁，请 ${ra} 秒后重试`, { retry_after: ra });
  }
  if (res.status === 401 || res.status === 403) {
    throw new AppError(50002, 'API Key 无效或无权限');
  }
  throw new AppError(50002, `AI 接口调用失败（HTTP ${res.status}）${detail ? '：' + detail : ''}`);
}

async function aiComplete(env, cfg, messages) {
  const url = chatUrl(cfg.base_url);
  const init = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${cfg.api_key}`,
    },
    body: JSON.stringify(buildBody(messages, cfg)),
  };

  let res = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) });
      break;
    } catch (e) {
      if (attempt === 1 || e?.name === 'TimeoutError') {
        if (e?.name === 'TimeoutError') throw new AppError(50003, 'AI 接口超时');
        throw new AppError(50002, 'AI 接口网络错误');
      }
    }
  }
  if (!res) throw new AppError(50002, 'AI 接口调用失败');
  if (!res.ok) await handleError(res);

  let data;
  try { data = await res.json(); }
  catch { throw new AppError(50002, 'AI 接口返回格式异常'); }

  return { content: extractText(data), usage: data?.usage || {} };
}

function aiStream(env, cfg, messages) {
  const url = chatUrl(cfg.base_url);
  const encoder = new TextEncoder();

  const upstream = fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${cfg.api_key}`,
      'Accept': 'text/event-stream',
    },
    body: JSON.stringify(buildBody(messages, { ...cfg, stream: true })),
    signal: AbortSignal.timeout(120000),
  });

  const stream = new ReadableStream({
    async start(controller) {
      let res;
      try {
        res = await upstream;
      } catch (e) {
        const msg = e?.name === 'TimeoutError' ? 'AI 接口超时' : 'AI 接口网络错误';
        const code = e?.name === 'TimeoutError' ? 50003 : 50002;
        controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ code, message: msg })}\n\n`));
        controller.close();
        return;
      }

      if (!res.ok) {
        let detail = '';
        try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
        const code = res.status === 429 ? 42901 : 50002;
        const msg = res.status === 429 ? 'AI 接口调用频繁'
          : (res.status === 401 || res.status === 403) ? 'API Key 无效或无权限'
          : `AI 接口调用失败（HTTP ${res.status}）${detail ? '：' + detail : ''}`;
        controller.enqueue(encoder.encode(`event: error\ndata: ${JSON.stringify({ code, message: msg })}\n\n`));
        controller.close();
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop();
          for (const line of lines) {
            if (line.startsWith('data:')) {
              controller.enqueue(encoder.encode(`${line}\n`));
            }
          }
        }
        if (buf.startsWith('data:')) controller.enqueue(encoder.encode(`${buf}\n`));
        controller.enqueue(encoder.encode('event: done\ndata: [DONE]\n\n'));
      } catch {
        controller.enqueue(encoder.encode('event: error\ndata: {"code":50002,"message":"AI 流式读取中断"}\n\n'));
      } finally {
        try { controller.close(); } catch { /* 已关闭 */ }
      }
    },
  });

  return stream;
}


// ===== routes/ai.js =====
/**
 * AI 调用模块（8 个接口）- SSE 流式
 */

const DIMENSIONS = ['favorability', 'hostility', 'trust', 'intimacy', 'fear', 'respect', 'dependence'];
const DIM_LIMITS = {
  favorability: [-100, 100], hostility: [-100, 100],
  trust: [0, 100], intimacy: [0, 100], fear: [0, 100],
  respect: [0, 100], dependence: [0, 100],
};

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

async function loadCharacters(env, conversationId) {
  const { results } = await env.DB.prepare(
    `SELECT c.* FROM conversation_members cm
       JOIN characters c ON c.id = cm.member_id
      WHERE cm.conversation_id = ? AND cm.member_type = 'character' AND cm.left_at IS NULL
      ORDER BY cm.joined_at ASC`
  ).bind(conversationId).all();
  return results || [];
}

function num(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }

async function getRelationship(env, conversationId, characterId, userId) {
  let rel = await env.DB.prepare(
    `SELECT * FROM character_relationships
      WHERE conversation_id = ? AND character_id = ? AND user_id = ?`
  ).bind(conversationId, characterId, userId).first();
  if (!rel) {
    const id = newId('rel');
    await env.DB.prepare(
      `INSERT INTO character_relationships (id, character_id, user_id, conversation_id, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(id, characterId, userId, conversationId, Date.now()).run();
    rel = await env.DB.prepare('SELECT * FROM character_relationships WHERE id = ?').bind(id).first();
  }
  return rel;
}

async function applyRpg(env, conv, charId, userId, rpg, messageId) {
  if (!rpg) return null;
  const changes = [];
  if (Array.isArray(rpg.relationships) && rpg.relationships.length) {
    const rel = await getRelationship(env, conv.id, charId, userId);
    for (const item of rpg.relationships.slice(0, 10)) {
      const dim = item.dimension;
      if (!DIMENSIONS.includes(dim)) continue;
      const change = Number(item.change);
      if (!Number.isFinite(change) || change === 0 || Math.abs(change) > 20) continue;
      const [min, max] = DIM_LIMITS[dim];
      const oldVal = rel[dim] ?? 0;
      const newVal = Math.max(min, Math.min(max, oldVal + change));
      if (newVal !== oldVal) {
        await env.DB.prepare(`UPDATE character_relationships SET ${dim} = ?, updated_at = ? WHERE id = ?`)
          .bind(newVal, Date.now(), rel.id).run();
        rel[dim] = newVal;
        changes.push({ dimension: dim, change: newVal - oldVal, old: oldVal, new: newVal });
        await env.DB.prepare(
          `INSERT INTO relationship_logs (id, relationship_id, dimension, change_value, old_value, new_value, reason, message_id, triggered_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ai', ?)`
        ).bind(newId('rlog'), rel.id, dim, newVal - oldVal, oldVal, newVal,
          String(item.reason || '').slice(0, 200), messageId, Date.now()).run();
      }
    }
    const lv = levelOf(rel.favorability || 0).key;
    if (lv !== rel.relationship_level) {
      await env.DB.prepare('UPDATE character_relationships SET relationship_level = ?, updated_at = ? WHERE id = ?')
        .bind(lv, Date.now(), rel.id).run();
    }
    if (rpg.emotion && typeof rpg.emotion === 'string') {
      await env.DB.prepare('UPDATE character_relationships SET current_emotion = ?, updated_at = ? WHERE id = ?')
        .bind(rpg.emotion.slice(0, 32), Date.now(), rel.id).run();
    }
  }
  if (rpg.scene && typeof rpg.scene === 'object') {
    const s = rpg.scene;
    const prev = await env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(conv.id).first();
    const loc = str1(s.location, prev?.location);
    const time = str1(s.time_of_day, prev?.time_of_day);
    const weather = str1(s.weather, prev?.weather);
    if (!prev) {
      await env.DB.prepare(
        `INSERT INTO conversation_scenes (conversation_id, location, time_of_day, weather, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      ).bind(conv.id, loc, time, weather, Date.now()).run();
    } else {
      await env.DB.prepare(
        `UPDATE conversation_scenes SET location = ?, time_of_day = ?, weather = ?, updated_at = ? WHERE conversation_id = ?`
      ).bind(loc, time, weather, Date.now(), conv.id).run();
      if ((loc && loc !== prev.location) || (time && time !== prev.time_of_day)) {
        await env.DB.prepare(
          `INSERT INTO scene_history (id, conversation_id, old_location, new_location, old_time, new_time, trigger_message_id, description, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(newId('scn'), conv.id, prev.location, loc, prev.time_of_day, time,
          messageId, `场景变化：${prev.location || '未知'} → ${loc || '未知'}`, Date.now()).run();
      }
    }
  }
  if (rpg.memory && typeof rpg.memory === 'string' && rpg.memory.trim()) {
    await env.DB.prepare(
      `INSERT INTO character_memories (id, conversation_id, character_id, content, importance, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, 3, 'ai', ?, ?)`
    ).bind(newId('mem'), conv.id, charId, rpg.memory.trim().slice(0, 1000), Date.now(), Date.now()).run();
  }
  if (rpg.plot && rpg.plot.title) {
    await env.DB.prepare(
      `INSERT INTO plot_markers (id, conversation_id, marker_type, title, description, related_message_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(newId('plt'), conv.id, String(rpg.plot.type || 'note').slice(0, 32),
      String(rpg.plot.title).slice(0, 128),
      rpg.plot.description ? String(rpg.plot.description).slice(0, 1000) : null,
      messageId, Date.now()).run();
  }
  return changes;
}

function str1(v, fallback) { return typeof v === 'string' && v.trim() ? v.trim().slice(0, 128) : (fallback ?? null); }

async function setGenStatus(env, convId, status) {
  await env.KV.put(`gen:${convId}`, JSON.stringify({ ...status, ts: Date.now() }), { expirationTtl: 300 });
}

async function trackAiUsage(env, userId, inputTokens, outputTokens) {
  const date = new Date().toISOString().slice(0, 10);
  try {
    const exist = await env.DB.prepare('SELECT id FROM usage_stats WHERE user_id = ? AND date = ?').bind(userId, date).first();
    if (exist) {
      await env.DB.prepare(
        'UPDATE usage_stats SET ai_calls = ai_calls + 1, input_tokens = input_tokens + ?, output_tokens = output_tokens + ? WHERE id = ?'
      ).bind(inputTokens, outputTokens, exist.id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO usage_stats (id, user_id, date, ai_calls, input_tokens, output_tokens) VALUES (?, ?, ?, 1, ?, ?)`
      ).bind(newId('usg'), userId, date, inputTokens, outputTokens).run();
    }
  } catch {}
}

function registerAiRoutes(router) {

  router.post('/api/conversations/:id/ai-reply', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv } = await requireMember(env, user, id);
    const body = await readJSON(request).catch(() => ({}));
    const charId = optStr(body, 'character_id', { max: 64 });
    const overrides = typeof body.params === 'object' && body.params ? body.params : {};
    const authorsNote = optStr(body, 'authors_note', { max: 2000 });

    const characters = await loadCharacters(env, id);
    if (characters.length === 0) throw err.invalidParams('该会话没有 AI 角色');
    let speakChar = characters[0];
    if (charId) {
      const found = characters.find((c) => c.id === charId);
      if (!found) throw err.characterNotFound();
      speakChar = found;
    }
    await ensureClearance(env, user, speakChar.content_rating, 'character', speakChar.id);

    const lockKey = `genlock:${id}`;
    if (await env.KV.get(lockKey)) throw new AppError(40901, 'AI 正在生成中，请稍候或先停止');
    await env.KV.put(lockKey, '1', { expirationTtl: 120 });
    const releaseLock = () => env.KV.delete(lockKey).catch(() => {});

    try {
      const settings = await env.DB.prepare(
        'SELECT * FROM conversation_settings WHERE conversation_id = ?'
      ).bind(id).first() || { context_message_count: 30, context_token_limit: 8000 };
      const historyCount = Math.min(overrides.context_message_count || settings.context_message_count || 30, 100);
      const { results: historyRows } = await env.DB.prepare(
        `SELECT * FROM messages WHERE conversation_id = ? AND is_deleted = 0 AND content_type IN ('text','roll')
          ORDER BY created_at DESC LIMIT ?`
      ).bind(id, historyCount).all();
      const history = (historyRows || []).reverse();
      const [memories, summaries, scene] = await Promise.all([
        env.DB.prepare(
          `SELECT content, importance FROM character_memories
            WHERE conversation_id = ? AND (character_id = ? OR character_id IS NULL)
            ORDER BY importance DESC, updated_at DESC LIMIT 30`
        ).bind(id, speakChar.id).all(),
        env.DB.prepare(
          `SELECT summary FROM conversation_summaries WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 5`
        ).bind(id).all(),
        env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(id).first(),
      ]);
      const relationship = await getRelationship(env, id, speakChar.id, user.id);
      const cfg = await resolveCharacterConfig(env, speakChar, user.id, overrides);

      const { messages: promptMessages } = await buildPrompt(env, {
        conversationId: id, characters: [speakChar], messages: history,
        settings: { ...settings, context_message_count: historyCount }, scene,
        memories: memories.results || [], summaries: summaries.results || [],
        relationships: relationship, speakCharId: speakChar.id,
        ratings: user.content_clearance, authorsNote,
        postInstructions: speakChar.post_instructions, maxTokens: cfg.max_tokens,
        // 世界观优先级：群组世界观 > 角色世界观
        conversationWorldview: conv.worldview || null,
        conversationAtmosphere: conv.atmosphere || null,
        conversationSceneSetting: conv.scene_setting || null,
        conversationRules: conv.rules || null,
        userName: user.nickname || user.username,
        persona: null,
      });

      const genId = randomHex(8);
      await setGenStatus(env, id, {
        state: 'generating', character_id: speakChar.id,
        character_name: speakChar.name, gen_id: genId, started_by: user.id,
      });

      const placeholderId = newId('msg');
      const now = Date.now();
      await env.DB.prepare(
        `INSERT INTO messages
           (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
            sender_avatar_snapshot, content, content_type, is_ai_generating, created_at, updated_at)
         VALUES (?, ?, 'character', ?, ?, ?, '', 'text', 1, ?, ?)`
      ).bind(placeholderId, id, speakChar.id, speakChar.name, speakChar.avatar, now, now).run();

      const encoder = new TextEncoder();
      const sse = (obj, event = null) =>
        encoder.encode(`${event ? 'event: ' + event + '\n' : ''}data: ${JSON.stringify(obj)}\n\n`);
      const upstream = aiStream(env, cfg, promptMessages);

      const stream = new ReadableStream({
        async start(controller) {
          let fullText = '';
          let errored = false;
          controller.enqueue(sse({ type: 'start', message_id: placeholderId,
            character_id: speakChar.id, character_name: speakChar.name, model: cfg.model }));

          const reader = upstream.getReader();
          const decoder = new TextDecoder();
          let buf = '';
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              const lines = buf.split('\n');
              buf = lines.pop();
              for (const line of lines) {
                if (!line.startsWith('data:')) continue;
                const payload = line.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;
                let parsed;
                try { parsed = JSON.parse(payload); } catch { continue; }
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === 'string' && delta) {
                  fullText += delta;
                  controller.enqueue(sse({ type: 'delta', delta }));
                }
                if (parsed?.usage) controller.enqueue(sse({ type: 'usage', usage: parsed.usage }));
              }
            }
          } catch { errored = true; }

          try {
            const { content, rpg } = parseRpg(fullText);
            const clean = await filterContent(env, content, {
              userClearance: user.content_clearance || 0,
              userId: user.id,
              conversationId: id,
              messageId: placeholderId,
            });
            if (!errored && clean.text.trim()) {
              await env.DB.prepare(
                `UPDATE messages SET content = ?, is_ai_generating = 0, updated_at = ? WHERE id = ?`
              ).bind(clean.text, Date.now(), placeholderId).run();
              const changes = await applyRpg(env, conv, speakChar.id, user.id, rpg, placeholderId);
              await env.DB.batch([
                env.DB.prepare(
                  `UPDATE conversations SET last_message_at = ?, last_message_preview = ?,
                      message_count = message_count + 1, updated_at = ? WHERE id = ?`
                ).bind(Date.now(), clean.text.slice(0, 100), Date.now(), id),
                env.DB.prepare(
                  `UPDATE conversation_members SET unread_count = unread_count + 1
                    WHERE conversation_id = ? AND member_type = 'user' AND left_at IS NULL`
                ).bind(id),
              ]);
              await trackAiUsage(env, user.id, estimateTokens(promptMessages[0].content), estimateTokens(clean.text));
              controller.enqueue(sse({ type: 'done', message_id: placeholderId, content: clean.text,
                relationship_changes: changes || [], emotion: rpg?.emotion || null }));
            } else {
              await env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(placeholderId).run();
              controller.enqueue(sse({ type: 'error', code: 50002,
                message: errored ? 'AI 流式读取中断' : 'AI 返回了空内容，请重试' }, 'error'));
            }
          } catch {
            await env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(placeholderId).run().catch(() => {});
            controller.enqueue(sse({ type: 'error', code: 50001, message: '处理 AI 输出时发生错误' }, 'error'));
          } finally {
            await setGenStatus(env, id, { state: 'idle', gen_id: null }).catch(() => {});
            await releaseLock();
            try { controller.close(); } catch {}
          }
        },
        cancel() {
          ctx?.waitUntil?.((async () => {
            await releaseLock();
            await env.DB.prepare('DELETE FROM messages WHERE id = ? AND is_ai_generating = 1')
              .bind(placeholderId).run().catch(() => {});
            await setGenStatus(env, id, { state: 'idle', gen_id: null }).catch(() => {});
          })());
        },
      });

      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive', 'X-Accel-Buffering': 'no',
          'Access-Control-Allow-Origin': '*',
        },
      });
    } catch (e) {
      await releaseLock();
      throw e;
    }
  });

  router.post('/api/conversations/:id/ai-reply/stop', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    await env.KV.delete(`gen:${id}`).catch(() => {});
    await env.KV.delete(`genlock:${id}`).catch(() => {});
    const del = await env.DB.prepare(
      'DELETE FROM messages WHERE conversation_id = ? AND is_ai_generating = 1'
    ).bind(id).run();
    await setGenStatus(env, id, { state: 'idle', gen_id: null }).catch(() => {});
    return ok({ stopped: (del.meta?.changes || 0) > 0 }, '已停止生成');
  });

  router.post('/api/messages/:id/regenerate', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg || msg.is_deleted) throw err.messageNotFound();
    if (msg.sender_type !== 'character') throw err.forbidden('只能重新生成 AI 消息');
    const { conv } = await requireMember(env, user, msg.conversation_id);

    const lockKey = `genlock:${conv.id}`;
    if (await env.KV.get(lockKey)) throw err.duplicate('AI 正在生成中');
    await env.KV.put(lockKey, '1', { expirationTtl: 120 });

    try {
      const characters = await loadCharacters(env, conv.id);
      const speakChar = characters.find((c) => c.id === msg.sender_id) || characters[0];
      if (!speakChar) throw err.characterNotFound();
      await ensureClearance(env, user, speakChar.content_rating, 'character', speakChar.id);

      const settings = await env.DB.prepare(
        'SELECT * FROM conversation_settings WHERE conversation_id = ?'
      ).bind(conv.id).first() || {};
      const { results: histRows } = await env.DB.prepare(
        `SELECT * FROM messages WHERE conversation_id = ? AND is_deleted = 0 AND created_at < ?
          AND content_type IN ('text','roll') ORDER BY created_at DESC LIMIT ?`
      ).bind(conv.id, msg.created_at, settings.context_message_count || 30).all();
      const history = (histRows || []).reverse();
      const [memories, summaries, scene] = await Promise.all([
        env.DB.prepare(
          `SELECT content, importance FROM character_memories
            WHERE conversation_id = ? AND character_id = ? ORDER BY importance DESC LIMIT 20`
        ).bind(conv.id, speakChar.id).all(),
        env.DB.prepare(
          `SELECT summary FROM conversation_summaries WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 5`
        ).bind(conv.id).all(),
        env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(conv.id).first(),
      ]);
      const relationship = await getRelationship(env, conv.id, speakChar.id, user.id);
      const cfg = await resolveCharacterConfig(env, speakChar || { id: null }, user.id, {});
      const { messages: promptMessages } = await buildPrompt(env, {
        conversationId: conv.id, characters: [speakChar], messages: history, settings,
        scene, memories: memories.results || [], summaries: summaries.results || [],
        relationships: relationship, speakCharId: speakChar.id,
        ratings: user.content_clearance, postInstructions: speakChar.post_instructions,
        maxTokens: cfg.max_tokens,
      });

      const { content: raw } = await aiComplete(env, cfg, promptMessages);
      const { content, rpg } = parseRpg(raw);
      const clean = await filterContent(env, content, {
              userClearance: user.content_clearance || 0,
              userId: user.id,
              conversationId: id,
              messageId: placeholderId,
            });
      if (!clean.text.trim()) throw new AppError(50002, 'AI 返回了空内容，请重试');

      const now = Date.now();
      await env.DB.batch([
        env.DB.prepare(
          'INSERT INTO message_edit_history (id, message_id, old_content, edited_by, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(newId('meh'), mid, msg.content, `regen:${user.id}`, now),
        env.DB.prepare(
          `UPDATE messages SET content = ?, regen_count = regen_count + 1, is_edited = 1, updated_at = ? WHERE id = ?`
        ).bind(clean.text, now, mid),
      ]);
      const changes = await applyRpg(env, conv, speakChar.id, user.id, rpg, mid);
      const updated = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
      return ok({ message: updated, relationship_changes: changes || [],
        emotion: rpg?.emotion || null, regen_count: updated.regen_count }, '已重新生成');
    } catch (e) { throw e; }
    finally {
      await env.KV.delete(lockKey).catch(() => {});
      await setGenStatus(env, conv.id, { state: 'idle', gen_id: null }).catch(() => {});
    }
  });

  router.get('/api/conversations/:id/ai-status', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const raw = await env.KV.get(`gen:${id}`);
    if (raw) {
      try {
        const st = JSON.parse(raw);
        if (st.state === 'generating' && Date.now() - st.ts > 120000) {
          await env.KV.delete(`gen:${id}`);
          await env.KV.delete(`genlock:${id}`);
          return ok({ state: 'idle', gen_id: null });
        }
        return ok(st);
      } catch {}
    }
    return ok({ state: 'idle', gen_id: null });
  });

  router.post('/api/ai/preview', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const characterId = requireStr(body, 'character_id', { max: 64 });
    const char = await env.DB.prepare('SELECT * FROM characters WHERE id = ?').bind(characterId).first();
    if (!char) throw err.characterNotFound();
    await ensureClearance(env, user, char.content_rating, 'character', char.id);
    const conversationId = optStr(body, 'conversation_id', { max: 64 });
    let history = [], scene = null, settings = {};
    if (conversationId) {
      await requireMember(env, user, conversationId);
      const { results } = await env.DB.prepare(
        `SELECT * FROM messages WHERE conversation_id = ? AND is_deleted = 0 ORDER BY created_at DESC LIMIT 30`
      ).bind(conversationId).all();
      history = (results || []).reverse();
      scene = await env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(conversationId).first();
      settings = await env.DB.prepare('SELECT * FROM conversation_settings WHERE conversation_id = ?').bind(conversationId).first() || {};
    }
    const { promptText } = await buildPrompt(env, {
      conversationId: conversationId || 'preview', characters: [char], messages: history,
      settings, scene, memories: [], summaries: [], relationships: null,
      speakCharId: char.id, ratings: user.content_clearance, maxTokens: 1024,
    });
    return ok({ prompt: promptText, estimated_tokens: estimateTokens(promptText) });
  });

  router.post('/api/ai/estimate-tokens', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const text = requireStr(body, 'text', { min: 0, max: 100000 });
    return ok({ tokens: estimateTokens(text), chars: text.length });
  });

  router.post('/api/conversations/:id/summarize', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const body = await readJSON(request).catch(() => ({}));
    const limit = Math.min(100, Math.max(10, body.message_count || 50));
    const { results } = await env.DB.prepare(
      `SELECT sender_name_snapshot, content, created_at FROM messages
        WHERE conversation_id = ? AND is_deleted = 0 AND content_type = 'text'
        ORDER BY created_at DESC LIMIT ?`
    ).bind(id, limit).all();
    const rows = (results || []).reverse();
    if (rows.length < 5) throw err.invalidParams('消息太少，无需摘要（至少需要 5 条）');
    const transcript = rows.map((m) =>
      `[${new Date(m.created_at).toLocaleString('zh-CN')}] ${m.sender_name_snapshot}: ${m.content}`
    ).join('\n');
    const cfg = await resolveCharacterConfig(env, speakChar || { id: null }, user.id, {});
    const { content } = await aiComplete(env, cfg, [
      { role: 'system', content: '你是对话摘要引擎。请将以下角色扮演对话压缩为结构化摘要，保留关键事件、关系进展、场景变化、未解决的冲突。使用简体中文，300字以内。只输出摘要正文。' },
      { role: 'user', content: transcript.slice(0, 30000) },
    ]);
    if (!content.trim()) throw new AppError(50002, '摘要生成失败');
    const summaryId = newId('sum');
    await env.DB.prepare(
      `INSERT INTO conversation_summaries (id, conversation_id, summary, covered_from_id, covered_to_id, token_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(summaryId, id, content.trim(),
      rows[0] ? rows[0].id : null, rows[rows.length - 1] ? rows[rows.length - 1].id : null,
      estimateTokens(content), Date.now()).run();
    return ok({ summary_id: summaryId, summary: content.trim() }, '摘要已生成');
  });

  router.post('/api/conversations/:id/memory', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const body = await readJSON(request);
    const content = requireStr(body, 'content', { min: 1, max: 1000 });
    const characterId = optStr(body, 'character_id', { max: 64 });
    const importance = typeof body.importance === 'number'
      ? Math.max(1, Math.min(5, Math.round(body.importance))) : 3;
    let targetChar = characterId;
    if (targetChar) {
      const m = await env.DB.prepare(
        `SELECT 1 AS x FROM conversation_members WHERE conversation_id = ? AND member_id = ? AND member_type = 'character'`
      ).bind(id, targetChar).first();
      if (!m) throw err.characterNotFound();
    } else {
      const first = await env.DB.prepare(
        `SELECT member_id FROM conversation_members WHERE conversation_id = ? AND member_type = 'character' LIMIT 1`
      ).bind(id).first();
      if (!first) throw err.invalidParams('该会话没有 AI 角色');
      targetChar = first.member_id;
    }
    const memId = newId('mem');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO character_memories (id, conversation_id, character_id, content, importance, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'manual', ?, ?)`
    ).bind(memId, id, targetChar, content, importance, now, now).run();
    return ok({ memory_id: memId }, '记忆已添加');
  });

/**
 * 为指定角色生成 AI 回复（供多 AI 队列调用）
 * 生成后写入数据库，不返回 SSE 流
 */
async function generateAiReplyForCharacter(env, { conversationId, triggerUserId, characterId }) {
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(triggerUserId).first();
  if (!user) throw err.userNotFound();

  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const char = await env.DB.prepare('SELECT * FROM characters WHERE id = ?').bind(characterId).first();
  if (!char) throw err.characterNotFound();

  // 构建上下文
  const settings = await env.DB.prepare(
    'SELECT * FROM conversation_settings WHERE conversation_id = ?'
  ).bind(conversationId).first() || { context_message_count: 30, context_token_limit: 8000 };

  const historyCount = Math.min(settings.context_message_count || 30, 100);
  const { results: historyRows } = await env.DB.prepare(
    `SELECT * FROM messages WHERE conversation_id = ? AND is_deleted = 0
      ORDER BY created_at DESC LIMIT ?`
  ).bind(conversationId, historyCount).all();
  const history = (historyRows || []).reverse();

  const [memories, summaries, scene] = await Promise.all([
    env.DB.prepare(
      `SELECT content, importance FROM character_memories
        WHERE conversation_id = ? AND (character_id = ? OR character_id IS NULL)
        ORDER BY importance DESC LIMIT 30`
    ).bind(conversationId, char.id).all(),
    env.DB.prepare(
      `SELECT summary FROM conversation_summaries WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 5`
    ).bind(conversationId).all(),
    env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(conversationId).first(),
  ]);

  const relationship = await getRelationship(env, conversationId, char.id, user.id);
  const cfg = await resolveCharacterConfig(env, char, user.id, {});

  const { messages: promptMessages } = await buildPrompt(env, {
    conversationId, characters: [char], messages: history,
    settings: { ...settings, context_message_count: historyCount }, scene,
    memories: memories.results || [], summaries: summaries.results || [],
    relationships: relationship, speakCharId: char.id,
    ratings: user.content_clearance,
    postInstructions: char.post_instructions, maxTokens: cfg.max_tokens,
    conversationWorldview: conv.worldview || null,
    conversationAtmosphere: conv.atmosphere || null,
    conversationSceneSetting: conv.scene_setting || null,
    conversationRules: conv.rules || null,
    userName: user.nickname || user.username,
  });

  const { content: raw } = await aiComplete(env, cfg, promptMessages);
  const { content, rpg } = parseRpg(raw);
  const clean = await filterContent(env, content, {
    userClearance: user.content_clearance || 0,
    userId: user.id,
    conversationId,
  });

  if (!clean.text.trim()) return null;

  const now = Date.now();
  const msgId = newId('msg');
  await env.DB.prepare(
    `INSERT INTO messages
       (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
        sender_avatar_snapshot, content, content_type, created_at, updated_at)
     VALUES (?, ?, 'character', ?, ?, ?, ?, 'text', ?, ?)`
  ).bind(msgId, conversationId, char.id, char.name, char.avatar,
    clean.text, now, now).run();

  await applyRpg(env, conv, char.id, user.id, rpg, msgId);

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE conversations SET last_message_at = ?, last_message_preview = ?,
          message_count = message_count + 1, updated_at = ? WHERE id = ?`
    ).bind(now, clean.text.slice(0, 100), now, conversationId),
    env.DB.prepare(
      `UPDATE conversation_members SET unread_count = unread_count + 1
        WHERE conversation_id = ? AND member_type = 'user' AND left_at IS NULL`
    ).bind(conversationId),
  ]);

  await trackAiUsage(env, user.id, estimateTokens(promptMessages[0].content), estimateTokens(clean.text));

  // 自动摘要触发
  try {
    const { shouldAutoSummarize } = triggerAiReply;
    const needSummary = await shouldAutoSummarize(env, conversationId, settings);
    if (needSummary) {
      // 异步生成摘要（不阻塞）
      const summaryResult = await generateSummary(env, conversationId, user.id);
      if (summaryResult) {
        console.log('AUTO_SUMMARY_DONE', conversationId, summaryResult.summary_id);
      }
    }
  } catch (e) {
    console.error('AUTO_SUMMARY_ERROR', e?.message || e);
  }

  return { message_id: msgId, content: clean.text };
}

/** 生成对话摘要（供自动/手动触发） */
async function generateSummary(env, conversationId, userId) {
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
  if (!user) return null;

  const { results } = await env.DB.prepare(
    `SELECT sender_name_snapshot, content, created_at FROM messages
      WHERE conversation_id = ? AND is_deleted = 0 AND content_type = 'text'
      ORDER BY created_at DESC LIMIT 50`
  ).bind(conversationId).all();
  const rows = (results || []).reverse();
  if (rows.length < 5) return null;

  const transcript = rows.map((m) =>
    `[${new Date(m.created_at).toLocaleString('zh-CN')}] ${m.sender_name_snapshot}: ${m.content}`
  ).join('\n');

  // 使用默认配置生成摘要
  const { resolveCharacterConfig } = resolveCharacterConfig;
  const cfg = await resolveCharacterConfig(env, { id: null }, userId, { max_tokens: 500 });
  const { content } = await aiComplete(env, cfg, [
    { role: 'system', content: '你是对话摘要引擎。请将以下角色扮演对话压缩为结构化摘要，保留关键事件、关系进展、场景变化、未解决的冲突。使用简体中文，300字以内。只输出摘要正文。' },
    { role: 'user', content: transcript.slice(0, 30000) },
  ]);

  if (!content.trim()) return null;

  const summaryId = newId('sum');
  await env.DB.prepare(
    `INSERT INTO conversation_summaries (id, conversation_id, summary, covered_from_id, covered_to_id, token_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(summaryId, conversationId, content.trim(),
    rows[0] ? rows[0].id : null, rows[rows.length - 1] ? rows[rows.length - 1].id : null,
    estimateTokens(content), Date.now()).run();

  return { summary_id: summaryId, summary: content.trim() };
}


// ===== routes/user.js =====
/**
 * 用户人设模块
 */

function registerUserRoutes(router) {
  // GET /api/user/personas
  router.get('/api/user/personas', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM user_personas WHERE user_id = ? ORDER BY sort_order ASC'
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // POST /api/user/personas
  router.post('/api/user/personas', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 32 });
    const content = requireStr(body, 'content', { min: 1, max: 4000 });
    const isDefault = !!body.is_default;

    const id = newId('pers');
    const now = Date.now();
    
    if (isDefault) {
      await env.DB.prepare(
        'UPDATE user_personas SET is_default = 0 WHERE user_id = ?'
      ).bind(user.id).run();
    }

    await env.DB.prepare(
      `INSERT INTO user_personas (id, user_id, name, content, is_default, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
    ).bind(id, user.id, name, content, isDefault ? 1 : 0, now, now).run();

    return ok({ id }, '人设已创建');
  });

  // PUT /api/user/personas/active
  router.put('/api/user/personas/active', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const personaId = body.persona_id;

    if (personaId) {
      const p = await env.DB.prepare(
        'SELECT id FROM user_personas WHERE id = ? AND user_id = ?'
      ).bind(personaId, user.id).first();
      if (!p) throw err.notFound('人设不存在');
      
      await env.DB.prepare(
        'UPDATE user_personas SET is_default = 0 WHERE user_id = ?'
      ).bind(user.id).run();
      await env.DB.prepare(
        'UPDATE user_personas SET is_default = 1 WHERE id = ? AND user_id = ?'
      ).bind(personaId, user.id).run();
    } else {
      await env.DB.prepare(
        'UPDATE user_personas SET is_default = 0 WHERE user_id = ?'
      ).bind(user.id).run();
    }

    return ok(null, '人设已切换');
  });

  // DELETE /api/user/personas/:id
  router.delete('/api/user/personas/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await env.DB.prepare(
      'DELETE FROM user_personas WHERE id = ? AND user_id = ?'
    ).bind(id, user.id).run();
    return ok(null, '人设已删除');
  });
}


// ===== lib/notify.js =====
/**
 * 站内通知创建工具
 */

const TYPE_LIMITS = 40;

async function notify(env, { userId, type, title, content = null, link = null, relatedId = null }) {
  if (!userId || !type || !title) return null;
  try {
    const id = newId('ntf');
    await env.DB.prepare(
      `INSERT INTO notifications (id, user_id, type, title, content, link, is_read, related_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).bind(id, userId, type, String(title).slice(0, 128),
      content === null ? null : String(content).slice(0, 1000),
      link, relatedId, Date.now()).run();

    if (Math.random() < 0.05) {
      await env.DB.prepare(
        `DELETE FROM notifications
          WHERE user_id = ? AND id NOT IN (
            SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
          )`
      ).bind(userId, userId, TYPE_LIMITS).run();
    }
    return id;
  } catch {
    return null;
  }
}

async function markRead(env, userId, ids) {
  if (!ids.length) return 0;
  let changes = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const placeholders = chunk.map(() => '?').join(',');
    const r = await env.DB.prepare(
      `UPDATE notifications SET is_read = 1
        WHERE user_id = ? AND is_read = 0 AND id IN (${placeholders})`
    ).bind(userId, ...chunk).run();
    changes += r.meta?.changes || 0;
  }
  return changes;
}


// ===== lib/cache.js =====
/**
 * KV 缓存层（性能优化）
 */

const DEFAULT_TTL = 60;

async function cached(env, key, ttlSeconds, loader) {
  try {
    const hit = await env.KV.get(key);
    if (hit !== null) {
      return JSON.parse(hit);
    }
  } catch { /* KV 读失败直接走 DB */ }

  const value = await loader();
  try {
    await env.KV.put(key, JSON.stringify(value), {
      expirationTtl: ttlSeconds || DEFAULT_TTL,
    });
  } catch { /* KV 写失败静默 */ }
  return value;
}

async function invalidateKey(env, key) {
  try { await env.KV.delete(key); } catch { /* ignore */ }
}

async function registerCacheKey(env, key) {
  try {
    const raw = await env.KV.get('cachekeys', 'json');
    const list = raw || [];
    if (!list.includes(key) && list.length < 500) {
      list.push(key);
      await env.KV.put('cachekeys', JSON.stringify(list));
    }
  } catch { /* ignore */ }
}

async function invalidateCache(env, prefix) {
  try {
    const raw = await env.KV.get('cachekeys', 'json');
    const list = raw || [];
    const matched = list.filter((k) => k.startsWith(prefix));
    for (const k of matched) {
      await env.KV.delete(k);
    }
    if (matched.length) {
      await env.KV.put('cachekeys', JSON.stringify(list.filter((k) => !k.startsWith(prefix))));
    }
  } catch { /* ignore */ }
}

const keys = {
  convList: (userId) => `convlist:${userId}`,
  charList: (query) => `charlist:${query}`,
  sysSetting: (k) => `sys:${k}`,
  userProfile: (userId) => `user:${userId}`,
};


// ===== routes/admin.js =====
/** 管理后台（19 个接口）v4.0 —— 四级权限 + 注册审核 + 管理员管理 */

function pageNum(url, dflt = 1) { const n = parseInt(url.searchParams.get('page') || String(dflt), 10); return Number.isInteger(n) && n > 0 ? n : dflt; }
function pageSize(url, dflt = 20, max = 100) { const n = parseInt(url.searchParams.get('size') || String(dflt), 10); return Number.isInteger(n) && n >= 1 && n <= max ? n : dflt; }

function registerAdminRoutes(router) {

  // ========== 数据看板（等级 3） ==========
  router.get('/api/admin/stats', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 3);
    const today = new Date().toISOString().slice(0, 10);
    const now = Date.now();
    const dayStart = new Date(today + 'T00:00:00Z').getTime();
    const [users, chars, convs, msgs, reports, bans, usageToday, msgs7d, approvals] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_today FROM users`).bind(dayStart).first(),
      env.DB.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN visibility = 'public' AND is_archived = 0 THEN 1 ELSE 0 END) AS public_count FROM characters`).first(),
      env.DB.prepare(`SELECT COUNT(*) AS total FROM conversations`).first(),
      env.DB.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS today FROM messages`).bind(dayStart).first(),
      env.DB.prepare(`SELECT SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending FROM reports`).first(),
      env.DB.prepare(`SELECT COUNT(*) AS total FROM users WHERE is_banned = 1`).first(),
      env.DB.prepare(`SELECT COALESCE(SUM(ai_calls), 0) AS ai_calls, COALESCE(SUM(ai_calls), 0) AS ai_today, COALESCE(SUM(input_tokens), 0) AS input_tokens, COALESCE(SUM(output_tokens), 0) AS output_tokens, COALESCE(SUM(message_sent), 0) AS messages_sent FROM usage_stats WHERE date = ?`).bind(today).first(),
      env.DB.prepare(`SELECT date(created_at / 1000, 'unixepoch') AS date, COUNT(*) AS count FROM messages WHERE created_at >= ? GROUP BY date ORDER BY date ASC`).bind(now - 7 * 86400000).all(),
      env.DB.prepare(`SELECT COUNT(*) AS c FROM users WHERE account_status = 'pending'`).first(),
    ]);
    return ok({ stats: {
      total_users: users?.total || 0, new_users_today: users?.new_today || 0,
      total_characters: chars?.total || 0, public_characters: chars?.public_count || 0,
      total_conversations: convs?.total || 0, active_conversations: convs?.total || 0,
      total_messages: msgs?.total || 0, messages_today: msgs?.today || 0,
      pending_reports: reports?.pending || 0, banned_users: bans?.total || 0,
      pending_approvals: approvals?.c || 0,
      ai_calls: usageToday?.ai_calls || 0, ai_calls_today: usageToday?.ai_today || 0,
      total_tokens: (usageToday?.input_tokens || 0) + (usageToday?.output_tokens || 0),
      input_tokens: usageToday?.input_tokens || 0, output_tokens: usageToday?.output_tokens || 0,
      daily_messages: msgs7d.results || [],
    }});
  });

  // ========== 用户审核（等级 2） ==========
  router.get('/api/admin/approvals', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 2);
    const url = new URL(request.url);
    const page = pageNum(url); const size = pageSize(url);
    const status = url.searchParams.get('status') || 'pending';
    const q = (url.searchParams.get('q') || '').trim();
    let where = ` WHERE u.account_status = ?`;
    const binds = [status];
    if (q) {
      const e = q.replace(/[\\%_]/g, (c) => '\\' + c);
      where += ` AND (u.username LIKE ? ESCAPE '\\' OR u.nickname LIKE ? ESCAPE '\\')`;
      binds.push('%' + e + '%', '%' + e + '%');
    }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM users u${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT u.id, u.username, u.nickname, u.email, u.date_of_birth, u.content_clearance,
              u.account_status, u.approval_reason, u.reject_reason, u.approved_by, u.approved_at,
              u.created_at, u.avatar
         FROM users u${where}
        ORDER BY CASE u.account_status WHEN 'pending' THEN 0 ELSE 1 END, u.created_at DESC
        LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    return okPage(results || [], total, null, page * size < total);
  });

  // 通过审核（等级 2）
  router.put('/api/admin/approvals/:id/approve', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const id = param(request, 'id');
    const target = await env.DB.prepare(
      `SELECT id, username, nickname, account_status FROM users WHERE id = ?`
    ).bind(id).first();
    if (!target) throw err.userNotFound();
    if (target.account_status === 'approved') throw err.duplicate('该账号已通过审核');
    if (target.account_status === 'banned') throw err.forbidden('账号已被封禁，不能通过审核');

    const now = Date.now();
    await env.DB.prepare(
      `UPDATE users SET account_status = 'approved', reject_reason = NULL,
         approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?`
    ).bind(admin.id, now, now, id).run();

    await notify(env, {
      userId: id, type: 'registration',
      title: '注册申请已通过审核',
      content: '欢迎加入夜航船，现在可以登录了！',
      link: '/login',
    });
    await writeAudit(env, {
      actorId: admin.id, action: 'admin.approve_user', targetType: 'user',
      targetId: id, detail: { username: target.username }, request,
    });
    return ok({ account_status: 'approved' }, '已通过审核');
  });

  // 拒绝审核（等级 2）
  router.put('/api/admin/approvals/:id/reject', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const target = await env.DB.prepare(
      `SELECT id, username, nickname, account_status FROM users WHERE id = ?`
    ).bind(id).first();
    if (!target) throw err.userNotFound();
    if (target.account_status === 'approved') throw err.forbidden('账号已通过审核，不能拒绝（可使用封禁）');

    const reason = body.reason ? String(body.reason).slice(0, 500) : null;
    const now = Date.now();
    await env.DB.prepare(
      `UPDATE users SET account_status = 'rejected', reject_reason = ?,
         approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?`
    ).bind(reason, admin.id, now, now, id).run();

    // 拒绝时吊销会话
    await env.DB.prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?').bind(id).run();

    await notify(env, {
      userId: id, type: 'registration',
      title: '注册申请未通过',
      content: reason ? `原因：${reason}。可修改信息后重新提交申请` : '可修改信息后重新提交申请',
      link: '/register',
    });
    await writeAudit(env, {
      actorId: admin.id, action: 'admin.reject_user', targetType: 'user',
      targetId: id, detail: { username: target.username, reason }, request,
    });
    return ok({ account_status: 'rejected', reason }, '已拒绝');
  });

  // ========== 用户管理（等级 3） ==========
  router.get('/api/admin/users', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 3);
    const url = new URL(request.url);
    const page = pageNum(url); const size = pageSize(url);
    const q = (url.searchParams.get('q') || '').trim();
    const status = url.searchParams.get('status');
    const role = url.searchParams.get('role');
    let where = ' WHERE 1=1';
    const binds = [];
    if (q) {
      const e = q.replace(/[\\%_]/g, (c) => '\\' + c);
      where += ` AND (username LIKE ? ESCAPE '\\' OR nickname LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\')`;
      binds.push('%' + e + '%', '%' + e + '%', '%' + e + '%');
    }
    if (status && ['pending', 'approved', 'rejected', 'banned'].includes(status)) {
      where += ' AND account_status = ?'; binds.push(status);
    }
    if (role && ['1', '2', '3', '4'].includes(role)) {
      where += ' AND role_level = ?'; binds.push(parseInt(role, 10));
    }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM users${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT id, username, nickname, avatar, email, status, role_level, account_status,
              is_admin, is_banned, ban_reason, ban_until, content_clearance, age_verified,
              created_at, last_seen_at
         FROM users${where}
        ORDER BY role_level DESC, created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    return okPage((results || []).map((r) => ({
      ...r,
      is_admin: !!r.is_admin,
      is_banned: !!r.is_banned,
      role_name: ROLE_NAMES[r.role_level || 1],
    })), total, null, page * size < total);
  });

  // 封禁/解封（等级 3）
  router.put('/api/admin/users/:id/ban', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 3);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const target = await env.DB.prepare(
      'SELECT id, username, nickname, is_banned, role_level FROM users WHERE id = ?'
    ).bind(id).first();
    if (!target) throw err.userNotFound();
    if (id === admin.id) throw err.forbidden('不能封禁自己');
    if ((target.role_level || 1) >= (admin.role_level || 1)) {
      throw err.forbidden('不能封禁同级或更高级别的管理员');
    }
    const banned = !!body.banned;
    if (banned) {
      const reason = body.reason ? String(body.reason).slice(0, 500) : '违规';
      const duration = ['1d', '7d', '30d', 'perm'].includes(body.duration) ? body.duration : '7d';
      const durMs = { '1d': 86400000, '7d': 604800000, '30d': 2592000000 }[duration];
      const until = duration === 'perm' ? 0 : Date.now() + durMs;
      await env.DB.batch([
        env.DB.prepare(`UPDATE users SET is_banned = 1, ban_reason = ?, ban_until = ?, updated_at = ? WHERE id = ?`).bind(reason, until, Date.now(), id),
        env.DB.prepare(`INSERT INTO user_bans (id, user_id, admin_id, reason, duration, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(newId('ban'), id, admin.id, reason, duration, Date.now(), until || null),
        env.DB.prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?').bind(id),
      ]);
      await notify(env, { userId: id, type: 'moderation', title: '账号已被封禁', content: `原因：${reason}${duration === 'perm' ? '（永久）' : '（' + duration + '）'}` });
      await writeAudit(env, { actorId: admin.id, action: 'admin.ban_user', targetType: 'user', targetId: id, detail: { reason, duration }, request });
      return ok({ banned: true, reason, duration }, '已封禁');
    }
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET is_banned = 0, ban_reason = NULL, ban_until = NULL, updated_at = ? WHERE id = ?`).bind(Date.now(), id),
      env.DB.prepare('UPDATE user_bans SET expires_at = ? WHERE user_id = ? AND expires_at IS NULL').bind(Date.now(), id),
    ]);
    await notify(env, { userId: id, type: 'moderation', title: '账号已解封', content: '欢迎回来' });
    await writeAudit(env, { actorId: admin.id, action: 'admin.unban_user', targetType: 'user', targetId: id, request });
    return ok({ banned: false }, '已解封');
  });

  // ========== 管理员管理（等级 4） ==========
  router.get('/api/admin/admins', async (request, env, ctx) => {
    await requireSuperAdmin(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT id, username, nickname, avatar, role_level, account_status, created_at, last_seen_at
         FROM users WHERE role_level >= 2 ORDER BY role_level DESC, created_at ASC`
    ).all();
    return ok({ list: (results || []).map((r) => ({ ...r, role_name: ROLE_NAMES[r.role_level || 1] })) });
  });

  router.put('/api/admin/users/:id/role', async (request, env, ctx) => {
    const admin = await requireSuperAdmin(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const target = await env.DB.prepare(
      'SELECT id, nickname, username, role_level, account_status FROM users WHERE id = ?'
    ).bind(id).first();
    if (!target) throw err.userNotFound();

    // 最高管理者不能被任何人操作
    if ((target.role_level || 1) === 4 && id !== admin.id) {
      throw err.forbidden('最高管理者账号不能被他人修改');
    }
    // 不能修改自己
    if (id === admin.id) throw err.forbidden('不能修改自己的权限等级');

    const next = parseInt(body.role_level, 10);
    if (![1, 2, 3, 4].includes(next)) throw err.invalidParams('role_level 必须为 1-4');
    if ((target.role_level || 1) === next) throw err.duplicate('等级未变化');
    // 只有最高管理者能任命最高管理者
    if (next === 4) throw err.forbidden('最高管理者只能由系统初始账号担任，不能任命他人');

    const now = Date.now();
    const isNextAdmin = next >= 3 ? 1 : 0;
    await env.DB.prepare(
      'UPDATE users SET role_level = ?, is_admin = ?, updated_at = ? WHERE id = ?'
    ).bind(next, isNextAdmin, now, id).run();

    await notify(env, {
      userId: id, type: 'system',
      title: `你的权限等级已调整为「${ROLE_NAMES[next]}」`,
      content: `操作人：${admin.nickname}`,
    });
    await writeAudit(env, {
      actorId: admin.id,
      action: next > (target.role_level || 1) ? 'admin.promote_user' : 'admin.demote_user',
      targetType: 'user', targetId: id,
      detail: { from: target.role_level || 1, to: next, username: target.username },
      request,
    });
    return ok({ role_level: next, role_name: ROLE_NAMES[next], is_admin: !!isNextAdmin }, `已设为${ROLE_NAMES[next]}`);
  });

  // ========== 角色管理（等级 2） ==========
  router.get('/api/admin/characters', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 2);
    const url = new URL(request.url);
    const page = pageNum(url); const size = pageSize(url);
    const visibility = url.searchParams.get('visibility');
    const rating = url.searchParams.get('rating');
    const featured = url.searchParams.get('featured');
    const q = (url.searchParams.get('q') || '').trim();
    let where = ' WHERE 1=1';
    const binds = [];
    if (visibility && ['private', 'unlisted', 'public'].includes(visibility)) { where += ' AND c.visibility = ?'; binds.push(visibility); }
    if (rating && ['safe', 'mild', 'mature', 'explicit'].includes(rating)) { where += ' AND c.content_rating = ?'; binds.push(rating); }
    if (featured === '1') where += ' AND c.is_featured = 1';
    if (featured === '0') where += ' AND c.is_featured = 0';
    if (q) { const e = q.replace(/[\\%_]/g, (c) => '\\' + c); where += ` AND c.name LIKE ? ESCAPE '\\'`; binds.push('%' + e + '%'); }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM characters c${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT c.*, u.nickname AS creator_name FROM characters c LEFT JOIN users u ON u.id = c.creator_id${where} ORDER BY c.is_featured DESC, c.updated_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    return okPage(results || [], total, null, page * size < total);
  });

  // 精选/取消精选（等级 2）
  router.put('/api/admin/characters/:id/feature', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const row = await env.DB.prepare('SELECT id, name, creator_id, is_featured FROM characters WHERE id = ?').bind(id).first();
    if (!row) throw err.characterNotFound();
    const next = body.featured ? 1 : 0;
    if (next === row.is_featured) throw err.duplicate('状态未变化');
    await env.DB.prepare('UPDATE characters SET is_featured = ?, updated_at = ? WHERE id = ?').bind(next, Date.now(), id).run();
    if (row.creator_id) {
      await notify(env, { userId: row.creator_id, type: 'system', title: next ? `你的角色「${row.name}」被选为精选` : `你的角色「${row.name}」已取消精选`, link: '#/characters/' + id, relatedId: id });
    }
    await invalidateCache(env, 'charlist:*');
    await writeAudit(env, { actorId: admin.id, action: next ? 'admin.feature_char' : 'admin.unfeature_char', targetType: 'character', targetId: id, request });
    return ok({ featured: !!next }, next ? '已设为精选' : '已取消精选');
  });

  // 修改角色内容分级（等级 2）
  router.put('/api/admin/characters/:id/rating', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const rating = ['safe', 'mild', 'mature', 'explicit'].includes(body.content_rating)
      ? body.content_rating : null;
    if (!rating) throw err.invalidParams('content_rating 必须为 safe/mild/mature/explicit');
    const row = await env.DB.prepare('SELECT id, name, content_rating FROM characters WHERE id = ?').bind(id).first();
    if (!row) throw err.characterNotFound();
    await env.DB.prepare('UPDATE characters SET content_rating = ?, updated_at = ? WHERE id = ?')
      .bind(rating, Date.now(), id).run();
    await invalidateCache(env, 'charlist:*');
    await writeAudit(env, {
      actorId: admin.id, action: 'admin.change_char_rating', targetType: 'character',
      targetId: id, detail: { from: row.content_rating, to: rating }, request,
    });
    return ok({ content_rating: rating }, '内容分级已更新');
  });

  // 下架/恢复角色（等级 2）
  router.put('/api/admin/characters/:id/takedown', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const row = await env.DB.prepare(
      'SELECT id, name, visibility, is_archived FROM characters WHERE id = ?'
    ).bind(id).first();
    if (!row) throw err.characterNotFound();
    const takeDown = !!body.takedown;
    const nextVisibility = takeDown ? 'private' : 'public';
    const nextArchived = takeDown ? 1 : 0;
    if (row.visibility === nextVisibility && row.is_archived === nextArchived) {
      throw err.duplicate('状态未变化');
    }
    await env.DB.prepare(
      'UPDATE characters SET visibility = ?, is_archived = ?, updated_at = ? WHERE id = ?'
    ).bind(nextVisibility, nextArchived, Date.now(), id).run();
    if (row.creator_id) {
      await notify(env, {
        userId: row.creator_id, type: 'moderation',
        title: takeDown ? `你的角色「${row.name}」已被下架` : `你的角色「${row.name}」已恢复上架`,
        link: '#/characters/' + id, relatedId: id,
      });
    }
    await invalidateCache(env, 'charlist:*');
    await writeAudit(env, {
      actorId: admin.id, action: takeDown ? 'admin.takedown_char' : 'admin.restore_char',
      targetType: 'character', targetId: id, request,
    });
    return ok({ visibility: nextVisibility, is_archived: !!nextArchived }, takeDown ? '已下架' : '已恢复上架');
  });

  // ========== 举报处理（等级 2） ==========
  router.get('/api/admin/reports', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 2);
    const url = new URL(request.url);
    const page = pageNum(url); const size = pageSize(url);
    const status = url.searchParams.get('status');
    const type = url.searchParams.get('type');
    let where = ' WHERE 1=1';
    const binds = [];
    if (status && ['pending', 'resolved', 'dismissed'].includes(status)) { where += ' AND r.status = ?'; binds.push(status); }
    if (type && ['user', 'character', 'message', 'conversation'].includes(type)) { where += ' AND r.target_type = ?'; binds.push(type); }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM reports r${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT r.*, u.nickname AS reporter_name, u.username AS reporter_username FROM reports r LEFT JOIN users u ON u.id = r.reporter_id${where} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    return okPage(results || [], total, null, page * size < total);
  });

  router.put('/api/admin/reports/:id', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const report = await env.DB.prepare('SELECT * FROM reports WHERE id = ?').bind(id).first();
    if (!report) throw err.notFound('举报不存在');
    if (report.status !== 'pending') throw err.duplicate('该举报已处理');
    const action = ['dismiss', 'warn', 'remove_content', 'ban_user'].includes(body.action) ? body.action : 'dismiss';
    const note = body.note ? String(body.note).slice(0, 1000) : null;
    const now = Date.now();
    const batch = [
      env.DB.prepare(`UPDATE reports SET status = ?, handled_by = ?, handled_at = ?, handle_note = ? WHERE id = ? AND status = 'pending'`).bind(action === 'dismiss' ? 'dismissed' : 'resolved', admin.id, now, note, id),
    ];
    if (action === 'remove_content') {
      if (report.target_type === 'message') batch.push(env.DB.prepare('UPDATE messages SET is_deleted = 1, updated_at = ? WHERE id = ?').bind(now, report.target_id));
      else if (report.target_type === 'character') batch.push(env.DB.prepare(`UPDATE characters SET visibility = 'private', is_archived = 1, updated_at = ? WHERE id = ?`).bind(now, report.target_id));
    }
    if (action === 'ban_user') {
      const banTarget = report.target_type === 'user' ? report.target_id : report.target_type === 'character' ? (await env.DB.prepare('SELECT creator_id FROM characters WHERE id = ?').bind(report.target_id).first())?.creator_id : report.target_type === 'message' ? (await env.DB.prepare('SELECT sender_id FROM messages WHERE id = ?').bind(report.target_id).first())?.sender_id : null;
      if (banTarget && banTarget !== admin.id) {
        batch.push(env.DB.prepare(`UPDATE users SET is_banned = 1, ban_reason = ?, ban_until = ?, updated_at = ? WHERE id = ?`).bind(`举报处理：${note || '违规'}`, now + 7 * 86400000, now, banTarget));
        batch.push(env.DB.prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?').bind(banTarget));
        batch.push(env.DB.prepare(`INSERT INTO user_bans (id, user_id, admin_id, reason, duration, created_at, expires_at) VALUES (?, ?, ?, ?, '7d', ?, ?)`).bind(newId('ban'), banTarget, admin.id, `举报处理：${note || '违规'}`, now, now + 7 * 86400000));
      }
    }
    await env.DB.batch(batch);
    await notify(env, { userId: report.reporter_id, type: 'moderation', title: `你的举报已处理（${{ dismiss: '驳回', warn: '警告', remove_content: '内容已删除', ban_user: '账号已封禁' }[action]}）`, content: note, relatedId: id });
    await writeAudit(env, { actorId: admin.id, action: 'admin.handle_report', targetType: 'report', targetId: id, detail: { report_action: action, target_type: report.target_type, note }, request });
    return ok({ status: action === 'dismiss' ? 'dismissed' : 'resolved', action }, '举报已处理');
  });

  // ========== 系统设置（等级 3） ==========
  router.get('/api/admin/settings', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 3);
    const { results } = await env.DB.prepare('SELECT key, value, updated_by, updated_at FROM system_settings ORDER BY key ASC').all();
    const settings = {};
    for (const r of results || []) {
      if (r.key === 'admin_key') settings.admin_key = r.value ? '(已设置，不显示)' : '(未设置)';
      else settings[r.key] = r.value;
    }
    return ok({ settings });
  });

  router.put('/api/admin/settings', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 3);
    const body = await readJSON(request);
    const entries = body.settings && typeof body.settings === 'object' ? Object.entries(body.settings) : [[body.key, body.value]];
    if (!entries.length || !entries[0][0]) throw err.invalidParams('缺少 key');
    const now = Date.now();
    const batch = []; const updated = [];
    for (const [key, value] of entries) {
      if (typeof key !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(key)) throw err.invalidParams('非法设置键名：' + String(key).slice(0, 32));
      if (value === undefined || value === null) continue;
      const val = String(value).slice(0, 8000);
      batch.push(env.DB.prepare(
        `INSERT INTO system_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      ).bind(key, val, admin.id, now));
      updated.push(key);
    }
    if (!batch.length) throw err.invalidParams('没有可写入的设置');
    await env.DB.batch(batch);
    await invalidateCache(env, 'sys:*');
    await writeAudit(env, { actorId: admin.id, action: 'admin.update_settings', targetType: 'system_settings', detail: { keys: updated }, request });
    return ok({ updated }, `已更新 ${updated.length} 项设置`);
  });

  // ========== 功能开关 / 灰度（等级 3） ==========
  router.get('/api/admin/features', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 3);
    const { results } = await env.DB.prepare(
      'SELECT key, enabled, description, rollout_percent, whitelist, updated_by, updated_at FROM feature_flags ORDER BY key ASC'
    ).all();
    return ok({ list: (results || []).map((r) => ({
      ...r,
      enabled: !!r.enabled,
      whitelist: safeParseArr(r.whitelist),
    })) });
  });

  router.put('/api/admin/features/:key', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 3);
    const key = param(request, 'key');
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(key)) throw err.invalidParams('非法开关键名');
    const body = await readJSON(request);
    const row = await env.DB.prepare('SELECT key, enabled FROM feature_flags WHERE key = ?').bind(key).first();
    if (!row) throw err.notFound('功能开关不存在');

    const sets = []; const binds = [];
    if (body.enabled !== undefined) { sets.push('enabled = ?'); binds.push(body.enabled ? 1 : 0); }
    if (body.description !== undefined) { sets.push('description = ?'); binds.push(String(body.description).slice(0, 500)); }
    if (body.rollout_percent !== undefined) {
      const p = parseInt(body.rollout_percent, 10);
      if (!Number.isInteger(p) || p < 0 || p > 100) throw err.invalidParams('rollout_percent 必须为 0-100');
      sets.push('rollout_percent = ?'); binds.push(p);
    }
    if (body.whitelist !== undefined) {
      if (!Array.isArray(body.whitelist)) throw err.invalidParams('whitelist 必须是数组');
      sets.push('whitelist = ?'); binds.push(JSON.stringify(body.whitelist.slice(0, 1000)));
    }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_by = ?'); sets.push('updated_at = ?');
    binds.push(admin.id, Date.now(), key);
    await env.DB.prepare(`UPDATE feature_flags SET ${sets.join(', ')} WHERE key = ?`).bind(...binds).run();
    await invalidateCache(env, `feat:${key}`);
    await writeAudit(env, {
      actorId: admin.id, action: 'admin.update_feature', targetType: 'feature_flag',
      targetId: key, detail: body, request,
    });
    return ok({ key, ...body }, '开关已更新');
  });

  // ========== 审计日志（等级 3） ==========
  router.get('/api/admin/audit-logs', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 3);
    const url = new URL(request.url);
    const page = pageNum(url); const size = pageSize(url, 30, 100);
    const action = url.searchParams.get('action');
    const actorId = url.searchParams.get('actor_id');
    const days = Math.min(90, Math.max(1, parseInt(url.searchParams.get('days') || '30', 10)));
    let where = ' WHERE created_at >= ?';
    const binds = [Date.now() - days * 86400000];
    if (action) { where += ' AND action LIKE ?'; binds.push('%' + action.replace(/[\\%_]/g, (c) => '\\' + c) + '%'); }
    if (actorId) { where += ' AND actor_id = ?'; binds.push(actorId); }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM audit_logs${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT a.*, u.nickname AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id${where} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    return okPage(results || [], total, null, page * size < total);
  });
}

function safeParseArr(s) {
  try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; }

  // ===== PUT /api/admin/clearance-keys/:id（禁用/启用密钥） =====
  router.put('/api/admin/clearance-keys/:id', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 3);
    const id = param(request, 'id');
    const body = await readJSON(request);

    const row = await env.DB.prepare(
      'SELECT id FROM admin_clearance_keys WHERE id = ?'
    ).bind(id).first();
    if (!row) throw err.notFound('密钥不存在');

    const sets = []; const binds = [];
    if (body.is_active !== undefined) { sets.push('is_active = ?'); binds.push(body.is_active ? 1 : 0); }
    if (body.expires_at !== undefined) { sets.push('expires_at = ?'); binds.push(body.expires_at || null); }
    if (body.max_uses !== undefined) { sets.push('max_uses = ?'); binds.push(Number(body.max_uses)); }
    if (body.note !== undefined) { sets.push('note = ?'); binds.push(String(body.note).slice(0, 500)); }

    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    binds.push(id);
    await env.DB.prepare(
      `UPDATE admin_clearance_keys SET ${sets.join(', ')} WHERE id = ?`
    ).bind(...binds).run();

    await writeAudit(env, {
      actorId: admin.id, action: 'admin.update_clearance_key',
      targetType: 'clearance_key', targetId: id, detail: body, request,
    });

    return ok(null, '密钥已更新');
  });
}

// ===== routes/characterStates.js =====
/** 角色状态（4 个接口） */

const HEALTH_STATES = ['healthy', 'injured', 'sick', 'poisoned', 'exhausted', 'dead'];

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

async function requireCharInConv(env, conversationId, characterId) {
  const m = await env.DB.prepare(
    `SELECT 1 AS x FROM conversation_members WHERE conversation_id = ? AND member_id = ? AND member_type = 'character' AND left_at IS NULL`
  ).bind(conversationId, characterId).first();
  if (!m) throw err.characterNotFound();
  const c = await env.DB.prepare('SELECT id, name, avatar FROM characters WHERE id = ?').bind(characterId).first();
  if (!c) throw err.characterNotFound();
  return c;
}

function safeArr(v) { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }

function stateOut(row) {
  if (!row) return null;
  return { id: row.id, conversation_id: row.conversation_id, character_id: row.character_id,
    mood: row.mood ?? null, emotion: row.emotion || 'neutral', energy: row.energy ?? 100,
    health_status: row.health_status || 'healthy', inventory: safeArr(row.inventory),
    buffs: safeArr(row.buffs), updated_at: row.updated_at };
}

function clampInt(v, min, max, field) {
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw err.invalidParams('字段 ' + field + ' 必须是整数');
  return Math.max(min, Math.min(max, n));
}

function validateEnum(v, allowed, field) {
  if (typeof v !== 'string' || !allowed.includes(v)) throw err.invalidParams('字段 ' + field + ' 必须是 ' + allowed.join('/') + ' 之一');
  return v;
}

function validateList(v, max, field) {
  if (!Array.isArray(v)) throw err.invalidParams('字段 ' + field + ' 必须是数组');
  return v.filter((x) => typeof x === 'string').slice(0, max);
}

function registerCharacterStateRoutes(router) {
  router.get('/api/conversations/:id/character-states', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const { results } = await env.DB.prepare(
      `SELECT s.*, c.name AS character_name, c.avatar AS character_avatar FROM character_states s LEFT JOIN characters c ON c.id = s.character_id WHERE s.conversation_id = ? ORDER BY s.updated_at DESC`
    ).bind(id).all();
    const list = (results || []).map((r) => ({ ...stateOut(r), character_name: r.character_name || null, character_avatar: r.character_avatar || null }));
    return ok({ list, total: list.length });
  });

  router.put('/api/conversations/:id/character-states/:cid', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const cid = param(request, 'cid');
    await requireMember(env, user, id);
    await requireCharInConv(env, id, cid);
    const body = await readJSON(request);
    const now = Date.now();
    let state = await env.DB.prepare('SELECT * FROM character_states WHERE conversation_id = ? AND character_id = ?').bind(id, cid).first();
    const incoming = {
      mood: body.mood !== undefined ? optStr(body, 'mood', { max: 64 }) : undefined,
      emotion: body.emotion !== undefined ? optStr(body, 'emotion', { max: 32 }) : undefined,
      energy: body.energy !== undefined ? clampInt(body.energy, 0, 100, 'energy') : undefined,
      health_status: body.health_status !== undefined ? validateEnum(body.health_status, HEALTH_STATES, 'health_status') : undefined,
      inventory: body.inventory !== undefined ? validateList(body.inventory, 50, 'inventory') : undefined,
      buffs: body.buffs !== undefined ? validateList(body.buffs, 20, 'buffs') : undefined,
    };
    const patch = {};
    for (const [k, v] of Object.entries(incoming)) if (v !== undefined) patch[k] = v;
    if (Object.keys(patch).length === 0) throw err.invalidParams('没有需要更新的状态字段');
    const historyRows = [];
    if (!state) {
      const id2 = newId('cst');
      const merged = { mood: patch.mood ?? null, emotion: patch.emotion ?? 'neutral',
        energy: patch.energy ?? 100, health_status: patch.health_status ?? 'healthy',
        inventory: JSON.stringify(patch.inventory ?? []), buffs: JSON.stringify(patch.buffs ?? []) };
      await env.DB.prepare(
        `INSERT INTO character_states (id, conversation_id, character_id, mood, emotion, energy, health_status, inventory, buffs, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id2, id, cid, merged.mood, merged.emotion, merged.energy, merged.health_status, merged.inventory, merged.buffs, now).run();
      state = await env.DB.prepare('SELECT * FROM character_states WHERE id = ?').bind(id2).first();
    } else {
      for (const [k, v] of Object.entries(patch)) {
        const oldVal = Array.isArray(state[k]) ? JSON.stringify(state[k]) : state[k];
        const newVal = Array.isArray(v) ? JSON.stringify(v) : v;
        if (String(oldVal ?? '') !== String(newVal ?? '')) historyRows.push({ field: k, old: String(oldVal ?? ''), new: String(newVal ?? '') });
      }
      const sets = Object.keys(patch).map((k) => k + ' = ?');
      const binds = Object.values(patch).map((v) => Array.isArray(v) ? JSON.stringify(v) : v);
      await env.DB.prepare(`UPDATE character_states SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...binds, now, state.id).run();
      state = await env.DB.prepare('SELECT * FROM character_states WHERE id = ?').bind(state.id).first();
    }
    for (const h of historyRows) {
      await env.DB.prepare(
        `INSERT INTO character_state_history (id, conversation_id, character_id, field_name, old_value, new_value, trigger_message_id, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
      ).bind(newId('csh'), id, cid, h.field, h.old, h.new, now).run();
    }
    return ok({ state: stateOut(state), changed_fields: historyRows }, '角色状态已更新');
  });

  router.get('/api/conversations/:id/character-states/:cid/history', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const cid = param(request, 'cid');
    await requireMember(env, user, id);
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '30', 10)));
    const total = (await env.DB.prepare('SELECT COUNT(*) AS c FROM character_state_history WHERE conversation_id = ? AND character_id = ?').bind(id, cid).first())?.c || 0;
    const { results } = await env.DB.prepare(
      'SELECT * FROM character_state_history WHERE conversation_id = ? AND character_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
    ).bind(id, cid, size, (page - 1) * size).all();
    return okPage(results || [], total, null, page * size < total);
  });

  router.post('/api/conversations/:id/character-states/:cid/reset', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const cid = param(request, 'cid');
    await requireMember(env, user, id);
    await requireCharInConv(env, id, cid);
    const now = Date.now();
    const state = await env.DB.prepare('SELECT * FROM character_states WHERE conversation_id = ? AND character_id = ?').bind(id, cid).first();
    if (state) {
      const snapshot = [['mood', state.mood], ['emotion', state.emotion], ['energy', state.energy], ['health_status', state.health_status], ['inventory', state.inventory], ['buffs', state.buffs]];
      for (const [field, val] of snapshot) {
        await env.DB.prepare(
          `INSERT INTO character_state_history (id, conversation_id, character_id, field_name, old_value, new_value, trigger_message_id, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
        ).bind(newId('csh'), id, cid, field, String(val ?? ''), '(reset)', now).run();
      }
      await env.DB.prepare(
        `UPDATE character_states SET mood = NULL, emotion = 'neutral', energy = 100, health_status = 'healthy', inventory = '[]', buffs = '[]', updated_at = ? WHERE conversation_id = ? AND character_id = ?`
      ).bind(now, id, cid).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO character_states (id, conversation_id, character_id, mood, emotion, energy, health_status, inventory, buffs, updated_at) VALUES (?, ?, ?, NULL, 'neutral', 100, 'healthy', '[]', '[]', ?)`
      ).bind(newId('cst'), id, cid, now).run();
    }
    const updated = await env.DB.prepare('SELECT * FROM character_states WHERE conversation_id = ? AND character_id = ?').bind(id, cid).first();
    return ok({ state: stateOut(updated) }, '角色状态已重置');
  });
}


// ===== routes/messages.js =====
/**
 * 消息模块（12 个接口）
 */
import {
  readJSON, requireStr, optStr, param, requireEnum,
} from '../lib/validation.js';

const CONTENT_TYPES = ['text', 'image', 'system', 'roll'];
const MAX_LEN = 8000;

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

async function ensureConvClearance(env, user, conversationId) {
  // 检查会话中所有角色的最高分级
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT c.content_rating FROM conversation_members cm
       JOIN characters c ON c.id = cm.member_id
      WHERE cm.conversation_id = ? AND cm.member_type = 'character' AND cm.left_at IS NULL`
  ).bind(conversationId).all();
  
  const ratings = (results || []).map((r) => r.content_rating);
  const { ensureClearance } = await import('../lib/content.js');
  for (const rating of ratings) {
    await ensureClearance(env, user, rating, 'conversation', conversationId);
  }
}

async function resolveReply(env, conversationId, replyToId) {
  const r = await env.DB.prepare(
    'SELECT id, content FROM messages WHERE id = ? AND conversation_id = ? AND is_deleted = 0'
  ).bind(replyToId, conversationId).first();
  if (!r) throw err.messageNotFound();
  return r;
}

// ---- AI 触发引擎（阶段 3） ----

function evaluateAiTrigger(settings, message, aiMembers, senderType) {
  const mode = settings?.ai_reply_mode || 'mention';
  const result = { should: false, characterIds: [], mode };

  if (senderType !== 'user') return result;
  if (mode === 'manual') return result;

  const allIds = aiMembers.map((m) => m.member_id);

  if (mode === 'always') {
    result.should = allIds.length > 0;
    result.characterIds = allIds;
    return result;
  }

  if (mode === 'random') {
    const prob = Math.min(100, Math.max(0, settings.ai_reply_probability ?? 50));
    if (Math.random() * 100 < prob && allIds.length > 0) {
      result.should = true;
      result.characterIds = allIds;
    }
    return result;
  }

  if (mode === 'mention') {
    const hits = [];
    for (const m of aiMembers) {
      const name = m.nickname_in_chat || m.display_name || '';
      if (name && message.includes(`@${name}`)) hits.push(m.member_id);
    }
    if (hits.length) {
      result.should = true;
      result.characterIds = hits;
    }
    return result;
  }

  if (mode === 'smart') {
    const mentioned = aiMembers.some((m) => {
      const name = m.nickname_in_chat || m.display_name || '';
      return name && message.includes(name);
    });
    const lengthTrigger = message.length >= 20;
    if ((mentioned || lengthTrigger) && allIds.length > 0) {
      result.should = true;
      result.characterIds = allIds;
    }
    return result;
  }

  return result;
}

async function decideAiTrigger(env, conversationId, message, senderType) {
  const settings = await env.DB.prepare(
    'SELECT * FROM conversation_settings WHERE conversation_id = ?'
  ).bind(conversationId).first();

  const { results } = await env.DB.prepare(
    `SELECT cm.member_id, cm.nickname_in_chat, u.nickname AS user_nickname
       FROM conversation_members cm
       LEFT JOIN users u ON u.id = cm.member_id AND cm.member_type = 'character'
      WHERE cm.conversation_id = ? AND cm.member_type = 'character' AND cm.left_at IS NULL
      ORDER BY cm.joined_at ASC`
  ).bind(conversationId).all();

  const aiMembers = (results || []).map((r) => ({
    member_id: r.member_id,
    nickname_in_chat: r.nickname_in_chat,
    display_name: r.nickname_in_chat || r.user_nickname || '',
  }));

  const decision = evaluateAiTrigger(settings, message, aiMembers, senderType);

  if (decision.should) {
    const max = Math.min(10, Math.max(1, settings?.ai_max_replies_per_turn ?? 3));
    decision.characterIds = decision.characterIds.slice(0, max);
  }
  decision.ai_reply_mode = decision.mode;
  delete decision.mode;
  return decision;
}

function registerMessageRoutes(router) {

  router.get('/api/conversations/:id/messages', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    await ensureConvClearance(env, user, id);

    const url = new URL(request.url);
    const after = url.searchParams.get('after');
    const before = url.searchParams.get('before');
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10)));

    if (after) {
      const anchor = await env.DB.prepare('SELECT created_at FROM messages WHERE id = ?')
        .bind(after).first();
      if (!anchor) throw err.messageNotFound();
      const { results } = await env.DB.prepare(
        `SELECT * FROM messages
          WHERE conversation_id = ? AND is_deleted = 0 AND created_at > ?
          ORDER BY created_at ASC LIMIT ?`
      ).bind(id, anchor.created_at, limit).all();
      const list = (results || []).filter((m) =>
        m.created_at > anchor.created_at || (m.created_at === anchor.created_at && m.id > after)
      );
      return ok({ list, has_more: list.length === limit });
    }

    if (before) {
      const anchor = await env.DB.prepare('SELECT created_at FROM messages WHERE id = ?')
        .bind(before).first();
      if (!anchor) throw err.messageNotFound();
      const { results } = await env.DB.prepare(
        `SELECT * FROM messages
          WHERE conversation_id = ? AND is_deleted = 0 AND created_at < ?
          ORDER BY created_at DESC LIMIT ?`
      ).bind(id, anchor.created_at, limit).all();
      const list = (results || []).reverse();
      return ok({ list, has_more: (results || []).length === limit });
    }

    const { results } = await env.DB.prepare(
      `SELECT * FROM messages
        WHERE conversation_id = ? AND is_deleted = 0
        ORDER BY created_at DESC LIMIT ?`
    ).bind(id, limit).all();
    const list = (results || []).reverse();
    return ok({ list, has_more: (results || []).length === limit });
  });

  router.get('/api/conversations/:id/messages/around/:mid', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const mid = param(request, 'mid');
    await requireMember(env, user, id);

    const center = await env.DB.prepare(
      'SELECT * FROM messages WHERE id = ? AND conversation_id = ?'
    ).bind(mid, id).first();
    if (!center) throw err.messageNotFound();

    const [before, after] = await Promise.all([
      env.DB.prepare(
        `SELECT * FROM messages
          WHERE conversation_id = ? AND is_deleted = 0 AND created_at < ?
          ORDER BY created_at DESC LIMIT 30`
      ).bind(id, center.created_at).all(),
      env.DB.prepare(
        `SELECT * FROM messages
          WHERE conversation_id = ? AND is_deleted = 0 AND created_at > ?
          ORDER BY created_at ASC LIMIT 30`
      ).bind(id, center.created_at).all(),
    ]);

    return ok({
      list: [...(before.results || []).reverse(), center, ...(after.results || [])],
      center_id: mid,
    });
  });

  router.post('/api/conversations/:id/messages', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv, myMember } = await requireMember(env, user, id);

    const body = await readJSON(request);
    let content = requireStr(body, 'content', { min: 1, max: MAX_LEN });
    const contentType = body.content_type !== undefined
      ? requireEnum(body, 'content_type', CONTENT_TYPES) : 'text';

    const f = await filterContent(env, content, {
          userClearance: user.content_clearance || 0,
          userId: user.id,
          conversationId: id,
        });
    content = f.text;
    if (contentType === 'text' && !content.trim()) throw err.invalidParams('消息内容不能为空');

    let replyToId = null;
    if (body.reply_to_id) {
      replyToId = requireStr(body, 'reply_to_id', { max: 64 });
      await resolveReply(env, id, replyToId);
    }

    const now = Date.now();
    const msgId = newId('msg');
    const displayName = myMember.nickname_in_chat || user.nickname;

    await env.DB.prepare(
      `INSERT INTO messages
         (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
          sender_avatar_snapshot, content, content_type, reply_to_id, metadata,
          created_at, updated_at)
       VALUES (?, ?, 'user', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      msgId, id, user.id, displayName, user.avatar,
      content, contentType, replyToId, JSON.stringify(body.metadata || {}), now, now
    ).run();

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE conversations
            SET last_message_at = ?, last_message_preview = ?,
                message_count = message_count + 1, updated_at = ?
          WHERE id = ?`
      ).bind(now, content.slice(0, 100), now, id),
      env.DB.prepare(
        `UPDATE conversation_members SET unread_count = unread_count + 1
          WHERE conversation_id = ? AND NOT (member_id = ? AND member_type = 'user') AND left_at IS NULL`
      ).bind(id, user.id),
      env.DB.prepare(
        `UPDATE conversation_members SET unread_count = 0, last_read_message_id = ?
          WHERE conversation_id = ? AND member_id = ? AND member_type = 'user'`
      ).bind(msgId, id, user.id),
    ]);

    // AI 触发决策
    let aiTrigger = { triggered: false, character_ids: [] };
    try {
      const decision = await decideAiTrigger(env, id, content, 'user');
      if (decision.should) {
        aiTrigger = {
          triggered: true,
          character_ids: decision.characterIds,
          mode: decision.ai_reply_mode,
          endpoint: `/api/conversations/${id}/ai-reply`,
        };
      }
    } catch {
      // 触发决策失败不影响消息发送
    }

    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(msgId).first();
    // 触发多 AI 回复队列（异步）
      let aiQueue = null;
      if (conv.type === 'group_ai' || conv.type === 'group') {
        try {
          aiQueue = await queueMultiAiResponses(env, ctx, {
            conversationId: id,
            triggerUserId: user.id,
            userMessage: content,
          });
        } catch (e) {
          console.error('AI_TRIGGER_ERROR', e?.message || e);
        }
      }

      return ok({ message: msg, ai_trigger: aiTrigger, ai_queue: aiQueue }, '消息已发送');
  });

  router.put('/api/messages/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg || msg.is_deleted) throw err.messageNotFound();
    if (msg.sender_type !== 'user' || msg.sender_id !== user.id) throw err.forbidden('只能编辑自己的消息');

    const body = await readJSON(request);
    let content = requireStr(body, 'content', { min: 1, max: MAX_LEN });
    const f = await filterContent(env, content, {
          userClearance: user.content_clearance || 0,
          userId: user.id,
          conversationId: id,
        });
    content = f.text;

    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO message_edit_history (id, message_id, old_content, edited_by, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(newId('meh'), mid, msg.content, user.id, now),
      env.DB.prepare(
        'UPDATE messages SET content = ?, is_edited = 1, updated_at = ? WHERE id = ?'
      ).bind(content, now, mid),
    ]);
    const updated = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    return ok({ message: updated }, '消息已编辑');
  });

  router.get('/api/messages/:id/edit-history', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT conversation_id FROM messages WHERE id = ?').bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);

    const { results } = await env.DB.prepare(
      `SELECT id, old_content, edited_by, created_at FROM message_edit_history
        WHERE message_id = ? ORDER BY created_at DESC LIMIT 50`
    ).bind(mid).all();
    return ok({ list: results || [] });
  });

  router.delete('/api/messages/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg || msg.is_deleted) throw err.messageNotFound();

    const { myMember } = await requireMember(env, user, msg.conversation_id);
    const isOwner = msg.sender_type === 'user' && msg.sender_id === user.id;
    const canModerate = ['owner', 'admin'].includes(myMember.role);
    if (!isOwner && !canModerate) throw err.forbidden('只能删除自己的消息');

    const now = Date.now();
    await env.DB.prepare(
      'UPDATE messages SET is_deleted = 1, deleted_at = ?, updated_at = ? WHERE id = ?'
    ).bind(now, now, mid).run();

    await env.DB.prepare(
      'UPDATE conversations SET message_count = MAX(0, message_count - 1) WHERE id = ?'
    ).bind(msg.conversation_id).run();

    await writeAudit(env, { actorId: user.id, action: 'message.delete', targetType: 'message', targetId: mid, request });
    return ok(null, '消息已删除');
  });

  router.post('/api/messages/:id/react', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT conversation_id FROM messages WHERE id = ? AND is_deleted = 0')
      .bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);

    const body = await readJSON(request);
    const emoji = requireStr(body, 'emoji', { min: 1, max: 8 });

    const exist = await env.DB.prepare(
      'SELECT id FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?'
    ).bind(mid, user.id, emoji).first();

    if (exist) {
      await env.DB.prepare('DELETE FROM message_reactions WHERE id = ?').bind(exist.id).run();
      return ok({ action: 'removed', emoji }, '已移除回应');
    }
    await env.DB.prepare(
      'INSERT INTO message_reactions (id, message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(newId('rea'), mid, user.id, emoji, Date.now()).run();
    return ok({ action: 'added', emoji }, '已回应');
  });

  router.post('/api/messages/:id/reply', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const target = await env.DB.prepare(
      'SELECT * FROM messages WHERE id = ? AND is_deleted = 0'
    ).bind(mid).first();
    if (!target) throw err.messageNotFound();
    const { myMember } = await requireMember(env, user, target.conversation_id);

    const body = await readJSON(request);
    let content = requireStr(body, 'content', { min: 1, max: MAX_LEN });
    const f = await filterContent(env, content, {
          userClearance: user.content_clearance || 0,
          userId: user.id,
          conversationId: id,
        });
    content = f.text;

    const now = Date.now();
    const msgId = newId('msg');
    const displayName = myMember.nickname_in_chat || user.nickname;

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO messages
           (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
            sender_avatar_snapshot, content, content_type, reply_to_id, created_at, updated_at)
         VALUES (?, ?, 'user', ?, ?, ?, ?, 'text', ?, ?, ?)`
      ).bind(msgId, target.conversation_id, user.id, displayName, user.avatar, content, mid, now, now),
      env.DB.prepare(
        `UPDATE conversations
            SET last_message_at = ?, last_message_preview = ?,
                message_count = message_count + 1, updated_at = ?
          WHERE id = ?`
      ).bind(now, content.slice(0, 100), now, target.conversation_id),
      env.DB.prepare(
        `UPDATE conversation_members SET unread_count = unread_count + 1
          WHERE conversation_id = ? AND NOT (member_id = ? AND member_type = 'user') AND left_at IS NULL`
      ).bind(target.conversation_id, user.id),
    ]);

    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(msgId).first();
    return ok({ message: msg }, '回复已发送');
  });

  router.post('/api/messages/:id/forward', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ? AND is_deleted = 0')
      .bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);

    const body = await readJSON(request);
    const targetConvId = requireStr(body, 'to_conversation_id', { max: 64 });
    const { myMember: dstMember } = await requireMember(env, user, targetConvId);

    const now = Date.now();
    const msgId = newId('msg');
    const displayName = dstMember.nickname_in_chat || user.nickname;

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO messages
           (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
            sender_avatar_snapshot, content, content_type, forwarded_from,
            metadata, created_at, updated_at)
         VALUES (?, ?, 'user', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        msgId, targetConvId, user.id, displayName, user.avatar,
        msg.content, msg.content_type, mid, JSON.stringify({ forward_from: msg.conversation_id }),
        now, now
      ),
      env.DB.prepare(
        `UPDATE conversations
            SET last_message_at = ?, last_message_preview = ?,
                message_count = message_count + 1, updated_at = ?
          WHERE id = ?`
      ).bind(now, msg.content.slice(0, 100), now, targetConvId),
    ]);

    const created = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(msgId).first();
    return ok({ message: created }, '已转发');
  });

  router.post('/api/messages/:id/pin', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ? AND is_deleted = 0')
      .bind(mid).first();
    if (!msg) throw err.messageNotFound();
    const { myMember } = await requireMember(env, user, msg.conversation_id);
    if (!['owner', 'admin'].includes(myMember.role)) throw err.forbidden('只有群主或管理员可以置顶消息');

    const next = msg.is_pinned ? 0 : 1;
    await env.DB.prepare('UPDATE messages SET is_pinned = ?, updated_at = ? WHERE id = ?')
      .bind(next, Date.now(), mid).run();
    return ok({ is_pinned: !!next }, next ? '已置顶' : '已取消置顶');
  });

  router.post('/api/messages/:id/bookmark', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT id FROM messages WHERE id = ? AND is_deleted = 0')
      .bind(mid).first();
    if (!msg) throw err.messageNotFound();

    const body = await readJSON(request).catch(() => ({}));
    const note = optStr(body, 'note', { max: 500 });

    const exist = await env.DB.prepare(
      'SELECT 1 AS x FROM message_bookmarks WHERE user_id = ? AND message_id = ?'
    ).bind(user.id, mid).first();
    if (exist) {
      await env.DB.prepare('DELETE FROM message_bookmarks WHERE user_id = ? AND message_id = ?')
        .bind(user.id, mid).run();
      return ok({ is_bookmarked: false }, '已取消收藏');
    }
    await env.DB.prepare(
      'INSERT INTO message_bookmarks (user_id, message_id, note, created_at) VALUES (?, ?, ?, ?)'
    ).bind(user.id, mid, note, Date.now()).run();
    return ok({ is_bookmarked: true }, '已收藏');
  });

  router.get('/api/messages/bookmarks', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));

    const total = (await env.DB.prepare(
      'SELECT COUNT(*) AS c FROM message_bookmarks WHERE user_id = ?'
    ).bind(user.id).first())?.c || 0;

    const { results } = await env.DB.prepare(
      `SELECT b.message_id, b.note, b.created_at,
              m.content, m.content_type, m.sender_type, m.sender_name_snapshot,
              m.conversation_id, m.created_at AS message_created_at
         FROM message_bookmarks b
         JOIN messages m ON m.id = b.message_id AND m.is_deleted = 0
        WHERE b.user_id = ?
        ORDER BY b.created_at DESC LIMIT ? OFFSET ?`
    ).bind(user.id, size, (page - 1) * size).all();

    return okPage(results || [], total, null, page * size < total);
  });

  // ===== POST /api/messages/:id/rate（回复打分） =====
  router.post('/api/messages/:id/rate', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const score = parseInt(body.score, 10);
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      throw err.invalidParams('score 必须为 1-5');
    }
    const comment = body.comment ? String(body.comment).slice(0, 500) : null;

    const msg = await env.DB.prepare('SELECT id FROM messages WHERE id = ?').bind(id).first();
    if (!msg) throw err.messageNotFound();

    // 存到 metadata（简单方案）
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO message_reactions (id, message_id, user_id, emoji, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(newId('mrate'), id, user.id, `rate:${score}${comment ? ':' + comment : ''}`, now).run();

    return ok({ score }, '评分已提交');
  });
}

// ===== lib/security.js =====
/**
 * 安全响应头
 */

const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function applySecurityHeaders(response, options = {}) {
  const headers = new Headers(response.headers);
  
  if (options.spa) {
    // SPA 静态资源：宽松 CSP（允许内联样式等）
    const spaCSP = [
      "default-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "script-src 'self'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
    ].join('; ');
    headers.set('Content-Security-Policy', spaCSP);
  } else {
    headers.set('Content-Security-Policy', CSP);
  }
  
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.delete('Server');
  headers.delete('X-Powered-By');
  
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function secureJson(body, status, extraHeaders) {
  return applySecurityHeaders(
    new Response(JSON.stringify(body), {
      status: status || 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...extraHeaders,
      },
    })
  );
}


// ===== routes/special.js =====
/**
 * 特殊功能路由 v5.1
 * - 对话分支（message branching）
 * - 角色组合包（character bundle）
 * - 个人数据看板（personal dashboard）
 * - 分支选项（RPG branch options）
 */

// ========== 辅助：JSON 安全解析 ==========
function jSafe(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

// ========== 辅助：检查会话成员 ==========
async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

// ========== 1. 对话分支 ==========
function registerBranchRoutes(router) {

  // POST /api/messages/:id/branch - 从消息创建分支
  router.post('/api/messages/:id/branch', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare(
      'SELECT * FROM messages WHERE id = ? AND is_deleted = 0'
    ).bind(mid).first();
    if (!msg) throw err.messageNotFound();
    const { conv } = await requireMember(env, user, msg.conversation_id);

    const body = await readJSON(request).catch(() => ({}));
    const content = optStr(body, 'content', { max: 8000 });
    const name = optStr(body, 'name', { max: 64 });

    // 创建分支点：复制原消息为分支起点
    const branchId = newId('brn');
    const now = Date.now();
    const branchMsgId = newId('msg');

    // 分支消息：parent_message_id 指向原消息
    await env.DB.prepare(
      `INSERT INTO messages
         (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
          sender_avatar_snapshot, content, content_type, parent_message_id, metadata,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'text', ?, ?, ?, ?)`
    ).bind(
      branchMsgId, msg.conversation_id, msg.sender_type, msg.sender_id,
      msg.sender_name_snapshot, msg.sender_avatar_snapshot,
      content || msg.content, mid,
      JSON.stringify({ branch_id: branchId, branch_name: name || '分支' }),
      now, now
    ).run();

    // 记录分支元数据
    await env.DB.prepare(
      `INSERT INTO message_edit_history (id, message_id, old_content, edited_by, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).bind(newId('meh'), branchMsgId, '', `branch:${user.id}`, now).run();

    // 更新原消息的 metadata 记录分支
    const origMeta = jSafe(msg.metadata, {});
    origMeta.branches = [...(origMeta.branches || []), branchId];
    await env.DB.prepare(
      'UPDATE messages SET metadata = ?, updated_at = ? WHERE id = ?'
    ).bind(JSON.stringify(origMeta), now, mid).run();

    const created = await env.DB.prepare('SELECT * FROM messages WHERE id = ?')
      .bind(branchMsgId).first();
    return ok({ branch_id: branchId, message: created }, '分支已创建');
  });

  // GET /api/messages/:id/branches - 获取消息的所有分支
  router.get('/api/messages/:id/branches', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare(
      'SELECT * FROM messages WHERE id = ?'
    ).bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);

    // 找 parent_message_id = mid 的所有消息（分支）
    const { results } = await env.DB.prepare(
      `SELECT id, content, sender_name_snapshot, metadata, created_at
         FROM messages
        WHERE parent_message_id = ? AND is_deleted = 0
        ORDER BY created_at ASC`
    ).bind(mid).all();

    const branches = (results || []).map((r) => ({
      id: r.id,
      branch_id: jSafe(r.metadata, {}).branch_id || r.id,
      branch_name: jSafe(r.metadata, {}).branch_name || '分支',
      content: r.content,
      sender: r.sender_name_snapshot,
      created_at: r.created_at,
    }));

    return ok({ branches });
  });

  // DELETE /api/branches/:id - 删除分支
  router.delete('/api/branches/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const bid = param(request, 'id');
    // 找到分支消息
    const msg = await env.DB.prepare(
      `SELECT * FROM messages WHERE id = ? OR json_extract(metadata, '$.branch_id') = ?`
    ).bind(bid, bid).first();
    if (!msg) throw err.notFound('分支不存在');
    await requireMember(env, user, msg.conversation_id);

    await env.DB.prepare(
      'UPDATE messages SET is_deleted = 1, deleted_at = ? WHERE id = ?'
    ).bind(Date.now(), msg.id).run();

    return ok(null, '分支已删除');
  });

  // GET /api/conversations/:id/message-tree - 消息树状图
  router.get('/api/conversations/:id/message-tree', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT id, parent_message_id, content, sender_type, sender_name_snapshot,
              metadata, created_at, is_deleted
         FROM messages
        WHERE conversation_id = ? AND is_deleted = 0
        ORDER BY created_at ASC`
    ).bind(id).all();

    const messages = (results || []).map((m) => ({
      id: m.id,
      parent: m.parent_message_id || null,
      content: m.content.slice(0, 200),
      sender: m.sender_name_snapshot,
      sender_type: m.sender_type,
      branches: jSafe(m.metadata, {}).branches || [],
      branch_of: jSafe(m.metadata, {}).branch_id || null,
      created_at: m.created_at,
    }));

    return ok({ messages });
  });
}

// ========== 2. 角色组合包 ==========
function registerBundleRoutes(router) {

  // POST /api/bundles - 创建组合包
  router.post('/api/bundles', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 64 });
    const description = optStr(body, 'description', { max: 500 });
    const characterIds = Array.isArray(body.character_ids) ? body.character_ids : [];
    const worldbookIds = Array.isArray(body.worldbook_ids) ? body.worldbook_ids : [];
    const visibility = body.visibility !== undefined
      ? requireEnum(body, 'visibility', ['private', 'unlisted', 'public']) : 'private';

    if (characterIds.length === 0 && worldbookIds.length === 0) {
      throw err.invalidParams('组合包至少需要一个角色或世界书');
    }

    const bundleId = newId('bnd');
    const now = Date.now();
    const meta = JSON.stringify({
      character_ids: characterIds,
      worldbook_ids: worldbookIds,
      settings: body.settings || {},
    });

    await env.DB.prepare(
      `INSERT INTO bundles (id, owner_id, name, description, meta, visibility, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(bundleId, user.id, name, description, meta, visibility, now, now).run();

    const created = await env.DB.prepare('SELECT * FROM bundles WHERE id = ?')
      .bind(bundleId).first();
    return ok({ bundle: created }, '组合包已创建');
  });

  // GET /api/bundles - 我的组合包列表
  router.get('/api/bundles', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT * FROM bundles WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100`
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // GET /api/bundles/public - 公开组合包
  router.get('/api/bundles/public', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT b.*, u.nickname AS owner_name
         FROM bundles b LEFT JOIN users u ON u.id = b.owner_id
        WHERE b.visibility = 'public' ORDER BY b.created_at DESC LIMIT 50`
    ).all();
    return ok({ list: results || [] });
  });

  // GET /api/bundles/:id - 组合包详情
  router.get('/api/bundles/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const bundle = await env.DB.prepare('SELECT * FROM bundles WHERE id = ?').bind(id).first();
    if (!bundle) throw err.notFound('组合包不存在');
    if (bundle.owner_id !== user.id && bundle.visibility === 'private') {
      throw err.forbidden('无权访问私有组合包');
    }

    const meta = jSafe(bundle.meta, {});
    // 加载角色详情
    let characters = [];
    if (meta.character_ids && meta.character_ids.length) {
      const ph = meta.character_ids.map(() => '?').join(',');
      const { results } = await env.DB.prepare(
        `SELECT id, name, avatar, desc, tags, content_rating FROM characters WHERE id IN (${ph})`
      ).bind(...meta.character_ids).all();
      characters = results || [];
    }
    // 加载世界书详情
    let worldbooks = [];
    if (meta.worldbook_ids && meta.worldbook_ids.length) {
      const ph = meta.worldbook_ids.map(() => '?').join(',');
      const { results } = await env.DB.prepare(
        `SELECT id, name, description FROM worldbooks WHERE id IN (${ph})`
      ).bind(...meta.worldbook_ids).all();
      worldbooks = results || [];
    }

    return ok({ bundle, characters, worldbooks, settings: meta.settings || {} });
  });

  // PUT /api/bundles/:id - 更新组合包
  router.put('/api/bundles/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const bundle = await env.DB.prepare('SELECT * FROM bundles WHERE id = ?').bind(id).first();
    if (!bundle) throw err.notFound('组合包不存在');
    if (bundle.owner_id !== user.id) throw err.forbidden('只有创建者可以修改');

    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.name !== undefined) { sets.push('name = ?'); binds.push(requireStr(body, 'name', { min: 1, max: 64 })); }
    if (body.description !== undefined) { sets.push('description = ?'); binds.push(optStr(body, 'description', { max: 500 })); }
    if (body.visibility !== undefined) {
      sets.push('visibility = ?');
      binds.push(requireEnum(body, 'visibility', ['private', 'unlisted', 'public']));
    }
    if (body.character_ids !== undefined || body.worldbook_ids !== undefined || body.settings !== undefined) {
      const meta = jSafe(bundle.meta, {});
      if (body.character_ids !== undefined) meta.character_ids = body.character_ids;
      if (body.worldbook_ids !== undefined) meta.worldbook_ids = body.worldbook_ids;
      if (body.settings !== undefined) meta.settings = body.settings;
      sets.push('meta = ?'); binds.push(JSON.stringify(meta));
    }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), id);
    await env.DB.prepare(`UPDATE bundles SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

    const updated = await env.DB.prepare('SELECT * FROM bundles WHERE id = ?').bind(id).first();
    return ok({ bundle: updated }, '组合包已更新');
  });

  // DELETE /api/bundles/:id - 删除组合包
  router.delete('/api/bundles/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const bundle = await env.DB.prepare('SELECT * FROM bundles WHERE id = ?').bind(id).first();
    if (!bundle) throw err.notFound('组合包不存在');
    if (bundle.owner_id !== user.id) throw err.forbidden('只有创建者可以删除');
    await env.DB.prepare('DELETE FROM bundles WHERE id = ?').bind(id).run();
    return ok(null, '组合包已删除');
  });

  // POST /api/bundles/:id/import - 导入组合包（应用到当前账号）
  router.post('/api/bundles/:id/import', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const bundle = await env.DB.prepare('SELECT * FROM bundles WHERE id = ?').bind(id).first();
    if (!bundle) throw err.notFound('组合包不存在');
    if (bundle.owner_id === user.id) throw err.duplicate('不能导入自己的组合包');
    if (bundle.visibility === 'private') throw err.forbidden('私有组合包不可导入');

    const meta = jSafe(bundle.meta, {});
    const results = { characters: 0, worldbooks: 0 };

    // 复制角色
    if (meta.character_ids && meta.character_ids.length) {
      for (const cid of meta.character_ids) {
        const src = await env.DB.prepare('SELECT * FROM characters WHERE id = ?').bind(cid).first();
        if (!src) continue;
        const newCharId = newId('chr');
        await env.DB.prepare(
          `INSERT INTO characters
             (id, creator_id, name, avatar, cover, desc, personality, scenario, greeting,
              alternate_greetings, style, example, system_prompt, post_instructions,
              tags, category, content_rating, visibility, worldview, personality_detail,
              background_story, relationship_to_user, appearance_detail, abilities, taboos,
              bound_api_config_id, bound_model, bound_params, use_count, like_count,
              favorite_count, is_featured, is_archived, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 1, ?, ?)`
        ).bind(
          newCharId, user.id, src.name + ' (副本)', src.avatar, src.cover, src.desc,
          src.personality, src.scenario, src.greeting, src.alternate_greetings, src.style,
          src.example, src.system_prompt, src.post_instructions, src.tags, src.category,
          src.content_rating, src.visibility, src.worldview, src.personality_detail,
          src.background_story, src.relationship_to_user, src.appearance_detail, src.abilities,
          src.taboos, src.bound_api_config_id, src.bound_model, src.bound_params,
          Date.now(), Date.now()
        ).run();
        results.characters++;
      }
    }

    // 复制世界书
    if (meta.worldbook_ids && meta.worldbook_ids.length) {
      for (const wid of meta.worldbook_ids) {
        const src = await env.DB.prepare('SELECT * FROM worldbooks WHERE id = ?').bind(wid).first();
        if (!src) continue;
        const newWbId = newId('wbd');
        await env.DB.prepare(
          `INSERT INTO worldbooks (id, owner_id, name, description, visibility, entry_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
        ).bind(newWbId, user.id, src.name + ' (副本)', src.description, 'private', Date.now(), Date.now()).run();
        // 复制词条
        const { results: entries } = await env.DB.prepare(
          'SELECT * FROM worldbook_entries WHERE worldbook_id = ?'
        ).bind(wid).all();
        for (const e of entries || []) {
          await env.DB.prepare(
            `INSERT INTO worldbook_entries
               (id, worldbook_id, key, secondary_keys, content, match_mode, case_sensitive,
                priority, always_active, enabled, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          ).bind(
            newId('wbe'), newWbId, e.key, e.secondary_keys, e.content, e.match_mode,
            e.case_sensitive, e.priority, e.always_active, Date.now(), Date.now()
          ).run();
        }
        results.worldbooks++;
      }
    }

    await writeAudit(env, { actorId: user.id, action: 'bundle.import', targetType: 'bundle', targetId: id, detail: results, request });
    return ok(results, `已导入 ${results.characters} 个角色、${results.worldbooks} 个世界书`);
  });
}

// ========== 3. 个人数据看板 ==========
function registerDashboardRoutes(router) {

  // GET /api/dashboard/personal - 个人数据看板
  router.get('/api/dashboard/personal', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const days = Math.min(365, Math.max(7, parseInt(url.searchParams.get('days') || '30', 10)));
    const since = Date.now() - days * 86400000;

    // 基础统计
    const [msgCount, aiCount, tokenSum, activeDays] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS c FROM messages
          WHERE sender_id = ? AND sender_type = 'user' AND created_at >= ?`
      ).bind(user.id, since).first(),
      env.DB.prepare(
        `SELECT COUNT(*) AS c FROM usage_stats
          WHERE user_id = ? AND date >= ?`
      ).bind(user.id, new Date(since).toISOString().slice(0, 10)).first(),
      env.DB.prepare(
        `SELECT COALESCE(SUM(total_tokens), 0) AS s FROM usage_stats
          WHERE user_id = ? AND date >= ?`
      ).bind(user.id, new Date(since).toISOString().slice(0, 10)).first(),
      env.DB.prepare(
        `SELECT COUNT(DISTINCT date) AS c FROM usage_stats
          WHERE user_id = ? AND date >= ?`
      ).bind(user.id, new Date(since).toISOString().slice(0, 10)).first(),
    ]);

    // 最常用角色
    const { results: topChars } = await env.DB.prepare(
      `SELECT m.sender_id AS character_id, c.name, c.avatar, COUNT(*) AS count
         FROM messages m JOIN characters c ON c.id = m.sender_id
        WHERE m.conversation_id IN (
            SELECT conversation_id FROM conversation_members
            WHERE member_id = ? AND member_type = 'user' AND left_at IS NULL
          )
          AND m.sender_type = 'character' AND m.created_at >= ?
        GROUP BY m.sender_id ORDER BY count DESC LIMIT 10`
    ).bind(user.id, since).all();

    // 好感度变化（最近关系日志）
    const { results: relTrend } = await env.DB.prepare(
      `SELECT rl.created_at, rl.delta, rl.total_after, rl.dimension_key,
              c.name AS character_name
         FROM relationship_logs rl
         JOIN character_relationships cr ON cr.id = rl.relationship_id
         LEFT JOIN characters c ON c.id = cr.character_id
        WHERE cr.user_id = ? AND rl.created_at >= ?
        ORDER BY rl.created_at ASC LIMIT 100`
    ).bind(user.id, since).all();

    // 每日活跃度（按天统计消息数）
    const { results: dailyActivity } = await env.DB.prepare(
      `SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS count
         FROM messages
        WHERE sender_id = ? AND sender_type = 'user' AND created_at >= ?
        GROUP BY day ORDER BY day ASC`
    ).bind(user.id, since).all();

    // 创建的角色数、参与的会话数
    const [charCount, convCount] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS c FROM characters WHERE creator_id = ? AND is_archived = 0`
      ).bind(user.id).first(),
      env.DB.prepare(
        `SELECT COUNT(*) AS c FROM conversation_members
          WHERE member_id = ? AND member_type = 'user' AND left_at IS NULL`
      ).bind(user.id).first(),
    ]);

    return ok({
      period_days: days,
      stats: {
        messages_sent: msgCount?.c || 0,
        ai_calls: aiCount?.c || 0,
        tokens_used: tokenSum?.s || 0,
        active_days: activeDays?.c || 0,
        characters_created: charCount?.c || 0,
        conversations_joined: convCount?.c || 0,
      },
      top_characters: topChars || [],
      relationship_trend: relTrend || [],
      daily_activity: dailyActivity || [],
    });
  });

  // GET /api/dashboard/heatmap - 消息时间热力图（按小时x星期）
  router.get('/api/dashboard/heatmap', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT
         CAST(strftime('%w', created_at / 1000, 'unixepoch') AS INTEGER) AS weekday,
         CAST(strftime('%H', created_at / 1000, 'unixepoch') AS INTEGER) AS hour,
         COUNT(*) AS count
       FROM messages
      WHERE sender_id = ? AND sender_type = 'user' AND created_at >= ?
      GROUP BY weekday, hour`
    ).bind(user.id, Date.now() - 90 * 86400000).all();
    return ok({ cells: results || [] });
  });
}

// ========== 4. 分支选项（RPG） ==========
function registerBranchOptionRoutes(router) {

  // POST /api/messages/:id/choices - 保存 AI 消息中的分支选项
  router.post('/api/messages/:id/choices', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);

    const body = await readJSON(request);
    const choices = Array.isArray(body.choices) ? body.choices : [];
    if (choices.length < 2 || choices.length > 6) {
      throw err.invalidParams('分支选项需要 2~6 个');
    }
    for (const c of choices) {
      if (typeof c !== 'string' || !c.trim() || c.length > 200) {
        throw err.invalidParams('每个选项必须是 1~200 字符的文本');
      }
    }

    const meta = jSafe(msg.metadata, {});
    meta.choices = choices;
    meta.choices_selected = null;
    await env.DB.prepare(
      'UPDATE messages SET metadata = ?, updated_at = ? WHERE id = ?'
    ).bind(JSON.stringify(meta), Date.now(), mid).run();

    return ok({ choices }, '分支选项已保存');
  });

  // POST /api/messages/:id/choices/select - 用户选择一个分支选项
  router.post('/api/messages/:id/choices/select', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg) throw err.messageNotFound();
    const { conv } = await requireMember(env, user, msg.conversation_id);

    const body = await readJSON(request);
    const index = requireInt(body, 'index', { min: 0, max: 10 });
    const meta = jSafe(msg.metadata, {});
    const choices = meta.choices || [];
    if (index >= choices.length) throw err.invalidParams('选项索引超出范围');

    const selected = choices[index];
    meta.choices_selected = index;
    await env.DB.prepare(
      'UPDATE messages SET metadata = ?, updated_at = ? WHERE id = ?'
    ).bind(JSON.stringify(meta), Date.now(), mid).run();

    // 把选择作为用户消息发送
    const now = Date.now();
    const msgId = newId('msg');
    await env.DB.prepare(
      `INSERT INTO messages
         (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
          sender_avatar_snapshot, content, content_type, reply_to_id, metadata,
          created_at, updated_at)
       VALUES (?, ?, 'user', ?, ?, ?, ?, 'text', ?, ?, ?, ?)`
    ).bind(
      msgId, conv.id, user.id, user.nickname || user.username, user.avatar,
      selected, mid, JSON.stringify({ choice: true, choice_index: index }), now, now
    ).run();

    await env.DB.prepare(
      `UPDATE conversations SET last_message_at = ?, last_message_preview = ?,
              message_count = message_count + 1 WHERE id = ?`
    ).bind(now, selected.slice(0, 100), conv.id).run();

    const created = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(msgId).first();
    return ok({ message: created, selected }, '已选择分支选项');
  });

  // GET /api/messages/:id/choices - 获取分支选项
  router.get('/api/messages/:id/choices', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg) throw err.messageNotFound();
    await requireMember(env, user, msg.conversation_id);
    const meta = jSafe(msg.metadata, {});
    return ok({ choices: meta.choices || [], selected: meta.choices_selected ?? null });
  });
}

// ========== 注册全部特殊功能路由 ==========
function registerSpecialRoutes(router) {
  registerBranchRoutes(router);
  registerBundleRoutes(router);
  registerDashboardRoutes(router);
  registerBranchOptionRoutes(router);
}


// ===== routes/groupEx.js =====
/**
 * 群聊增强路由 v5.1
 * B1 剧情模式 / B2 投票 / B3 任务板 / B4 公告栏 / B5 相册
 * B6 群等级 / B7 AI主持人 / B8 临时禁言 / B9 群模板 / B10 群统计
 */

function jSafe(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

async function requireOwnerOrAdmin(env, user, conversationId) {
  const { conv, myMember } = await requireMember(env, user, conversationId);
  if (!['owner', 'admin'].includes(myMember.role)) throw err.forbidden('只有群主或管理员可以操作');
  return { conv, myMember };
}

// ========== B1 群聊剧情模式 ==========
function registerStoryModeRoutes(router) {

  // GET /api/conversations/:id/story - 获取剧情状态
  router.get('/api/conversations/:id/story', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const story = await env.DB.prepare(
      'SELECT * FROM conversation_stories WHERE conversation_id = ?'
    ).bind(id).first();

    return ok({
      enabled: story ? !!story.enabled : false,
      chapter: story?.chapter || 1,
      plot_state: jSafe(story?.plot_state, {}),
      host_character_id: story?.host_character_id || null,
      checks: jSafe(story?.checks, []),
      updated_at: story?.updated_at || null,
    });
  });

  // PUT /api/conversations/:id/story - 启用/配置剧情模式
  router.put('/api/conversations/:id/story', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireOwnerOrAdmin(env, user, id);

    const body = await readJSON(request);
    const enabled = !!body.enabled;
    const chapter = body.chapter !== undefined ? Math.max(1, body.chapter) : 1;
    const hostCharacterId = optStr(body, 'host_character_id', { max: 64 });
    const plotState = body.plot_state || {};

    const now = Date.now();
    const existing = await env.DB.prepare(
      'SELECT id FROM conversation_stories WHERE conversation_id = ?'
    ).bind(id).first();

    if (existing) {
      await env.DB.prepare(
        `UPDATE conversation_stories SET enabled = ?, chapter = ?, host_character_id = ?,
                plot_state = ?, updated_at = ? WHERE conversation_id = ?`
      ).bind(enabled ? 1 : 0, chapter, hostCharacterId, JSON.stringify(plotState), now, id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO conversation_stories (id, conversation_id, enabled, chapter, host_character_id, plot_state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(newId('sty'), id, enabled ? 1 : 0, chapter, hostCharacterId, JSON.stringify(plotState), now, now).run();
    }

    return ok({ enabled, chapter }, '剧情模式已更新');
  });

  // POST /api/conversations/:id/story/check - 掷骰检定
  router.post('/api/conversations/:id/story/check', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const body = await readJSON(request);
    const stat = requireStr(body, 'stat', { min: 1, max: 20 });
    const difficulty = body.difficulty !== undefined ? Math.max(1, Math.min(30, body.difficulty)) : 10;

    // 掷 2d6 + 属性修正（简化跑团检定）
    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const modifier = body.modifier !== undefined ? body.modifier : 0;
    const total = d1 + d2 + modifier;
    const success = total >= difficulty;
    const critical = total >= difficulty + 5;

    const result = {
      stat, d1, d2, modifier, total, difficulty,
      success, critical,
      label: critical ? '大成功' : success ? '成功' : total <= 2 ? '大失败' : '失败',
    };

    // 记录到剧情检定
    const story = await env.DB.prepare(
      'SELECT id, checks FROM conversation_stories WHERE conversation_id = ?'
    ).bind(id).first();
    if (story) {
      const checks = jSafe(story.checks, []);
      checks.push({ ...result, user_id: user.id, at: Date.now() });
      await env.DB.prepare(
        'UPDATE conversation_stories SET checks = ?, updated_at = ? WHERE id = ?'
      ).bind(JSON.stringify(checks.slice(-50)), Date.now(), story.id).run();
    }

    return ok(result, `检定 ${stat}：${result.label}（${total} vs ${difficulty}）`);
  });

  // POST /api/conversations/:id/story/advance - 推进章节
  router.post('/api/conversations/:id/story/advance', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireOwnerOrAdmin(env, user, id);

    const body = await readJSON(request).catch(() => ({}));
    const story = await env.DB.prepare(
      'SELECT * FROM conversation_stories WHERE conversation_id = ?'
    ).bind(id).first();
    if (!story || !story.enabled) throw err.invalidParams('剧情模式未启用');

    const plotState = jSafe(story.plot_state, {});
    if (body.event) plotState.last_event = String(body.event).slice(0, 500);
    if (body.choice) plotState.last_choice = String(body.choice).slice(0, 200);

    await env.DB.prepare(
      `UPDATE conversation_stories SET chapter = chapter + 1, plot_state = ?, updated_at = ? WHERE conversation_id = ?`
    ).bind(JSON.stringify(plotState), Date.now(), id).run();

    return ok({ chapter: story.chapter + 1, plot_state: plotState }, '已推进到下一章');
  });
}

// ========== B2 群聊投票 ==========
function registerVoteRoutes(router) {

  // POST /api/conversations/:id/votes - 创建投票
  router.post('/api/conversations/:id/votes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const body = await readJSON(request);
    const question = requireStr(body, 'question', { min: 1, max: 200 });
    const options = Array.isArray(body.options) ? body.options : [];
    if (options.length < 2 || options.length > 6) throw err.invalidParams('选项需要 2~6 个');
    const durationHours = body.duration_hours !== undefined ? Math.max(1, Math.min(168, body.duration_hours)) : 24;

    const voteId = newId('vot');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO conversation_votes (id, conversation_id, creator_id, question, options, duration_hours, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(voteId, id, user.id, question, JSON.stringify(options), durationHours, now, now + durationHours * 3600000).run();

    return ok({ vote_id: voteId, question, options }, '投票已创建');
  });

  // GET /api/conversations/:id/votes - 投票列表
  router.get('/api/conversations/:id/votes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT v.*, u.nickname AS creator_name
         FROM conversation_votes v LEFT JOIN users u ON u.id = v.creator_id
        WHERE v.conversation_id = ? ORDER BY v.created_at DESC LIMIT 20`
    ).bind(id).all();

    const votes = [];
    for (const v of results || []) {
      // 统计票数
      const { results: ballots } = await env.DB.prepare(
        'SELECT user_id, option_index FROM vote_ballots WHERE vote_id = ?'
      ).bind(v.id).all();
      const counts = {};
      for (const b of ballots || []) {
        counts[b.option_index] = (counts[b.option_index] || 0) + 1;
      }
      votes.push({
        id: v.id,
        question: v.question,
        options: jSafe(v.options, []),
        creator: v.creator_name,
        expires_at: v.expires_at,
        expired: v.expires_at < Date.now(),
        total_votes: (ballots || []).length,
        counts,
        my_vote: (ballots || []).find((b) => b.user_id === user.id)?.option_index ?? null,
      });
    }
    return ok({ list: votes });
  });

  // POST /api/votes/:id/ballot - 投票
  router.post('/api/votes/:id/ballot', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const vid = param(request, 'id');
    const vote = await env.DB.prepare('SELECT * FROM conversation_votes WHERE id = ?').bind(vid).first();
    if (!vote) throw err.notFound('投票不存在');
    if (vote.expires_at < Date.now()) throw err.invalidParams('投票已结束');
    await requireMember(env, user, vote.conversation_id);

    const body = await readJSON(request);
    const index = requireInt(body, 'option_index', { min: 0, max: 10 });
    const options = jSafe(vote.options, []);
    if (index >= options.length) throw err.invalidParams('选项超出范围');

    // 更新或插入（一人一票）
    const existing = await env.DB.prepare(
      'SELECT id FROM vote_ballots WHERE vote_id = ? AND user_id = ?'
    ).bind(vid, user.id).first();
    const now = Date.now();
    if (existing) {
      await env.DB.prepare(
        'UPDATE vote_ballots SET option_index = ?, voted_at = ? WHERE id = ?'
      ).bind(index, now, existing.id).run();
    } else {
      await env.DB.prepare(
        'INSERT INTO vote_ballots (id, vote_id, user_id, option_index, voted_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(newId('bal'), vid, user.id, index, now).run();
    }

    return ok({ option_index: index, option: options[index] }, '投票成功');
  });

  // DELETE /api/votes/:id - 删除投票（创建者）
  router.delete('/api/votes/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const vid = param(request, 'id');
    const vote = await env.DB.prepare('SELECT * FROM conversation_votes WHERE id = ?').bind(vid).first();
    if (!vote) throw err.notFound('投票不存在');
    if (vote.creator_id !== user.id) throw err.forbidden('只有创建者可以删除');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM vote_ballots WHERE vote_id = ?').bind(vid),
      env.DB.prepare('DELETE FROM conversation_votes WHERE id = ?').bind(vid),
    ]);
    return ok(null, '投票已删除');
  });
}

// ========== B3 群聊任务板 ==========
function registerTaskRoutes(router) {

  // POST /api/conversations/:id/tasks - 创建任务
  router.post('/api/conversations/:id/tasks', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireOwnerOrAdmin(env, user, id);

    const body = await readJSON(request);
    const title = requireStr(body, 'title', { min: 1, max: 100 });
    const description = optStr(body, 'description', { max: 500 });
    const reward = optStr(body, 'reward', { max: 200 });
    const taskId = newId('tsk');
    const now = Date.now();

    await env.DB.prepare(
      `INSERT INTO conversation_tasks (id, conversation_id, creator_id, title, description, reward, progress, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'open', ?, ?)`
    ).bind(taskId, id, user.id, title, description, reward, now, now).run();

    return ok({ task_id: taskId, title }, '任务已创建');
  });

  // GET /api/conversations/:id/tasks - 任务列表
  router.get('/api/conversations/:id/tasks', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT t.*, u.nickname AS creator_name
         FROM conversation_tasks t LEFT JOIN users u ON u.id = t.creator_id
        WHERE t.conversation_id = ? ORDER BY t.status ASC, t.created_at DESC`
    ).bind(id).all();
    return ok({ list: results || [] });
  });

  // PUT /api/tasks/:id - 更新任务（进度/状态）
  router.put('/api/tasks/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const task = await env.DB.prepare('SELECT * FROM conversation_tasks WHERE id = ?').bind(tid).first();
    if (!task) throw err.notFound('任务不存在');
    await requireMember(env, user, task.conversation_id);

    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.progress !== undefined) {
      sets.push('progress = ?'); binds.push(Math.max(0, Math.min(100, body.progress)));
    }
    if (body.status !== undefined) {
      sets.push('status = ?'); binds.push(requireEnum(body, 'status', ['open', 'in_progress', 'done']));
    }
    if (body.title !== undefined) { sets.push('title = ?'); binds.push(requireStr(body, 'title', { min: 1, max: 100 })); }
    if (body.description !== undefined) { sets.push('description = ?'); binds.push(optStr(body, 'description', { max: 500 })); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), tid);
    await env.DB.prepare(`UPDATE conversation_tasks SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

    const updated = await env.DB.prepare('SELECT * FROM conversation_tasks WHERE id = ?').bind(tid).first();
    return ok({ task: updated }, '任务已更新');
  });

  // DELETE /api/tasks/:id
  router.delete('/api/tasks/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const task = await env.DB.prepare('SELECT * FROM conversation_tasks WHERE id = ?').bind(tid).first();
    if (!task) throw err.notFound('任务不存在');
    await requireOwnerOrAdmin(env, user, task.conversation_id);
    await env.DB.prepare('DELETE FROM conversation_tasks WHERE id = ?').bind(tid).run();
    return ok(null, '任务已删除');
  });
}

// ========== B4 群聊公告栏 ==========
function registerNoticeRoutes(router) {

  // POST /api/conversations/:id/notices - 发布公告
  router.post('/api/conversations/:id/notices', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireOwnerOrAdmin(env, user, id);

    const body = await readJSON(request);
    const title = requireStr(body, 'title', { min: 1, max: 100 });
    const content = requireStr(body, 'content', { min: 1, max: 2000 });
    const pinned = !!body.pinned;
    const noticeId = newId('ntc');
    const now = Date.now();

    await env.DB.prepare(
      `INSERT INTO conversation_notices (id, conversation_id, author_id, title, content, pinned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(noticeId, id, user.id, title, content, pinned ? 1 : 0, now, now).run();

    return ok({ notice_id: noticeId, title }, '公告已发布');
  });

  // GET /api/conversations/:id/notices - 公告列表
  router.get('/api/conversations/:id/notices', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT n.*, u.nickname AS author_name
         FROM conversation_notices n LEFT JOIN users u ON u.id = n.author_id
        WHERE n.conversation_id = ? ORDER BY n.pinned DESC, n.created_at DESC LIMIT 50`
    ).bind(id).all();
    return ok({ list: results || [] });
  });

  // PUT /api/notices/:id - 编辑公告
  router.put('/api/notices/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const nid = param(request, 'id');
    const notice = await env.DB.prepare('SELECT * FROM conversation_notices WHERE id = ?').bind(nid).first();
    if (!notice) throw err.notFound('公告不存在');
    await requireOwnerOrAdmin(env, user, notice.conversation_id);

    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.title !== undefined) { sets.push('title = ?'); binds.push(requireStr(body, 'title', { min: 1, max: 100 })); }
    if (body.content !== undefined) { sets.push('content = ?'); binds.push(requireStr(body, 'content', { min: 1, max: 2000 })); }
    if (body.pinned !== undefined) { sets.push('pinned = ?'); binds.push(body.pinned ? 1 : 0); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), nid);
    await env.DB.prepare(`UPDATE conversation_notices SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

    return ok(null, '公告已更新');
  });

  // DELETE /api/notices/:id
  router.delete('/api/notices/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const nid = param(request, 'id');
    const notice = await env.DB.prepare('SELECT * FROM conversation_notices WHERE id = ?').bind(nid).first();
    if (!notice) throw err.notFound('公告不存在');
    await requireOwnerOrAdmin(env, user, notice.conversation_id);
    await env.DB.prepare('DELETE FROM conversation_notices WHERE id = ?').bind(nid).run();
    return ok(null, '公告已删除');
  });
}

// ========== B5 群聊相册 ==========
function registerAlbumRoutes(router) {

  // POST /api/conversations/:id/albums - 上传图片到相册
  router.post('/api/conversations/:id/albums', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const body = await readJSON(request);
    const url = requireStr(body, 'url', { min: 1, max: 500 });
    const caption = optStr(body, 'caption', { max: 200 });
    const albumId = newId('alb');
    const now = Date.now();

    await env.DB.prepare(
      `INSERT INTO conversation_albums (id, conversation_id, uploader_id, url, caption, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(albumId, id, user.id, url, caption, now).run();

    return ok({ album_id: albumId, url }, '已添加到相册');
  });

  // GET /api/conversations/:id/albums - 相册列表
  router.get('/api/conversations/:id/albums', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT a.*, u.nickname AS uploader_name
         FROM conversation_albums a LEFT JOIN users u ON u.id = a.uploader_id
        WHERE a.conversation_id = ? ORDER BY a.created_at DESC LIMIT 100`
    ).bind(id).all();
    return ok({ list: results || [] });
  });

  // DELETE /api/albums/:id
  router.delete('/api/albums/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const aid = param(request, 'id');
    const item = await env.DB.prepare('SELECT * FROM conversation_albums WHERE id = ?').bind(aid).first();
    if (!item) throw err.notFound('图片不存在');
    if (item.uploader_id !== user.id) {
      await requireOwnerOrAdmin(env, user, item.conversation_id);
    }
    await env.DB.prepare('DELETE FROM conversation_albums WHERE id = ?').bind(aid).run();
    return ok(null, '已删除');
  });
}

// ========== B6 群等级 ==========
function registerGroupLevelRoutes(router) {

  // GET /api/conversations/:id/levels - 成员等级
  router.get('/api/conversations/:id/levels', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT cm.member_id, cm.member_type, cm.nickname_in_chat,
              u.nickname, u.avatar, gl.level, gl.experience, gl.message_count
         FROM conversation_members cm
         LEFT JOIN users u ON u.id = cm.member_id AND cm.member_type = 'user'
         LEFT JOIN group_levels gl ON gl.conversation_id = cm.conversation_id AND gl.member_id = cm.member_id
        WHERE cm.conversation_id = ? AND cm.left_at IS NULL
        ORDER BY gl.experience DESC`
    ).bind(id).all();

    const members = (results || []).map((m) => {
      const exp = m.experience || 0;
      const level = Math.floor(Math.sqrt(exp / 50)) + 1;
      const currentLevelExp = (level - 1) * (level - 1) * 50;
      const nextLevelExp = level * level * 50;
      return {
        member_id: m.member_id,
        member_type: m.member_type,
        name: m.member_type === 'character' ? m.nickname_in_chat : (m.nickname || '用户'),
        avatar: m.avatar,
        level,
        experience: exp,
        exp_progress: exp - currentLevelExp,
        exp_needed: nextLevelExp - currentLevelExp,
        message_count: m.message_count || 0,
      };
    });

    return ok({ members });
  });

  // POST /api/conversations/:id/levels/earn - 增加经验（发消息时调用）
  router.post('/api/conversations/:id/levels/earn', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const amount = Math.max(1, Math.min(100, body.amount || 5));
    const memberId = optStr(body, 'member_id', { max: 64 }) || user.id;

    const now = Date.now();
    const existing = await env.DB.prepare(
      'SELECT id FROM group_levels WHERE conversation_id = ? AND member_id = ?'
    ).bind(id, memberId).first();

    if (existing) {
      await env.DB.prepare(
        `UPDATE group_levels SET experience = experience + ?, message_count = message_count + 1, updated_at = ? WHERE id = ?`
      ).bind(amount, now, existing.id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO group_levels (id, conversation_id, member_id, experience, message_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`
      ).bind(newId('lvl'), id, memberId, amount, now, now).run();
    }

    return ok({ earned: amount }, `+${amount} 经验`);
  });
}

// ========== B7 AI 主持人 ==========
function registerHostRoutes(router) {

  // PUT /api/conversations/:id/host - 设置主持人角色
  router.put('/api/conversations/:id/host', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireOwnerOrAdmin(env, user, id);

    const body = await readJSON(request);
    const hostCharacterId = optStr(body, 'host_character_id', { max: 64 });

    if (hostCharacterId) {
      const m = await env.DB.prepare(
        `SELECT 1 AS x FROM conversation_members WHERE conversation_id = ? AND member_id = ? AND member_type = 'character'`
      ).bind(id, hostCharacterId).first();
      if (!m) throw err.invalidParams('该角色不在群聊中');
    }

    const story = await env.DB.prepare(
      'SELECT id FROM conversation_stories WHERE conversation_id = ?'
    ).bind(id).first();
    const now = Date.now();
    if (story) {
      await env.DB.prepare(
        'UPDATE conversation_stories SET host_character_id = ?, updated_at = ? WHERE id = ?'
      ).bind(hostCharacterId, now, story.id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO conversation_stories (id, conversation_id, enabled, chapter, host_character_id, plot_state, created_at, updated_at)
         VALUES (?, ?, 0, 1, ?, '{}', ?, ?)`
      ).bind(newId('sty'), id, hostCharacterId, now, now).run();
    }

    return ok({ host_character_id: hostCharacterId }, '主持人已设置');
  });
}

// ========== B8 临时禁言 ==========
function registerMuteRoutes(router) {

  // POST /api/conversations/:id/mutes - 禁言成员/角色
  router.post('/api/conversations/:id/mutes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireOwnerOrAdmin(env, user, id);

    const body = await readJSON(request);
    const targetId = requireStr(body, 'target_id', { max: 64 });
    const durationMinutes = body.duration_minutes !== undefined
      ? Math.max(1, Math.min(10080, body.duration_minutes)) : 60;
    const reason = optStr(body, 'reason', { max: 200 });

    const now = Date.now();
    const muteId = newId('mte');
    const expiresAt = now + durationMinutes * 60000;

    await env.DB.prepare(
      `INSERT INTO conversation_mutes (id, conversation_id, target_id, muted_by, reason, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(muteId, id, targetId, user.id, reason, expiresAt, now).run();

    // 同时更新成员的 is_muted
    await env.DB.prepare(
      `UPDATE conversation_members SET is_muted = 1
        WHERE conversation_id = ? AND member_id = ? AND left_at IS NULL`
    ).bind(id, targetId).run();

    return ok({ mute_id: muteId, expires_at: expiresAt }, `已禁言 ${durationMinutes} 分钟`);
  });

  // GET /api/conversations/:id/mutes - 禁言列表
  router.get('/api/conversations/:id/mutes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const now = Date.now();
    const { results } = await env.DB.prepare(
      `SELECT m.*, u.nickname AS target_name, a.nickname AS muter_name
         FROM conversation_mutes m
         LEFT JOIN users u ON u.id = m.target_id
         LEFT JOIN users a ON a.id = m.muted_by
        WHERE m.conversation_id = ? AND m.expires_at > ?
        ORDER BY m.created_at DESC`
    ).bind(id, now).all();

    return ok({ list: results || [] });
  });

  // DELETE /api/mutes/:id - 解除禁言
  router.delete('/api/mutes/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const mute = await env.DB.prepare('SELECT * FROM conversation_mutes WHERE id = ?').bind(mid).first();
    if (!mute) throw err.notFound('禁言记录不存在');
    await requireOwnerOrAdmin(env, user, mute.conversation_id);

    await env.DB.batch([
      env.DB.prepare('DELETE FROM conversation_mutes WHERE id = ?').bind(mid),
      env.DB.prepare(
        `UPDATE conversation_members SET is_muted = 0 WHERE conversation_id = ? AND member_id = ?`
      ).bind(mute.conversation_id, mute.target_id),
    ]);
    return ok(null, '已解除禁言');
  });
}

// ========== B9 群聊模板 ==========
function registerGroupTemplateRoutes(router) {

  // POST /api/group-templates - 保存群模板
  router.post('/api/group-templates', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 64 });
    const description = optStr(body, 'description', { max: 500 });
    const config = body.config || {};

    const templateId = newId('gtp');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO group_templates (id, owner_id, name, description, config, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(templateId, user.id, name, description, JSON.stringify(config), now, now).run();

    return ok({ template_id: templateId, name }, '模板已保存');
  });

  // GET /api/group-templates - 我的群模板
  router.get('/api/group-templates', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM group_templates WHERE owner_id = ? ORDER BY created_at DESC LIMIT 50'
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // POST /api/group-templates/:id/apply - 应用模板创建群
  router.post('/api/group-templates/:id/apply', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const tpl = await env.DB.prepare('SELECT * FROM group_templates WHERE id = ?').bind(tid).first();
    if (!tpl) throw err.notFound('模板不存在');
    if (tpl.owner_id !== user.id) throw err.forbidden('只有模板创建者可以应用');

    const config = jSafe(tpl.config, {});
    const name = config.name || tpl.name;
    const memberIds = config.member_ids || [];
    const characterIds = config.character_ids || [];

    // 复用会话创建逻辑（简化：返回配置供前端调用创建接口）
    return ok({
      name, member_ids: memberIds, character_ids: characterIds,
      worldview: config.worldview || null,
      rules: config.rules || null,
    }, '模板配置已加载');
  });

  // DELETE /api/group-templates/:id
  router.delete('/api/group-templates/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const tpl = await env.DB.prepare('SELECT * FROM group_templates WHERE id = ?').bind(tid).first();
    if (!tpl) throw err.notFound('模板不存在');
    if (tpl.owner_id !== user.id) throw err.forbidden('只有创建者可以删除');
    await env.DB.prepare('DELETE FROM group_templates WHERE id = ?').bind(tid).run();
    return ok(null, '模板已删除');
  });
}

// ========== B10 群聊数据统计 ==========
function registerGroupStatsRoutes(router) {

  // GET /api/conversations/:id/stats - 群统计
  router.get('/api/conversations/:id/stats', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    // 总消息数
    const totalMsgs = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM messages WHERE conversation_id = ? AND is_deleted = 0`
    ).bind(id).first();

    // 各成员消息数
    const { results: memberMsgs } = await env.DB.prepare(
      `SELECT sender_type, sender_id, sender_name_snapshot, COUNT(*) AS count
         FROM messages WHERE conversation_id = ? AND is_deleted = 0
        GROUP BY sender_id ORDER BY count DESC LIMIT 20`
    ).bind(id).all();

    // AI vs 用户消息
    const aiMsgs = (memberMsgs || []).filter((m) => m.sender_type === 'character')
      .reduce((s, m) => s + m.count, 0);
    const userMsgs = (memberMsgs || []).filter((m) => m.sender_type === 'user')
      .reduce((s, m) => s + m.count, 0);

    // 消息时间热力图
    const { results: heatmap } = await env.DB.prepare(
      `SELECT CAST(strftime('%w', created_at / 1000, 'unixepoch') AS INTEGER) AS weekday,
              CAST(strftime('%H', created_at / 1000, 'unixepoch') AS INTEGER) AS hour,
              COUNT(*) AS count
         FROM messages WHERE conversation_id = ? AND is_deleted = 0
        GROUP BY weekday, hour`
    ).bind(id).all();

    // 好感度变化
    const { results: affections } = await env.DB.prepare(
      `SELECT c.name, cr.value FROM character_relationships cr
         JOIN characters c ON c.id = cr.character_id
        WHERE cr.conversation_id = ?`
    ).bind(id).all();

    return ok({
      total_messages: totalMsgs?.c || 0,
      ai_messages: aiMsgs,
      user_messages: userMsgs,
      top_members: memberMsgs || [],
      heatmap: heatmap || [],
      affections: affections || [],
    });
  });
}

// ========== 注册全部 ==========
function registerGroupExRoutes(router) {
  registerStoryModeRoutes(router);
  registerVoteRoutes(router);
  registerTaskRoutes(router);
  registerNoticeRoutes(router);
  registerAlbumRoutes(router);
  registerGroupLevelRoutes(router);
  registerHostRoutes(router);
  registerMuteRoutes(router);
  registerGroupTemplateRoutes(router);
  registerGroupStatsRoutes(router);
}


// ===== routes/data.js =====
/** 数据管理（5 个接口） */

const EXPORT_VERSION = 1;

function jsonDownload(filename, data) {
  const body = JSON.stringify(data, null, 2);
  return new Response(body, { status: 200, headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': 'attachment; filename="' + filename + '"',
    'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Disposition', 'Cache-Control': 'no-store',
  }});
}

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

function registerDataRoutes(router) {
  router.get('/api/export/all', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const uid = user.id;
    const [profile, personas, chars, apiConfigs, presets, wbs, convMembers, blocks, bookmarks] = await Promise.all([
      env.DB.prepare(`SELECT id, username, nickname, avatar, banner, bio, date_of_birth, age_verified, content_clearance, locale, theme, font_size, density, notification_prefs, created_at, updated_at FROM users WHERE id = ?`).bind(uid).first(),
      env.DB.prepare('SELECT * FROM user_personas WHERE user_id = ?').bind(uid).all(),
      env.DB.prepare('SELECT * FROM characters WHERE creator_id = ? ORDER BY created_at ASC').bind(uid).all(),
      env.DB.prepare('SELECT * FROM api_configs WHERE user_id = ? ORDER BY created_at ASC').bind(uid).all(),
      env.DB.prepare('SELECT * FROM parameter_presets WHERE user_id = ?').bind(uid).all(),
      env.DB.prepare('SELECT * FROM worldbooks WHERE user_id = ? ORDER BY created_at ASC').bind(uid).all(),
      env.DB.prepare(`SELECT cm.*, c.type, c.name AS conv_name, c.owner_id, c.created_at AS conv_created_at FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id WHERE cm.member_id = ? AND cm.member_type = 'user'`).bind(uid).all(),
      env.DB.prepare('SELECT * FROM user_blocks WHERE blocker_id = ?').bind(uid).all(),
      env.DB.prepare('SELECT * FROM message_bookmarks WHERE user_id = ?').bind(uid).all(),
    ]);
    const convIds = (convMembers.results || []).map((m) => m.conversation_id);
    const conversations = [];
    for (const cid of convIds.slice(0, 200)) {
      const [conv, settings, messages, members] = await Promise.all([
        env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(cid).first(),
        env.DB.prepare('SELECT * FROM conversation_settings WHERE conversation_id = ?').bind(cid).first(),
        env.DB.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 5000').bind(cid).all(),
        env.DB.prepare(`SELECT member_id, member_type, role, nickname_in_chat, joined_at FROM conversation_members WHERE conversation_id = ? AND left_at IS NULL`).bind(cid).all(),
      ]);
      if (conv) conversations.push({ conversation: conv, settings, members: members.results || [], messages: messages.results || [] });
    }
    const worldbooks = [];
    for (const wb of wbs.results || []) {
      const entries = await env.DB.prepare('SELECT * FROM worldbook_entries WHERE worldbook_id = ? ORDER BY priority DESC').bind(wb.id).all();
      worldbooks.push({ worldbook: wb, entries: entries.results || [] });
    }
    return jsonDownload('yehangchuan-export-' + Date.now() + '.json', {
      format: 'yehangchuan-export', version: EXPORT_VERSION, exported_at: new Date().toISOString(),
      data: { profile, personas: personas.results || [], characters: chars.results || [],
        api_configs: apiConfigs.results || [], parameter_presets: presets.results || [],
        worldbooks, conversations, blocks: blocks.results || [], bookmarks: bookmarks.results || [] },
    });
  });

  router.get('/api/export/conversations/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const [conv, settings, members, messages, scene, memories, summaries] = await Promise.all([
      env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(id).first(),
      env.DB.prepare('SELECT * FROM conversation_settings WHERE conversation_id = ?').bind(id).first(),
      env.DB.prepare(`SELECT member_id, member_type, role, nickname_in_chat, joined_at FROM conversation_members WHERE conversation_id = ? AND left_at IS NULL`).bind(id).all(),
      env.DB.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 20000').bind(id).all(),
      env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(id).first(),
      env.DB.prepare('SELECT * FROM character_memories WHERE conversation_id = ?').bind(id).all(),
      env.DB.prepare('SELECT * FROM conversation_summaries WHERE conversation_id = ? ORDER BY created_at ASC').bind(id).all(),
    ]);
    return jsonDownload('conversation-' + id + '-' + Date.now() + '.json', {
      format: 'yehangchuan-conversation', version: EXPORT_VERSION, exported_at: new Date().toISOString(),
      data: { conversation: conv, settings, members: members.results || [], messages: messages.results || [], scene, memories: memories.results || [], summaries: summaries.results || [] },
    });
  });

  router.post('/api/import/conversations', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const convData = body.conversation;
    if (!convData || typeof convData !== 'object') throw err.invalidParams('缺少 conversation 字段');
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (messages.length > 5000) throw err.invalidParams('单次最多导入 5000 条消息');
    const now = Date.now();
    const newConvId = newId('cnv');
    const name = String(convData.name || '导入的会话').slice(0, 64);
    const type = ['single', 'ai_single', 'group', 'group_ai'].includes(convData.type) ? convData.type : 'ai_single';
    const batch = [
      env.DB.prepare(`INSERT INTO conversations (id, type, name, avatar, description, owner_id, last_message_at, message_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(newConvId, type, name, convData.avatar ? String(convData.avatar).slice(0, 8) : '📥', '由数据导入创建', user.id, now, messages.length, now, now),
      env.DB.prepare(`INSERT INTO conversation_members (conversation_id, member_id, member_type, role, joined_at) VALUES (?, ?, 'user', 'owner', ?)`).bind(newConvId, user.id, now),
      env.DB.prepare(`INSERT INTO conversation_settings (conversation_id, created_at, updated_at) VALUES (?, ?, ?)`).bind(newConvId, now, now),
    ];
    for (const m of messages.slice(0, 5000)) {
      const content = typeof m.content === 'string' ? m.content.slice(0, 8000) : '';
      if (!content) continue;
      const senderType = ['user', 'character', 'system'].includes(m.sender_type) ? m.sender_type : 'user';
      batch.push(env.DB.prepare(
        `INSERT INTO messages (id, conversation_id, sender_type, sender_id, sender_name_snapshot, sender_avatar_snapshot, content, content_type, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(newId('msg'), newConvId, senderType, String(m.sender_id || user.id).slice(0, 64),
        String(m.sender_name_snapshot || (senderType === 'user' ? user.nickname : 'AI')).slice(0, 64),
        m.sender_avatar_snapshot ? String(m.sender_avatar_snapshot).slice(0, 8) : null,
        content, ['text', 'image', 'system', 'roll'].includes(m.content_type) ? m.content_type : 'text',
        JSON.stringify(m.metadata || {}), Number.isInteger(m.created_at) ? m.created_at : now, now));
    }
    for (let i = 0; i < batch.length; i += 200) await env.DB.batch(batch.slice(i, i + 200));
    const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(newConvId).first();
    await writeAudit(env, { actorId: user.id, action: 'data.import_conversation', targetType: 'conversation', targetId: newConvId, detail: { messages: messages.length }, request });
    return ok({ conversation: conv, imported_messages: messages.length }, '会话导入成功');
  });

  router.post('/api/import/characters', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    let src = null;
    if (body.character && typeof body.character === 'object') src = body.character;
    else if (body.spec && body.data && typeof body.data === 'object') src = body.data;
    else if (body.name) src = body;
    if (!src) throw err.invalidParams('无法识别角色卡格式');
    const name = requireStr({ name: src.name }, 'name', { min: 1, max: 64 });
    const rating = ['safe', 'mild', 'mature', 'explicit'].includes(src.content_rating) ? src.content_rating : 'safe';
    const RATING_LEVEL = { safe: 0, mild: 1, mature: 2, explicit: 2 };
    if ((RATING_LEVEL[rating] ?? 0) > user.content_clearance) throw new AppError(40304, `角色分级 ${rating} 超出你的内容权限`);
    const now = Date.now();
    const id = newId('chr');
    const tags = Array.isArray(src.tags) ? src.tags.filter((t) => typeof t === 'string').slice(0, 20) : [];
    await env.DB.prepare(
      `INSERT INTO characters (id, creator_id, name, avatar, cover, desc, personality, scenario, greeting, alternate_greetings, style, example, system_prompt, post_instructions, tags, category, content_rating, content_tags, visibility, version, forked_from, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private', 1, NULL, ?, ?)`
    ).bind(id, user.id, name, String(src.avatar || '🎭').slice(0, 8), src.cover ? String(src.cover).slice(0, 512) : null,
      strOr(src.desc || src.description, 4000), strOr(src.personality, 4000), strOr(src.scenario, 8000),
      strOr(src.greeting, 8000), JSON.stringify(Array.isArray(src.alternate_greetings) ? src.alternate_greetings.slice(0, 10) : []),
      strOr(src.style, 2000), strOr(src.example || src.first_mes_example, 8000),
      strOr(src.system_prompt, 8000), strOr(src.post_instructions, 4000),
      JSON.stringify(tags), strOr(src.category, 32), rating,
      JSON.stringify(Array.isArray(src.content_tags) ? src.content_tags.slice(0, 20) : []), now, now).run();
    if (tags.length) {
      await env.DB.batch(tags.map((t) => env.DB.prepare('INSERT OR IGNORE INTO character_tags (character_id, tag) VALUES (?, ?)').bind(id, t)));
    }
    const created = await env.DB.prepare('SELECT * FROM characters WHERE id = ?').bind(id).first();
    await writeAudit(env, { actorId: user.id, action: 'data.import_character', targetType: 'character', targetId: id, request });
    return ok({ character: { id, name, content_rating: rating, tags } }, '角色卡导入成功');
  });

  router.delete('/api/account', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const password = requireStr(body, 'password', { max: 128 });
    const confirm = requireStr(body, 'confirm', { max: 32 });
    if (confirm !== 'DELETE') throw err.invalidParams("confirm 字段必须为 'DELETE' 以确认注销");
    const row = await env.DB.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?').bind(user.id).first();
    if (!row) throw err.userNotFound();
    const passOk = await verifyPassword(password, row.password_salt, row.password_hash);
    if (!passOk) throw err.wrongPassword();
    const uid = user.id;
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET username = ?, nickname = '已注销用户', password_hash = '', password_salt = '', avatar = '👤', banner = NULL, bio = NULL, email = NULL, is_banned = 1, ban_reason = 'account_deleted', ban_until = NULL, status = 'offline', custom_status = NULL, updated_at = ? WHERE id = ?`).bind('deleted_' + uid.slice(0, 16) + '_' + Date.now().toString(36), now, uid),
      env.DB.prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM api_configs WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM parameter_presets WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM user_personas WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM drafts WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM message_bookmarks WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM user_blocks WHERE blocker_id = ? OR blocked_id = ?').bind(uid, uid),
      env.DB.prepare('DELETE FROM notifications WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM relationship_dimensions WHERE user_id = ?').bind(uid),
      env.DB.prepare('DELETE FROM friendships WHERE requester_id = ? OR addressee_id = ?').bind(uid, uid),
      env.DB.prepare(`UPDATE characters SET visibility = 'private', is_archived = 1, updated_at = ? WHERE creator_id = ?`).bind(now, uid),
      env.DB.prepare(`UPDATE conversation_members SET left_at = ? WHERE member_id = ? AND member_type = 'user'`).bind(now, uid),
    ]);
    const ownedWbs = await env.DB.prepare('SELECT id FROM worldbooks WHERE user_id = ?').bind(uid).all();
    for (const wb of ownedWbs.results || []) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM worldbook_entries WHERE worldbook_id = ?').bind(wb.id),
        env.DB.prepare('DELETE FROM conversation_worldbooks WHERE worldbook_id = ?').bind(wb.id),
        env.DB.prepare('DELETE FROM worldbooks WHERE id = ?').bind(wb.id),
      ]);
    }
    await writeAudit(env, { actorId: uid, action: 'account.delete', targetType: 'user', targetId: uid, request });
    return ok(null, '账号已注销，感谢使用夜航船');
  });
}

function strOr(v, max) { return typeof v === 'string' && v ? v.slice(0, max) : null; }


// ===== routes/gamifyEx.js =====
/**
 * 游戏化路由 v5.1
 * E1 成就 / E2 签到 / E3 积分 / E4 等级 / E5 收集册
 * E6 跑团模式 / E7 剧情成就 / E8 排行榜 / E9 限时活动 / E10 每日任务
 */

function jSafe(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

// 成就定义（50+）
const ACHIEVEMENTS = [
  { key: 'first_chat', name: '初次对话', desc: '发送第一条消息', icon: '💬', points: 10 },
  { key: 'first_character', name: '创作者', desc: '创建第一个角色', icon: '🎭', points: 20 },
  { key: 'ten_characters', name: '多产作家', desc: '创建 10 个角色', icon: '📚', points: 50 },
  { key: 'hundred_messages', name: '百条消息', desc: '累计发送 100 条消息', icon: '📝', points: 30 },
  { key: 'thousand_messages', name: '千条消息', desc: '累计发送 1000 条消息', icon: '📜', points: 100 },
  { key: 'streak_7', name: '七日连续', desc: '连续签到 7 天', icon: '🔥', points: 70 },
  { key: 'streak_30', name: '月度坚持', desc: '连续签到 30 天', icon: '⭐', points: 300 },
  { key: 'max_affection', name: '满心欢喜', desc: '任一角色好感度达到满值', icon: '💖', points: 100 },
  { key: 'ten_friends', name: '社交达人', desc: '添加 10 个好友', icon: '👥', points: 50 },
  { key: 'first_group', name: '群聊发起人', desc: '创建第一个群聊', icon: '🏠', points: 20 },
  { key: 'first_bundle', name: '打包大师', desc: '创建第一个角色组合包', icon: '🎁', points: 30 },
  { key: 'first_post', name: '动态先锋', desc: '发布第一条动态', icon: '📢', points: 15 },
  { key: 'first_branch', name: '分岔路口', desc: '创建第一个对话分支', icon: '🌿', points: 25 },
  { key: 'first_worldbook', name: '世界构建者', desc: '创建第一个世界书', icon: '📖', points: 30 },
  { key: 'preview_10', name: '提示词学者', desc: '预览 10 次提示词', icon: '🔬', points: 20 },
  { key: 'ai_calls_100', name: 'AI 挚友', desc: 'AI 调用累计 100 次', icon: '🤖', points: 60 },
  { key: 'ai_calls_1000', name: 'AI 知己', desc: 'AI 调用累计 1000 次', icon: '🧠', points: 200 },
  { key: 'translate_10', name: '译者', desc: '翻译 10 条消息', icon: '🌍', points: 25 },
  { key: 'tts_10', name: '聆听者', desc: '朗读 10 条消息', icon: '🎧', points: 25 },
  { key: 'export_image_5', name: '收藏家', desc: '导出 5 张聊天图片', icon: '🖼️', points: 30 },
  { key: 'vote_5', name: '民主人士', desc: '参与 5 次群投票', icon: '🗳️', points: 30 },
  { key: 'task_done_5', name: '任务猎人', desc: '完成 5 个群任务', icon: '✅', points: 40 },
  { key: 'checkin_100', name: '百日筑基', desc: '累计签到 100 天', icon: '🏯', points: 500 },
  { key: 'role_level_4', name: '最高管理者', desc: '达到 4 级权限', icon: '👑', points: 200 },
  { key: 'mood_set', name: '情绪大师', desc: '设置角色心情', icon: '🎭', points: 15 },
  { key: 'growth_level_5', name: '成长见证者', desc: '角色成长达到 5 级', icon: '🌱', points: 80 },
  { key: 'memory_20', name: '记忆宫殿', desc: '积累 20 条记忆', icon: '🏰', points: 60 },
  { key: 'story_chapter_5', name: '剧情推进者', desc: '剧情模式推进到第 5 章', icon: '📖', points: 70 },
  { key: 'group_level_10', name: '群活跃分子', desc: '群等级达到 10 级', icon: '🎉', points: 90 },
  { key: 'invite_5', name: '引路人', desc: '成功邀请 5 人注册', icon: '💌', points: 100 },
  { key: 'first_trpg', name: '跑团新手', desc: '完成第一次跑团检定', icon: '🎲', points: 30 },
  { key: 'trpg_level_5', name: '跑团老手', desc: '跑团角色达到 5 级', icon: '⚔️', points: 80 },
  { key: 'first_save', name: '存档达人', desc: '创建第一个存档', icon: '💾', points: 20 },
  { key: 'theme_custom', name: '艺术家', desc: '自定义主题', icon: '🎨', points: 25 },
  { key: 'admin_action', name: '管理新手', desc: '执行第一次管理操作', icon: '🛡️', points: 40 },
  { key: 'character_pack_10', name: '收藏家', desc: '收集 10 个角色', icon: '🃏', points: 60 },
  { key: 'whisper_5', name: '悄悄话专家', desc: '发送 5 条悄悄话', icon: '🤫', points: 30 },
  { key: 'voice_msg_5', name: '声控', desc: '发送 5 条语音消息', icon: '🎤', points: 35 },
  { key: 'image_msg_10', name: '图话连篇', desc: '发送 10 张图片消息', icon: '📸', points: 40 },
  { key: 'reaction_50', name: '表情帝', desc: '使用 50 次表情回应', icon: '😄', points: 35 },
  { key: 'relationship_dim_3', name: '维度设计师', desc: '创建 3 个自定义关系维度', icon: '📐', points: 45 },
  { key: 'scene_change_10', name: '场景导演', desc: '变更 10 次场景', icon: '🎬', points: 50 },
  { key: 'plot_mark_10', name: '剧情标记员', desc: '添加 10 个剧情标记', icon: '🚩', points: 45 },
  { key: 'daily_task_7', name: '任务周常', desc: '连续 7 天完成每日任务', icon: '📅', points: 75 },
  { key: 'leaderboard_top3', name: '排行榜前三', desc: '进入任一排行榜前三', icon: '🏆', points: 150 },
  { key: 'bundle_share', name: '分享家', desc: '分享一个公开组合包', icon: '🔗', points: 35 },
  { key: 'first_report', name: '监督员', desc: '提交第一条举报', icon: '🚨', points: 20 },
  { key: 'profile_complete', name: '完整档案', desc: '完善个人资料（头像+简介+生日）', icon: '🪪', points: 30 },
  { key: 'multi_lang', name: '多语达人', desc: '切换过 3 种语言', icon: '🗣️', points: 25 },
  { key: 'shortcut_master', name: '键盘侠', desc: '使用 10 种不同快捷键', icon: '⌨️', points: 40 },
];

// ========== E1 成就 ==========
function registerAchievementRoutes(router) {

  // GET /api/achievements - 成就列表（含解锁状态）
  router.get('/api/achievements', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT achievement_key, unlocked_at FROM user_achievements WHERE user_id = ?'
    ).bind(user.id).all();
    const unlocked = new Map((results || []).map((r) => [r.achievement_key, r.unlocked_at]));

    const list = ACHIEVEMENTS.map((a) => ({
      ...a,
      unlocked: unlocked.has(a.key),
      unlocked_at: unlocked.get(a.key) || null,
    }));
    return ok({
      list,
      total: list.length,
      unlocked_count: unlocked.size,
      total_points: list.filter((a) => unlocked.has(a.key)).reduce((s, a) => s + a.points, 0),
    });
  });

  // POST /api/achievements/:key/unlock - 解锁成就（内部/系统调用）
  router.post('/api/achievements/:key/unlock', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const key = param(request, 'key');
    const ach = ACHIEVEMENTS.find((a) => a.key === key);
    if (!ach) throw err.notFound('成就不存在');

    const existing = await env.DB.prepare(
      'SELECT id FROM user_achievements WHERE user_id = ? AND achievement_key = ?'
    ).bind(user.id, key).first();
    if (existing) return ok({ unlocked: false, already: true }, '成就已解锁');

    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO user_achievements (id, user_id, achievement_key, unlocked_at) VALUES (?, ?, ?, ?)'
      ).bind(newId('ach'), user.id, key, now),
      env.DB.prepare(
        'INSERT INTO point_transactions (id, user_id, points, reason, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(newId('ptx'), user.id, ach.points, `成就：${ach.name}`, now),
    ]);

    return ok({ unlocked: true, achievement: ach, points: ach.points }, `解锁成就：${ach.name}`);
  });
}

// ========== E2 签到 ==========
function registerCheckinRoutes(router) {

  // POST /api/checkin - 每日签到
  router.post('/api/checkin', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const date = today();

    const existing = await env.DB.prepare(
      'SELECT * FROM daily_checkins WHERE user_id = ? AND date = ?'
    ).bind(user.id, date).first();
    if (existing) return ok({ already: true, streak: existing.streak }, '今天已签到');

    // 计算连续天数
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const prev = await env.DB.prepare(
      'SELECT streak FROM daily_checkins WHERE user_id = ? AND date = ?'
    ).bind(user.id, yesterday).first();
    const streak = prev ? prev.streak + 1 : 1;

    // 奖励积分：基础 10 + 连续奖励
    let points = 10;
    if (streak >= 7) points += 20;
    if (streak >= 30) points += 100;
    if (streak % 7 === 0) points += 50;

    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO daily_checkins (id, user_id, date, streak, points_earned, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(newId('chk'), user.id, date, streak, points, now),
      env.DB.prepare(
        'INSERT INTO point_transactions (id, user_id, points, reason, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(newId('ptx'), user.id, points, `签到第 ${streak} 天`, now),
    ]);

    // 检查连续成就
    if (streak >= 7 && streak < 30) {
      // 触发 streak_7（由前端或系统调用 unlock）
    }

    return ok({
      already: false, streak, points,
      bonus: streak >= 7 ? '连续奖励！' : null,
    }, `签到成功 +${points} 积分（连续 ${streak} 天）`);
  });

  // GET /api/checkin/status - 签到状态与日历
  router.get('/api/checkin/status', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const date = today();
    const todayCheckin = await env.DB.prepare(
      'SELECT * FROM daily_checkins WHERE user_id = ? AND date = ?'
    ).bind(user.id, date).first();

    const { results: recent } = await env.DB.prepare(
      `SELECT date, streak, points_earned FROM daily_checkins
        WHERE user_id = ? ORDER BY date DESC LIMIT 31`
    ).bind(user.id).all();

    const maxStreak = await env.DB.prepare(
      'SELECT MAX(streak) AS s FROM daily_checkins WHERE user_id = ?'
    ).bind(user.id).first();

    return ok({
      checked_in_today: !!todayCheckin,
      current_streak: todayCheckin?.streak || 0,
      max_streak: maxStreak?.s || 0,
      recent: recent || [],
    });
  });
}

// ========== E3 积分 + E4 等级 ==========
function registerPointsRoutes(router) {

  // GET /api/points - 积分账户
  router.get('/api/points', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const total = await env.DB.prepare(
      'SELECT COALESCE(SUM(points), 0) AS s FROM point_transactions WHERE user_id = ?'
    ).bind(user.id).first();
    const { results: recent } = await env.DB.prepare(
      `SELECT points, reason, created_at FROM point_transactions
        WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`
    ).bind(user.id).all();

    const points = total?.s || 0;
    const level = Math.floor(Math.sqrt(points / 100)) + 1;
    const currentLevelPoints = (level - 1) * (level - 1) * 100;
    const nextLevelPoints = level * level * 100;

    return ok({
      points,
      level,
      exp_progress: points - currentLevelPoints,
      exp_needed: nextLevelPoints - currentLevelPoints,
      recent: recent || [],
    });
  });

  // POST /api/points/earn - 赚取积分（系统调用）
  router.post('/api/points/earn', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const points = Math.max(1, Math.min(1000, body.points || 1));
    const reason = optStr(body, 'reason', { max: 100 }) || '系统奖励';

    await env.DB.prepare(
      'INSERT INTO point_transactions (id, user_id, points, reason, created_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(newId('ptx'), user.id, points, reason, Date.now()).run();

    const total = await env.DB.prepare(
      'SELECT COALESCE(SUM(points), 0) AS s FROM point_transactions WHERE user_id = ?'
    ).bind(user.id).first();

    return ok({ points, total: total?.s || 0 }, `+${points} 积分`);
  });
}

// ========== E5 角色收集册 ==========
function registerCollectionRoutes(router) {

  // GET /api/collection - 收集册
  router.get('/api/collection', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT cc.*, c.name, c.avatar, c.content_rating
         FROM character_collections cc JOIN characters c ON c.id = cc.character_id
        WHERE cc.user_id = ? ORDER BY cc.collected_at DESC LIMIT 500`
    ).bind(user.id).all();

    const rarityCount = { common: 0, rare: 0, epic: 0, legendary: 0 };
    for (const c of results || []) {
      rarityCount[c.rarity] = (rarityCount[c.rarity] || 0) + 1;
    }

    return ok({
      list: results || [],
      total: (results || []).length,
      rarity_count: rarityCount,
    });
  });

  // POST /api/collection/:characterId - 收藏角色
  router.post('/api/collection/:characterId', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const cid = param(request, 'characterId');
    const char = await env.DB.prepare('SELECT id, content_rating FROM characters WHERE id = ?').bind(cid).first();
    if (!char) throw err.characterNotFound();

    const existing = await env.DB.prepare(
      'SELECT id FROM character_collections WHERE user_id = ? AND character_id = ?'
    ).bind(user.id, cid).first();
    if (existing) return ok({ collected: true, already: true }, '已收藏');

    // 稀有度由内容分级推算
    const rarity = char.content_rating === 'explicit' ? 'legendary'
      : char.content_rating === 'mature' ? 'epic'
      : Math.random() < 0.15 ? 'rare' : 'common';

    await env.DB.prepare(
      'INSERT INTO character_collections (id, user_id, character_id, rarity, collected_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(newId('col'), user.id, cid, rarity, Date.now()).run();

    return ok({ collected: true, rarity }, `已收藏（${rarity}）`);
  });

  // DELETE /api/collection/:characterId
  router.delete('/api/collection/:characterId', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const cid = param(request, 'characterId');
    await env.DB.prepare(
      'DELETE FROM character_collections WHERE user_id = ? AND character_id = ?'
    ).bind(user.id, cid).run();
    return ok(null, '已取消收藏');
  });
}

// ========== E6 跑团模式 ==========
function registerTrpgRoutes(router) {

  // POST /api/trpg/characters - 创建跑团角色
  router.post('/api/trpg/characters', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 50 });
    const stats = body.stats || {};
    const allowedStats = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
    const cleanStats = {};
    for (const s of allowedStats) {
      cleanStats[s] = Math.max(3, Math.min(18, stats[s] || 10));
    }

    const trpgId = newId('trp');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO trpg_characters (id, user_id, name, stats, skills, hp, max_hp, level, exp, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`
    ).bind(trpgId, user.id, name, JSON.stringify(cleanStats),
      JSON.stringify(body.skills || {}), 20, 20, now, now).run();

    return ok({ character_id: trpgId, name, stats: cleanStats }, '跑团角色已创建');
  });

  // GET /api/trpg/characters - 我的跑团角色
  router.get('/api/trpg/characters', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM trpg_characters WHERE user_id = ? ORDER BY created_at DESC LIMIT 50'
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // POST /api/trpg/:id/check - 跑团检定
  router.post('/api/trpg/:id/check', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const char = await env.DB.prepare('SELECT * FROM trpg_characters WHERE id = ? AND user_id = ?')
      .bind(tid, user.id).first();
    if (!char) throw err.notFound('跑团角色不存在');

    const body = await readJSON(request);
    const stat = requireStr(body, 'stat', { min: 1, max: 20 });
    const stats = jSafe(char.stats, {});
    const modifier = Math.floor(((stats[stat] || 10) - 10) / 2);
    const difficulty = body.difficulty !== undefined ? Math.max(1, Math.min(30, body.difficulty)) : 10;

    // 2d6 检定
    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const total = d1 + d2 + modifier;
    const success = total >= difficulty;
    const critical = total >= difficulty + 5;
    const fumble = total <= 2;

    // 获得经验
    const expGain = success ? 10 : 3;
    const oldLevel = char.level;
    const newExp = (char.exp || 0) + expGain;
    const newLevel = Math.floor(Math.sqrt(newExp / 50)) + 1;
    let levelUp = null;
    let newStats = stats;
    if (newLevel > oldLevel) {
      levelUp = { from: oldLevel, to: newLevel };
      // 升级加点
      const statKeys = Object.keys(stats);
      const bonusStat = statKeys[Math.floor(Math.random() * statKeys.length)];
      newStats = { ...stats, [bonusStat]: Math.min(18, (stats[bonusStat] || 10) + 1) };
    }

    const now = Date.now();
    await env.DB.prepare(
      `UPDATE trpg_characters SET exp = ?, level = ?, stats = ?, updated_at = ? WHERE id = ?`
    ).bind(newExp, newLevel, JSON.stringify(newStats), now, tid).run();

    return ok({
      stat, d1, d2, modifier, total, difficulty,
      success, critical, fumble,
      label: critical ? '大成功' : fumble ? '大失败' : success ? '成功' : '失败',
      exp_gained: expGain, level_up: levelUp,
    }, `检定 ${stat}：${critical ? '大成功' : fumble ? '大失败' : success ? '成功' : '失败'}`);
  });

  // POST /api/trpg/:id/damage - 战斗伤害
  router.post('/api/trpg/:id/damage', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const char = await env.DB.prepare('SELECT * FROM trpg_characters WHERE id = ? AND user_id = ?')
      .bind(tid, user.id).first();
    if (!char) throw err.notFound('跑团角色不存在');

    const body = await readJSON(request);
    const amount = Math.max(-999, Math.min(999, body.amount || 0)); // 负数=治疗
    const newHp = Math.max(0, Math.min(char.max_hp, (char.hp || 0) - amount));

    await env.DB.prepare(
      'UPDATE trpg_characters SET hp = ?, updated_at = ? WHERE id = ?'
    ).bind(newHp, Date.now(), tid).run();

    return ok({ hp: newHp, max_hp: char.max_hp, amount }, amount > 0 ? `受到 ${amount} 伤害` : `恢复 ${-amount} HP`);
  });

  // GET /api/trpg/:id - 跑团角色详情
  router.get('/api/trpg/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const char = await env.DB.prepare('SELECT * FROM trpg_characters WHERE id = ? AND user_id = ?')
      .bind(tid, user.id).first();
    if (!char) throw err.notFound('跑团角色不存在');
    return ok({ character: char });
  });
}

// ========== E7-E10 剧情成就/排行榜/活动/每日任务 ==========
function registerGamifyRoutes(router) {

  // GET /api/daily-tasks - 每日任务
  router.get('/api/daily-tasks', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const date = today();

    // 定义每日任务
    const TASK_DEFS = [
      { key: 'send_10', name: '发送 10 条消息', target: 10, points: 15 },
      { key: 'chat_3_chars', name: '和 3 个角色对话', target: 3, points: 20 },
      { key: 'ai_call_5', name: 'AI 调用 5 次', target: 5, points: 15 },
      { key: 'checkin', name: '每日签到', target: 1, points: 10 },
      { key: 'read_news', name: '浏览首页', target: 1, points: 5 },
    ];

    // 加载今日进度
    const { results } = await env.DB.prepare(
      'SELECT * FROM daily_tasks WHERE user_id = ? AND date = ?'
    ).bind(user.id, date).all();
    const progressMap = new Map((results || []).map((r) => [r.task_key, r]));

    const list = TASK_DEFS.map((t) => {
      const p = progressMap.get(t.key);
      return {
        ...t,
        progress: p?.progress || 0,
        completed: !!p?.completed,
      };
    });

    return ok({ date, list });
  });

  // POST /api/daily-tasks/:key/progress - 更新任务进度
  router.post('/api/daily-tasks/:key/progress', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const key = param(request, 'key');
    const date = today();
    const body = await readJSON(request).catch(() => ({}));
    const amount = body.amount !== undefined ? Math.max(1, body.amount) : 1;

    const TASK_DEFS = {
      send_10: 10, chat_3_chars: 3, ai_call_5: 5, checkin: 1, read_news: 1,
    };
    const target = TASK_DEFS[key];
    if (!target) throw err.notFound('任务不存在');

    const existing = await env.DB.prepare(
      'SELECT * FROM daily_tasks WHERE user_id = ? AND date = ? AND task_key = ?'
    ).bind(user.id, date, key).first();

    let progress, completed = false;
    if (existing) {
      progress = Math.min(target, (existing.progress || 0) + amount);
      completed = !!existing.completed || progress >= target;
      await env.DB.prepare(
        'UPDATE daily_tasks SET progress = ?, completed = ? WHERE id = ?'
      ).bind(progress, completed ? 1 : 0, existing.id).run();
    } else {
      progress = Math.min(target, amount);
      completed = progress >= target;
      await env.DB.prepare(
        `INSERT INTO daily_tasks (id, user_id, date, task_key, progress, target, completed, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(newId('dtk'), user.id, date, key, progress, target, completed ? 1 : 0, Date.now()).run();
    }

    // 完成任务奖励积分
    let pointsEarned = 0;
    if (completed && (!existing || !existing.completed)) {
      const points = { send_10: 15, chat_3_chars: 20, ai_call_5: 15, checkin: 10, read_news: 5 }[key] || 10;
      pointsEarned = points;
      await env.DB.prepare(
        'INSERT INTO point_transactions (id, user_id, points, reason, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(newId('ptx'), user.id, points, `每日任务：${key}`, Date.now()).run();
    }

    return ok({ progress, target, completed, points_earned: pointsEarned },
      completed ? `任务完成！+${pointsEarned} 积分` : `${progress}/${target}`);
  });

  // GET /api/events - 限时活动
  router.get('/api/events', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const now = Date.now();
    const { results } = await env.DB.prepare(
      `SELECT * FROM platform_events WHERE start_at <= ? AND end_at >= ? ORDER BY end_at ASC LIMIT 20`
    ).bind(now, now).all();

    return ok({ list: results || [] });
  });

  // GET /api/leaderboard/global - 全站排行榜
  router.get('/api/leaderboard/global', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);

    const [mostActive, mostChars, richest] = await Promise.all([
      env.DB.prepare(
        `SELECT u.id, u.nickname, u.avatar, COUNT(m.id) AS score
           FROM users u JOIN messages m ON m.sender_id = u.id AND m.sender_type = 'user'
          GROUP BY u.id ORDER BY score DESC LIMIT 10`
      ).all(),
      env.DB.prepare(
        `SELECT u.id, u.nickname, u.avatar, COUNT(c.id) AS score
           FROM users u JOIN characters c ON c.creator_id = u.id AND c.is_archived = 0
          GROUP BY u.id ORDER BY score DESC LIMIT 10`
      ).all(),
      env.DB.prepare(
        `SELECT u.id, u.nickname, u.avatar, COALESCE(SUM(p.points), 0) AS score
           FROM users u LEFT JOIN point_transactions p ON p.user_id = u.id
          GROUP BY u.id ORDER BY score DESC LIMIT 10`
      ).all(),
    ]);

    return ok({
      most_active: mostActive.results || [],
      most_characters: mostChars.results || [],
      richest: richest.results || [],
    });
  });

  // GET /api/achievements/story - 剧情成就（从剧情进度推导）
  router.get('/api/achievements/story', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT cs.conversation_id, cs.chapter, c.name AS conv_name
         FROM conversation_stories cs JOIN conversations c ON c.id = cs.conversation_id
        WHERE cs.enabled = 1 AND cs.conversation_id IN (
          SELECT conversation_id FROM conversation_members
          WHERE member_id = ? AND member_type = 'user' AND left_at IS NULL
        )`
    ).bind(user.id).all();

    const storyAchievements = [];
    for (const s of results || []) {
      if (s.chapter >= 5) {
        storyAchievements.push({
          key: 'story_chapter_5',
          name: '剧情推进者',
          desc: `《${s.conv_name}》推进到第 ${s.chapter} 章`,
          icon: '📖',
          unlocked: true,
        });
      }
    }
    return ok({ list: storyAchievements });
  });
}

// ========== 注册全部 ==========
function registerGamifyExRoutes(router) {
  registerAchievementRoutes(router);
  registerCheckinRoutes(router);
  registerPointsRoutes(router);
  registerCollectionRoutes(router);
  registerTrpgRoutes(router);
  registerGamifyRoutes(router);
}


// ===== routes/apiConfig.js =====
/** API 配置与参数预设（7 个接口） */

function maskKey(key) {
  if (!key || key.length < 10) return '****';
  return `${key.slice(0, 5)}***${key.slice(-4)}`;
}

async function cfgOut(env, row, withSecret = false) {
  let apiKey = row.api_key;
  if (withSecret && apiKey) {
    apiKey = await decryptSecret(env, apiKey);
  }
  return {
    id: row.id, name: row.name, base_url: row.base_url,
    api_key_masked: row.api_key_masked,
    ...(withSecret ? { api_key: apiKey } : {}),
    model: row.model, available_models: safeArr(row.available_models),
    temperature: row.temperature, top_p: row.top_p, top_k: row.top_k,
    frequency_penalty: row.frequency_penalty, presence_penalty: row.presence_penalty,
    min_p: row.min_p, repetition_penalty: row.repetition_penalty,
    max_tokens: row.max_tokens, stop_sequences: safeArr(row.stop_sequences),
    stream: !!row.stream, is_default: !!row.is_default, is_active: !!row.is_active,
    total_requests: row.total_requests, total_tokens: row.total_tokens,
    last_used_at: row.last_used_at, created_at: row.created_at, updated_at: row.updated_at,
  };
}

function safeArr(v) {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; }
  catch { return []; }
}

function normBaseUrl(v) {
  let u = String(v).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(u)) throw err.invalidParams('base_url 必须以 http(s):// 开头');
  if (u.length > 256) throw err.tooLong('base_url');
  return u;
}

function readParams(body, into) {
  const f = (name, min, max, dflt) => {
    if (body[name] === undefined) return dflt;
    const v = Number(body[name]);
    if (!Number.isFinite(v) || v < min || v > max) throw err.invalidParams(`参数 ${name} 必须在 ${min}~${max} 之间`);
    return v;
  };
  into.temperature = f('temperature', 0, 2, into.temperature ?? 0.9);
  into.top_p = f('top_p', 0, 1, into.top_p ?? 1.0);
  into.top_k = Math.round(f('top_k', 0, 100, into.top_k ?? 0));
  into.frequency_penalty = f('frequency_penalty', -2, 2, into.frequency_penalty ?? 0);
  into.presence_penalty = f('presence_penalty', -2, 2, into.presence_penalty ?? 0);
  into.min_p = f('min_p', 0, 1, into.min_p ?? 0);
  into.repetition_penalty = f('repetition_penalty', 0.5, 2, into.repetition_penalty ?? 1);
  into.max_tokens = Math.round(f('max_tokens', 100, 8000, into.max_tokens ?? 1024));
  return into;
}

function registerApiConfigRoutes(router) {
  router.get('/api/config/api', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM api_configs WHERE user_id = ? ORDER BY is_default DESC, updated_at DESC'
    ).bind(user.id).all();
    return ok({ list: (results || []).map((r) => cfgOut(env, r)) });
  });

  router.post('/api/config/api', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 64 });
    const baseUrl = normBaseUrl(requireStr(body, 'base_url', { max: 256 }));
    const apiKey = requireStr(body, 'api_key', { min: 8, max: 512 });
    const model = requireStr(body, 'model', { min: 1, max: 128 });
    const availableModels = Array.isArray(body.available_models)
      ? body.available_models.filter((m) => typeof m === 'string').slice(0, 100) : [];
    const params = readParams(body, {});
    const isDefault = !!body.is_default;
    const stream = body.stream === undefined ? true : !!body.stream;
    const now = Date.now();
    const id = newId('cfg');

    const batch = [];
    if (isDefault) batch.push(env.DB.prepare('UPDATE api_configs SET is_default = 0 WHERE user_id = ?').bind(user.id));
    batch.push(env.DB.prepare(
      `INSERT INTO api_configs
         (id, user_id, name, base_url, api_key, api_key_masked, model, available_models,
          temperature, top_p, top_k, frequency_penalty, presence_penalty, min_p,
          repetition_penalty, max_tokens, stop_sequences, stream, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, user.id, name, baseUrl, await encryptSecret(env, apiKey), maskKey(apiKey), model,
      JSON.stringify(availableModels), params.temperature, params.top_p, params.top_k,
      params.frequency_penalty, params.presence_penalty, params.min_p,
      params.repetition_penalty, params.max_tokens,
      JSON.stringify(safeArr(body.stop_sequences)), stream ? 1 : 0, isDefault ? 1 : 0, now, now));
    await env.DB.batch(batch);
    const row = await env.DB.prepare('SELECT * FROM api_configs WHERE id = ?').bind(id).first();
    await writeAudit(env, { actorId: user.id, action: 'config.api.create', targetType: 'api_config', targetId: id, request });
    return ok({ config: cfgOut(env, row, true) }, '配置已保存');
  });

  router.put('/api/config/api/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await env.DB.prepare('SELECT * FROM api_configs WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!row) throw err.notFound('配置不存在');
    const body = await readJSON(request);
    const sets = []; const binds = [];
    const push = (c, v) => { sets.push(c + ' = ?'); binds.push(v); };
    if (body.name !== undefined) push('name', requireStr(body, 'name', { max: 64 }));
    if (body.base_url !== undefined) push('base_url', normBaseUrl(body.base_url));
    if (body.api_key !== undefined) {
      const k = requireStr(body, 'api_key', { min: 8, max: 512 });
      push('api_key', k); push('api_key_masked', maskKey(k));
    }
    if (body.model !== undefined) push('model', requireStr(body, 'model', { max: 128 }));
    if (body.available_models !== undefined) {
      push('available_models', JSON.stringify((Array.isArray(body.available_models) ? body.available_models : []).filter((m) => typeof m === 'string').slice(0, 100)));
    }
    if (body.stop_sequences !== undefined) push('stop_sequences', JSON.stringify(safeArr(body.stop_sequences).slice(0, 20)));
    if (body.stream !== undefined) push('stream', body.stream ? 1 : 0);
    if (body.is_active !== undefined) push('is_active', body.is_active ? 1 : 0);
    const merged = readParams(body, {
      temperature: row.temperature, top_p: row.top_p, top_k: row.top_k,
      frequency_penalty: row.frequency_penalty, presence_penalty: row.presence_penalty,
      min_p: row.min_p, repetition_penalty: row.repetition_penalty, max_tokens: row.max_tokens,
    });
    push('temperature', merged.temperature); push('top_p', merged.top_p);
    push('top_k', merged.top_k); push('frequency_penalty', merged.frequency_penalty);
    push('presence_penalty', merged.presence_penalty); push('min_p', merged.min_p);
    push('repetition_penalty', merged.repetition_penalty); push('max_tokens', merged.max_tokens);
    const batch = [];
    if (body.is_default === true) {
      batch.push(env.DB.prepare('UPDATE api_configs SET is_default = 0 WHERE user_id = ?').bind(user.id));
      push('is_default', 1);
    } else if (body.is_default === false && row.is_default) push('is_default', 0);
    push('updated_at', Date.now());
    batch.push(env.DB.prepare(`UPDATE api_configs SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).bind(...binds, id, user.id));
    await env.DB.batch(batch);
    const updated = await env.DB.prepare('SELECT * FROM api_configs WHERE id = ?').bind(id).first();
    return ok({ config: cfgOut(env, updated, true) }, '配置已更新');
  });

  router.delete('/api/config/api/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await env.DB.prepare('SELECT id FROM api_configs WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!row) throw err.notFound('配置不存在');
    await env.DB.prepare('DELETE FROM api_configs WHERE id = ? AND user_id = ?').bind(id, user.id).run();
    await writeAudit(env, { actorId: user.id, action: 'config.api.delete', targetType: 'api_config', targetId: id, request });
    return ok(null, '配置已删除');
  });

  router.post('/api/config/api/:id/test', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const cfg = await env.DB.prepare('SELECT * FROM api_configs WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!cfg) throw err.notFound('配置不存在');
    const started = Date.now();
    try {
      let base = cfg.base_url.replace(/\/+$/, '');
      if (!base.endsWith('/v1')) base += '/v1';
      const listRes = await fetch(base + '/models', {
        headers: { Authorization: `Bearer ${await decryptSecret(env, cfg.api_key)}` },
        signal: AbortSignal.timeout(15000),
      });
      if (listRes.ok) {
        const data = await listRes.json();
        const models = (data?.data || []).map((m) => m.id).filter(Boolean);
        if (models.length) {
          await env.DB.prepare('UPDATE api_configs SET available_models = ?, updated_at = ? WHERE id = ?')
            .bind(JSON.stringify(models.slice(0, 200)), Date.now(), id).run();
        }
        return ok({ success: true, latency_ms: Date.now() - started,
          models: models.slice(0, 100), message: `连接成功，发现 ${models.length} 个模型` }, '连接测试通过');
      }
    } catch {}
    try {
      const res = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await decryptSecret(env, cfg.api_key)}` },
        body: JSON.stringify({ model: cfg.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 5, stream: false }),
        signal: AbortSignal.timeout(20000),
      });
      const latency = Date.now() - started;
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) return ok({ success: false, latency_ms: latency, message: 'API Key 无效或无权限' }, '测试失败');
        if (res.status === 429) return ok({ success: false, latency_ms: latency, message: '接口限流（429），Key 可能有效' }, '测试失败');
        return ok({ success: false, latency_ms: latency, message: `HTTP ${res.status}` }, '测试失败');
      }
      const data = await res.json();
      if (!data?.choices) throw new Error('bad response');
      return ok({ success: true, latency_ms: latency, message: `连接成功（${latency}ms），模型 ${cfg.model} 响应正常` }, '连接测试通过');
    } catch (e) {
      const msg = e?.name === 'TimeoutError' ? '连接超时（20s）' : `网络错误：${e?.message || e}`;
      return ok({ success: false, latency_ms: Date.now() - started, message: msg }, '测试失败');
    }
  });

  router.get('/api/config/presets', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM parameter_presets WHERE user_id = ? OR is_builtin = 1 ORDER BY is_builtin DESC, created_at DESC'
    ).bind(user.id).all();
    return ok({ list: (results || []).map((r) => ({
      id: r.id, name: r.name, description: r.description,
      params: parseParams(r.params), is_builtin: !!r.is_builtin, created_at: r.created_at,
    })) });
  });

  router.post('/api/config/presets', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 64 });
    const description = optStr(body, 'description', { max: 500 });
    let params;
    try { params = JSON.parse(typeof body.params === 'string' ? body.params : JSON.stringify(body.params || {})); }
    catch { throw err.invalidParams('params 必须是合法 JSON 对象'); }
    if (typeof params !== 'object' || params === null) throw err.invalidParams('params 必须是对象');
    readParams(params, params);
    const id = newId('pre');
    await env.DB.prepare(
      `INSERT INTO parameter_presets (id, user_id, name, description, params, is_builtin, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`
    ).bind(id, user.id, name, description, JSON.stringify(params), Date.now()).run();
    return ok({ preset: { id, name, description, params, is_builtin: false } }, '预设已创建');
  });

  router.put('/api/config/presets/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await env.DB.prepare('SELECT * FROM parameter_presets WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!row) throw err.notFound('预设不存在');
    if (row.is_builtin) throw err.forbidden('内置预设不可修改');
    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.name !== undefined) { sets.push('name = ?'); binds.push(requireStr(body, 'name', { max: 64 })); }
    if (body.description !== undefined) { sets.push('description = ?'); binds.push(body.description === null ? null : String(body.description).slice(0, 500)); }
    if (body.params !== undefined) {
      let params;
      try { params = JSON.parse(typeof body.params === 'string' ? body.params : JSON.stringify(body.params)); }
      catch { throw err.invalidParams('params 必须是合法 JSON'); }
      readParams(params, params);
      sets.push('params = ?'); binds.push(JSON.stringify(params));
    }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    await env.DB.prepare(`UPDATE parameter_presets SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).bind(...binds, id, user.id).run();
    const updated = await env.DB.prepare('SELECT * FROM parameter_presets WHERE id = ?').bind(id).first();
    return ok({ preset: { id: updated.id, name: updated.name, description: updated.description, params: parseParams(updated.params), is_builtin: !!updated.is_builtin } }, '预设已更新');
  });

  router.delete('/api/config/presets/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await env.DB.prepare('SELECT * FROM parameter_presets WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!row) throw err.notFound('预设不存在');
    if (row.is_builtin) throw err.forbidden('内置预设不可删除');
    await env.DB.prepare('DELETE FROM parameter_presets WHERE id = ? AND user_id = ?').bind(id, user.id).run();
    return ok(null, '预设已删除');
  });
}

function parseParams(s) {
  try { const p = JSON.parse(s); return typeof p === 'object' && p ? p : {}; }
  catch { return {}; }
}


// ===== routes/authPatch.js =====
/**
 * 认证补丁模块：注册审核状态查询
 */

function registerAuthPatchRoutes(router) {

  // ===== GET /api/auth/approval-status（登录前查询自己账号的审核状态） =====
  // 用法：用户在登录页输入用户名后查询，或注册后轮询
  router.get('/api/auth/approval-status', async (request, env) => {
    const url = new URL(request.url);
    const username = (url.searchParams.get('username') || '').trim();
    if (!username) throw err.invalidParams('缺少 username 参数');

    const user = await env.DB.prepare(
      `SELECT id, username, nickname, account_status, reject_reason, approved_at, created_at
         FROM users WHERE username = ?`
    ).bind(username).first();

    if (!user) {
      return ok({
        exists: false,
        account_status: null,
        message: '该用户名尚未注册',
      });
    }

    const status = user.account_status || 'approved';
    let message = '';
    if (status === 'pending') {
      message = '您的账号正在等待管理员审核，请耐心等待';
    } else if (status === 'rejected') {
      message = user.reject_reason
        ? `注册申请已被拒绝：${user.reject_reason}。可修改信息后重新提交申请`
        : '注册申请已被拒绝，可修改信息后重新提交申请';
    } else if (status === 'banned') {
      message = '账号已被封禁，如有疑问请联系管理员';
    } else if (status === 'approved') {
      message = '审核已通过，可以登录';
    }

    return ok({
      exists: true,
      account_status: status,
      reject_reason: user.reject_reason || null,
      approved_at: user.approved_at || null,
      message,
    });
  });
}

// ===== routes/members.js =====
/**
 * 群聊成员模块（7 个接口）
 */

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

function assertModerator(myMember) {
  if (!['owner', 'admin'].includes(myMember.role)) throw err.forbidden('只有群主或管理员可以执行该操作');
}

async function inviteOne(env, conv, fromUser, rawId) {
  const targetId = requireStr({ id: rawId }, 'id', { max: 64 });

  if (conv.type === 'single') throw err.forbidden('单聊不可邀请成员');
  if (targetId === fromUser.id) throw err.invalidParams('不能邀请自己');

  const cnt = (await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM conversation_members
      WHERE conversation_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conv.id).first())?.c || 0;
  if (cnt >= (conv.max_members || 50)) throw err.invalidParams('群成员已达上限');

  const exist = await env.DB.prepare(
    `SELECT 1 AS x FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conv.id, targetId).first();
  if (exist) return { id: targetId, status: 'already' };

  const blocked = await env.DB.prepare(
    `SELECT 1 AS x FROM user_blocks
      WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`
  ).bind(fromUser.id, targetId, targetId, fromUser.id).first();
  if (blocked) throw err.blocked();

  const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(targetId).first();
  if (!target) throw err.userNotFound();

  await env.DB.prepare(
    `INSERT INTO conversation_members (conversation_id, member_id, member_type, role, joined_at)
     VALUES (?, ?, 'user', 'member', ?)`
  ).bind(conv.id, targetId, Date.now()).run();
  return { id: targetId, status: 'invited' };
}

function registerMemberRoutes(router) {

  router.post('/api/conversations/:id/members', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv, myMember } = await requireMember(env, user, id);

    if (!['owner', 'admin'].includes(myMember.role)) {
      const settings = await env.DB.prepare(
        'SELECT allow_member_invite FROM conversation_settings WHERE conversation_id = ?'
      ).bind(id).first();
      if (!settings?.allow_member_invite) throw err.forbidden('本群禁止普通成员邀请');
      if (conv.invite_policy === 'owner_only') throw err.forbidden('仅群主可邀请');
    }

    const body = await readJSON(request);
    const result = await inviteOne(env, conv, user, requireStr(body, 'user_id', { max: 64 }));
    return ok(result, result.status === 'invited' ? '已邀请' : '该用户已在群中');
  });

  router.post('/api/conversations/:id/members/batch', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv, myMember } = await requireMember(env, user, id);
    assertModerator(myMember);

    const body = await readJSON(request);
    if (!Array.isArray(body.user_ids) || body.user_ids.length === 0) {
      throw err.invalidParams('user_ids 必须是非空数组');
    }
    if (body.user_ids.length > 50) throw err.invalidParams('单次最多邀请 50 人');

    const invited = [];
    const skipped = [];
    const failed = [];
    for (const uid of body.user_ids) {
      try {
        const r = await inviteOne(env, conv, user, uid);
        (r.status === 'invited' ? invited : skipped).push(r.id);
      } catch (e) {
        failed.push({ id: uid, message: e.message || '邀请失败' });
      }
    }
    return ok({ invited, skipped, failed }, `成功邀请 ${invited.length} 人`);
  });

  router.delete('/api/conversations/:id/members/:mid', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const mid = param(request, 'mid');
    const { conv, myMember } = await requireMember(env, user, id);
    assertModerator(myMember);

    if (mid === conv.owner_id) throw err.forbidden('不能移除群主');

    const target = await env.DB.prepare(
      `SELECT role FROM conversation_members
        WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
    ).bind(id, mid).first();
    if (!target) throw err.notFound('该成员不在群中');

    if (target.role === 'admin' && myMember.role !== 'owner') {
      throw err.forbidden('管理员不能移除管理员');
    }

    await env.DB.prepare(
      `UPDATE conversation_members SET left_at = ?
        WHERE conversation_id = ? AND member_id = ? AND member_type = 'user'`
    ).bind(Date.now(), id, mid).run();
    return ok(null, '已移除该成员');
  });

  router.post('/api/conversations/:id/leave', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv, myMember } = await requireMember(env, user, id);

    if (conv.type === 'single') throw err.forbidden('单聊无法退出');
    if (myMember.role === 'owner' && conv.type !== 'ai_single') {
      throw err.forbidden('群主请先转让群主身份再退出');
    }

    await env.DB.prepare(
      `UPDATE conversation_members SET left_at = ?
        WHERE conversation_id = ? AND member_id = ? AND member_type = 'user'`
    ).bind(Date.now(), id, user.id).run();
    return ok(null, '已退出会话');
  });

  router.put('/api/conversations/:id/members/:mid', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const mid = param(request, 'mid');
    const { myMember } = await requireMember(env, user, id);

    const isSelf = mid === user.id;
    if (!isSelf) assertModerator(myMember);

    const body = await readJSON(request);
    const sets = []; const binds = [];

    if (body.role !== undefined && !isSelf) {
      const role = requireEnum(body, 'role', ['member', 'admin']);
      if (myMember.role !== 'owner') throw err.forbidden('只有群主可以设置管理员');
      if (mid === user.id) throw err.invalidParams('不能修改自己的角色，请使用转让群主');
      sets.push('role = ?'); binds.push(role);
    }
    if (body.nickname_in_chat !== undefined) {
      const nick = optStr(body, 'nickname_in_chat', { max: 32 });
      sets.push('nickname_in_chat = ?'); binds.push(nick);
    }
    if (body.notification_level !== undefined) {
      const lv = requireEnum(body, 'notification_level', ['all', 'mentions', 'none']);
      sets.push('notification_level = ?'); binds.push(lv);
    }
    if (body.is_muted !== undefined) {
      sets.push('is_muted = ?'); binds.push(body.is_muted ? 1 : 0);
    }
    if (body.ai_settings !== undefined) {
      if (typeof body.ai_settings !== 'object' || body.ai_settings === null) {
        throw err.invalidParams('ai_settings 必须是对象');
      }
      sets.push('ai_settings = ?'); binds.push(JSON.stringify(body.ai_settings));
    }
    if (!sets.length) throw err.invalidParams('没有需要修改的成员设置');

    const r = await env.DB.prepare(
      `UPDATE conversation_members SET ${sets.join(', ')}
        WHERE conversation_id = ? AND member_id = ?`
    ).bind(...binds, id, mid).run();
    if (!r.meta?.changes) throw err.notFound('该成员不在群中');
    return ok(null, '成员设置已更新');
  });

  router.post('/api/conversations/:id/members/:mid/transfer', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const mid = param(request, 'mid');
    const { conv, myMember } = await requireMember(env, user, id);
    if (myMember.role !== 'owner') throw err.forbidden('只有群主可以转让');
    if (mid === user.id) throw err.invalidParams('不能转让给自己');

    const target = await env.DB.prepare(
      `SELECT role FROM conversation_members
        WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
    ).bind(id, mid).first();
    if (!target) throw err.notFound('该成员不在群中');

    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE conversation_members SET role = 'owner'
          WHERE conversation_id = ? AND member_id = ?`
      ).bind(id, mid),
      env.DB.prepare(
        `UPDATE conversation_members SET role = 'admin'
          WHERE conversation_id = ? AND member_id = ?`
      ).bind(id, user.id),
      env.DB.prepare('UPDATE conversations SET owner_id = ?, updated_at = ? WHERE id = ?')
        .bind(mid, now, id),
    ]);
    return ok(null, '群主已转让');
  });

  router.get('/api/conversations/:id/members', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT cm.member_id, cm.member_type, cm.role, cm.nickname_in_chat, cm.is_muted,
              cm.notification_level, cm.ai_settings, cm.joined_at,
              u.username, u.nickname, u.avatar, u.status,
              ch.name AS char_name, ch.avatar AS char_avatar, ch.content_rating
         FROM conversation_members cm
         LEFT JOIN users u ON u.id = cm.member_id AND cm.member_type = 'user'
         LEFT JOIN characters ch ON ch.id = cm.member_id AND cm.member_type = 'character'
        WHERE cm.conversation_id = ? AND cm.left_at IS NULL
        ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
                 cm.joined_at ASC`
    ).bind(id).all();

    const list = (results || []).map((r) => ({
      member_id: r.member_id,
      member_type: r.member_type,
      role: r.role,
      display_name: r.member_type === 'character'
        ? (r.nickname_in_chat || r.char_name)
        : (r.nickname_in_chat || r.nickname || r.username),
      avatar: r.member_type === 'character' ? r.char_avatar : r.avatar,
      username: r.username || null,
      status: r.status || null,
      content_rating: r.content_rating || null,
      is_muted: !!r.is_muted,
      notification_level: r.notification_level,
      ai_settings: safeJson(r.ai_settings),
      joined_at: r.joined_at,
    }));
    return ok({ list, total: list.length });
  });
}

function safeJson(s) {
  try { return JSON.parse(s || '{}'); } catch { return {}; }
}


// ===== routes/relationships.js =====
/** 关系值（6 个接口） */

const FIXED_DIMS = {
  favorability: { label: '好感度', min: -100, max: 100 },
  hostility: { label: '仇恨值', min: -100, max: 100 },
  trust: { label: '信任', min: 0, max: 100 },
  intimacy: { label: '亲密', min: 0, max: 100 },
  fear: { label: '恐惧', min: 0, max: 100 },
  respect: { label: '敬畏', min: 0, max: 100 },
  dependence: { label: '依赖', min: 0, max: 100 },
};

function relOut(row) {
  const favorability = row.favorability ?? 0;
  const lv = levelOf(favorability);
  let custom = {};
  try { custom = JSON.parse(row.custom_values || '{}'); } catch {}
  return { id: row.id, character_id: row.character_id, user_id: row.user_id,
    conversation_id: row.conversation_id, favorability, hostility: row.hostility ?? 0,
    trust: row.trust ?? 50, intimacy: row.intimacy ?? 0, fear: row.fear ?? 0,
    respect: row.respect ?? 50, dependence: row.dependence ?? 0, custom_values: custom,
    current_emotion: row.current_emotion || 'neutral',
    relationship_level: row.relationship_level || lv.key,
    level_label: lv.label, level_hint: lv.hint, updated_at: row.updated_at };
}

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

async function getRelOr404(env, id) {
  const row = await env.DB.prepare('SELECT * FROM character_relationships WHERE id = ?').bind(id).first();
  if (!row) throw err.notFound('关系记录不存在');
  return row;
}

function registerRelationshipRoutes(router) {
  router.get('/api/conversations/:id/relationships', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    // 检查会话中角色分级
    const { results: chars } = await env.DB.prepare(
      `SELECT DISTINCT c.content_rating FROM conversation_members cm
         JOIN characters c ON c.id = cm.member_id
        WHERE cm.conversation_id = ? AND cm.member_type = 'character'`
    ).bind(id).all();
    for (const r of chars || []) {
      await ensureClearance(env, user, r.content_rating, 'conversation', id);
    }
    await requireMember(env, user, id);
    const { results } = await env.DB.prepare(
      `SELECT r.*, c.name AS character_name, c.avatar AS character_avatar FROM character_relationships r LEFT JOIN characters c ON c.id = r.character_id WHERE r.conversation_id = ? AND r.user_id = ? ORDER BY r.updated_at DESC`
    ).bind(id, user.id).all();
    const list = (results || []).map((r) => ({ ...relOut(r), character_name: r.character_name || null, character_avatar: r.character_avatar || null }));
    const dims = await env.DB.prepare(
      'SELECT dimension_key, display_name, min_value, max_value, color, icon FROM relationship_dimensions WHERE user_id = ? ORDER BY sort_order ASC'
    ).bind(user.id).all();
    return ok({ list, total: list.length, custom_dimensions: dims.results || [] });
  });

  router.get('/api/relationships/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getRelOr404(env, id);
    if (row.user_id !== user.id) throw err.forbidden('只能查看自己的关系记录');
    const char = await env.DB.prepare('SELECT id, name, avatar FROM characters WHERE id = ?').bind(row.character_id).first();
    const { results: logs } = await env.DB.prepare(
      'SELECT * FROM relationship_logs WHERE relationship_id = ? ORDER BY created_at DESC LIMIT 20'
    ).bind(id).all();
    return ok({ relationship: relOut(row), character: char || null, recent_logs: logs || [] });
  });

  router.put('/api/relationships/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getRelOr404(env, id);
    if (row.user_id !== user.id) throw err.forbidden('只能调整自己的关系记录');
    const body = await readJSON(request);
    const reason = optStr(body, 'reason', { max: 200 }) || '手动调整';
    const sets = []; const binds = []; const logs = []; const now = Date.now();
    for (const [dim, meta] of Object.entries(FIXED_DIMS)) {
      const useDelta = body[dim + '_delta'] !== undefined;
      const hasDirect = body[dim] !== undefined && !useDelta;
      if (!hasDirect && !useDelta) continue;
      const oldVal = row[dim] ?? 0;
      let newVal;
      if (useDelta) { const d = Number(body[dim + '_delta']); if (!Number.isFinite(d) || Math.abs(d) > 100) throw err.invalidParams(dim + '_delta 必须是 -100~100'); newVal = oldVal + d; }
      else { const v = Number(body[dim]); if (!Number.isFinite(v)) throw err.invalidParams(dim + ' 必须是数字'); newVal = v; }
      newVal = Math.max(meta.min, Math.min(meta.max, Math.round(newVal)));
      if (newVal === oldVal) continue;
      sets.push(dim + ' = ?'); binds.push(newVal);
      logs.push({ dimension: dim, change: newVal - oldVal, old: oldVal, new: newVal });
    }
    if (body.current_emotion !== undefined) { sets.push('current_emotion = ?'); binds.push(requireStr(body, 'current_emotion', { max: 32 })); }
    if (body.custom_values !== undefined && typeof body.custom_values === 'object') {
      const defined = await env.DB.prepare('SELECT dimension_key, min_value, max_value FROM relationship_dimensions WHERE user_id = ?').bind(user.id).all();
      const defMap = {}; for (const d of defined.results || []) defMap[d.dimension_key] = d;
      let current = {}; try { current = JSON.parse(row.custom_values || '{}'); } catch {}
      for (const [k, vRaw] of Object.entries(body.custom_values)) {
        const def = defMap[k]; if (!def) throw err.invalidParams('未定义的自定义维度：' + k);
        const v = Number(vRaw); if (!Number.isFinite(v)) throw err.invalidParams('维度 ' + k + ' 必须是数字');
        const clamped = Math.max(def.min_value, Math.min(def.max_value, Math.round(v)));
        const old = current[k] ?? def.min_value; current[k] = clamped;
        if (clamped !== old) logs.push({ dimension: 'custom:' + k, change: clamped - old, old, new: clamped });
      }
      sets.push('custom_values = ?'); binds.push(JSON.stringify(current));
    }
    if (!sets.length) throw err.invalidParams('没有需要调整的数值');
    const favForLevel = sets.includes('favorability = ?') ? binds[sets.indexOf('favorability = ?')] : (row.favorability ?? 0);
    const lv = levelOf(favForLevel).key;
    sets.push('relationship_level = ?', 'updated_at = ?'); binds.push(lv, now, id);
    await env.DB.prepare(`UPDATE character_relationships SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
    for (const l of logs) {
      await env.DB.prepare(
        `INSERT INTO relationship_logs (id, relationship_id, dimension, change_value, old_value, new_value, reason, message_id, triggered_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'manual', ?)`
      ).bind(newId('rlog'), id, l.dimension, l.change, l.old, l.new, reason, now).run();
    }
    const updated = await getRelOr404(env, id);
    return ok({ relationship: relOut(updated), changes: logs }, '关系值已调整');
  });

  router.get('/api/relationships/:id/logs', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getRelOr404(env, id);
    if (row.user_id !== user.id) throw err.forbidden('只能查看自己的关系记录');
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '30', 10)));
    const dimension = url.searchParams.get('dimension');
    let where = ' WHERE relationship_id = ?';
    const binds = [id];
    if (dimension) { where += ' AND dimension = ?'; binds.push(dimension.slice(0, 64)); }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM relationship_logs${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT * FROM relationship_logs${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    return okPage(results || [], total, null, page * size < total);
  });

  router.get('/api/relationships/dimensions', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM relationship_dimensions WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC'
    ).bind(user.id).all();
    const builtin = Object.entries(FIXED_DIMS).map(([k, v]) => ({ dimension_key: k, display_name: v.label, min_value: v.min, max_value: v.max, is_builtin: true, color: '#d4a24e', icon: '📊' }));
    const custom = (results || []).map((r) => ({ ...r, is_builtin: false }));
    return ok({ list: [...builtin, ...custom] });
  });

  router.post('/api/relationships/dimensions', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const key = requireStr(body, 'dimension_key', { min: 1, max: 32 });
    const displayName = requireStr(body, 'display_name', { min: 1, max: 32 });
    if (!/^[a-z][a-z0-9_]*$/.test(key)) throw err.invalidParams('dimension_key 必须是小写字母开头的 snake_case');
    if (Object.prototype.hasOwnProperty.call(FIXED_DIMS, key)) throw err.duplicate('该 key 与内置维度冲突');
    const minValue = typeof body.min_value === 'number' ? Math.round(body.min_value) : 0;
    const maxValue = typeof body.max_value === 'number' ? Math.round(body.max_value) : 100;
    if (minValue >= maxValue) throw err.invalidParams('min_value 必须小于 max_value');
    if (maxValue - minValue > 1000) throw err.invalidParams('维度范围不能超过 1000');
    const dup = await env.DB.prepare('SELECT 1 AS x FROM relationship_dimensions WHERE user_id = ? AND dimension_key = ?').bind(user.id, key).first();
    if (dup) throw err.duplicate('维度 key 已存在');
    const sortOrder = typeof body.sort_order === 'number' ? Math.round(body.sort_order) : 99;
    const color = optStr(body, 'color', { max: 16 }) || '#d4a24e';
    const icon = optStr(body, 'icon', { max: 8 }) || '📊';
    const id = newId('dim');
    await env.DB.prepare(
      `INSERT INTO relationship_dimensions (id, user_id, dimension_key, display_name, min_value, max_value, color, icon, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, user.id, key, displayName, minValue, maxValue, color, icon, sortOrder, Date.now()).run();
    return ok({ dimension: { id, dimension_key: key, display_name: displayName, min_value: minValue, max_value: maxValue, color, icon, sort_order: sortOrder, is_builtin: false } }, '自定义维度已创建');
  });

  // ===== 维度 CRUD =====
  router.post('/api/relationships/dimensions', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const key = requireStr(body, 'dimension_key', { min: 1, max: 32 });
    const name = requireStr(body, 'display_name', { min: 1, max: 32 });
    const minValue = typeof body.min_value === 'number' ? body.min_value : -100;
    const maxValue = typeof body.max_value === 'number' ? body.max_value : 100;
    const color = optStr(body, 'color', { max: 7 }) || '#7c6af5';
    const icon = optStr(body, 'icon', { max: 8 }) || '❤️';
    const sortOrder = typeof body.sort_order === 'number' ? body.sort_order : 0;

    const exists = await env.DB.prepare(
      'SELECT id FROM relationship_dimensions WHERE user_id = ? AND dimension_key = ?'
    ).bind(user.id, key).first();
    if (exists) throw err.duplicate('维度已存在');

    const id = newId('rdim');
    await env.DB.prepare(
      `INSERT INTO relationship_dimensions (id, user_id, dimension_key, display_name, min_value, max_value, color, icon, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, user.id, key, name, minValue, maxValue, color, icon, sortOrder, Date.now()).run();

    return ok({ id, dimension_key: key }, '维度已创建');
  });

  router.put('/api/relationships/dimensions/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);

    const row = await env.DB.prepare(
      'SELECT * FROM relationship_dimensions WHERE id = ? AND user_id = ?'
    ).bind(id, user.id).first();
    if (!row) throw err.notFound('维度不存在');

    const sets = []; const binds = [];
    if (body.display_name !== undefined) { sets.push('display_name = ?'); binds.push(String(body.display_name).slice(0, 32)); }
    if (body.min_value !== undefined) { sets.push('min_value = ?'); binds.push(Number(body.min_value)); }
    if (body.max_value !== undefined) { sets.push('max_value = ?'); binds.push(Number(body.max_value)); }
    if (body.color !== undefined) { sets.push('color = ?'); binds.push(String(body.color).slice(0, 7)); }
    if (body.icon !== undefined) { sets.push('icon = ?'); binds.push(String(body.icon).slice(0, 8)); }
    if (body.sort_order !== undefined) { sets.push('sort_order = ?'); binds.push(Number(body.sort_order)); }

    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    binds.push(id, user.id);
    await env.DB.prepare(
      `UPDATE relationship_dimensions SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`
    ).bind(...binds).run();

    return ok(null, '维度已更新');
  });

  router.delete('/api/relationships/dimensions/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await env.DB.prepare(
      'SELECT id FROM relationship_dimensions WHERE id = ? AND user_id = ?'
    ).bind(id, user.id).first();
    if (!row) throw err.notFound('维度不存在');

    await env.DB.prepare('DELETE FROM relationship_dimensions WHERE id = ? AND user_id = ?')
      .bind(id, user.id).run();

    return ok(null, '维度已删除');
  });
}

// ===== routes/notifications.js =====
/** 通知模块（4 个接口） */

function registerNotificationRoutes(router) {
  router.get('/api/notifications', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '30', 10)));
    const type = url.searchParams.get('type');
    const unreadOnly = url.searchParams.get('unread') === '1';
    const cursor = url.searchParams.get('cursor');
    let where = ' WHERE user_id = ?';
    const binds = [user.id];
    if (type) { where += ' AND type = ?'; binds.push(type.slice(0, 32)); }
    if (unreadOnly) where += ' AND is_read = 0';
    if (cursor) {
      const [tsStr, nid] = cursor.split('_');
      const ts = parseInt(tsStr, 10);
      if (!Number.isInteger(ts) || !nid) throw err.invalidParams('cursor 格式错误');
      where += ' AND (created_at < ? OR (created_at = ? AND id < ?))';
      binds.push(ts, ts, nid);
    }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM notifications${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT * FROM notifications${where} ORDER BY created_at DESC, id DESC LIMIT ?`
    ).bind(...binds, size + 1).all();
    const rows = results || [];
    const hasMore = rows.length > size;
    const list = rows.slice(0, size);
    const last = list[list.length - 1];
    const nextCursor = hasMore && last ? `${last.created_at}_${last.id}` : null;
    const unread = (await env.DB.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0').bind(user.id).first())?.c || 0;
    return ok({ list, total, cursor: nextCursor, has_more: hasMore, unread_count: unread });
  });

  router.get('/api/notifications/unread-count', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const row = await env.DB.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0').bind(user.id).first();
    return ok({ unread_count: row?.c || 0 });
  });

  router.post('/api/notifications/:id/read', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const n = await env.DB.prepare('SELECT id FROM notifications WHERE id = ? AND user_id = ?').bind(id, user.id).first();
    if (!n) throw err.notFound('通知不存在');
    await env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').bind(id, user.id).run();
    const unread = (await env.DB.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0').bind(user.id).first())?.c || 0;
    return ok({ unread_count: unread }, '已标记为已读');
  });

  router.post('/api/notifications/read-all', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const r = await env.DB.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').bind(user.id).run();
    return ok({ updated: r.meta?.changes || 0, unread_count: 0 }, '已全部标记为已读');
  });
}


// ===== routes/bannedWords.js =====
/**
 * 敏感词管理 CRUD（第 8 项）
 * 5 个接口：列表/添加/编辑/删除/批量操作
 * 权限：等级 >= 2（副管理员）
 */

function registerBannedWordRoutes(router) {

  // ===== GET /api/admin/banned-words（列表 + 筛选 + 分页） =====
  router.get('/api/admin/banned-words', async (request, env, ctx) => {
    await requireRole(request, env, ctx, 2);
    const url = new URL(request.url);
    const page = parseInt(url.searchParams.get('page') || '1', 10) || 1;
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '50', 10) || 50));
    const enabled = url.searchParams.get('enabled');
    const action = url.searchParams.get('action');
    const clearance = url.searchParams.get('clearance');
    const q = (url.searchParams.get('q') || '').trim();

    let where = ' WHERE 1=1';
    const binds = [];
    if (enabled === '1') where += ' AND enabled = 1';
    if (enabled === '0') where += ' AND enabled = 0';
    if (action && ['block', 'replace', 'warn'].includes(action)) { where += ' AND action = ?'; binds.push(action); }
    if (clearance !== null && clearance !== undefined && clearance !== '') {
      const c = parseInt(clearance, 10);
      if (Number.isInteger(c) && c >= 0 && c <= 5) { where += ' AND content_clearance = ?'; binds.push(c); }
    }
    if (q) {
      const e = q.replace(/[\\%_]/g, (ch) => '\\' + ch);
      where += ` AND word LIKE ? ESCAPE '\\'`;
      binds.push('%' + e + '%');
    }

    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM banned_words${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT id, word, content_clearance, action, replacement, enabled, created_by, created_at, updated_at
         FROM banned_words${where}
        ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();

    return okPage((results || []).map((r) => ({
      ...r,
      enabled: !!r.enabled,
    })), total, null, page * size < total);
  });

  // ===== POST /api/admin/banned-words（添加） =====
  router.post('/api/admin/banned-words', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const body = await readJSON(request);

    const word = String(body.word || '').trim();
    if (!word) throw err.invalidParams('敏感词不能为空');
    if (word.length > 100) throw err.invalidParams('敏感词不能超过 100 字');

    const contentClearance = parseInt(body.content_clearance, 10);
    if (!Number.isInteger(contentClearance) || contentClearance < 0 || contentClearance > 5) {
      throw err.invalidParams('content_clearance 必须为 0-5');
    }

    const action = ['block', 'replace', 'warn'].includes(body.action) ? body.action : 'block';
    const replacement = body.replacement !== undefined && body.replacement !== null
      ? String(body.replacement).slice(0, 200)
      : null;
    const enabled = body.enabled === undefined ? true : !!body.enabled;

    if (action === 'replace' && !replacement) {
      throw err.invalidParams('替换模式必须提供 replacement');
    }

    // 检查重复
    const exists = await env.DB.prepare(
      'SELECT id FROM banned_words WHERE word = ? AND content_clearance = ?'
    ).bind(word, contentClearance).first();
    if (exists) throw err.duplicate('该敏感词在相同等级下已存在');

    const id = newId('bw');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO banned_words (id, word, content_clearance, action, replacement, enabled, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, word, contentClearance, action, replacement, enabled ? 1 : 0, admin.id, now, now).run();

    await invalidateCache(env, 'banned:*');
    await writeAudit(env, {
      actorId: admin.id, action: 'admin.create_banned_word',
      targetType: 'banned_word', targetId: id,
      detail: { word, content_clearance: contentClearance, action, enabled }, request,
    });

    return ok({
      id, word, content_clearance: contentClearance, action, replacement, enabled,
    }, '敏感词已添加');
  });

  // ===== PUT /api/admin/banned-words/:id（编辑） =====
  router.put('/api/admin/banned-words/:id', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const id = param(request, 'id');
    const body = await readJSON(request);

    const row = await env.DB.prepare('SELECT * FROM banned_words WHERE id = ?').bind(id).first();
    if (!row) throw err.notFound('敏感词不存在');

    const sets = []; const binds = [];

    if (body.word !== undefined) {
      const word = String(body.word).trim();
      if (!word) throw err.invalidParams('敏感词不能为空');
      if (word.length > 100) throw err.invalidParams('敏感词不能超过 100 字');
      sets.push('word = ?'); binds.push(word);
    }
    if (body.content_clearance !== undefined) {
      const c = parseInt(body.content_clearance, 10);
      if (!Number.isInteger(c) || c < 0 || c > 5) throw err.invalidParams('content_clearance 必须为 0-5');
      sets.push('content_clearance = ?'); binds.push(c);
    }
    if (body.action !== undefined) {
      if (!['block', 'replace', 'warn'].includes(body.action)) throw err.invalidParams('action 必须为 block/replace/warn');
      sets.push('action = ?'); binds.push(body.action);
    }
    if (body.replacement !== undefined) {
      const r = body.replacement === null ? null : String(body.replacement).slice(0, 200);
      sets.push('replacement = ?'); binds.push(r);
      // 如果改为 replace 模式但没 replacement
      if ((body.action === 'replace' || (body.action === undefined && row.action === 'replace')) && !r) {
        throw err.invalidParams('替换模式必须提供 replacement');
      }
    }
    if (body.enabled !== undefined) {
      sets.push('enabled = ?'); binds.push(body.enabled ? 1 : 0);
    }

    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), id);

    await env.DB.prepare(`UPDATE banned_words SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

    await invalidateCache(env, 'banned:*');
    await writeAudit(env, {
      actorId: admin.id, action: 'admin.update_banned_word',
      targetType: 'banned_word', targetId: id, detail: body, request,
    });

    const updated = await env.DB.prepare('SELECT * FROM banned_words WHERE id = ?').bind(id).first();
    return ok({ word: { ...updated, enabled: !!updated.enabled } }, '敏感词已更新');
  });

  // ===== DELETE /api/admin/banned-words/:id（删除） =====
  router.delete('/api/admin/banned-words/:id', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const id = param(request, 'id');
    const row = await env.DB.prepare('SELECT id, word FROM banned_words WHERE id = ?').bind(id).first();
    if (!row) throw err.notFound('敏感词不存在');

    await env.DB.prepare('DELETE FROM banned_words WHERE id = ?').bind(id).run();

    await invalidateCache(env, 'banned:*');
    await writeAudit(env, {
      actorId: admin.id, action: 'admin.delete_banned_word',
      targetType: 'banned_word', targetId: id, detail: { word: row.word }, request,
    });

    return ok(null, '敏感词已删除');
  });

  // ===== POST /api/admin/banned-words/batch（批量操作） =====
  router.post('/api/admin/banned-words/batch', async (request, env, ctx) => {
    const admin = await requireRole(request, env, ctx, 2);
    const body = await readJSON(request);
    const action = body.action;
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 100) : [];

    if (!ids.length) throw err.invalidParams('ids 不能为空');
    if (!['enable', 'disable', 'delete'].includes(action)) {
      throw err.invalidParams('action 必须为 enable/disable/delete');
    }

    const placeholders = ids.map(() => '?').join(',');
    let affected = 0;

    if (action === 'enable' || action === 'disable') {
      const r = await env.DB.prepare(
        `UPDATE banned_words SET enabled = ?, updated_at = ? WHERE id IN (${placeholders})`
      ).bind(action === 'enable' ? 1 : 0, Date.now(), ...ids).run();
      affected = r.meta?.changes || 0;
    } else if (action === 'delete') {
      const r = await env.DB.prepare(
        `DELETE FROM banned_words WHERE id IN (${placeholders})`
      ).bind(...ids).run();
      affected = r.meta?.changes || 0;
    }

    await invalidateCache(env, 'banned:*');
    await writeAudit(env, {
      actorId: admin.id, action: `admin.batch_${action}_banned_words`,
      targetType: 'banned_word', detail: { count: affected, action }, request,
    });

    return ok({ affected, action }, `已${{ enable: '启用', disable: '禁用', delete: '删除' }[action]} ${affected} 条`);
  });
}

// ===== routes/visualSecurity.js =====
/**
 * 视觉/体验 + 安全/管理增强路由 v5.1
 * G1-G10 视觉体验 / H1-H7 安全管理
 */

function jSafe(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

// ========== G1 自定义主题编辑器 ==========
function registerThemeRoutes(router) {

  // GET /api/themes - 我的主题方案
  router.get('/api/themes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'custom_themes').first();
    return ok({ themes: pref ? jSafe(pref.value, []) : [] });
  });

  // POST /api/themes - 保存主题方案
  router.post('/api/themes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 50 });
    const theme = body.theme || {};
    const allowed = ['bg', 'surface', 'text', 'primary', 'accent', 'bubble_user', 'bubble_ai', 'font'];
    const clean = {};
    for (const k of allowed) {
      if (theme[k] !== undefined && typeof theme[k] === 'string') clean[k] = theme[k].slice(0, 100);
    }

    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'custom_themes').first();
    const themes = jSafe(pref?.value, []);
    const themeId = newId('thm');
    themes.push({ id: themeId, name, theme: clean, created_at: Date.now() });

    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, 'custom_themes', ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, JSON.stringify(themes.slice(-20)), Date.now()).run();

    return ok({ theme_id: themeId, name }, '主题已保存');
  });

  // DELETE /api/themes/:id
  router.delete('/api/themes/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'custom_themes').first();
    const themes = jSafe(pref?.value, []).filter((t) => t.id !== tid);
    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, 'custom_themes', ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, JSON.stringify(themes), Date.now()).run();
    return ok(null, '主题已删除');
  });

  // GET /api/users/appearance - 外观设置（沉浸/分屏/护眼）
  router.get('/api/users/appearance', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'appearance').first();
    return ok({
      settings: pref ? jSafe(pref.value, {}) : {
        immersive: false, split_screen: false, eye_care: false,
        brightness: 1, particle_effect: true, sound_enabled: true,
      },
    });
  });

  // PUT /api/users/appearance
  router.put('/api/users/appearance', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const settings = {
      immersive: !!body.immersive,
      split_screen: !!body.split_screen,
      eye_care: !!body.eye_care,
      brightness: body.brightness !== undefined ? Math.max(0.5, Math.min(1.5, body.brightness)) : 1,
      particle_effect: body.particle_effect !== undefined ? !!body.particle_effect : true,
      sound_enabled: body.sound_enabled !== undefined ? !!body.sound_enabled : true,
      typing_sound: optStr(body, 'typing_sound', { max: 20 }) || 'default',
      bgm_url: optStr(body, 'bgm_url', { max: 500 }),
      bgm_enabled: !!body.bgm_enabled,
    };
    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, 'appearance', ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, JSON.stringify(settings), Date.now()).run();
    return ok({ settings }, '外观设置已保存');
  });
}

// ========== G6-G10 音效/BGM/动画 ==========
function registerMediaRoutes(router) {

  // GET /api/conversations/:id/bgm - 会话 BGM
  router.get('/api/conversations/:id/bgm', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, `bgm:${id}`).first();
    return ok({ bgm: pref ? jSafe(pref.value, null) : null });
  });

  // PUT /api/conversations/:id/bgm
  router.put('/api/conversations/:id/bgm', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const bgm = {
      url: optStr(body, 'url', { max: 500 }),
      volume: body.volume !== undefined ? Math.max(0, Math.min(1, body.volume)) : 0.5,
      enabled: !!body.enabled,
    };
    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, `bgm:${id}`, JSON.stringify(bgm), Date.now()).run();
    return ok({ bgm }, 'BGM 已设置');
  });
}

// ========== H1 登录异常提醒 ==========
function registerSecurityEnhanceRoutes(router) {

  // GET /api/security/login-history - 登录历史
  router.get('/api/security/login-history', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT ip, user_agent, created_at FROM user_sessions
        WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // 异地登录检测（在 auth.js 登录时调用，这里提供查询接口）
  // GET /api/security/alerts - 安全提醒
  router.get('/api/security/alerts', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT * FROM notifications
        WHERE user_id = ? AND type = 'security' ORDER BY created_at DESC LIMIT 20`
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });
}

// ========== H3 用户信誉分 ==========
function registerReputationRoutes(router) {

  // GET /api/users/reputation - 我的信誉分
  router.get('/api/users/reputation', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'reputation').first();
    const rep = pref ? jSafe(pref.value, { score: 100, violations: [] }) : { score: 100, violations: [] };

    const restricted = rep.score < 60;
    return ok({
      score: rep.score,
      violations: rep.violations || [],
      restricted,
      restrictions: restricted ? ['不能创建角色', '不能建群', '不能发布动态'] : [],
    });
  });

  // POST /api/users/reputation/adjust - 调整信誉分（管理员/系统）
  router.post('/api/users/reputation/adjust', async (request, env, ctx) => {
    const actor = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const targetId = requireStr(body, 'user_id', { max: 64 });
    const delta = Math.max(-50, Math.min(20, body.delta || 0));
    const reason = requireStr(body, 'reason', { min: 1, max: 200 });

    // 只有管理员可以调整他人的，用户可以调整自己的（但幅度小）
    if (targetId !== actor.id && actor.role_level < 3) {
      throw err.forbidden('只有管理员可以调整他人信誉分');
    }

    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(targetId, 'reputation').first();
    const rep = pref ? jSafe(pref.value, { score: 100, violations: [] }) : { score: 100, violations: [] };
    rep.score = Math.max(0, Math.min(100, rep.score + delta));
    rep.violations = [...(rep.violations || []), {
      delta, reason, by: actor.id, at: Date.now(),
    }].slice(-50);

    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, 'reputation', ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(targetId, JSON.stringify(rep), Date.now()).run();

    await writeAudit(env, { actorId: actor.id, action: 'reputation.adjust', targetType: 'user', targetId, detail: { delta, reason }, request });
    return ok({ score: rep.score, delta }, `信誉分 ${delta > 0 ? '+' : ''}${delta}`);
  });
}

// ========== H4 数据自动备份 ==========
function registerBackupRoutes(router) {

  // POST /api/admin/backups - 创建备份
  router.post('/api/admin/backups', async (request, env, ctx) => {
    const admin = await requireAdmin(request, env, ctx);
    const backupId = newId('bkp');
    const now = Date.now();

    // 统计各表数据量
    const tables = ['users', 'characters', 'conversations', 'messages', 'worldbooks'];
    const stats = {};
    for (const t of tables) {
      const r = await env.DB.prepare(`SELECT COUNT(*) AS c FROM ${t}`).first();
      stats[t] = r?.c || 0;
    }

    // 写入备份记录（元数据）
    await env.DB.prepare(
      `INSERT INTO data_backups (id, created_by, table_stats, status, created_at)
       VALUES (?, ?, ?, 'completed', ?)`
    ).bind(backupId, admin.id, JSON.stringify(stats), now).run();

    await writeAudit(env, { actorId: admin.id, action: 'backup.create', targetType: 'backup', targetId: backupId, detail: stats, request });
    return ok({ backup_id: backupId, stats }, '备份已创建');
  });

  // GET /api/admin/backups - 备份列表
  router.get('/api/admin/backups', async (request, env, ctx) => {
    await requireAdmin(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM data_backups ORDER BY created_at DESC LIMIT 50'
    ).all();
    return ok({ list: results || [] });
  });

  // DELETE /api/admin/backups/:id - 删除备份记录
  router.delete('/api/admin/backups/:id', async (request, env, ctx) => {
    const admin = await requireAdmin(request, env, ctx);
    const bid = param(request, 'id');
    await env.DB.prepare('DELETE FROM data_backups WHERE id = ?').bind(bid).run();
    await writeAudit(env, { actorId: admin.id, action: 'backup.delete', targetType: 'backup', targetId: bid, request });
    return ok(null, '备份记录已删除');
  });
}

// ========== H5 封禁申诉 ==========
function registerAppealRoutes(router) {

  // POST /api/appeals - 提交申诉
  router.post('/api/appeals', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const content = requireStr(body, 'content', { min: 10, max: 2000 });

    // 检查是否有未处理的申诉
    const existing = await env.DB.prepare(
      `SELECT id FROM user_appeals WHERE user_id = ? AND status = 'pending'`
    ).bind(user.id).first();
    if (existing) throw err.duplicate('已有待处理的申诉');

    const appealId = newId('apl');
    await env.DB.prepare(
      `INSERT INTO user_appeals (id, user_id, content, status, created_at)
       VALUES (?, ?, ?, 'pending', ?)`
    ).bind(appealId, user.id, content, Date.now()).run();

    // 通知管理员
    const { results: admins } = await env.DB.prepare(
      `SELECT id FROM users WHERE role_level >= 3 AND account_status = 'approved' LIMIT 10`
    ).all();
    for (const a of admins || []) {
      await notify(env, {
        userId: a.id, type: 'appeal',
        title: '新封禁申诉', content: content.slice(0, 100),
        link: `/admin?tab=reports`, relatedId: appealId,
      });
    }

    return ok({ appeal_id: appealId }, '申诉已提交');
  });

  // GET /api/appeals/my - 我的申诉
  router.get('/api/appeals/my', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM user_appeals WHERE user_id = ? ORDER BY created_at DESC LIMIT 20'
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // GET /api/admin/appeals - 申诉列表（管理员）
  router.get('/api/admin/appeals', async (request, env, ctx) => {
    await requireAdmin(request, env, ctx);
    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    let sql = `SELECT a.*, u.username, u.nickname FROM user_appeals a
               LEFT JOIN users u ON u.id = a.user_id WHERE 1=1`;
    const binds = [];
    if (status) { sql += ' AND a.status = ?'; binds.push(status); }
    sql += ' ORDER BY a.created_at DESC LIMIT 50';
    const { results } = await env.DB.prepare(sql).bind(...binds).all();
    return ok({ list: results || [] });
  });

  // PUT /api/admin/appeals/:id - 处理申诉
  router.put('/api/admin/appeals/:id', async (request, env, ctx) => {
    const admin = await requireAdmin(request, env, ctx);
    const aid = param(request, 'id');
    const appeal = await env.DB.prepare('SELECT * FROM user_appeals WHERE id = ?').bind(aid).first();
    if (!appeal) throw err.notFound('申诉不存在');

    const body = await readJSON(request);
    const status = requireEnum(body, 'status', ['approved', 'rejected']);
    const reply = optStr(body, 'reply', { max: 1000 });

    await env.DB.prepare(
      `UPDATE user_appeals SET status = ?, reply = ?, handled_by = ?, handled_at = ? WHERE id = ?`
    ).bind(status, reply, admin.id, Date.now(), aid).run();

    // 如果批准，解封用户
    if (status === 'approved') {
      await env.DB.prepare(
        `UPDATE users SET is_banned = 0, ban_reason = NULL, banned_until = NULL, updated_at = ? WHERE id = ?`
      ).bind(Date.now(), appeal.user_id).run();
    }

    // 通知用户
    await notify(env, {
      userId: appeal.user_id, type: 'appeal',
      title: status === 'approved' ? '申诉已通过' : '申诉未通过',
      content: reply || (status === 'approved' ? '账号已解封' : '申诉被拒绝'),
      relatedId: aid,
    });

    await writeAudit(env, { actorId: admin.id, action: `appeal.${status}`, targetType: 'appeal', targetId: aid, detail: { reply }, request });
    return ok(null, `申诉已${status === 'approved' ? '通过' : '拒绝'}`);
  });
}

// ========== H6 内容分级自动标注 ==========
function registerAutoModerationRoutes(router) {

  // POST /api/admin/moderation/scan - AI 内容审查
  router.post('/api/admin/moderation/scan', async (request, env, ctx) => {
    const admin = await requireAdmin(request, env, ctx);
    const body = await readJSON(request);
    const text = requireStr(body, 'text', { min: 1, max: 5000 });

    // 简单规则引擎 + 可选 AI 审查
    const risks = [];
    const lower = text.toLowerCase();
    const riskPatterns = [
      { pattern: /暴力|杀人|血腥/, level: 'high', label: '暴力内容' },
      { pattern: /色情|露骨/, level: 'high', label: '色情内容' },
      { pattern: /赌博|博彩/, level: 'medium', label: '赌博内容' },
      { pattern: /毒品|吸毒/, level: 'high', label: '毒品相关' },
      { pattern: /自残|自杀/, level: 'high', label: '自伤内容' },
    ];
    for (const rp of riskPatterns) {
      if (rp.pattern.test(text)) risks.push({ level: rp.level, label: rp.label });
    }

    const maxRisk = risks.some((r) => r.level === 'high') ? 'high'
      : risks.some((r) => r.level === 'medium') ? 'medium' : 'low';

    return ok({
      risk_level: maxRisk,
      risks,
      suggestion: maxRisk === 'high' ? '建议拦截' : maxRisk === 'medium' ? '建议警告' : '内容安全',
      auto_action: maxRisk === 'high' ? 'block' : maxRisk === 'medium' ? 'warn' : 'none',
    }, '审查完成');
  });

  // POST /api/admin/characters/:id/autorate - 自动分级标注
  router.post('/api/admin/characters/:id/autorate', async (request, env, ctx) => {
    const admin = await requireAdmin(request, env, ctx);
    const cid = param(request, 'id');
    const char = await env.DB.prepare('SELECT * FROM characters WHERE id = ?').bind(cid).first();
    if (!char) throw err.characterNotFound();

    const text = `${char.name} ${char.desc || ''} ${char.personality || ''} ${char.scenario || ''}`;
    const risks = [];
    if (/暴力|杀|血/.test(text)) risks.push('暴力');
    if (/色情|露骨|床戏/.test(text)) risks.push('色情');
    if (/恋爱|暧昧|亲密/.test(text)) risks.push('恋爱');

    let suggested = 'safe';
    if (risks.includes('色情')) suggested = 'explicit';
    else if (risks.includes('暴力')) suggested = 'mature';
    else if (risks.includes('恋爱')) suggested = 'mild';

    return ok({
      current: char.content_rating,
      suggested,
      risks,
      changed: suggested !== char.content_rating,
    }, '分级分析完成');
  });
}

// ========== H7 API 用量告警 ==========
function registerUsageAlertRoutes(router) {

  // GET /api/usage/alerts - 用量告警设置
  router.get('/api/usage/alerts', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'usage_alerts').first();
    return ok({
      settings: pref ? jSafe(pref.value, { token_threshold: 100000, enabled: true }) : { token_threshold: 100000, enabled: true },
    });
  });

  // PUT /api/usage/alerts
  router.put('/api/usage/alerts', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const settings = {
      token_threshold: body.token_threshold !== undefined ? Math.max(1000, body.token_threshold) : 100000,
      enabled: body.enabled !== undefined ? !!body.enabled : true,
      notify_admin: !!body.notify_admin,
    };
    await env.DB.prepare(
      `INSERT INTO user_preferences (user_id, key, value, updated_at)
       VALUES (?, 'usage_alerts', ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).bind(user.id, JSON.stringify(settings), Date.now()).run();
    return ok({ settings }, '告警设置已保存');
  });

  // GET /api/usage/summary - 用量摘要
  router.get('/api/usage/summary', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const r = await env.DB.prepare(
      `SELECT COALESCE(SUM(total_tokens), 0) AS tokens, COALESCE(SUM(request_count), 0) AS calls
         FROM usage_stats WHERE user_id = ? AND date >= ?`
    ).bind(user.id, monthStart.toISOString().slice(0, 10)).first();

    const pref = await env.DB.prepare(
      'SELECT value FROM user_preferences WHERE user_id = ? AND key = ?'
    ).bind(user.id, 'usage_alerts').first();
    const alerts = pref ? jSafe(pref.value, { token_threshold: 100000, enabled: true }) : { token_threshold: 100000, enabled: true };

    const tokens = r?.tokens || 0;
    return ok({
      month_tokens: tokens,
      month_calls: r?.calls || 0,
      threshold: alerts.token_threshold,
      over_threshold: alerts.enabled && tokens >= alerts.token_threshold,
      percent: Math.min(100, Math.round((tokens / alerts.token_threshold) * 100)),
    });
  });
}

// ========== 注册全部 ==========
function registerVisualSecurityRoutes(router) {
  registerThemeRoutes(router);
  registerMediaRoutes(router);
  registerSecurityEnhanceRoutes(router);
  registerReputationRoutes(router);
  registerBackupRoutes(router);
  registerAppealRoutes(router);
  registerAutoModerationRoutes(router);
  registerUsageAlertRoutes(router);
}


// ===== lib/rateLimit.js =====
/**
 * 通用限流中间件 v4.0
 * 支持：
 * 1. 全局限流（默认 60/min）
 * 2. 分级限流（敏感接口更严格）
 * 3. 用户/IP 双维度
 */

/** 敏感接口限流配置（路径前缀 → { max, windowSeconds }） */
const SENSITIVE_ROUTES = {
  '/api/auth/login': { max: 10, windowSeconds: 300 },        // 登录：10次/5分钟
  '/api/auth/register': { max: 5, windowSeconds: 600 },      // 注册：5次/10分钟
  '/api/auth/refresh': { max: 30, windowSeconds: 60 },       // 刷新：30次/分钟
  '/api/ai/': { max: 20, windowSeconds: 60 },                // AI 调用：20次/分钟
  '/api/conversations/:id/ai-reply': { max: 15, windowSeconds: 60 },
  '/api/admin/': { max: 60, windowSeconds: 60 },             // 管理接口
  '/api/messages': { max: 30, windowSeconds: 60 },           // 发消息
};

/**
 * 执行限流
 * @param request - 请求
 * @param env - 环境
 * @param opts - 可选覆盖 { max, windowSeconds }
 */
async function enforceRateLimit(request, env, opts = {}) {
  const pathname = new URL(request.url).pathname;
  
  // 检查是否是敏感路由
  let max = opts.max;
  let windowSeconds = opts.windowSeconds || 60;
  
  if (!max) {
    // 匹配敏感路由
    for (const [pattern, config] of Object.entries(SENSITIVE_ROUTES)) {
      if (pathname.startsWith(pattern.replace(':id', '')) || pathname === pattern) {
        max = config.max;
        windowSeconds = config.windowSeconds;
        break;
      }
    }
  }
  
  // 默认限流
  if (!max) {
    max = parseInt(env.RATE_LIMIT_MAX || '60', 10);
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  // 已登录用户用 user id，未登录用 IP
  const key = request.user ? `u:${request.user.id}` : `ip:${ip}`;
  
  const result = await rateLimit(env, key, max, windowSeconds);
  if (!result.allowed) throw err.rateLimited(result.retryAfter);
  
  // 未登录时同时限制 IP（防止换账号绕过）
  if (!request.user && ip !== 'unknown') {
    const ipResult = await rateLimit(env, `ip:${ip}`, max * 2, windowSeconds);
    if (!ipResult.allowed) throw err.rateLimited(ipResult.retryAfter);
  }
}

// ===== routes/friends.js =====
/** 好友与社交（12 个接口） */

async function isBlockedEither(env, a, b) {
  const row = await env.DB.prepare(
    `SELECT 1 AS x FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1`
  ).bind(a, b, b, a).first();
  return !!row;
}

async function findFriendship(env, a, b) {
  return env.DB.prepare(
    `SELECT * FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?) LIMIT 1`
  ).bind(a, b, b, a).first();
}

function userPub(u) {
  return { id: u.id, username: u.username, nickname: u.nickname, avatar: u.avatar,
    bio: u.bio ?? null, status: u.status, custom_status: u.custom_status ?? null,
    last_seen_at: u.last_seen_at ?? null, created_at: u.created_at,
    is_adult: !!u.age_verified && (u.content_clearance ?? 0) >= 1 };
}

function registerFriendRoutes(router) {
  router.get('/api/users/search', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) throw err.invalidParams('搜索关键词 q 不能为空');
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));
    const escaped = q.replace(/[\\%_]/g, (c) => '\\' + c);
    const where = ` WHERE u.id != ? AND u.is_banned = 0 AND (u.username LIKE ? ESCAPE '\\' OR u.nickname LIKE ? ESCAPE '\\') AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))`;
    const binds = [user.id, '%' + escaped + '%', '%' + escaped + '%', user.id, user.id];
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM users u${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT u.id, u.username, u.nickname, u.avatar, u.bio, u.status, u.custom_status, u.last_seen_at, u.created_at, u.content_clearance, u.age_verified FROM users u${where} ORDER BY u.last_seen_at DESC NULLS LAST, u.created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    const list = [];
    for (const r of results || []) {
      const fs = await findFriendship(env, user.id, r.id);
      list.push({ ...userPub(r), friend_status: !fs ? 'none' : fs.status === 'accepted' ? 'friends' : fs.requester_id === user.id ? 'sent' : 'received' });
    }
    return okPage(list, total, null, page * size < total);
  });

  router.get('/api/users/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    if (await isBlockedEither(env, user.id, id)) throw err.blocked();
    const u = await env.DB.prepare(
      `SELECT id, username, nickname, avatar, bio, status, custom_status, last_seen_at, created_at, content_clearance, age_verified, is_banned FROM users WHERE id = ?`
    ).bind(id).first();
    if (!u || u.is_banned) throw err.userNotFound();
    const fs = await findFriendship(env, user.id, id);
    const charCount = (await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM characters WHERE creator_id = ? AND visibility = 'public' AND is_archived = 0`
    ).bind(id).first())?.c || 0;
    return ok({ user: userPub(u), friend_status: !fs ? 'none' : fs.status === 'accepted' ? 'friends' : fs.requester_id === user.id ? 'sent' : 'received', public_character_count: charCount, is_self: id === user.id });
  });

  router.post('/api/friends/request', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const targetId = requireStr(body, 'user_id', { max: 64 });
    const message = optStr(body, 'message', { max: 200 });
    if (targetId === user.id) throw err.invalidParams('不能添加自己为好友');
    if (await isBlockedEither(env, user.id, targetId)) throw err.blocked();
    const target = await env.DB.prepare('SELECT id, nickname FROM users WHERE id = ? AND is_banned = 0').bind(targetId).first();
    if (!target) throw err.userNotFound();
    const exist = await findFriendship(env, user.id, targetId);
    if (exist) {
      if (exist.status === 'accepted') throw err.duplicate('你们已经是好友');
      if (exist.status === 'pending') {
        if (exist.requester_id === user.id) throw err.duplicate('好友请求已发送，请等待对方处理');
        throw err.duplicate('对方已向你发送过好友请求，请直接接受');
      }
      await env.DB.prepare('DELETE FROM friendships WHERE id = ?').bind(exist.id).run();
    }
    const fsId = newId('frd');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO friendships (id, requester_id, addressee_id, status, message, created_at) VALUES (?, ?, ?, 'pending', ?, ?)`
    ).bind(fsId, user.id, targetId, message, now).run();
    await notify(env, { userId: targetId, type: 'friend_request', title: user.nickname + ' 请求添加你为好友', content: message, link: '#/friends', relatedId: fsId });
    return ok({ friendship_id: fsId }, '好友请求已发送');
  });

  router.post('/api/friends/:id/accept', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const fsId = param(request, 'id');
    const fs = await env.DB.prepare('SELECT * FROM friendships WHERE id = ?').bind(fsId).first();
    if (!fs) throw err.notFound('好友请求不存在');
    if (fs.addressee_id !== user.id) throw err.forbidden('只有被邀请方可以接受请求');
    if (fs.status === 'accepted') throw err.duplicate('已经是好友');
    if (fs.status !== 'pending') throw err.duplicate('该请求已失效');
    await env.DB.prepare(`UPDATE friendships SET status = 'accepted', responded_at = ? WHERE id = ? AND status = 'pending'`).bind(Date.now(), fsId).run();
    await notify(env, { userId: fs.requester_id, type: 'friend_accepted', title: user.nickname + ' 接受了你的好友请求', link: '#/friends', relatedId: user.id });
    const other = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(fs.requester_id).first();
    return ok({ friend: userPub(other), friendship_id: fsId }, '已加为好友');
  });

  router.post('/api/friends/:id/reject', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const fsId = param(request, 'id');
    const fs = await env.DB.prepare('SELECT * FROM friendships WHERE id = ?').bind(fsId).first();
    if (!fs) throw err.notFound('好友请求不存在');
    if (fs.addressee_id !== user.id) throw err.forbidden('只有被邀请方可以拒绝请求');
    if (fs.status !== 'pending') throw err.duplicate('该请求已失效');
    await env.DB.prepare('DELETE FROM friendships WHERE id = ?').bind(fsId).run();
    return ok(null, '已拒绝该请求');
  });

  router.post('/api/friends/:id/cancel', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const fsId = param(request, 'id');
    const fs = await env.DB.prepare('SELECT * FROM friendships WHERE id = ?').bind(fsId).first();
    if (!fs) throw err.notFound('好友请求不存在');
    if (fs.requester_id !== user.id) throw err.forbidden('只有发送方可以撤回请求');
    if (fs.status !== 'pending') throw err.duplicate('该请求已处理，无法撤回');
    await env.DB.prepare('DELETE FROM friendships WHERE id = ?').bind(fsId).run();
    return ok(null, '请求已撤回');
  });

  router.get('/api/friends/list', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '50', 10)));
    let where = ` FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?) AND u.is_banned = 0`;
    const binds = [user.id, user.id, user.id];
    if (q) { const e = q.replace(/[\\%_]/g, (c) => '\\' + c); where += ` AND (u.username LIKE ? ESCAPE '\\' OR u.nickname LIKE ? ESCAPE '\\')`; binds.push('%' + e + '%', '%' + e + '%'); }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c ${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT f.id AS friendship_id, f.created_at AS friends_since, u.id, u.username, u.nickname, u.avatar, u.bio, u.status, u.custom_status, u.last_seen_at, u.created_at, u.content_clearance, u.age_verified ${where} ORDER BY u.status = 'online' DESC, u.last_seen_at DESC NULLS LAST, u.nickname ASC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    const list = (results || []).map((r) => ({ friendship_id: r.friendship_id, friends_since: r.friends_since, ...userPub(r) }));
    return okPage(list, total, null, page * size < total);
  });

  router.get('/api/friends/requests', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const direction = url.searchParams.get('direction') === 'sent' ? 'sent' : 'received';
    const field = direction === 'sent' ? 'requester_id' : 'addressee_id';
    const other = direction === 'sent' ? 'addressee_id' : 'requester_id';
    const { results } = await env.DB.prepare(
      `SELECT f.id, f.message, f.created_at, u.id AS user_id, u.username, u.nickname, u.avatar, u.bio, u.status, u.custom_status, u.last_seen_at, u.created_at AS user_created_at, u.content_clearance, u.age_verified FROM friendships f JOIN users u ON u.id = f.${other} WHERE f.${field} = ? AND f.status = 'pending' AND u.is_banned = 0 ORDER BY f.created_at DESC LIMIT 100`
    ).bind(user.id).all();
    const list = (results || []).map((r) => ({ friendship_id: r.id, message: r.message, created_at: r.created_at, direction, user: userPub({ id: r.user_id, username: r.username, nickname: r.nickname, avatar: r.avatar, bio: r.bio, status: r.status, custom_status: r.custom_status, last_seen_at: r.last_seen_at, created_at: r.user_created_at, content_clearance: r.content_clearance, age_verified: r.age_verified }) }));
    return ok({ list, total: list.length });
  });

  router.delete('/api/friends/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const otherId = param(request, 'id');
    const fs = await env.DB.prepare(
      `SELECT * FROM friendships WHERE status = 'accepted' AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)) LIMIT 1`
    ).bind(user.id, otherId, otherId, user.id).first();
    if (!fs) throw err.notFound('好友关系不存在');
    await env.DB.prepare('DELETE FROM friendships WHERE id = ?').bind(fs.id).run();
    await writeAudit(env, { actorId: user.id, action: 'friend.delete', targetType: 'user', targetId: otherId, request });
    return ok(null, '已删除好友');
  });

  router.post('/api/blocks/:userId', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const targetId = param(request, 'userId');
    if (targetId === user.id) throw err.invalidParams('不能拉黑自己');
    const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(targetId).first();
    if (!target) throw err.userNotFound();
    const body = await readJSON(request).catch(() => ({}));
    const reason = optStr(body, 'reason', { max: 200 });
    const exist = await env.DB.prepare('SELECT 1 AS x FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').bind(user.id, targetId).first();
    if (exist) throw err.duplicate('已在黑名单中');
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO user_blocks (blocker_id, blocked_id, reason, created_at) VALUES (?, ?, ?, ?)').bind(user.id, targetId, reason, now),
      env.DB.prepare(`DELETE FROM friendships WHERE status IN ('pending','accepted') AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`).bind(user.id, targetId, targetId, user.id),
    ]);
    await writeAudit(env, { actorId: user.id, action: 'block.add', targetType: 'user', targetId, detail: { reason }, request });
    return ok(null, '已拉黑，双方将互相不可见');
  });

  router.delete('/api/blocks/:userId', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const targetId = param(request, 'userId');
    const r = await env.DB.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').bind(user.id, targetId).run();
    if (!r.meta?.changes) throw err.notFound('不在黑名单中');
    return ok(null, '已取消拉黑');
  });

  router.get('/api/blocks/list', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT b.blocked_id, b.reason, b.created_at, u.id, u.username, u.nickname, u.avatar, u.bio, u.status, u.custom_status, u.last_seen_at, u.created_at AS user_created_at, u.content_clearance, u.age_verified FROM user_blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC LIMIT 200`
    ).bind(user.id).all();
    const list = (results || []).map((r) => ({ blocked_id: r.blocked_id, reason: r.reason, blocked_at: r.created_at, user: userPub({ id: r.id, username: r.username, nickname: r.nickname, avatar: r.avatar, bio: r.bio, status: r.status, custom_status: r.custom_status, last_seen_at: r.last_seen_at, created_at: r.user_created_at, content_clearance: r.content_clearance, age_verified: r.age_verified }) }));
    return ok({ list, total: list.length });
  });
}


// ===== routes/productivity.js =====
/**
 * 生产力工具路由 v5.1
 * F1 角色编辑器 / F2 世界观编辑器 / F3 时间线编辑器 / F4 Markdown编辑器 / F5 模板市场
 * F6 批量操作 / F7 高级搜索 / F8 定时消息 / F9 数据导入导出 / F10 快捷回复
 */

function jSafe(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

// ========== F1 角色卡草稿 ==========
function registerEditorRoutes(router) {

  // POST /api/character-drafts - 保存角色草稿
  router.post('/api/character-drafts', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = optStr(body, 'name', { max: 100 }) || '未命名草稿';
    const data = body.data || {};
    const draftId = newId('drf');
    const now = Date.now();

    await env.DB.prepare(
      `INSERT INTO character_drafts (id, user_id, name, data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(draftId, user.id, name, JSON.stringify(data), now, now).run();

    return ok({ draft_id: draftId, name }, '草稿已保存');
  });

  // GET /api/character-drafts - 草稿列表
  router.get('/api/character-drafts', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT id, name, created_at, updated_at,
              LENGTH(data) AS size FROM character_drafts
        WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50`
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // GET /api/character-drafts/:id - 草稿详情
  router.get('/api/character-drafts/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const did = param(request, 'id');
    const draft = await env.DB.prepare(
      'SELECT * FROM character_drafts WHERE id = ? AND user_id = ?'
    ).bind(did, user.id).first();
    if (!draft) throw err.notFound('草稿不存在');
    return ok({ draft: { ...draft, data: jSafe(draft.data, {}) } });
  });

  // PUT /api/character-drafts/:id - 更新草稿
  router.put('/api/character-drafts/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const did = param(request, 'id');
    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.name !== undefined) { sets.push('name = ?'); binds.push(optStr(body, 'name', { max: 100 })); }
    if (body.data !== undefined) { sets.push('data = ?'); binds.push(JSON.stringify(body.data)); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), did, user.id);
    await env.DB.prepare(
      `UPDATE character_drafts SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`
    ).bind(...binds).run();
    return ok(null, '草稿已更新');
  });

  // DELETE /api/character-drafts/:id
  router.delete('/api/character-drafts/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const did = param(request, 'id');
    await env.DB.prepare('DELETE FROM character_drafts WHERE id = ? AND user_id = ?').bind(did, user.id).run();
    return ok(null, '草稿已删除');
  });

  // POST /api/character-drafts/:id/publish - 草稿发布为角色
  router.post('/api/character-drafts/:id/publish', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const did = param(request, 'id');
    const draft = await env.DB.prepare(
      'SELECT * FROM character_drafts WHERE id = ? AND user_id = ?'
    ).bind(did, user.id).first();
    if (!draft) throw err.notFound('草稿不存在');

    const data = jSafe(draft.data, {});
    if (!data.name) throw err.invalidParams('草稿缺少角色名');

    const charId = newId('chr');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO characters
         (id, creator_id, name, avatar, desc, personality, scenario, greeting,
          alternate_greetings, tags, category, content_rating, visibility,
          worldview, personality_detail, background_story, appearance_detail,
          abilities, taboos, is_archived, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`
    ).bind(
      charId, user.id, data.name, data.avatar || '🎭', data.desc || '', data.personality || '',
      data.scenario || '', data.greeting || '', JSON.stringify(data.alternate_greetings || []),
      JSON.stringify(data.tags || []), data.category || null, data.content_rating || 'safe',
      data.visibility || 'private', data.worldview || '', data.personality_detail || '',
      data.background_story || '', data.appearance_detail || '', data.abilities || '',
      data.taboos || '', now, now
    ).run();

    // 删除草稿
    await env.DB.prepare('DELETE FROM character_drafts WHERE id = ?').bind(did).run();

    return ok({ character_id: charId }, '角色已发布');
  });
}

// ========== F2 世界观编辑器（树状结构） ==========
function registerWorldviewEditorRoutes(router) {

  // GET /api/worldview-nodes - 世界观节点树
  router.get('/api/worldview-nodes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const rootId = url.searchParams.get('root_id');

    let sql = `SELECT * FROM worldview_nodes WHERE owner_id = ?`;
    const binds = [user.id];
    if (rootId) { sql += ' AND root_id = ?'; binds.push(rootId); }
    sql += ' ORDER BY sort_order ASC, created_at ASC LIMIT 500';

    const { results } = await env.DB.prepare(sql).bind(...binds).all();
    return ok({ nodes: results || [] });
  });

  // POST /api/worldview-nodes - 创建节点
  router.post('/api/worldview-nodes', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const title = requireStr(body, 'title', { min: 1, max: 100 });
    const content = optStr(body, 'content', { max: 5000 });
    const parentId = optStr(body, 'parent_id', { max: 64 });
    const rootId = optStr(body, 'root_id', { max: 64 }) || (parentId ? null : newId('wvn'));
    const icon = optStr(body, 'icon', { max: 8 });
    const sort = body.sort_order !== undefined ? body.sort_order : 0;

    const nodeId = newId('wvn');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO worldview_nodes (id, owner_id, root_id, parent_id, title, content, icon, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(nodeId, user.id, rootId || nodeId, parentId, title, content, icon, sort, now, now).run();

    return ok({ node_id: nodeId, root_id: rootId || nodeId }, '节点已创建');
  });

  // PUT /api/worldview-nodes/:id - 更新节点
  router.put('/api/worldview-nodes/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const nid = param(request, 'id');
    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.title !== undefined) { sets.push('title = ?'); binds.push(requireStr(body, 'title', { min: 1, max: 100 })); }
    if (body.content !== undefined) { sets.push('content = ?'); binds.push(optStr(body, 'content', { max: 5000 })); }
    if (body.icon !== undefined) { sets.push('icon = ?'); binds.push(optStr(body, 'icon', { max: 8 })); }
    if (body.parent_id !== undefined) { sets.push('parent_id = ?'); binds.push(optStr(body, 'parent_id', { max: 64 })); }
    if (body.sort_order !== undefined) { sets.push('sort_order = ?'); binds.push(body.sort_order); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), nid, user.id);
    await env.DB.prepare(
      `UPDATE worldview_nodes SET ${sets.join(', ')} WHERE id = ? AND owner_id = ?`
    ).bind(...binds).run();
    return ok(null, '节点已更新');
  });

  // DELETE /api/worldview-nodes/:id - 删除节点（级联子节点）
  router.delete('/api/worldview-nodes/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const nid = param(request, 'id');
    // 级联删除
    async function deleteTree(id) {
      const { results: children } = await env.DB.prepare(
        'SELECT id FROM worldview_nodes WHERE parent_id = ? AND owner_id = ?'
      ).bind(id, user.id).all();
      for (const c of children || []) await deleteTree(c.id);
      await env.DB.prepare('DELETE FROM worldview_nodes WHERE id = ? AND owner_id = ?').bind(id, user.id).run();
    }
    await deleteTree(nid);
    return ok(null, '节点已删除');
  });
}

// ========== F3 时间线编辑器 ==========
function registerTimelineRoutes(router) {

  // GET /api/timelines - 时间线列表
  router.get('/api/timelines', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT t.*, (SELECT COUNT(*) FROM timeline_events WHERE timeline_id = t.id) AS event_count
         FROM timelines t WHERE t.owner_id = ? ORDER BY t.created_at DESC LIMIT 50`
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // POST /api/timelines - 创建时间线
  router.post('/api/timelines', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 100 });
    const description = optStr(body, 'description', { max: 1000 });

    const tlId = newId('tml');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO timelines (id, owner_id, name, description, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(tlId, user.id, name, description, now, now).run();

    return ok({ timeline_id: tlId, name }, '时间线已创建');
  });

  // GET /api/timelines/:id/events - 事件列表
  router.get('/api/timelines/:id/events', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const tl = await env.DB.prepare('SELECT * FROM timelines WHERE id = ? AND owner_id = ?')
      .bind(tid, user.id).first();
    if (!tl) throw err.notFound('时间线不存在');

    const { results } = await env.DB.prepare(
      'SELECT * FROM timeline_events WHERE timeline_id = ? ORDER BY sort_order ASC, created_at ASC'
    ).bind(tid).all();
    return ok({ timeline: tl, events: results || [] });
  });

  // POST /api/timelines/:id/events - 添加事件
  router.post('/api/timelines/:id/events', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const tl = await env.DB.prepare('SELECT * FROM timelines WHERE id = ? AND owner_id = ?')
      .bind(tid, user.id).first();
    if (!tl) throw err.notFound('时间线不存在');

    const body = await readJSON(request);
    const title = requireStr(body, 'title', { min: 1, max: 100 });
    const timeLabel = optStr(body, 'time_label', { max: 50 });
    const description = optStr(body, 'description', { max: 2000 });
    const color = optStr(body, 'color', { max: 20 });
    const linkedTo = Array.isArray(body.linked_to) ? body.linked_to.slice(0, 20) : [];
    const sort = body.sort_order !== undefined ? body.sort_order : 0;

    const eventId = newId('tev');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO timeline_events (id, timeline_id, title, time_label, description, color, linked_to, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(eventId, tid, title, timeLabel, description, color, JSON.stringify(linkedTo), sort, now, now).run();

    return ok({ event_id: eventId, title }, '事件已添加');
  });

  // PUT /api/timeline-events/:id - 更新事件
  router.put('/api/timeline-events/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const eid = param(request, 'id');
    const ev = await env.DB.prepare(
      `SELECT e.* FROM timeline_events e JOIN timelines t ON t.id = e.timeline_id
        WHERE e.id = ? AND t.owner_id = ?`
    ).bind(eid, user.id).first();
    if (!ev) throw err.notFound('事件不存在');

    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.title !== undefined) { sets.push('title = ?'); binds.push(requireStr(body, 'title', { min: 1, max: 100 })); }
    if (body.time_label !== undefined) { sets.push('time_label = ?'); binds.push(optStr(body, 'time_label', { max: 50 })); }
    if (body.description !== undefined) { sets.push('description = ?'); binds.push(optStr(body, 'description', { max: 2000 })); }
    if (body.color !== undefined) { sets.push('color = ?'); binds.push(optStr(body, 'color', { max: 20 })); }
    if (body.linked_to !== undefined) { sets.push('linked_to = ?'); binds.push(JSON.stringify(body.linked_to)); }
    if (body.sort_order !== undefined) { sets.push('sort_order = ?'); binds.push(body.sort_order); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), eid);
    await env.DB.prepare(`UPDATE timeline_events SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
    return ok(null, '事件已更新');
  });

  // DELETE /api/timeline-events/:id
  router.delete('/api/timeline-events/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const eid = param(request, 'id');
    await env.DB.prepare(
      `DELETE FROM timeline_events WHERE id = ? AND timeline_id IN (
        SELECT id FROM timelines WHERE owner_id = ?)`
    ).bind(eid, user.id).run();
    return ok(null, '事件已删除');
  });

  // DELETE /api/timelines/:id
  router.delete('/api/timelines/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM timeline_events WHERE timeline_id = ?').bind(tid),
      env.DB.prepare('DELETE FROM timelines WHERE id = ? AND owner_id = ?').bind(tid, user.id),
    ]);
    return ok(null, '时间线已删除');
  });
}

// ========== F5 模板市场 ==========
function registerTemplateMarketRoutes(router) {

  // GET /api/market/templates - 模板市场
  router.get('/api/market/templates', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const type = url.searchParams.get('type'); // character|worldview|conversation
    const q = url.searchParams.get('q');
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));

    let where = ` WHERE t.visibility = 'public'`;
    const binds = [];
    if (type) { where += ' AND t.type = ?'; binds.push(type); }
    if (q) { where += ' AND (t.name LIKE ? OR t.description LIKE ?)'; binds.push(`%${q}%`, `%${q}%`); }

    const total = (await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM market_templates t${where}`
    ).bind(...binds).first())?.c || 0;

    const { results } = await env.DB.prepare(
      `SELECT t.*, u.nickname AS author_name, u.avatar AS author_avatar,
              (SELECT COUNT(*) FROM template_ratings r WHERE r.template_id = t.id) AS rating_count,
              (SELECT AVG(score) FROM template_ratings r WHERE r.template_id = t.id) AS avg_rating
         FROM market_templates t LEFT JOIN users u ON u.id = t.author_id
        ${where}
        ORDER BY t.download_count DESC, t.created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();

    return okPage(results || [], total, null, page * size < total);
  });

  // POST /api/market/templates - 发布模板
  router.post('/api/market/templates', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 100 });
    const type = requireEnum(body, 'type', ['character', 'worldview', 'conversation']);
    const description = optStr(body, 'description', { max: 2000 });
    const content = body.content || {};
    const tags = Array.isArray(body.tags) ? body.tags.slice(0, 10) : [];

    const tplId = newId('mtpl');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO market_templates (id, author_id, name, type, description, content, tags, visibility, download_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'public', 0, ?, ?)`
    ).bind(tplId, user.id, name, type, description, JSON.stringify(content), JSON.stringify(tags), now, now).run();

    return ok({ template_id: tplId, name }, '模板已发布');
  });

  // POST /api/market/templates/:id/download - 下载模板
  router.post('/api/market/templates/:id/download', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const tpl = await env.DB.prepare('SELECT * FROM market_templates WHERE id = ?').bind(tid).first();
    if (!tpl) throw err.notFound('模板不存在');

    await env.DB.prepare(
      'UPDATE market_templates SET download_count = download_count + 1 WHERE id = ?'
    ).bind(tid).run();

    return ok({
      template: { ...tpl, content: jSafe(tpl.content, {}) },
    }, '模板已下载');
  });

  // POST /api/market/templates/:id/rate - 评分
  router.post('/api/market/templates/:id/rate', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const tid = param(request, 'id');
    const body = await readJSON(request);
    const score = Math.max(1, Math.min(5, body.score || 3));
    const comment = optStr(body, 'comment', { max: 500 });

    const existing = await env.DB.prepare(
      'SELECT id FROM template_ratings WHERE template_id = ? AND user_id = ?'
    ).bind(tid, user.id).first();

    if (existing) {
      await env.DB.prepare(
        'UPDATE template_ratings SET score = ?, comment = ?, created_at = ? WHERE id = ?'
      ).bind(score, comment, Date.now(), existing.id).run();
    } else {
      await env.DB.prepare(
        'INSERT INTO template_ratings (id, template_id, user_id, score, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).bind(newId('rat'), tid, user.id, score, comment, Date.now()).run();
    }

    return ok({ score }, '评分已提交');
  });
}

// ========== F6-F7 批量操作 + 高级搜索 ==========
function registerBatchSearchRoutes(router) {

  // POST /api/batch/characters - 批量操作角色
  router.post('/api/batch/characters', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 100) : [];
    const action = requireEnum(body, 'action', ['archive', 'unarchive', 'delete', 'feature', 'unfeature', 'export']);
    if (ids.length === 0) throw err.invalidParams('请选择至少一个角色');

    let affected = 0;
    const exports = [];

    for (const id of ids) {
      const char = await env.DB.prepare(
        'SELECT * FROM characters WHERE id = ? AND creator_id = ?'
      ).bind(id, user.id).first();
      if (!char) continue;

      if (action === 'archive') {
        await env.DB.prepare('UPDATE characters SET is_archived = 1, updated_at = ? WHERE id = ?')
          .bind(Date.now(), id).run();
        affected++;
      } else if (action === 'unarchive') {
        await env.DB.prepare('UPDATE characters SET is_archived = 0, updated_at = ? WHERE id = ?')
          .bind(Date.now(), id).run();
        affected++;
      } else if (action === 'delete') {
        await env.DB.prepare('UPDATE characters SET is_archived = 1, updated_at = ? WHERE id = ?')
          .bind(Date.now(), id).run();
        affected++;
      } else if (action === 'feature') {
        await env.DB.prepare('UPDATE characters SET is_featured = 1, updated_at = ? WHERE id = ?')
          .bind(Date.now(), id).run();
        affected++;
      } else if (action === 'unfeature') {
        await env.DB.prepare('UPDATE characters SET is_featured = 0, updated_at = ? WHERE id = ?')
          .bind(Date.now(), id).run();
        affected++;
      } else if (action === 'export') {
        exports.push(char);
        affected++;
      }
    }

    await writeAudit(env, { actorId: user.id, action: 'batch.characters', targetType: 'character', detail: { action, count: affected }, request });

    if (action === 'export') {
      return ok({ affected, export_data: exports }, `已导出 ${affected} 个角色`);
    }
    return ok({ affected }, `已处理 ${affected} 个角色`);
  });

  // POST /api/batch/conversations - 批量操作对话
  router.post('/api/batch/conversations', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 100) : [];
    const action = requireEnum(body, 'action', ['archive', 'unarchive', 'export']);
    if (ids.length === 0) throw err.invalidParams('请选择至少一个对话');

    let affected = 0;
    const exports = [];

    for (const id of ids) {
      const member = await env.DB.prepare(
        `SELECT 1 AS x FROM conversation_members WHERE conversation_id = ? AND member_id = ? AND member_type = 'user'`
      ).bind(id, user.id).first();
      if (!member) continue;

      if (action === 'archive') {
        await env.DB.prepare('UPDATE conversations SET is_archived = 1, updated_at = ? WHERE id = ?')
          .bind(Date.now(), id).run();
        affected++;
      } else if (action === 'unarchive') {
        await env.DB.prepare('UPDATE conversations SET is_archived = 0, updated_at = ? WHERE id = ?')
          .bind(Date.now(), id).run();
        affected++;
      } else if (action === 'export') {
        const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(id).first();
        const { results: msgs } = await env.DB.prepare(
          `SELECT * FROM messages WHERE conversation_id = ? AND is_deleted = 0 ORDER BY created_at ASC`
        ).bind(id).all();
        exports.push({ conversation: conv, messages: msgs || [] });
        affected++;
      }
    }

    if (action === 'export') {
      return ok({ affected, export_data: exports }, `已导出 ${affected} 个对话`);
    }
    return ok({ affected }, `已处理 ${affected} 个对话`);
  });

  // GET /api/search/advanced - 高级搜索
  router.get('/api/search/advanced', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    const type = url.searchParams.get('type') || 'all'; // all|messages|characters|worldbooks
    if (!q) throw err.invalidParams('搜索关键词不能为空');
    if (q.length > 100) throw err.tooLong('q');

    const escaped = q.replace(/[\%_]/g, (c) => '\' + c);
    const results = {};

    if (type === 'all' || type === 'messages') {
      const { results: msgs } = await env.DB.prepare(
        `SELECT m.id, m.content, m.conversation_id, m.created_at, c.name AS conv_name
           FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE m.is_deleted = 0 AND m.content LIKE ? ESCAPE '\'
            AND m.conversation_id IN (
              SELECT conversation_id FROM conversation_members
              WHERE member_id = ? AND member_type = 'user' AND left_at IS NULL
            )
          ORDER BY m.created_at DESC LIMIT 20`
      ).bind(`%${escaped}%`, user.id).all();
      results.messages = msgs || [];
    }

    if (type === 'all' || type === 'characters') {
      const { results: chars } = await env.DB.prepare(
        `SELECT id, name, desc, tags FROM characters
          WHERE (creator_id = ? OR visibility = 'public') AND is_archived = 0
            AND (name LIKE ? ESCAPE '\' OR desc LIKE ? ESCAPE '\')
          ORDER BY use_count DESC LIMIT 20`
      ).bind(user.id, `%${escaped}%`, `%${escaped}%`).all();
      results.characters = chars || [];
    }

    if (type === 'all' || type === 'worldbooks') {
      const { results: wbs } = await env.DB.prepare(
        `SELECT id, name, description FROM worldbooks
          WHERE (owner_id = ? OR visibility = 'public')
            AND (name LIKE ? ESCAPE '\' OR description LIKE ? ESCAPE '\')
          ORDER BY created_at DESC LIMIT 20`
      ).bind(user.id, `%${escaped}%`, `%${escaped}%`).all();
      results.worldbooks = wbs || [];
    }

    return ok({ query: q, results });
  });
}

// ========== F8 定时消息 ==========
function registerScheduledRoutes(router) {

  // POST /api/scheduled-messages - 创建定时消息
  router.post('/api/scheduled-messages', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const conversationId = requireStr(body, 'conversation_id', { max: 64 });
    const content = requireStr(body, 'content', { min: 1, max: 4000 });
    const sendAt = requireInt(body, 'send_at', { min_val: Date.now() + 60000 });

    const member = await env.DB.prepare(
      `SELECT 1 AS x FROM conversation_members WHERE conversation_id = ? AND member_id = ? AND member_type = 'user'`
    ).bind(conversationId, user.id).first();
    if (!member) throw err.forbidden('你不是该会话成员');

    const schedId = newId('sch');
    await env.DB.prepare(
      `INSERT INTO scheduled_messages (id, user_id, conversation_id, content, send_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?)`
    ).bind(schedId, user.id, conversationId, content, sendAt, Date.now()).run();

    return ok({ schedule_id: schedId, send_at: sendAt }, '定时消息已创建');
  });

  // GET /api/scheduled-messages - 我的定时消息
  router.get('/api/scheduled-messages', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT s.*, c.name AS conv_name FROM scheduled_messages s
         LEFT JOIN conversations c ON c.id = s.conversation_id
        WHERE s.user_id = ? ORDER BY s.send_at ASC LIMIT 50`
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  // DELETE /api/scheduled-messages/:id
  router.delete('/api/scheduled-messages/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const sid = param(request, 'id');
    await env.DB.prepare(
      `DELETE FROM scheduled_messages WHERE id = ? AND user_id = ? AND status = 'pending'`
    ).bind(sid, user.id).run();
    return ok(null, '定时消息已取消');
  });

  // PUT /api/scheduled-messages/:id - 修改定时消息
  router.put('/api/scheduled-messages/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const sid = param(request, 'id');
    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.content !== undefined) { sets.push('content = ?'); binds.push(requireStr(body, 'content', { min: 1, max: 4000 })); }
    if (body.send_at !== undefined) { sets.push('send_at = ?'); binds.push(requireInt(body, 'send_at', { min_val: Date.now() + 60000 })); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    binds.push(sid, user.id);
    await env.DB.prepare(
      `UPDATE scheduled_messages SET ${sets.join(', ')} WHERE id = ? AND user_id = ? AND status = 'pending'`
    ).bind(...binds).run();
    return ok(null, '定时消息已更新');
  });
}

// ========== F9 数据导入导出 ==========
function registerDataExchangeRoutes(router) {

  // GET /api/export/full - 全站数据导出
  router.get('/api/export/full', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);

    const [profile, chars, convs, wbs, prefs, achievements] = await Promise.all([
      env.DB.prepare('SELECT id, username, nickname, avatar, bio, date_of_birth, created_at FROM users WHERE id = ?').bind(user.id).first(),
      env.DB.prepare('SELECT * FROM characters WHERE creator_id = ?').bind(user.id).all(),
      env.DB.prepare(
        `SELECT c.* FROM conversations c
          JOIN conversation_members cm ON cm.conversation_id = c.id
         WHERE cm.member_id = ? AND cm.member_type = 'user'`
      ).bind(user.id).all(),
      env.DB.prepare('SELECT * FROM worldbooks WHERE owner_id = ?').bind(user.id).all(),
      env.DB.prepare('SELECT * FROM user_preferences WHERE user_id = ?').bind(user.id).all(),
      env.DB.prepare('SELECT * FROM user_achievements WHERE user_id = ?').bind(user.id).all(),
    ]);

    return ok({
      exported_at: Date.now(),
      version: '5.1',
      profile,
      characters: chars.results || [],
      conversations: convs.results || [],
      worldbooks: wbs.results || [],
      preferences: prefs.results || [],
      achievements: achievements.results || [],
    }, '数据已导出');
  });

  // POST /api/import/full - 数据导入
  router.post('/api/import/full', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const data = body.data || {};
    const results = { characters: 0, worldbooks: 0, preferences: 0 };

    // 导入角色
    if (Array.isArray(data.characters)) {
      for (const c of data.characters.slice(0, 200)) {
        if (!c.name) continue;
        const charId = newId('chr');
        const now = Date.now();
        await env.DB.prepare(
          `INSERT INTO characters
             (id, creator_id, name, avatar, desc, personality, scenario, greeting,
              alternate_greetings, tags, category, content_rating, visibility,
              worldview, personality_detail, background_story, appearance_detail,
              abilities, taboos, is_archived, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`
        ).bind(
          charId, user.id, c.name, c.avatar || '🎭', c.desc || '', c.personality || '',
          c.scenario || '', c.greeting || '', JSON.stringify(c.alternate_greetings || []),
          JSON.stringify(c.tags || []), c.category || null, c.content_rating || 'safe',
          c.visibility || 'private', c.worldview || '', c.personality_detail || '',
          c.background_story || '', c.appearance_detail || '', c.abilities || '',
          c.taboos || '', now, now
        ).run();
        results.characters++;
      }
    }

    // 导入世界书
    if (Array.isArray(data.worldbooks)) {
      for (const w of data.worldbooks.slice(0, 100)) {
        if (!w.name) continue;
        const wbId = newId('wbd');
        const now = Date.now();
        await env.DB.prepare(
          `INSERT INTO worldbooks (id, owner_id, name, description, visibility, entry_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'private', 0, ?, ?)`
        ).bind(wbId, user.id, w.name, w.description || '', now, now).run();
        results.worldbooks++;
      }
    }

    // 导入偏好
    if (Array.isArray(data.preferences)) {
      for (const p of data.preferences.slice(0, 100)) {
        if (!p.key) continue;
        await env.DB.prepare(
          `INSERT INTO user_preferences (user_id, key, value, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        ).bind(user.id, p.key, p.value, Date.now()).run();
        results.preferences++;
      }
    }

    await writeAudit(env, { actorId: user.id, action: 'data.import', detail: results, request });
    return ok(results, `已导入 ${results.characters} 角色、${results.worldbooks} 世界书、${results.preferences} 偏好`);
  });
}

// ========== F10 快捷回复 ==========
function registerQuickReplyRoutes(router) {

  // GET /api/quick-replies - 快捷回复库
  router.get('/api/quick-replies', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT * FROM quick_replies WHERE user_id = ? ORDER BY group_name ASC, sort_order ASC, created_at ASC LIMIT 200`
    ).bind(user.id).all();

    // 按分组
    const groups = {};
    for (const r of results || []) {
      const g = r.group_name || '默认';
      (groups[g] ||= []).push(r);
    }
    return ok({ groups, flat: results || [] });
  });

  // POST /api/quick-replies - 添加快捷回复
  router.post('/api/quick-replies', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const content = requireStr(body, 'content', { min: 1, max: 1000 });
    const groupName = optStr(body, 'group_name', { max: 50 }) || '默认';
    const shortcut = optStr(body, 'shortcut', { max: 30 });

    const qrId = newId('qrp');
    const count = (await env.DB.prepare(
      'SELECT COUNT(*) AS c FROM quick_replies WHERE user_id = ? AND group_name = ?'
    ).bind(user.id, groupName).first())?.c || 0;

    await env.DB.prepare(
      `INSERT INTO quick_replies (id, user_id, content, group_name, shortcut, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(qrId, user.id, content, groupName, shortcut, count, Date.now(), Date.now()).run();

    return ok({ quick_reply_id: qrId, content }, '快捷回复已添加');
  });

  // PUT /api/quick-replies/:id - 更新
  router.put('/api/quick-replies/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const qid = param(request, 'id');
    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.content !== undefined) { sets.push('content = ?'); binds.push(requireStr(body, 'content', { min: 1, max: 1000 })); }
    if (body.group_name !== undefined) { sets.push('group_name = ?'); binds.push(optStr(body, 'group_name', { max: 50 })); }
    if (body.shortcut !== undefined) { sets.push('shortcut = ?'); binds.push(optStr(body, 'shortcut', { max: 30 })); }
    if (body.sort_order !== undefined) { sets.push('sort_order = ?'); binds.push(body.sort_order); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), qid, user.id);
    await env.DB.prepare(
      `UPDATE quick_replies SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`
    ).bind(...binds).run();
    return ok(null, '快捷回复已更新');
  });

  // DELETE /api/quick-replies/:id
  router.delete('/api/quick-replies/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const qid = param(request, 'id');
    await env.DB.prepare('DELETE FROM quick_replies WHERE id = ? AND user_id = ?').bind(qid, user.id).run();
    return ok(null, '快捷回复已删除');
  });
}

// ========== 注册全部 ==========
function registerProductivityRoutes(router) {
  registerEditorRoutes(router);
  registerWorldviewEditorRoutes(router);
  registerTimelineRoutes(router);
  registerTemplateMarketRoutes(router);
  registerBatchSearchRoutes(router);
  registerScheduledRoutes(router);
  registerDataExchangeRoutes(router);
  registerQuickReplyRoutes(router);
}


// ===== routes/conversations.js =====
/**
 * 会话管理模块（10 个接口）
 */

const TYPES = ['single', 'ai_single', 'group', 'group_ai'];

async function getMembers(env, conversationId) {
  const { results } = await env.DB.prepare(
    `SELECT cm.conversation_id, cm.member_id, cm.member_type, cm.role, cm.nickname_in_chat,
            cm.is_muted, cm.is_pinned, cm.unread_count, cm.last_read_message_id,
            cm.notification_level, cm.ai_settings, cm.joined_at,
            u.username, u.nickname, u.avatar, u.status
       FROM conversation_members cm
       LEFT JOIN users u ON u.id = cm.member_id AND cm.member_type = 'user'
      WHERE cm.conversation_id = ? AND cm.left_at IS NULL
      ORDER BY cm.joined_at ASC`
  ).bind(conversationId).all();
  return results || [];
}

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

async function assertCharClearance(env, user, characterId) {
  const char = await env.DB.prepare(
    'SELECT id, name, avatar, content_rating, creator_id FROM characters WHERE id = ? AND is_archived = 0'
  ).bind(characterId).first();
  if (!char) throw err.characterNotFound();
  await ensureClearance(env, user, char.content_rating, 'character', char.id);
  return char;
}

function isFriendOf(env, a, b) {
  return env.DB.prepare(
    `SELECT 1 AS x FROM friendships
      WHERE status = 'accepted'
        AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`
  ).bind(a, b, b, a).first();
}

function jSafe(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

function registerConversationRoutes(router) {

  router.post('/api/conversations', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const type = requireEnum(body, 'type', TYPES);
    const now = Date.now();
    const convId = newId('cnv');
    let name = optStr(body, 'name', { max: 64 });
    const description = optStr(body, 'description', { max: 1000 });
    const avatar = optStr(body, 'avatar', { max: 8 });

    const batch = [];

    if (type === 'ai_single') {
      const characterId = requireStr(body, 'character_id', { max: 64 });
      const char = await assertCharClearance(env, user, characterId);
      name = name || `与 ${char.name} 的对话`;

      batch.push(
        env.DB.prepare(
          `INSERT INTO conversations (id, type, name, avatar, description, owner_id,
              last_message_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(convId, type, name, char.avatar || avatar || '🎭', description, user.id, now, now, now),
        env.DB.prepare(
          `INSERT INTO conversation_members
             (conversation_id, member_id, member_type, role, joined_at)
           VALUES (?, ?, 'user', 'owner', ?)`
        ).bind(convId, user.id, now),
        env.DB.prepare(
          `INSERT INTO conversation_members
             (conversation_id, member_id, member_type, role, nickname_in_chat, joined_at)
           VALUES (?, ?, 'character', 'member', ?, ?)`
        ).bind(convId, char.id, char.name, now),
        env.DB.prepare(
          `INSERT INTO conversation_settings
             (conversation_id, ai_reply_mode, created_at, updated_at)
           VALUES (?, 'always', ?, ?)`
        ).bind(convId, now, now),
      );

    } else if (type === 'single') {
      const targetId = requireStr(body, 'target_id', { max: 64 });
      if (targetId === user.id) throw err.invalidParams('不能与自己建立单聊');
      const target = await env.DB.prepare('SELECT id, nickname FROM users WHERE id = ?').bind(targetId).first();
      if (!target) throw err.userNotFound();
      const friendship = await isFriendOf(env, user.id, targetId);
      if (!friendship) throw err.notFriend();

      const dup = await env.DB.prepare(
        `SELECT c.id FROM conversations c
           JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.member_id = ? AND m1.member_type = 'user'
           JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.member_id = ? AND m2.member_type = 'user'
          WHERE c.type = 'single' AND m1.left_at IS NULL AND m2.left_at IS NULL
          LIMIT 1`
      ).bind(user.id, targetId).first();
      if (dup) {
        const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(dup.id).first();
        return ok({ conversation: conv, members: await getMembers(env, dup.id) }, '单聊已存在');
      }

      name = name || target.nickname;
      batch.push(
        env.DB.prepare(
          `INSERT INTO conversations (id, type, name, owner_id, last_message_at, created_at, updated_at)
           VALUES (?, 'single', ?, ?, ?, ?, ?)`
        ).bind(convId, name, user.id, now, now, now),
        env.DB.prepare(
          `INSERT INTO conversation_members (conversation_id, member_id, member_type, role, joined_at)
           VALUES (?, ?, 'user', 'member', ?)`
        ).bind(convId, user.id, now),
        env.DB.prepare(
          `INSERT INTO conversation_members (conversation_id, member_id, member_type, role, joined_at)
           VALUES (?, ?, 'user', 'member', ?)`
        ).bind(convId, targetId, now),
        env.DB.prepare(
          `INSERT INTO conversation_settings (conversation_id, created_at, updated_at) VALUES (?, ?, ?)`
        ).bind(convId, now, now),
      );

    } else {
      if (!name) throw err.invalidParams('群聊必须提供 name');
      const memberIds = Array.isArray(body.member_ids) ? body.member_ids : [];
      const charIds = Array.isArray(body.character_ids) ? body.character_ids : [];
      if (type === 'group_ai' && charIds.length === 0) {
        throw err.invalidParams('群 AI 聊天室至少需要一个角色');
      }
      if (memberIds.length > 48 || charIds.length > 30) {
        throw err.invalidParams('成员数量超出上限（人类 ≤48，AI ≤30）');
      }

      const uniqueUserIds = [...new Set(memberIds.filter((x) => x !== user.id))];
      for (const mid of uniqueUserIds) {
        const u = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(mid).first();
        if (!u) throw err.userNotFound();
        const blocked = await env.DB.prepare(
          `SELECT 1 AS x FROM user_blocks
            WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`
        ).bind(user.id, mid, mid, user.id).first();
        if (blocked) throw err.blocked();
      }

      const charList = [];
      for (const cid of [...new Set(charIds)]) {
        charList.push(await assertCharClearance(env, user, cid));
      }

      batch.push(
        env.DB.prepare(
          `INSERT INTO conversations (id, type, name, avatar, description, owner_id,
              last_message_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(convId, type, name, avatar || (type === 'group_ai' ? '🤖' : '👥'), description, user.id, now, now, now),
        env.DB.prepare(
          `INSERT INTO conversation_members (conversation_id, member_id, member_type, role, joined_at)
           VALUES (?, ?, 'user', 'owner', ?)`
        ).bind(convId, user.id, now),
        env.DB.prepare(
          `INSERT INTO conversation_settings
             (conversation_id, ai_reply_mode, created_at, updated_at)
           VALUES (?, ?, ?, ?)`
        ).bind(convId, type === 'group_ai' ? 'mention' : 'manual', now, now),
      );
      for (const mid of uniqueUserIds) {
        batch.push(env.DB.prepare(
          `INSERT INTO conversation_members (conversation_id, member_id, member_type, role, joined_at)
           VALUES (?, ?, 'user', 'member', ?)`
        ).bind(convId, mid, now));
      }
      for (const c of charList) {
        batch.push(env.DB.prepare(
          `INSERT INTO conversation_members
             (conversation_id, member_id, member_type, role, nickname_in_chat, joined_at)
           VALUES (?, ?, 'character', 'member', ?, ?)`
        ).bind(convId, c.id, c.name, now));
      }
    }

    await env.DB.batch(batch);
    const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(convId).first();

    // 随机开场白：从角色的 alternate_greetings 中随机选取一条作为首条消息
    let greeting = null;
    if (charList && charList.length > 0) {
      const primary = charList[0];
      const greetings = jSafe(primary.alternate_greetings, []);
      const allGreetings = [];
      if (primary.greeting) allGreetings.push(primary.greeting);
      for (const g of greetings) {
        if (g && typeof g === 'string' && g.trim()) allGreetings.push(g.trim());
      }
      if (allGreetings.length > 0) {
        // 随机选取一条开场白
        greeting = allGreetings[Math.floor(Math.random() * allGreetings.length)];
        const now2 = Date.now();
        const greetId = newId('msg');
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO messages
               (id, conversation_id, sender_type, sender_id, sender_name_snapshot,
                sender_avatar_snapshot, content, content_type, metadata, created_at, updated_at)
             VALUES (?, ?, 'character', ?, ?, ?, ?, 'text', ?, ?, ?)`
          ).bind(
            greetId, convId, primary.id, primary.name, primary.avatar,
            greeting, JSON.stringify({ greeting: true, random: true }), now2, now2
          ),
          env.DB.prepare(
            `UPDATE conversations SET last_message_at = ?, last_message_preview = ?, message_count = message_count + 1 WHERE id = ?`
          ).bind(now2, greeting.slice(0, 100), convId),
        ]);
      }
    }

    await writeAudit(env, { actorId: user.id, action: 'conversation.create', targetType: 'conversation', targetId: convId, detail: { type }, request });
    return ok({ conversation: conv, members: await getMembers(env, convId), greeting }, '会话创建成功');
  });

  router.get('/api/conversations', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const includeArchived = url.searchParams.get('archived') === '1';
    const type = url.searchParams.get('type');

    let where = ` WHERE m.member_id = ? AND m.member_type = 'user' AND m.left_at IS NULL`;
    const binds = [user.id];
    if (!includeArchived) where += ' AND c.is_archived = 0';
    if (type && TYPES.includes(type)) { where += ' AND c.type = ?'; binds.push(type); }

    const { results } = await env.DB.prepare(
      `SELECT c.id, c.type, c.name, c.avatar, c.description, c.owner_id,
              c.worldview, c.rules, c.atmosphere, c.scene_setting,
              c.is_archived, c.last_message_at, c.last_message_preview, c.message_count,
              c.created_at,
              m.is_muted AS my_muted, m.is_pinned AS my_pinned, m.unread_count,
              m.role AS my_role
         FROM conversation_members m
         JOIN conversations c ON c.id = m.conversation_id
        ${where}
        ORDER BY m.is_pinned DESC, COALESCE(c.last_message_at, c.created_at) DESC
        LIMIT 200`
    ).bind(...binds).all();

    const ids = (results || []).map((r) => r.id);
    let avatarMap = {};
    if (ids.length) {
      const placeholders = ids.map(() => '?').join(',');
      const mem = await env.DB.prepare(
        `SELECT conversation_id, member_id, member_type, nickname_in_chat, username, nickname, avatar
           FROM conversation_members cm
           LEFT JOIN users u ON u.id = cm.member_id AND cm.member_type = 'user'
          WHERE cm.conversation_id IN (${placeholders}) AND cm.left_at IS NULL`
      ).bind(...ids).all();
      for (const row of mem.results || []) {
        (avatarMap[row.conversation_id] ||= []).push({
          id: row.member_id,
          type: row.member_type,
          name: row.member_type === 'character' ? row.nickname_in_chat : (row.nickname || row.username),
          avatar: row.avatar,
        });
      }
    }
    const list = (results || []).map((r) => ({ ...r, members: avatarMap[r.id] || [] }));
    return okPage(list, list.length, null, false);
  });

  router.get('/api/conversations/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv, myMember } = await requireMember(env, user, id);

    const settings = await env.DB.prepare(
      'SELECT * FROM conversation_settings WHERE conversation_id = ?'
    ).bind(id).first();

    return ok({
      conversation: conv,
      members: await getMembers(env, id),
      settings: settings || null,
      my_role: myMember.role,
      my_muted: !!myMember.is_muted,
      my_pinned: !!myMember.is_pinned,
    });
  });

  router.put('/api/conversations/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv, myMember } = await requireMember(env, user, id);
    if (conv.type === 'single' || conv.type === 'ai_single') {
      throw err.forbidden('私聊信息不可修改');
    }
    if (!['owner', 'admin'].includes(myMember.role)) throw err.forbidden('只有群主或管理员可以修改');

    const body = await readJSON(request);
    const name = optStr(body, 'name', { max: 64 });
    const description = optStr(body, 'description', { max: 1000 });
    const avatar = optStr(body, 'avatar', { max: 8 });
    const invitePolicy = body.invite_policy !== undefined
      ? requireEnum(body, 'invite_policy', ['open', 'approval', 'owner_only']) : null;

    // 群组描述扩展字段（世界观/群规/氛围/场景）
    const worldview = body.worldview !== undefined
      ? (body.worldview === null ? null : optStr(body, 'worldview', { max: 8000 }))
      : undefined;
    const rules = body.rules !== undefined
      ? (body.rules === null ? null : optStr(body, 'rules', { max: 4000 }))
      : undefined;
    const atmosphere = body.atmosphere !== undefined
      ? (body.atmosphere === null ? null : optStr(body, 'atmosphere', { max: 1000 }))
      : undefined;
    const sceneSetting = body.scene_setting !== undefined
      ? (body.scene_setting === null ? null : optStr(body, 'scene_setting', { max: 4000 }))
      : undefined;

    const sets = []; const binds = [];
    if (name) { sets.push('name = ?'); binds.push(name); }
    if (description !== null && description !== undefined && body.description !== undefined) {
      sets.push('description = ?'); binds.push(description);
    }
    if (avatar) { sets.push('avatar = ?'); binds.push(avatar); }
    if (invitePolicy) { sets.push('invite_policy = ?'); binds.push(invitePolicy); }
    if (worldview !== undefined) { sets.push('worldview = ?'); binds.push(worldview); }
    if (rules !== undefined) { sets.push('rules = ?'); binds.push(rules); }
    if (atmosphere !== undefined) { sets.push('atmosphere = ?'); binds.push(atmosphere); }
    if (sceneSetting !== undefined) { sets.push('scene_setting = ?'); binds.push(sceneSetting); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), id);
    await env.DB.prepare(`UPDATE conversations SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

    const updated = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(id).first();
    return ok({ conversation: updated }, '群信息已更新');
  });

  router.delete('/api/conversations/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv, myMember } = await requireMember(env, user, id);
    if (conv.type === 'single' || conv.type === 'ai_single') {
      throw err.forbidden('私聊不可解散，请使用退出');
    }
    if (myMember.role !== 'owner') throw err.forbidden('只有群主可以解散群聊');

    await env.DB.batch([
      env.DB.prepare('DELETE FROM conversation_settings WHERE conversation_id = ?').bind(id),
      env.DB.prepare('DELETE FROM conversation_members WHERE conversation_id = ?').bind(id),
      env.DB.prepare('DELETE FROM conversation_worldbooks WHERE conversation_id = ?').bind(id),
      env.DB.prepare('UPDATE messages SET is_deleted = 1, deleted_at = ? WHERE conversation_id = ?')
        .bind(Date.now(), id),
      env.DB.prepare('UPDATE conversations SET is_archived = 1, updated_at = ? WHERE id = ?')
        .bind(Date.now(), id),
    ]);
    await writeAudit(env, { actorId: user.id, action: 'conversation.dissolve', targetType: 'conversation', targetId: id, request });
    return ok(null, '群聊已解散');
  });

  router.post('/api/conversations/:id/archive', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { conv } = await requireMember(env, user, id);
    const next = conv.is_archived ? 0 : 1;
    await env.DB.prepare('UPDATE conversations SET is_archived = ?, updated_at = ? WHERE id = ?')
      .bind(next, Date.now(), id).run();
    return ok({ is_archived: !!next }, next ? '已归档' : '已取消归档');
  });

  router.post('/api/conversations/:id/pin', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { myMember } = await requireMember(env, user, id);
    const next = myMember.is_pinned ? 0 : 1;
    await env.DB.prepare(
      `UPDATE conversation_members SET is_pinned = ?
        WHERE conversation_id = ? AND member_id = ? AND member_type = 'user'`
    ).bind(next, id, user.id).run();
    return ok({ is_pinned: !!next }, next ? '已置顶' : '已取消置顶');
  });

  router.post('/api/conversations/:id/mute', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { myMember } = await requireMember(env, user, id);
    const next = myMember.is_muted ? 0 : 1;
    await env.DB.prepare(
      `UPDATE conversation_members SET is_muted = ?
        WHERE conversation_id = ? AND member_id = ? AND member_type = 'user'`
    ).bind(next, id, user.id).run();
    return ok({ is_muted: !!next }, next ? '已静音' : '已取消静音');
  });

  router.get('/api/conversations/:id/pinned-messages', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const { results } = await env.DB.prepare(
      `SELECT id, sender_type, sender_id, sender_name_snapshot, sender_avatar_snapshot,
              content, content_type, created_at
         FROM messages
        WHERE conversation_id = ? AND is_pinned = 1 AND is_deleted = 0
        ORDER BY created_at DESC LIMIT 50`
    ).bind(id).all();
    return ok({ list: results || [] });
  });

  router.get('/api/conversations/:id/search', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);

    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) throw err.invalidParams('搜索关键词 q 不能为空');
    if (q.length > 100) throw err.tooLong('q');

    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));

    const escaped = q.replace(/[\\%_]/g, (c) => '\\' + c);
    const where = ` WHERE conversation_id = ? AND is_deleted = 0 AND content LIKE ? ESCAPE '\\'`;
    const binds = [id, `%${escaped}%`];

    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM messages${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT id, sender_type, sender_id, sender_name_snapshot, content, content_type, created_at
         FROM messages${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();

    return okPage(results || [], total, null, page * size < total);
  });

  // ===== 会话模板 =====
  router.get('/api/conversations/templates', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      'SELECT * FROM conversation_templates WHERE user_id = ? ORDER BY updated_at DESC LIMIT 50'
    ).bind(user.id).all();
    return ok({ list: results || [] });
  });

  router.post('/api/conversations/templates', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 64 });
    const data = body.data && typeof body.data === 'object' ? body.data : {};

    const id = newId('ctpl');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO conversation_templates (id, user_id, name, data, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(id, user.id, name, JSON.stringify(data), now, now).run();

    return ok({ id }, '模板已创建');
  });
}

// ===== routes/scenes.js =====
/** 场景与剧情（5 个接口） */

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

function safeArr(v) { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }

function sceneOut(row) {
  if (!row) return null;
  return { conversation_id: row.conversation_id, location: row.location ?? null,
    time_of_day: row.time_of_day ?? null, weather: row.weather ?? null,
    atmosphere: row.atmosphere ?? null, present_characters: safeArr(row.present_characters),
    description: row.description ?? null, plot_stage: row.plot_stage ?? null, updated_at: row.updated_at };
}

function strOrNull(v, max) { if (v === null) return null; if (typeof v !== 'string') throw err.invalidParams('场景字段必须是字符串或 null'); return v.slice(0, max); }

function registerSceneRoutes(router) {
  router.get('/api/conversations/:id/scene', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { results: chars } = await env.DB.prepare(
      `SELECT DISTINCT c.content_rating FROM conversation_members cm
         JOIN characters c ON c.id = cm.member_id
        WHERE cm.conversation_id = ? AND cm.member_type = 'character'`
    ).bind(id).all();
    for (const r of chars || []) {
      await ensureClearance(env, user, r.content_rating, 'conversation', id);
    }
    await requireMember(env, user, id);
    const row = await env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(id).first();
    return ok({ scene: sceneOut(row) });
  });

  router.put('/api/conversations/:id/scene', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const body = await readJSON(request);
    const prev = await env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(id).first();
    const fields = {
      location: body.location !== undefined ? strOrNull(body.location, 128) : (prev?.location ?? null),
      time_of_day: body.time_of_day !== undefined ? strOrNull(body.time_of_day, 64) : (prev?.time_of_day ?? null),
      weather: body.weather !== undefined ? strOrNull(body.weather, 64) : (prev?.weather ?? null),
      atmosphere: body.atmosphere !== undefined ? strOrNull(body.atmosphere, 256) : (prev?.atmosphere ?? null),
      description: body.description !== undefined ? strOrNull(body.description, 2000) : (prev?.description ?? null),
      plot_stage: body.plot_stage !== undefined ? strOrNull(body.plot_stage, 256) : (prev?.plot_stage ?? null),
      present_characters: prev ? prev.present_characters : '[]',
    };
    if (body.present_characters !== undefined) {
      if (!Array.isArray(body.present_characters)) throw err.invalidParams('present_characters 必须是数组');
      fields.present_characters = JSON.stringify(body.present_characters.filter((x) => typeof x === 'string').slice(0, 30));
    }
    const now = Date.now();
    if (!prev) {
      await env.DB.prepare(
        `INSERT INTO conversation_scenes (conversation_id, location, time_of_day, weather, atmosphere, present_characters, description, plot_stage, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, fields.location, fields.time_of_day, fields.weather, fields.atmosphere, fields.present_characters, fields.description, fields.plot_stage, now).run();
    } else {
      await env.DB.prepare(
        `UPDATE conversation_scenes SET location = ?, time_of_day = ?, weather = ?, atmosphere = ?, present_characters = ?, description = ?, plot_stage = ?, updated_at = ? WHERE conversation_id = ?`
      ).bind(fields.location, fields.time_of_day, fields.weather, fields.atmosphere, fields.present_characters, fields.description, fields.plot_stage, now, id).run();
      const locChanged = (fields.location || '') !== (prev.location || '');
      const timeChanged = (fields.time_of_day || '') !== (prev.time_of_day || '');
      if (locChanged || timeChanged) {
        await env.DB.prepare(
          `INSERT INTO scene_history (id, conversation_id, old_location, new_location, old_time, new_time, trigger_message_id, description, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`
        ).bind(newId('scn'), id, prev.location, fields.location, prev.time_of_day, fields.time_of_day, `手动更新场景${locChanged ? `：地点 ${prev.location || '未知'} → ${fields.location || '未知'}` : ''}`, now).run();
      }
    }
    const updated = await env.DB.prepare('SELECT * FROM conversation_scenes WHERE conversation_id = ?').bind(id).first();
    return ok({ scene: sceneOut(updated) }, '场景已更新');
  });

  router.get('/api/conversations/:id/scene/history', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));
    const total = (await env.DB.prepare('SELECT COUNT(*) AS c FROM scene_history WHERE conversation_id = ?').bind(id).first())?.c || 0;
    const { results } = await env.DB.prepare(
      'SELECT * FROM scene_history WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?'
    ).bind(id, size, (page - 1) * size).all();
    return okPage(results || [], total, null, page * size < total);
  });

  router.get('/api/conversations/:id/plot', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const url = new URL(request.url);
    const type = url.searchParams.get('type');
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '30', 10)));
    let where = ' WHERE conversation_id = ?';
    const binds = [id];
    if (type) { where += ' AND marker_type = ?'; binds.push(type.slice(0, 32)); }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM plot_markers${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT * FROM plot_markers${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    return okPage(results || [], total, null, page * size < total);
  });

  router.post('/api/conversations/:id/plot', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const body = await readJSON(request);
    const title = optStr(body, 'title', { max: 128 });
    if (!title) throw err.invalidParams('title 必填');
    const markerType = optStr(body, 'marker_type', { max: 32 }) || 'note';
    const description = optStr(body, 'description', { max: 1000 });
    const relatedMessageId = optStr(body, 'related_message_id', { max: 64 });
    if (relatedMessageId) {
      const m = await env.DB.prepare('SELECT 1 AS x FROM messages WHERE id = ? AND conversation_id = ?').bind(relatedMessageId, id).first();
      if (!m) throw err.messageNotFound();
    }
    const plotId = newId('plt');
    await env.DB.prepare(
      `INSERT INTO plot_markers (id, conversation_id, marker_type, title, description, related_message_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(plotId, id, markerType, title, description, relatedMessageId, Date.now()).run();
    const row = await env.DB.prepare('SELECT * FROM plot_markers WHERE id = ?').bind(plotId).first();
    return ok({ plot: row }, '剧情标记已添加');
  });

  // ===== POST /api/conversations/:id/scene/revert（场景回滚） =====
  router.post('/api/conversations/:id/scene/revert', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const historyId = requireStr(body, 'history_id', { max: 64 });

    const hist = await env.DB.prepare(
      'SELECT * FROM scene_history WHERE id = ? AND conversation_id = ?'
    ).bind(historyId, id).first();
    if (!hist) throw err.notFound('历史记录不存在');

    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO scene_history (id, conversation_id, old_location, new_location, old_time, new_time, trigger_message_id, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(newId('scn'), id, hist.new_location, hist.old_location,
      hist.new_time, hist.old_time, null, `回滚到之前场景`, now).run();

    await env.DB.prepare(
      `UPDATE conversation_scenes SET location = ?, time_of_day = ?, updated_at = ? WHERE conversation_id = ?`
    ).bind(hist.old_location, hist.old_time, now, id).run();

    return ok(null, '场景已回滚');
  });
}

// ===== lib/kv.js =====
/**
 * KV 缓存封装
 */

const NS = 'rl:';
const NS_LOCK = 'lock:';

function kv(env) {
  if (!env.KV) throw new Error('KV namespace 未绑定');
  return env.KV;
}

async function cacheGet(env, key) {
  return kv(env).get(key);
}

async function cacheSet(env, key, value, ttlSeconds) {
  await kv(env).put(key, String(value), { expirationTtl: ttlSeconds });
}

async function cacheDel(env, key) {
  await kv(env).delete(key);
}

async function cacheIncr(env, key, windowSeconds) {
  const cur = await kv(env).get(key);
  const next = cur === null ? 1 : parseInt(cur, 10) + 1;
  if (cur === null) {
    await kv(env).put(key, String(next), { expirationTtl: windowSeconds });
  } else {
    await kv(env).put(key, String(next));
  }
  return next;
}

async function rateLimit(env, key, max = 60, windowSeconds = 60) {
  const count = await cacheIncr(env, `${NS}${key}`, windowSeconds);
  if (count > max) {
    return { allowed: false, retryAfter: windowSeconds, count };
  }
  return { allowed: true, retryAfter: 0, count };
}

const LOGIN_MAX_FAIL = 5;
const LOGIN_LOCK_SECONDS = 900;

async function recordLoginFail(env, key) {
  const count = await cacheIncr(env, `${NS_LOCK}fail:${key}`, LOGIN_LOCK_SECONDS);
  if (count >= LOGIN_MAX_FAIL) {
    await cacheSet(env, `${NS_LOCK}locked:${key}`, '1', LOGIN_LOCK_SECONDS);
  }
  return count;
}

async function isLoginLocked(env, key) {
  return (await cacheGet(env, `${NS_LOCK}locked:${key}`)) === '1';
}

async function clearLoginFails(env, key) {
  await cacheDel(env, `${NS_LOCK}fail:${key}`);
  await cacheDel(env, `${NS_LOCK}locked:${key}`);
}


// ===== routes/auth.js =====
/**
 * 认证与账号模块（11 个接口）
 * v4.0：注册审核制度（注册后待审核，管理员通过才能登录）
 */
import {
  hashPassword, verifyPassword, sha256Hex, signJWT, verifyJWT, newId, randomHex,
} from '../lib/crypto.js';
import {
  readJSON, requireStr, requirePassword, requireDate, optStr, requireEnum,
} from '../lib/validation.js';

const lockKey = (request) =>
  `login:${request.headers.get('CF-Connecting-IP') || 'unknown'}`;

async function issueTokens(env, request, user) {
  const now = Date.now();
  const sessionId = newId('sess');
  const refreshRaw = `rt_${randomHex(32)}`;
  const refreshHash = await sha256Hex(refreshRaw);

  await env.DB.prepare(
    `INSERT INTO user_sessions
       (id, user_id, token_hash, device_info, ip, user_agent, is_active, created_at, expires_at, last_used_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
  ).bind(
    sessionId,
    user.id,
    refreshHash,
    (request.headers.get('User-Agent') || 'web').slice(0, 200),
    request.headers.get('CF-Connecting-IP') || null,
    (request.headers.get('User-Agent') || '').slice(0, 300),
    now,
    now + parseInt(env.REFRESH_EXPIRE || '2592000', 10) * 1000,
    now
  ).run();

  const access = await signJWT(
    {
      uid: user.id,
      username: user.username,
      is_admin: !!user.is_admin,
      role_level: user.role_level || 1,
      clearance: user.content_clearance,
    },
    env.JWT_SECRET,
    parseInt(env.JWT_EXPIRE || '7200', 10)
  );
  const refresh = await signJWT(
    { uid: user.id, sid: sessionId, typ: 'refresh' },
    env.JWT_SECRET,
    parseInt(env.REFRESH_EXPIRE || '2592000', 10)
  );

  return {
    access_token: access,
    refresh_token: refreshRaw,
    session_id: sessionId,
    expires_in: parseInt(env.JWT_EXPIRE || '7200', 10),
  };
}

function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    nickname: u.nickname,
    avatar: u.avatar,
    banner: u.banner ?? null,
    bio: u.bio ?? null,
    status: u.status,
    custom_status: u.custom_status ?? null,
    is_admin: !!u.is_admin,
    role_level: u.role_level || 1,
    account_status: u.account_status || 'approved',
    content_clearance: u.content_clearance,
    age_verified: !!u.age_verified,
    locale: u.locale,
    theme: u.theme,
    font_size: u.font_size,
    density: u.density,
    notification_prefs: safeJson(u.notification_prefs, {}),
    onboarding_done: !!u.onboarding_done,
    created_at: u.created_at,
    date_of_birth: u.date_of_birth,
  };
}

function safeJson(s, fallback) {
  try { return JSON.parse(s); } catch { return fallback; }
}

/** 审核状态检查：通过则返回 null，否则抛出对应错误 */
async function checkAccountStatus(user, env) {
  if (user.is_banned) {
    const until = user.ban_until || 0;
    if (until === 0 || until > Date.now()) {
      throw err.banned(user.ban_reason);
    }
    // 封禁到期自动解封
    await env.DB.prepare(
      'UPDATE users SET is_banned = 0, ban_reason = NULL, ban_until = NULL, updated_at = ? WHERE id = ?'
    ).bind(Date.now(), user.id).run();
    user.is_banned = 0;
  }

  const status = user.account_status || 'approved';
  if (status === 'pending') {
    throw new AppError(40306, '您的账号正在等待管理员审核，请耐心等待');
  }
  if (status === 'rejected') {
    const reason = user.reject_reason ? `：${user.reject_reason}` : '';
    throw new AppError(40307, `注册申请已被拒绝${reason}，可修改信息后重新提交申请`);
  }
  return true;
}

function registerAuthRoutes(router) {

  // ===== POST /api/auth/register（注册 → 待审核） =====
  router.post('/api/auth/register', async (request, env) => {
    const regFlag = await env.DB.prepare(
      "SELECT value FROM system_settings WHERE key = 'enable_registration'"
    ).first();
    if (regFlag && regFlag.value === 'false') throw err.forbidden('当前关闭注册');

    const body = await readJSON(request);
    const username = requireStr(body, 'username', { min: 3, max: 32 });
    const nickname = requireStr(body, 'nickname', { min: 1, max: 32 });
    const password = requirePassword(body);
    const dateOfBirth = requireDate(body, 'date_of_birth');
    const email = optStr(body, 'email', { max: 128 }); // 可选绑定，用于找回密码
    const applyReason = optStr(body, 'apply_reason', { max: 500 }); // 可选申请理由

    if (!/^[A-Za-z0-9_\u4e00-\u9fa5]+$/.test(username)) {
      throw err.invalidParams('用户名只能包含字母、数字、下划线或中文');
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw err.invalidParams('邮箱格式不正确');
    }

    const exists = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
    if (exists) {
      // 已被拒绝的账号允许重新提交申请
      const rejected = await env.DB.prepare(
        'SELECT id, account_status FROM users WHERE username = ?'
      ).bind(username).first();
      if (rejected && rejected.account_status === 'rejected') {
        const { hash, salt } = await hashPassword(password);
        const now = Date.now();
        await env.DB.prepare(
          `UPDATE users SET nickname = ?, password_hash = ?, password_salt = ?, password_updated_at = ?,
             date_of_birth = ?, content_clearance = ?, account_status = 'pending',
             approval_reason = ?, reject_reason = NULL, approved_by = NULL, approved_at = NULL, updated_at = ?
           WHERE id = ?`
        ).bind(nickname, hash, salt, now, dateOfBirth, clearanceByAge(dateOfBirth),
          applyReason || null, now, rejected.id).run();

        await writeAudit(env, {
          actorId: rejected.id, action: 'auth.reapply', targetType: 'user',
          targetId: rejected.id, request,
        });
        await notifyAdmins(env, username, nickname);
        return ok({
          user: { id: rejected.id, username, nickname, account_status: 'pending' },
          require_approval: true,
        }, '申请已提交，等待管理员审核');
      }
      throw err.usernameTaken();
    }

    const now = Date.now();
    const userId = newId('usr');
    const { hash, salt } = await hashPassword(password);

    // 是否需要审核（require_approval 设置，默认开启）
    const approvalFlag = await env.DB.prepare(
      "SELECT value FROM system_settings WHERE key = 'require_approval'"
    ).first();
    const requireApproval = !approvalFlag || approvalFlag.value !== 'false';
    const accountStatus = requireApproval ? 'pending' : 'approved';

    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO users
             (id, username, nickname, email, password_hash, password_salt, password_updated_at,
              date_of_birth, age_verified, content_clearance, role_level, account_status,
              approval_reason, avatar, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, ?, '👤', ?, ?)`
        ).bind(userId, username, nickname || null, email || null, hash, salt, now,
          dateOfBirth, clearanceByAge(dateOfBirth), accountStatus,
          applyReason || null, now, now),
        env.DB.prepare(
          'INSERT INTO onboarding_steps (user_id, steps_done, current_step, updated_at) VALUES (?, ?, ?, ?)'
        ).bind(userId, '[]', 'welcome', now),
      ]);
    } catch (e) {
      if (String(e?.message || e).includes('UNIQUE')) throw err.usernameTaken();
      throw err.internal();
    }

    await writeAudit(env, {
      actorId: userId, action: 'auth.register', targetType: 'user',
      targetId: userId, request, detail: { status: accountStatus },
    });

    if (requireApproval) {
      await notifyAdmins(env, username, nickname);
      return ok({
        user: { id: userId, username, nickname, account_status: 'pending' },
        require_approval: true,
      }, '注册申请已提交，等待管理员审核');
    }

    // 无需审核时直接发令牌
    const user = { id: userId, username, nickname, is_admin: 0, role_level: 1, content_clearance: clearanceByAge(dateOfBirth) };
    const tokens = await issueTokens(env, request, user);
    const full = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
    return ok({ user: publicUser(full), ...tokens, require_approval: false }, '注册成功');
  });

  // ===== POST /api/auth/login（检查审核状态） =====
  router.post('/api/auth/login', async (request, env) => {
    const ipKey = lockKey(request);
    if (await isLoginLocked(env, ipKey)) throw err.loginLimited();

    const body = await readJSON(request);
    const username = requireStr(body, 'username', { max: 64 });
    const password = requireStr(body, 'password', { max: 128 });

    const user = await env.DB.prepare(
      `SELECT id, username, nickname, password_hash, password_salt, is_admin, role_level,
              account_status, approval_reason, reject_reason, is_banned,
              ban_reason, ban_until, content_clearance, avatar, bio, status, locale, theme,
              font_size, density, notification_prefs, onboarding_done, age_verified, created_at,
              banner, custom_status, date_of_birth
         FROM users WHERE username = ?`
    ).bind(username).first();

    if (!user) {
      await recordLoginFail(env, ipKey);
      throw err.wrongPassword();
    }

    // 密码校验（先于状态检查，避免暴露账号状态给未授权者）
    const passOk = await verifyPassword(password, user.password_salt, user.password_hash);
    if (!passOk) {
      const fails = await recordLoginFail(env, ipKey);
      if (fails >= 5) throw err.loginLimited();
      throw err.wrongPassword();
    }

    // 审核状态 / 封禁检查
    await checkAccountStatus(user, env);

    await clearLoginFails(env, ipKey);
    const tokens = await issueTokens(env, request, user);
    await writeAudit(env, { actorId: user.id, action: 'auth.login', targetType: 'user', targetId: user.id, request });

    return ok({ user: publicUser(user), ...tokens }, '登录成功');
  });

  // ===== GET /api/auth/registration-status（公开：查询注册是否开启/是否需审核） =====
  router.get('/api/auth/registration-status', async (request, env) => {
    const reg = await env.DB.prepare(
      "SELECT value FROM system_settings WHERE key = 'enable_registration'"
    ).first();
    const appr = await env.DB.prepare(
      "SELECT value FROM system_settings WHERE key = 'require_approval'"
    ).first();
    return ok({
      enable_registration: !reg || reg.value !== 'false',
      require_approval: !appr || appr.value !== 'false',
    });
  });

  // ===== POST /api/auth/refresh =====
  router.post('/api/auth/refresh', async (request, env) => {
    const body = await readJSON(request);
    const refreshToken = requireStr(body, 'refresh_token', { max: 2048 });

    const { valid, payload } = await verifyJWT(refreshToken, env.JWT_SECRET);
    if (!valid || !payload || payload.typ !== 'refresh' || !payload.sid) {
      throw err.unauthorized('Refresh Token 无效');
    }

    const hash = await sha256Hex(refreshToken);
    const sess = await env.DB.prepare(
      `SELECT id, user_id, expires_at, is_active FROM user_sessions
        WHERE id = ? AND user_id = ? AND token_hash = ? AND is_active = 1`
    ).bind(payload.sid, payload.uid, hash).first();
    if (!sess) throw err.unauthorized('会话已失效');
    if (sess.expires_at < Date.now()) throw new AppError(40102, 'Refresh Token 已过期');

    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.uid).first();
    if (!user) throw err.userNotFound();

    // 审核状态检查（pending/rejected/banned 均不可刷新）
    await checkAccountStatus(user, env);

    await env.DB.prepare(
      'UPDATE user_sessions SET last_used_at = ?, expires_at = ? WHERE id = ?'
    ).bind(Date.now(), Date.now() + parseInt(env.REFRESH_EXPIRE || '2592000', 10) * 1000, sess.id).run();

    const access = await signJWT(
      {
        uid: user.id,
        username: user.username,
        is_admin: !!user.is_admin,
        role_level: user.role_level || 1,
        clearance: user.content_clearance,
      },
      env.JWT_SECRET,
      parseInt(env.JWT_EXPIRE || '7200', 10)
    );

    return ok({
      access_token: access,
      refresh_token: refreshToken,
      expires_in: parseInt(env.JWT_EXPIRE || '7200', 10),
      user: publicUser(user),
    }, '刷新成功');
  });

  // ===== POST /api/auth/logout =====
  router.post('/api/auth/logout', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const auth = request.headers.get('Authorization').replace(/^Bearer\s+/i, '');
    const { payload } = await verifyJWT(auth, env.JWT_SECRET);
    if (payload?.sid) {
      await env.DB.prepare('UPDATE user_sessions SET is_active = 0 WHERE id = ? AND user_id = ?')
        .bind(payload.sid, user.id).run();
    }
    await writeAudit(env, { actorId: user.id, action: 'auth.logout', targetType: 'user', targetId: user.id, request });
    return ok(null, '已退出登录');
  });

  // ===== POST /api/auth/logout-all =====
  router.post('/api/auth/logout-all', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    await env.DB.prepare('UPDATE user_sessions SET is_active = 0 WHERE user_id = ?')
      .bind(user.id).run();
    await writeAudit(env, { actorId: user.id, action: 'auth.logout_all', targetType: 'user', targetId: user.id, request });
    return ok(null, '已退出所有设备');
  });

  // ===== GET /api/auth/me =====
  router.get('/api/auth/me', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    return ok({ user: publicUser(user) });
  });

  // ===== PUT /api/auth/profile =====
  router.put('/api/auth/profile', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);

    const nickname = optStr(body, 'nickname', { max: 32 });
    const avatar = optStr(body, 'avatar', { max: 8 });
    const bio = optStr(body, 'bio', { max: 500 });
    const banner = body.banner === null ? null : optStr(body, 'banner', { max: 512 });
    const customStatus = optStr(body, 'custom_status', { max: 64 });
    const email = body.email !== undefined
      ? (body.email === null ? null : optStr(body, 'email', { max: 128 }))
      : null;
    const status = body.status !== undefined
      ? requireEnum(body, 'status', ['online', 'idle', 'dnd', 'offline'])
      : null;

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw err.invalidParams('邮箱格式不正确');
    }

    const sets = [];
    const binds = [];
    const push = (col, val) => { sets.push(`${col} = ?`); binds.push(val); };
    if (nickname !== null) push('nickname', nickname);
    if (avatar !== null) push('avatar', avatar);
    if (bio !== null) push('bio', bio);
    if (body.banner !== undefined) push('banner', banner);
    if (customStatus !== null) push('custom_status', customStatus);
    if (body.email !== undefined) push('email', email);
    if (status !== null) push('status', status);
    if (sets.length === 0) throw err.invalidParams('没有需要修改的字段');

    sets.push('updated_at = ?'); binds.push(Date.now(), user.id);
    await env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

    const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
    return ok({ user: publicUser(updated) }, '资料已更新');
  });

  // ===== PUT /api/auth/password =====
  router.put('/api/auth/password', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const oldPassword = requireStr(body, 'old_password', { max: 128 });
    const newPassword = requirePassword(body, 'new_password');

    const row = await env.DB.prepare('SELECT password_hash, password_salt FROM users WHERE id = ?')
      .bind(user.id).first();
    if (!row) throw err.userNotFound();

    const okPass = await verifyPassword(oldPassword, row.password_salt, row.password_hash);
    if (!okPass) throw err.wrongPassword();

    const { hash, salt } = await hashPassword(newPassword);
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        'UPDATE users SET password_hash = ?, password_salt = ?, password_updated_at = ?, updated_at = ? WHERE id = ?'
      ).bind(hash, salt, now, now, user.id),
      env.DB.prepare(
        `UPDATE user_sessions SET is_active = 0
          WHERE user_id = ? AND created_at < ? AND is_active = 1`
      ).bind(user.id, now - 1000),
    ]);
    await writeAudit(env, { actorId: user.id, action: 'auth.change_password', targetType: 'user', targetId: user.id, request });
    return ok(null, '密码已修改，其它设备已退出登录');
  });

  // ===== PUT /api/auth/preferences =====
  router.put('/api/auth/preferences', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);

    const theme = body.theme !== undefined ? requireEnum(body, 'theme', ['dark', 'light', 'auto']) : null;
    const fontSize = body.font_size !== undefined ? requireEnum(body, 'font_size', ['small', 'medium', 'large']) : null;
    const density = body.density !== undefined ? requireEnum(body, 'density', ['comfortable', 'compact']) : null;
    const locale = body.locale !== undefined
      ? requireEnum(body, 'locale', ['zh-CN', 'zh-TW', 'ja', 'ko', 'en'])
      : null;

    let notifPrefs = null;
    if (body.notification_prefs !== undefined) {
      if (typeof body.notification_prefs !== 'object' || body.notification_prefs === null) {
        throw err.invalidParams('notification_prefs 必须是对象');
      }
      notifPrefs = JSON.stringify(body.notification_prefs);
    }

    const sets = []; const binds = [];
    const push = (c, v) => { sets.push(`${c} = ?`); binds.push(v); };
    if (theme !== null) push('theme', theme);
    if (fontSize !== null) push('font_size', fontSize);
    if (density !== null) push('density', density);
    if (locale !== null) push('locale', locale);
    if (notifPrefs !== null) push('notification_prefs', notifPrefs);
    if (sets.length === 0) throw err.invalidParams('没有需要修改的偏好');

    sets.push('updated_at = ?'); binds.push(Date.now(), user.id);
    await env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
    return ok(null, '偏好已保存');
  });

  // ===== GET /api/auth/sessions =====
  router.get('/api/auth/sessions', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT id, device_info, ip, user_agent, is_active, created_at, expires_at, last_used_at
         FROM user_sessions WHERE user_id = ? AND is_active = 1
        ORDER BY last_used_at DESC LIMIT 50`
    ).bind(user.id).all();
    return ok({ list: results });
  });
}

/** 通知所有管理员有新的注册申请 */
async function notifyAdmins(env, username, nickname) {
  try {
    const { results } = await env.DB.prepare(
      "SELECT id FROM users WHERE role_level >= 2 AND account_status = 'approved' AND is_banned = 0 LIMIT 50"
    ).all();
    for (const admin of results || []) {
      await notify(env, {
        userId: admin.id,
        type: 'registration',
        title: '新的注册申请待审核',
        content: `用户 ${nickname}（${username}）提交了注册申请`,
        link: '/admin?tab=approvals',
      });
    }
  } catch {
    // 通知失败不影响注册流程
  }
}

// ===== routes/age.js =====
/**
 * 年龄验证与内容分级模块（6 个接口）
 */

function generateKey() {
  const seg = () => randomHex(2).toUpperCase();
  return `YHC-${seg()}-${seg()}-${seg()}-${seg()}`;
}

function registerAgeRoutes(router) {

  router.post('/api/auth/verify-age', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const dateOfBirth = requireStr(body, 'date_of_birth', { max: 10 });

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      throw err.invalidParams('date_of_birth 格式必须为 YYYY-MM-DD');
    }

    const age = calcAge(dateOfBirth);
    const clearance = clearanceByAge(dateOfBirth);
    const now = Date.now();

    await env.DB.prepare(
      `UPDATE users SET date_of_birth = ?, age_verified = 1,
              content_clearance = MAX(content_clearance, ?), updated_at = ?
        WHERE id = ?`
    ).bind(dateOfBirth, clearance, now, user.id).run();

    return ok({
      age,
      age_verified: true,
      content_clearance: Math.max(user.content_clearance, clearance),
      is_adult: age >= 18,
    }, age >= 18 ? '已满 18 岁，内容分级提升至 level 1' : '未满 18 岁，仅可浏览 safe 内容');
  });

  router.post('/api/auth/redeem-clearance-key', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const rawKey = requireStr(body, 'key', { max: 64 }).trim().toUpperCase();

    if (user.content_clearance < 1) {
      throw new AppError(40304, '请先完成年龄验证（满 18 岁）再兑换密钥');
    }
    if (user.content_clearance >= 2) throw err.duplicate('当前已是最高内容分级');

    const keyHash = await sha256Hex(rawKey);
    const keyRow = await env.DB.prepare(
      `SELECT id, max_uses, used_count, is_active, expires_at
         FROM admin_clearance_keys WHERE key_hash = ?`
    ).bind(keyHash).first();

    if (!keyRow || !keyRow.is_active) throw err.notFound('密钥无效或已禁用');
    if (keyRow.expires_at && keyRow.expires_at < Date.now()) throw err.notFound('密钥已过期');
    if (keyRow.max_uses > 0 && keyRow.used_count >= keyRow.max_uses) throw err.duplicate('密钥使用次数已达上限');
    if (keyRow.used_count > 0) {
      const upd = await env.DB.prepare(
        `UPDATE admin_clearance_keys SET used_count = used_count + 1
          WHERE id = ? AND (max_uses = 0 OR used_count < max_uses)`
      ).bind(keyRow.id).run();
      if (!upd.meta?.changes) throw err.duplicate('密钥使用次数已达上限');
    } else {
      await env.DB.prepare('UPDATE admin_clearance_keys SET used_count = used_count + 1 WHERE id = ?')
        .bind(keyRow.id).run();
    }

    const now = Date.now();
    await env.DB.prepare(
      `UPDATE users SET content_clearance = 2, clearance_key_id = ?, updated_at = ? WHERE id = ?`
    ).bind(keyRow.id, now, user.id).run();

    await writeAudit(env, {
      actorId: user.id, action: 'auth.redeem_clearance',
      targetType: 'clearance_key', targetId: keyRow.id, request,
    });

    return ok({ content_clearance: 2 }, '兑换成功，已解锁全部内容分级');
  });

  router.get('/api/content/filter-status', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const age = calcAge(user.date_of_birth);
    return ok({
      content_clearance: user.content_clearance,
      age,
      age_verified: !!user.age_verified,
      allowed_ratings: user.content_clearance >= 2
        ? ['safe', 'mild', 'mature', 'explicit']
        : user.content_clearance === 1 ? ['safe', 'mild'] : ['safe'],
    });
  });

  router.get('/api/admin/clearance-keys', async (request, env, ctx) => {
    await requireAdmin(request, env, ctx);
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));
    const offset = (page - 1) * size;

    const totalRow = await env.DB.prepare('SELECT COUNT(*) AS c FROM admin_clearance_keys').first();
    const { results } = await env.DB.prepare(
      `SELECT id, key_masked, note, max_uses, used_count, is_active, expires_at, created_by, created_at
         FROM admin_clearance_keys ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).bind(size, offset).all();

    return okPage(results, totalRow?.c || 0, null, offset + results.length < (totalRow?.c || 0));
  });

  router.post('/api/admin/clearance-keys', async (request, env, ctx) => {
    const admin = await requireAdmin(request, env, ctx);
    const body = await readJSON(request);

    const note = body.note ? String(body.note).slice(0, 200) : null;
    const maxUses = typeof body.max_uses === 'number' && Number.isInteger(body.max_uses) && body.max_uses >= 0
      ? body.max_uses : 0;
    const expiresAt = typeof body.expires_in_days === 'number' && body.expires_in_days > 0
      ? Date.now() + body.expires_in_days * 86400000 : null;

    const rawKey = generateKey();
    const keyHash = await sha256Hex(rawKey);
    const keyId = newId('key');
    const now = Date.now();
    const masked = `${rawKey.slice(0, 8)}****-****-${rawKey.slice(-4)}`;

    await env.DB.prepare(
      `INSERT INTO admin_clearance_keys
         (id, key_hash, key_masked, note, max_uses, used_count, is_active, expires_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`
    ).bind(keyId, keyHash, masked, note, maxUses, expiresAt, admin.id, now).run();

    await writeAudit(env, {
      actorId: admin.id, action: 'admin.create_clearance_key',
      targetType: 'clearance_key', targetId: keyId, detail: { max_uses: maxUses }, request,
    });

    return ok({
      id: keyId,
      key: rawKey,
      key_masked: masked,
      note,
      max_uses: maxUses,
      expires_at: expiresAt,
    }, '密钥创建成功，明文仅显示一次，请妥善保存');
  });

  router.delete('/api/admin/clearance-keys/:id', async (request, env, ctx) => {
    const admin = await requireAdmin(request, env, ctx);
    const id = param(request, 'id');

    const row = await env.DB.prepare('SELECT id, is_active FROM admin_clearance_keys WHERE id = ?')
      .bind(id).first();
    if (!row) throw err.notFound('密钥不存在');
    if (!row.is_active) throw err.duplicate('密钥已处于禁用状态');

    await env.DB.prepare('UPDATE admin_clearance_keys SET is_active = 0 WHERE id = ?').bind(id).run();
    await writeAudit(env, {
      actorId: admin.id, action: 'admin.disable_clearance_key',
      targetType: 'clearance_key', targetId: id, request,
    });
    return ok(null, '密钥已禁用');
  });
}


// ===== routes/characters.js =====
/**
 * 角色管理模块（14 个接口）
 */
import {
  readJSON, requireStr, optStr, requireInt, requireEnum, param,
} from '../lib/validation.js';

const VISIBILITIES = ['private', 'unlisted', 'public'];
const RATING_LEVEL = { safe: 0, mild: 1, mature: 2, explicit: 2 };

function j(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

function charOut(row, extra = {}) {
  return {
    id: row.id,
    creator_id: row.creator_id,
    name: row.name,
    avatar: row.avatar,
    cover: row.cover ?? null,
    desc: row.desc ?? null,
    personality: row.personality ?? null,
    scenario: row.scenario ?? null,
    greeting: row.greeting ?? null,
    alternate_greetings: j(row.alternate_greetings, []),
    style: row.style ?? null,
    example: row.example ?? null,
    system_prompt: row.system_prompt ?? null,
    post_instructions: row.post_instructions ?? null,
        worldview: row.worldview ?? null,
    personality_detail: row.personality_detail ?? null,
    background_story: row.background_story ?? null,
    relationship_to_user: row.relationship_to_user ?? null,
    appearance_detail: row.appearance_detail ?? null,
    abilities: row.abilities ?? null,
    taboos: row.taboos ?? null,
    bound_api_config_id: row.bound_api_config_id ?? null,
    bound_model: row.bound_model ?? null,
    bound_params: j(row.bound_params, null),
    tags: j(row.tags, []),
    category: row.category ?? null,
    content_rating: row.content_rating,
    content_tags: j(row.content_tags, []),
    visibility: row.visibility,
    version: row.version,
    forked_from: row.forked_from ?? null,
    usage_count: row.usage_count,
    message_count: row.message_count,
    favorite_count: row.favorite_count,
    like_count: row.like_count,
    is_featured: !!row.is_featured,
    is_archived: !!row.is_archived,
    created_at: row.created_at,
    updated_at: row.updated_at,
    ...extra,
  };
}

async function getCharOr404(env, id) {
  const row = await env.DB.prepare('SELECT * FROM characters WHERE id = ?').bind(id).first();
  if (!row) throw err.characterNotFound();
  return row;
}

function assertOwner(row, user) {
  if (row.creator_id !== user.id && !user.is_admin) throw err.forbidden('只有创建者可以操作该角色');
}

async function snapshotVersion(env, row, changedBy, note) {
  const { id, ...rest } = row;
  await env.DB.prepare(
    `INSERT INTO character_versions (id, character_id, version, snapshot, changed_by, change_note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind(newId('ver'), row.id, row.version, JSON.stringify(rest), changedBy, note || null, Date.now()).run();
}

function registerCharacterRoutes(router) {

  router.post('/api/characters', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);

    const name = requireStr(body, 'name', { min: 1, max: 64 });
    const rating = requireEnum(body, 'content_rating', RATING_ORDER);

    if ((RATING_LEVEL[rating] ?? 0) > user.content_clearance) {
      throw new AppError(40304,
        `内容分级不足：${rating} 需要更高权限，请先完成年龄验证或兑换密钥`);
    }

    const desc = optStr(body, 'desc', { max: 4000 });
    if (desc) {
      const f = await filterContent(env, desc, {
      userClearance: user.content_clearance || 0,
      userId: user.id,
    });
      body.desc = f.text;
    }

    const now = Date.now();
    const id = newId('chr');

    const fields = {
      id,
      creator_id: user.id,
      name,
      avatar: optStr(body, 'avatar', { max: 8 }) || '🎭',
      cover: optStr(body, 'cover', { max: 512 }),
      desc: optStr(body, 'desc', { max: 4000 }),
      personality: optStr(body, 'personality', { max: 4000 }),
      scenario: optStr(body, 'scenario', { max: 8000 }),
      greeting: optStr(body, 'greeting', { max: 8000 }),
      alternate_greetings: JSON.stringify(safeArr(body.alternate_greetings, 10)),
      style: optStr(body, 'style', { max: 2000 }),
      example: optStr(body, 'example', { max: 8000 }),
      system_prompt: optStr(body, 'system_prompt', { max: 8000 }),
      post_instructions: optStr(body, 'post_instructions', { max: 4000 }),
      tags: JSON.stringify(safeArr(body.tags, 20)),
      category: optStr(body, 'category', { max: 32 }),
      content_rating: rating,
      content_tags: JSON.stringify(safeArr(body.content_tags, 20)),
      visibility: body.visibility !== undefined
        ? requireEnum(body, 'visibility', VISIBILITIES) : 'private',
      version: 1,
      created_at: now,
      updated_at: now,
    };

    const cols = Object.keys(fields);
    await env.DB.prepare(
      `INSERT INTO characters (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`
    ).bind(...cols.map((c) => fields[c])).run();

    const tagRows = j(fields.tags, []);
    if (tagRows.length) {
      await env.DB.batch(tagRows.map((t) =>
        env.DB.prepare('INSERT OR IGNORE INTO character_tags (character_id, tag) VALUES (?, ?)')
          .bind(id, t)));
    }

    await writeAudit(env, { actorId: user.id, action: 'character.create', targetType: 'character', targetId: id, request });
    return ok({ character: charOut(fields) }, '角色创建成功');
  });

  router.get('/api/characters', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const page = pageNum(url), size = pageSize(url);
    const keyword = url.searchParams.get('keyword')?.trim() || null;
    const rating = url.searchParams.get('content_rating') || null;
    const archived = url.searchParams.get('archived') === '1';

    let where = ' WHERE creator_id = ? AND is_archived = ?';
    const binds = [user.id, archived ? 1 : 0];
    if (keyword) { where += ' AND name LIKE ?'; binds.push(`%${keyword}%`); }
    if (rating && RATING_ORDER.includes(rating)) { where += ' AND content_rating = ?'; binds.push(rating); }

    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM characters${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT * FROM characters${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();

    return okPage(results.map((r) => charOut(r)), total, null, page * size < total);
  });

  router.get('/api/characters/public', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const page = pageNum(url), size = pageSize(url);
    const category = url.searchParams.get('category')?.trim() || null;
    const tag = url.searchParams.get('tag')?.trim() || null;
    const keyword = url.searchParams.get('keyword')?.trim() || null;
    const sort = url.searchParams.get('sort') === 'new' ? 'created_at DESC' : 'usage_count DESC';

    const cf = clearanceFilterSql(user.content_clearance);
    let where = ` WHERE visibility = 'public' AND is_archived = 0${cf.sql}`;
    const binds = [...cf.params];
    if (category) { where += ' AND category = ?'; binds.push(category); }
    if (keyword) { where += ' AND name LIKE ?'; binds.push(`%${keyword}%`); }
    if (tag) {
      where += ' AND id IN (SELECT character_id FROM character_tags WHERE tag = ?)';
      binds.push(tag);
    }

    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM characters${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT * FROM characters${where} ORDER BY is_featured DESC, ${sort} LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();

    return okPage(results.map((r) => charOut(r)), total, null, page * size < total);
  });

  router.get('/api/characters/favorites', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const page = pageNum(url), size = pageSize(url);

    const cf = clearanceFilterSql(user.content_clearance);
    const base = ` FROM character_favorites f JOIN characters c ON c.id = f.character_id
                  WHERE f.user_id = ? AND c.is_archived = 0${cf.sql}`;
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c${base}`).bind(user.id, ...cf.params).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT c.*${base} ORDER BY f.created_at DESC LIMIT ? OFFSET ?`
    ).bind(user.id, ...cf.params, size, (page - 1) * size).all();

    return okPage(results.map((r) => charOut(r)), total, null, page * size < total);
  });

  router.get('/api/characters/tags', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const { results } = await env.DB.prepare(
      `SELECT tag, COUNT(*) AS count FROM character_tags GROUP BY tag ORDER BY count DESC LIMIT 100`
    ).all();
    return ok({ list: results || [] });
  });

  router.get('/api/characters/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getCharOr404(env, id);

    const isOwner = row.creator_id === user.id;
    if (row.visibility === 'private' && !isOwner && !user.is_admin) {
      throw err.forbidden('该角色未公开');
    }

    await ensureClearance(env, user, row.content_rating, 'character', id);

    const [fav, like, review] = await Promise.all([
      env.DB.prepare('SELECT 1 AS x FROM character_favorites WHERE user_id = ? AND character_id = ?')
        .bind(user.id, id).first(),
      env.DB.prepare('SELECT 1 AS x FROM character_likes WHERE user_id = ? AND character_id = ?')
        .bind(user.id, id).first(),
      env.DB.prepare(
        `SELECT rating, content FROM character_reviews
          WHERE character_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1`
      ).bind(id, user.id).first(),
    ]);

    return ok({
      character: charOut(row, {
        is_favorite: !!fav,
        is_liked: !!like,
        my_review: review || null,
        is_owner: isOwner,
      }),
    });
  });

  router.put('/api/characters/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getCharOr404(env, id);
    assertOwner(row, user);

    const body = await readJSON(request);

    if (body.content_rating !== undefined) {
      const rating = requireEnum(body, 'content_rating', RATING_ORDER);
      if ((RATING_LEVEL[rating] ?? 0) > user.content_clearance) {
        throw new AppError(40304, `内容分级不足：无法设置为 ${rating}`);
      }
      row.content_rating = rating;
    }

    await snapshotVersion(env, row, user.id, optStr(body, 'change_note', { max: 200 }));

    const updatable = {
      name: optStr(body, 'name', { max: 64 }),
      avatar: optStr(body, 'avatar', { max: 8 }),
      cover: optStr(body, 'cover', { max: 512 }),
      desc: optStr(body, 'desc', { max: 4000 }),
      personality: optStr(body, 'personality', { max: 4000 }),
      scenario: optStr(body, 'scenario', { max: 8000 }),
      greeting: optStr(body, 'greeting', { max: 8000 }),
      style: optStr(body, 'style', { max: 2000 }),
      example: optStr(body, 'example', { max: 8000 }),
      system_prompt: optStr(body, 'system_prompt', { max: 8000 }),
      post_instructions: optStr(body, 'post_instructions', { max: 4000 }),
      category: optStr(body, 'category', { max: 32 }),
      content_rating: row.content_rating,
      visibility: body.visibility !== undefined ? requireEnum(body, 'visibility', VISIBILITIES) : null,
      is_archived: body.is_archived !== undefined ? (body.is_archived ? 1 : 0) : null,
    };

    const sets = [];
    const binds = [];
    for (const [k, v] of Object.entries(updatable)) {
      if (v !== null && v !== undefined) { sets.push(`${k} = ?`); binds.push(v); }
    }
    if (body.tags !== undefined) {
      const tags = safeArr(body.tags, 20);
      sets.push('tags = ?'); binds.push(JSON.stringify(tags));
      await env.DB.prepare('DELETE FROM character_tags WHERE character_id = ?').bind(id).run();
      if (tags.length) {
        await env.DB.batch(tags.map((t) =>
          env.DB.prepare('INSERT OR IGNORE INTO character_tags (character_id, tag) VALUES (?, ?)').bind(id, t)));
      }
    }
    if (body.alternate_greetings !== undefined) {
      sets.push('alternate_greetings = ?');
      binds.push(JSON.stringify(safeArr(body.alternate_greetings, 10)));
    }
    if (body.content_tags !== undefined) {
      sets.push('content_tags = ?');
      binds.push(JSON.stringify(safeArr(body.content_tags, 20)));
    }
    if (sets.length === 0) throw err.invalidParams('没有需要修改的字段');

    sets.push('version = version + 1', 'updated_at = ?');
    binds.push(Date.now(), id);
    await env.DB.prepare(`UPDATE characters SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

    const updated = await getCharOr404(env, id);
    await writeAudit(env, { actorId: user.id, action: 'character.update', targetType: 'character', targetId: id, request });
    return ok({ character: charOut(updated) }, '角色已更新');
  });

  router.delete('/api/characters/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getCharOr404(env, id);
    assertOwner(row, user);

    await env.DB.batch([
      env.DB.prepare('DELETE FROM character_tags WHERE character_id = ?').bind(id),
      env.DB.prepare('DELETE FROM character_favorites WHERE character_id = ?').bind(id),
      env.DB.prepare('DELETE FROM character_likes WHERE character_id = ?').bind(id),
      env.DB.prepare('DELETE FROM character_reviews WHERE character_id = ?').bind(id),
      env.DB.prepare('DELETE FROM character_versions WHERE character_id = ?').bind(id),
      env.DB.prepare('DELETE FROM characters WHERE id = ?').bind(id),
    ]);
    await writeAudit(env, { actorId: user.id, action: 'character.delete', targetType: 'character', targetId: id, request });
    return ok(null, '角色已删除');
  });

  router.post('/api/characters/:id/clone', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getCharOr404(env, id);
    await ensureClearance(env, user, row.content_rating, 'character', id);

    const now = Date.now();
    const newCharId = newId('chr');
    await env.DB.prepare(
      `INSERT INTO characters
         (id, creator_id, name, avatar, cover, desc, personality, scenario, greeting,
          alternate_greetings, style, example, system_prompt, post_instructions,
          tags, category, content_rating, content_tags, visibility, version, forked_from,
          created_at, updated_at)
       SELECT ?, ?, name, avatar, cover, desc, personality, scenario, greeting,
              alternate_greetings, style, example, system_prompt, post_instructions,
              tags, category, content_rating, content_tags, 'private', 1, ?, ?, ?
         FROM characters WHERE id = ?`
    ).bind(newCharId, user.id, id, now, now, id).run();

    const tags = await env.DB.prepare('SELECT tag FROM character_tags WHERE character_id = ?').bind(id).all();
    if (tags.results?.length) {
      await env.DB.batch(tags.results.map((t) =>
        env.DB.prepare('INSERT OR IGNORE INTO character_tags (character_id, tag) VALUES (?, ?)').bind(newCharId, t.tag)));
    }

    const created = await getCharOr404(env, newCharId);
    return ok({ character: charOut(created) }, '克隆成功，已保存为私有角色');
  });

  router.post('/api/characters/:id/favorite', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getCharOr404(env, id);
    await ensureClearance(env, user, row.content_rating, 'character', id);

    const exist = await env.DB.prepare(
      'SELECT 1 AS x FROM character_favorites WHERE user_id = ? AND character_id = ?'
    ).bind(user.id, id).first();

    if (exist) {
      await env.DB.prepare('DELETE FROM character_favorites WHERE user_id = ? AND character_id = ?')
        .bind(user.id, id).run();
      await env.DB.prepare('UPDATE characters SET favorite_count = MAX(0, favorite_count - 1) WHERE id = ?')
        .bind(id).run();
      return ok({ is_favorite: false, favorite_count: Math.max(0, row.favorite_count - 1) }, '已取消收藏');
    }
    await env.DB.batch([
      env.DB.prepare('INSERT INTO character_favorites (user_id, character_id, created_at) VALUES (?, ?, ?)')
        .bind(user.id, id, Date.now()),
      env.DB.prepare('UPDATE characters SET favorite_count = favorite_count + 1 WHERE id = ?').bind(id),
    ]);
    return ok({ is_favorite: true, favorite_count: row.favorite_count + 1 }, '已收藏');
  });

  router.post('/api/characters/:id/like', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getCharOr404(env, id);
    await ensureClearance(env, user, row.content_rating, 'character', id);

    const exist = await env.DB.prepare(
      'SELECT 1 AS x FROM character_likes WHERE user_id = ? AND character_id = ?'
    ).bind(user.id, id).first();

    if (exist) {
      await env.DB.prepare('DELETE FROM character_likes WHERE user_id = ? AND character_id = ?')
        .bind(user.id, id).run();
      await env.DB.prepare('UPDATE characters SET like_count = MAX(0, like_count - 1) WHERE id = ?').bind(id).run();
      return ok({ is_liked: false, like_count: Math.max(0, row.like_count - 1) }, '已取消点赞');
    }
    await env.DB.batch([
      env.DB.prepare('INSERT INTO character_likes (user_id, character_id, created_at) VALUES (?, ?, ?)')
        .bind(user.id, id, Date.now()),
      env.DB.prepare('UPDATE characters SET like_count = like_count + 1 WHERE id = ?').bind(id),
    ]);
    return ok({ is_liked: true, like_count: row.like_count + 1 }, '已点赞');
  });

  router.post('/api/characters/:id/review', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getCharOr404(env, id);
    await ensureClearance(env, user, row.content_rating, 'character', id);

    const body = await readJSON(request);
    const rating = requireInt(body, 'rating', { min: 1, max: 5 });
    const content = optStr(body, 'content', { max: 2000 });
    const now = Date.now();

    const exist = await env.DB.prepare(
      'SELECT id FROM character_reviews WHERE character_id = ? AND user_id = ?'
    ).bind(id, user.id).first();

    if (exist) {
      await env.DB.prepare(
        'UPDATE character_reviews SET rating = ?, content = ?, updated_at = ? WHERE id = ?'
      ).bind(rating, content, now, exist.id).run();
      return ok({ review_id: exist.id, rating, content }, '评价已更新');
    }
    const reviewId = newId('rev');
    await env.DB.prepare(
      `INSERT INTO character_reviews (id, character_id, user_id, rating, content, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(reviewId, id, user.id, rating, content, now, now).run();
    return ok({ review_id: reviewId, rating, content }, '评价已提交');
  });

  router.get('/api/characters/:id/versions', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getCharOr404(env, id);
    assertOwner(row, user);

    const { results } = await env.DB.prepare(
      `SELECT id, version, changed_by, change_note, created_at
         FROM character_versions WHERE character_id = ? ORDER BY version DESC LIMIT 50`
    ).bind(id).all();
    return ok({ list: results || [], current_version: row.version });
  });

  router.post('/api/characters/:id/rollback/:ver', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const ver = parseInt(param(request, 'ver'), 10);
    if (!Number.isInteger(ver) || ver < 1) throw err.invalidParams('版本号必须是正整数');

    const row = await getCharOr404(env, id);
    assertOwner(row, user);

    const snapRow = await env.DB.prepare(
      'SELECT snapshot FROM character_versions WHERE character_id = ? AND version = ?'
    ).bind(id, ver).first();
    if (!snapRow) throw err.notFound(`版本 ${ver} 不存在`);

    let snap;
    try { snap = JSON.parse(snapRow.snapshot); }
    catch { throw err.internal('版本快照数据损坏'); }

    await snapshotVersion(env, row, user.id, `回滚至 v${ver} 前的自动备份`);

    const cols = ['name', 'avatar', 'cover', 'desc', 'personality', 'scenario', 'greeting',
      'alternate_greetings', 'style', 'example', 'system_prompt', 'post_instructions',
      'tags', 'category', 'content_rating', 'content_tags'];
    const sets = cols.filter((c) => snap[c] !== undefined);
    if (sets.length === 0) throw err.internal('版本快照缺少可恢复字段');

    await env.DB.prepare(
      `UPDATE characters SET ${sets.map((c) => `${c} = ?`).join(', ')},
              version = version + 1, updated_at = ? WHERE id = ?`
    ).bind(...sets.map((c) => snap[c]), Date.now(), id).run();

    const updated = await getCharOr404(env, id);
    await writeAudit(env, { actorId: user.id, action: 'character.rollback', targetType: 'character', targetId: id, detail: { to: ver }, request });
    return ok({ character: charOut(updated) }, `已回滚至版本 ${ver}`);
  });
}

function pageNum(url) {
  const n = parseInt(url.searchParams.get('page') || '1', 10);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function pageSize(url) {
  const n = parseInt(url.searchParams.get('size') || '20', 10);
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : 20;
}

function safeArr(v, max) {
  if (!Array.isArray(v)) return [];
  return v.filter((x) => typeof x === 'string' && x.trim())
    .map((x) => x.trim().slice(0, 64)).slice(0, max);

  // ===== GET /api/characters/:id/binding（查看模型绑定） =====
  router.get('/api/characters/:id/binding', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await getCharOr404(env, id);
    const summary = await getCharacterBindingSummary(env, id);
    return ok({ binding: summary });
  });

  // ===== PUT /api/characters/:id/binding（设置模型绑定） =====
  router.put('/api/characters/:id/binding', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const char = await getCharOr404(env, id);
    if (char.creator_id !== user.id) throw err.forbidden('只能修改自己创建的角色');

    const body = await readJSON(request);
    const sets = []; const binds = [];

    if (body.bound_api_config_id !== undefined) {
      if (body.bound_api_config_id === null || body.bound_api_config_id === '') {
        sets.push('bound_api_config_id = NULL'); 
      } else {
        const cfg = await env.DB.prepare(
          'SELECT id FROM api_configs WHERE id = ? AND user_id = ?'
        ).bind(body.bound_api_config_id, user.id).first();
        if (!cfg) throw err.invalidParams('API 配置不存在或不属于你');
        sets.push('bound_api_config_id = ?'); binds.push(body.bound_api_config_id);
      }
    }
    if (body.bound_model !== undefined) {
      if (body.bound_model === null || body.bound_model === '') {
        sets.push('bound_model = NULL');
      } else {
        sets.push('bound_model = ?'); binds.push(String(body.bound_model).slice(0, 128));
      }
    }
    if (body.bound_params !== undefined) {
      if (body.bound_params === null) {
        sets.push('bound_params = NULL');
      } else {
        if (typeof body.bound_params !== 'object' || Array.isArray(body.bound_params)) {
          throw err.invalidParams('bound_params 必须是对象');
        }
        const cleaned = {};
        const allowed = ['temperature', 'top_p', 'top_k', 'frequency_penalty',
          'presence_penalty', 'repetition_penalty', 'min_p', 'max_tokens', 'stop_sequences'];
        for (const k of allowed) {
          if (body.bound_params[k] !== undefined && body.bound_params[k] !== null) {
            cleaned[k] = body.bound_params[k];
          }
        }
        sets.push('bound_params = ?'); binds.push(JSON.stringify(cleaned));
      }
    }

    if (!sets.length) throw err.invalidParams('没有需要修改的绑定');
    sets.push('updated_at = ?'); binds.push(Date.now(), id);
    await env.DB.prepare(`UPDATE characters SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();

    await writeAudit(env, {
      actorId: user.id, action: 'character.update_binding',
      targetType: 'character', targetId: id, detail: body, request,
    });
    const summary = await getCharacterBindingSummary(env, id);
    return ok({ binding: summary }, '模型绑定已更新');
  });

  // ===== GET /api/characters/:id/model-info（会话中显示各角色当前模型） =====
  router.get('/api/characters/:id/model-info', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const char = await getCharOr404(env, id);
    const summary = await getCharacterBindingSummary(env, id);
    return ok({
      character_id: char.id,
      character_name: char.name,
      binding: summary,
      effective_model: char.bound_model || null,
      has_custom_binding: !!(char.bound_api_config_id || char.bound_model || char.bound_params),
    });
  });
}


// ===== routes/characterEx.js =====
/**
 * 角色深度体验路由 v5.1
 * A1 心情系统 / A2 主动行为 / A3 内心独白 / A4 成长系统 / A5 记忆图谱
 * A6 立绘状态 / A7 关系图谱 / A8 时间系统 / A9 天气联动 / A10 语音匹配
 */

function jSafe(v, fallback) {
  try { const x = JSON.parse(v); return x === null ? fallback : x; }
  catch { return fallback; }
}

// 心情枚举
const MOODS = ['happy', 'calm', 'down', 'angry', 'shy', 'alert', 'sad', 'excited'];

async function requireCharOwner(env, user, charId) {
  const char = await env.DB.prepare(
    'SELECT * FROM characters WHERE id = ? AND is_archived = 0'
  ).bind(charId).first();
  if (!char) throw err.characterNotFound();
  if (char.creator_id !== user.id && user.role_level < 3) {
    throw err.forbidden('只有角色创建者可以修改');
  }
  return char;
}

// ========== A1 角色心情系统 ==========
function registerMoodRoutes(router) {

  // GET /api/characters/:id/mood - 获取当前心情与历史曲线
  router.get('/api/characters/:id/mood', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const char = await env.DB.prepare(
      'SELECT id, creator_id FROM characters WHERE id = ? AND is_archived = 0'
    ).bind(id).first();
    if (!char) throw err.characterNotFound();

    const current = await env.DB.prepare(
      'SELECT * FROM character_moods WHERE character_id = ? ORDER BY updated_at DESC LIMIT 1'
    ).bind(id).first();

    const { results: history } = await env.DB.prepare(
      `SELECT mood, intensity, note, created_at FROM character_moods
        WHERE character_id = ? ORDER BY created_at DESC LIMIT 50`
    ).bind(id).all();

    return ok({
      current: current ? {
        mood: current.mood, intensity: current.intensity,
        note: current.note, updated_at: current.updated_at,
      } : { mood: 'calm', intensity: 5, note: null, updated_at: null },
      history: (history || []).reverse(),
      moods: MOODS,
    });
  });

  // PUT /api/characters/:id/mood - 更新心情（角色设置或 AI 触发）
  router.put('/api/characters/:id/mood', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireCharOwner(env, user, id);

    const body = await readJSON(request);
    const mood = requireEnum(body, 'mood', MOODS);
    const intensity = body.intensity !== undefined
      ? Math.max(1, Math.min(10, requireInt(body, 'intensity'))) : 5;
    const note = optStr(body, 'note', { max: 200 });

    const now = Date.now();
    const existing = await env.DB.prepare(
      'SELECT id FROM character_moods WHERE character_id = ? ORDER BY updated_at DESC LIMIT 1'
    ).bind(id).first();

    if (existing) {
      await env.DB.prepare(
        'UPDATE character_moods SET mood = ?, intensity = ?, note = ?, updated_at = ? WHERE id = ?'
      ).bind(mood, intensity, note, now, existing.id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO character_moods (id, character_id, mood, intensity, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(newId('mood'), id, mood, intensity, note, now, now).run();
    }

    return ok({ mood, intensity, note, updated_at: now }, '心情已更新');
  });

  // POST /api/characters/:id/mood/log - 记录心情变化（AI 回复时调用）
  router.post('/api/characters/:id/mood/log', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const mood = requireEnum(body, 'mood', MOODS);
    const intensity = body.intensity !== undefined ? Math.max(1, Math.min(10, body.intensity)) : 5;
    const note = optStr(body, 'note', { max: 200 });
    const now = Date.now();

    // 追加历史
    await env.DB.prepare(
      `INSERT INTO character_moods (id, character_id, mood, intensity, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(newId('mood'), id, mood, intensity, note, now, now).run();

    return ok({ mood, intensity }, '心情已记录');
  });
}

// ========== A2 角色主动行为 ==========
function registerProactiveRoutes(router) {

  // GET /api/characters/:id/proactive - 获取主动消息设置
  router.get('/api/characters/:id/proactive', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const char = await env.DB.prepare('SELECT * FROM characters WHERE id = ?').bind(id).first();
    if (!char) throw err.characterNotFound();

    const settings = await env.DB.prepare(
      'SELECT * FROM character_proactive WHERE character_id = ? AND user_id = ?'
    ).bind(id, user.id).first();

    return ok({
      enabled: settings ? !!settings.enabled : false,
      interval_hours: settings?.interval_hours || 24,
      messages: jSafe(settings?.templates, []),
      last_sent_at: settings?.last_sent_at || null,
      next_due: settings?.last_sent_at
        ? settings.last_sent_at + (settings.interval_hours || 24) * 3600000 : null,
    });
  });

  // PUT /api/characters/:id/proactive - 设置主动消息
  router.put('/api/characters/:id/proactive', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireCharOwner(env, user, id);

    const body = await readJSON(request);
    const enabled = !!body.enabled;
    const intervalHours = body.interval_hours !== undefined
      ? Math.max(1, Math.min(168, body.interval_hours)) : 24;
    const messages = Array.isArray(body.messages)
      ? body.messages.filter((m) => typeof m === 'string' && m.trim()).slice(0, 20) : [];

    const now = Date.now();
    const existing = await env.DB.prepare(
      'SELECT id FROM character_proactive WHERE character_id = ? AND user_id = ?'
    ).bind(id, user.id).first();

    if (existing) {
      await env.DB.prepare(
        `UPDATE character_proactive SET enabled = ?, interval_hours = ?, templates = ?, updated_at = ? WHERE id = ?`
      ).bind(enabled ? 1 : 0, intervalHours, JSON.stringify(messages), now, existing.id).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO character_proactive (id, character_id, user_id, enabled, interval_hours, templates, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(newId('pro'), id, user.id, enabled ? 1 : 0, intervalHours, JSON.stringify(messages), now, now).run();
    }

    return ok({ enabled, interval_hours: intervalHours, messages }, '主动消息设置已更新');
  });

  // GET /api/proactive/due - 获取到期的主动消息（登录时调用）
  router.get('/api/proactive/due', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const now = Date.now();

    const { results } = await env.DB.prepare(
      `SELECT p.*, c.name AS char_name, c.avatar AS char_avatar
         FROM character_proactive p JOIN characters c ON c.id = p.character_id
        WHERE p.user_id = ? AND p.enabled = 1
          AND (p.last_sent_at IS NULL OR p.last_sent_at + p.interval_hours * 3600000 <= ?)
        ORDER BY p.last_sent_at ASC NULLS FIRST LIMIT 5`
    ).bind(user.id, now).all();

    const due = [];
    for (const row of results || []) {
      const templates = jSafe(row.templates, []);
      const msg = templates.length
        ? templates[Math.floor(Math.random() * templates.length)]
        : `你已经${Math.floor((now - (row.last_sent_at || now - 86400000)) / 3600000)}小时没来了，我很想你。`;
      due.push({
        character_id: row.character_id,
        char_name: row.char_name,
        char_avatar: row.char_avatar,
        message: msg,
      });
    }
    return ok({ due });
  });

  // POST /api/proactive/:characterId/sent - 标记已发送
  router.post('/api/proactive/:characterId/sent', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const cid = param(request, 'characterId');
    await env.DB.prepare(
      `UPDATE character_proactive SET last_sent_at = ?, updated_at = ?
        WHERE character_id = ? AND user_id = ?`
    ).bind(Date.now(), Date.now(), cid, user.id).run();
    return ok(null, '已标记');
  });
}

// ========== A3/A4 内心独白 + 成长系统 ==========
function registerGrowthRoutes(router) {

  // GET /api/characters/:id/growth - 成长数据
  router.get('/api/characters/:id/growth', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const char = await env.DB.prepare('SELECT * FROM characters WHERE id = ?').bind(id).first();
    if (!char) throw err.characterNotFound();

    const meta = jSafe(char.metadata, {});
    const exp = meta.experience || 0;
    const level = Math.floor(Math.sqrt(exp / 100)) + 1;
    const currentLevelExp = (level - 1) * (level - 1) * 100;
    const nextLevelExp = level * level * 100;

    // 解锁的侧面
    const unlocked = meta.unlocked_facets || [];
    const facets = [
      { id: 'gentle', name: '温柔', required_level: 2 },
      { id: 'playful', name: '调皮', required_level: 3 },
      { id: 'serious', name: '严肃', required_level: 4 },
      { id: 'vulnerable', name: '脆弱', required_level: 5 },
      { id: 'wise', name: '睿智', required_level: 6 },
      { id: 'mischievous', name: '腹黑', required_level: 8 },
    ];

    return ok({
      experience: exp,
      level,
      exp_progress: exp - currentLevelExp,
      exp_needed: nextLevelExp - currentLevelExp,
      unlocked_facets: unlocked,
      available_facets: facets.map((f) => ({
        ...f,
        unlocked: unlocked.includes(f.id) || level >= f.required_level,
      })),
      growth_log: meta.growth_log || [],
    });
  });

  // POST /api/characters/:id/growth/earn - 增加经历值
  router.post('/api/characters/:id/growth/earn', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const amount = Math.max(1, Math.min(500, body.amount || 10));
    const reason = optStr(body, 'reason', { max: 100 }) || '对话';

    const char = await env.DB.prepare('SELECT metadata FROM characters WHERE id = ?').bind(id).first();
    if (!char) throw err.characterNotFound();
    const meta = jSafe(char.metadata, {});
    meta.experience = (meta.experience || 0) + amount;
    meta.growth_log = [...(meta.growth_log || []), {
      amount, reason, at: Date.now(),
    }].slice(-100);

    // 检查是否升级
    const oldLevel = Math.floor(Math.sqrt(((meta.experience || 0) - amount) / 100)) + 1;
    const newLevel = Math.floor(Math.sqrt(meta.experience / 100)) + 1;
    let levelUp = null;
    if (newLevel > oldLevel) {
      levelUp = { from: oldLevel, to: newLevel };
      // 解锁新侧面
      const facets = [
        { id: 'gentle', req: 2 }, { id: 'playful', req: 3 }, { id: 'serious', req: 4 },
        { id: 'vulnerable', req: 5 }, { id: 'wise', req: 6 }, { id: 'mischievous', req: 8 },
      ];
      meta.unlocked_facets = meta.unlocked_facets || [];
      for (const f of facets) {
        if (newLevel >= f.req && !meta.unlocked_facets.includes(f.id)) {
          meta.unlocked_facets.push(f.id);
        }
      }
    }

    await env.DB.prepare(
      'UPDATE characters SET metadata = ?, updated_at = ? WHERE id = ?'
    ).bind(JSON.stringify(meta), Date.now(), id).run();

    return ok({
      experience: meta.experience,
      level: newLevel,
      level_up: levelUp,
      unlocked_facets: meta.unlocked_facets || [],
    }, levelUp ? `升级到 Lv.${newLevel}！` : `+${amount} 经历值`);
  });

  // POST /api/messages/:id/inner-thought - 提取内心独白
  router.post('/api/messages/:id/inner-thought', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const mid = param(request, 'id');
    const msg = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(mid).first();
    if (!msg) throw err.messageNotFound();

    // 从内容中提取 <<inner>>...<</inner>> 标记
    const match = msg.content.match(/<<inner>>([\s\S]*?)<<\/inner>>/);
    if (!match) return ok({ thought: null }, '没有内心独白');

    const thought = match[1].trim();
    // 从正文中移除标记（存储为 metadata）
    const cleanContent = msg.content.replace(/<<inner>>[\s\S]*?<<\/inner>>/g, '').trimEnd();
    const meta = jSafe(msg.metadata, {});
    meta.inner_thought = thought;

    await env.DB.prepare(
      'UPDATE messages SET content = ?, metadata = ?, updated_at = ? WHERE id = ?'
    ).bind(cleanContent || msg.content, JSON.stringify(meta), Date.now(), mid).run();

    return ok({ thought, cleaned: true }, '内心独白已提取');
  });
}

// ========== A5 记忆图谱 ==========
function registerMemoryGraphRoutes(router) {

  // GET /api/conversations/:id/memory-graph - 记忆节点图
  router.get('/api/conversations/:id/memory-graph', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');

    const { results } = await env.DB.prepare(
      `SELECT cm.id, cm.character_id, cm.content, cm.importance, cm.source, cm.created_at,
              c.name AS char_name, c.avatar AS char_avatar
         FROM character_memories cm
         LEFT JOIN characters c ON c.id = cm.character_id
        WHERE cm.conversation_id = ?
        ORDER BY cm.importance DESC, cm.created_at DESC LIMIT 200`
    ).bind(id).all();

    // 构建节点与连线：同一角色的记忆连成链，高重要度记忆作为中心
    const memories = (results || []).map((m, i) => ({
      id: m.id,
      character_id: m.character_id,
      char_name: m.char_name || 'AI',
      char_avatar: m.char_avatar || '🤖',
      content: m.content.slice(0, 300),
      importance: m.importance,
      source: m.source,
      created_at: m.created_at,
    }));

    // 连线：按角色分组，组内按时间相连；重要度>=4 的记忆互相连接
    const links = [];
    const byChar = {};
    for (const m of memories) {
      (byChar[m.character_id] ||= []).push(m);
    }
    for (const arr of Object.values(byChar)) {
      for (let i = 1; i < arr.length; i++) {
        links.push({ source: arr[i - 1].id, target: arr[i].id, type: 'timeline' });
      }
    }
    const important = memories.filter((m) => m.importance >= 4);
    for (let i = 1; i < important.length; i++) {
      links.push({ source: important[i - 1].id, target: important[i].id, type: 'importance' });
    }

    return ok({ nodes: memories, links });
  });

  // POST /api/conversations/:id/memories - 批量添加记忆
  router.post('/api/conversations/:id/memories', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);
    const items = Array.isArray(body.memories) ? body.memories : [];
    if (items.length === 0 || items.length > 20) throw err.invalidParams('记忆数量 1~20');

    const now = Date.now();
    const batch = [];
    for (const item of items) {
      const content = requireStr(item, 'content', { min: 1, max: 1000 });
      const characterId = optStr(item, 'character_id', { max: 64 });
      const importance = Math.max(1, Math.min(5, item.importance || 3));
      batch.push(env.DB.prepare(
        `INSERT INTO character_memories (id, conversation_id, character_id, content, importance, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'manual', ?, ?)`
      ).bind(newId('mem'), id, characterId, content, importance, now, now));
    }
    await env.DB.batch(batch);
    return ok({ count: items.length }, '记忆已添加');
  });
}

// ========== A6-A10 立绘/关系图谱/时间/天气/语音 ==========
function registerWorldStateRoutes(router) {

  // GET /api/characters/:id/portraits - 立绘状态
  router.get('/api/characters/:id/portraits', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const char = await env.DB.prepare('SELECT metadata FROM characters WHERE id = ?').bind(id).first();
    if (!char) throw err.characterNotFound();
    const meta = jSafe(char.metadata, {});
    return ok({ portraits: meta.portraits || {} });
  });

  // PUT /api/characters/:id/portraits - 设置多状态立绘
  router.put('/api/characters/:id/portraits', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireCharOwner(env, user, id);

    const body = await readJSON(request);
    const portraits = body.portraits || {};
    const allowed = ['happy', 'angry', 'sad', 'surprised', 'shy', 'default'];
    const cleaned = {};
    for (const k of allowed) {
      if (portraits[k] !== undefined && typeof portraits[k] === 'string') {
        cleaned[k] = portraits[k].slice(0, 500);
      }
    }

    const char = await env.DB.prepare('SELECT metadata FROM characters WHERE id = ?').bind(id).first();
    const meta = jSafe(char.metadata, {});
    meta.portraits = cleaned;
    await env.DB.prepare(
      'UPDATE characters SET metadata = ?, updated_at = ? WHERE id = ?'
    ).bind(JSON.stringify(meta), Date.now(), id).run();

    return ok({ portraits: cleaned }, '立绘已更新');
  });

  // GET /api/relationships/graph - 关系图谱（力导向图数据）
  router.get('/api/relationships/graph', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);

    // 我的角色
    const { results: myChars } = await env.DB.prepare(
      `SELECT id, name, avatar FROM characters WHERE creator_id = ? AND is_archived = 0 LIMIT 50`
    ).bind(user.id).all();

    // 角色间关系（同一会话中的共现）
    const { results: rels } = await env.DB.prepare(
      `SELECT cm1.character_id AS a, cm2.character_id AS b, cm1.conversation_id,
              COUNT(*) AS weight
         FROM conversation_members cm1
         JOIN conversation_members cm2 ON cm1.conversation_id = cm2.conversation_id
              AND cm1.character_id < cm2.character_id
        WHERE cm1.member_type = 'character' AND cm2.member_type = 'character'
          AND cm1.conversation_id IN (
            SELECT conversation_id FROM conversation_members
            WHERE member_id = ? AND member_type = 'user' AND left_at IS NULL
          )
        GROUP BY a, b, cm1.conversation_id`
    ).bind(user.id).all();

    // 合并权重
    const edgeMap = {};
    for (const r of rels || []) {
      const key = `${r.a}|${r.b}`;
      edgeMap[key] = (edgeMap[key] || 0) + r.weight;
    }
    const edges = Object.entries(edgeMap).map(([key, weight]) => {
      const [a, b] = key.split('|');
      return { a, b, weight };
    });

    // 角色好感度（用户与角色）
    const { results: affections } = await env.DB.prepare(
      `SELECT character_id, value FROM character_relationships WHERE user_id = ?`
    ).bind(user.id).all();
    const affectionMap = {};
    for (const a of affections || []) affectionMap[a.character_id] = a.value;

    const nodes = (myChars || []).map((c) => ({
      id: c.id, name: c.name, avatar: c.avatar,
      affection: affectionMap[c.id] ?? null,
    }));

    return ok({ nodes, edges });
  });

  // GET /api/conversations/:id/world-state - 时间与天气
  router.get('/api/conversations/:id/world-state', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');

    const scene = await env.DB.prepare(
      'SELECT * FROM conversation_scenes WHERE conversation_id = ?'
    ).bind(id).first();

    const meta = jSafe(scene?.metadata, {});
    return ok({
      story_time: meta.story_time || null,
      weather: meta.weather || 'clear',
      weather_note: meta.weather_note || null,
      last_real_meeting: meta.last_real_meeting || null,
      scene: scene ? { name: scene.name, description: scene.description } : null,
    });
  });

  // PUT /api/conversations/:id/world-state - 设置时间/天气
  router.put('/api/conversations/:id/world-state', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const body = await readJSON(request);

    let scene = await env.DB.prepare(
      'SELECT * FROM conversation_scenes WHERE conversation_id = ?'
    ).bind(id).first();

    const now = Date.now();
    const meta = jSafe(scene?.metadata, {});
    if (body.story_time !== undefined) meta.story_time = String(body.story_time).slice(0, 100);
    if (body.weather !== undefined) meta.weather = requireEnum(body, 'weather',
      ['clear', 'cloudy', 'rain', 'storm', 'snow', 'fog', 'sunny', 'night']);
    if (body.weather_note !== undefined) meta.weather_note = optStr(body, 'weather_note', { max: 200 });
    meta.last_updated_by = user.id;

    if (scene) {
      await env.DB.prepare(
        'UPDATE conversation_scenes SET metadata = ?, updated_at = ? WHERE conversation_id = ?'
      ).bind(JSON.stringify(meta), now, id).run();
    } else {
      const sceneId = newId('scn');
      await env.DB.prepare(
        `INSERT INTO conversation_scenes (id, conversation_id, name, description, metadata, created_at, updated_at)
         VALUES (?, ?, '默认场景', '', ?, ?, ?)`
      ).bind(sceneId, id, JSON.stringify(meta), now, now).run();
    }

    return ok({ story_time: meta.story_time, weather: meta.weather }, '世界状态已更新');
  });

  // PUT /api/characters/:id/voice - 语音匹配设置
  router.put('/api/characters/:id/voice', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireCharOwner(env, user, id);

    const body = await readJSON(request);
    const voiceType = requireEnum(body, 'voice_type',
      ['deep', 'crisp', 'husky', 'gentle', 'bright', 'mysterious', 'warm']);
    const rate = body.rate !== undefined ? Math.max(0.5, Math.min(2, body.rate)) : 1;
    const pitch = body.pitch !== undefined ? Math.max(0.5, Math.min(2, body.pitch)) : 1;

    const char = await env.DB.prepare('SELECT metadata FROM characters WHERE id = ?').bind(id).first();
    const meta = jSafe(char.metadata, {});
    meta.voice = { type: voiceType, rate, pitch };
    await env.DB.prepare(
      'UPDATE characters SET metadata = ?, updated_at = ? WHERE id = ?'
    ).bind(JSON.stringify(meta), Date.now(), id).run();

    return ok({ voice: meta.voice }, '语音设置已更新');
  });

  // GET /api/characters/:id/voice - 获取语音设置
  router.get('/api/characters/:id/voice', async (request, env, ctx) => {
    await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const char = await env.DB.prepare('SELECT metadata FROM characters WHERE id = ?').bind(id).first();
    if (!char) throw err.characterNotFound();
    const meta = jSafe(char.metadata, {});
    return ok({ voice: meta.voice || { type: 'warm', rate: 1, pitch: 1 } });
  });
}

// ========== 注册全部 ==========
function registerCharacterExRoutes(router) {
  registerMoodRoutes(router);
  registerProactiveRoutes(router);
  registerGrowthRoutes(router);
  registerMemoryGraphRoutes(router);
  registerWorldStateRoutes(router);
}


// ===== routes/worldbookPatch.js =====
/**
 * 阶段 6 补充：GET /api/worldbooks/:id/entries
 */

function registerWorldbookPatchRoutes(router) {
  router.get('/api/worldbooks/:id/entries', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');

    const wb = await env.DB.prepare(
      'SELECT id, user_id, is_public FROM worldbooks WHERE id = ?'
    ).bind(id).first();
    if (!wb) throw err.notFound('世界书不存在');
    if (wb.user_id !== user.id && !wb.is_public) throw err.forbidden('该世界书未公开');

    const { results } = await env.DB.prepare(
      `SELECT * FROM worldbook_entries
        WHERE worldbook_id = ?
        ORDER BY priority DESC, created_at ASC`
    ).bind(id).all();

    return ok({ list: results || [], total: (results || []).length });
  });
}


// ===== routes/settings.js =====
/**
 * 群聊 AI 设置模块（3 个接口）
 */

const AI_MODES = ['mention', 'always', 'random', 'manual', 'smart'];

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

async function ensureSettings(env, conversationId) {
  let row = await env.DB.prepare(
    'SELECT * FROM conversation_settings WHERE conversation_id = ?'
  ).bind(conversationId).first();
  if (!row) {
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO conversation_settings (conversation_id, created_at, updated_at) VALUES (?, ?, ?)`
    ).bind(conversationId, now, now).run();
    row = await env.DB.prepare(
      'SELECT * FROM conversation_settings WHERE conversation_id = ?'
    ).bind(conversationId).first();
  }
  return row;
}

function intIn(body, field, min, max, into, binds, sets) {
  if (body[field] === undefined) return;
  const v = body[field];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw err.invalidParams(`字段 ${field} 必须是 ${min}-${max} 的整数`);
  }
  sets.push(`${field} = ?`); binds.push(v);
}

function registerSettingsRoutes(router) {

  router.get('/api/conversations/:id/settings', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const settings = await ensureSettings(env, id);
    return ok({ settings });
  });

  router.put('/api/conversations/:id/settings', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { myMember } = await requireMember(env, user, id);
    if (!['owner', 'admin'].includes(myMember.role)) {
      throw err.forbidden('只有群主或管理员可以修改群设置');
    }
    await ensureSettings(env, id);

    const body = await readJSON(request);
    const sets = []; const binds = [];

    if (body.ai_reply_mode !== undefined) {
      const mode = requireEnum(body, 'ai_reply_mode', AI_MODES);
      sets.push('ai_reply_mode = ?'); binds.push(mode);
    }
    intIn(body, 'ai_reply_probability', 0, 100, null, binds, sets);
    intIn(body, 'ai_reply_delay', 0, 60, null, binds, sets);
    intIn(body, 'ai_max_replies_per_turn', 1, 10, null, binds, sets);
    intIn(body, 'context_message_count', 5, 100, null, binds, sets);
    intIn(body, 'context_token_limit', 1000, 32000, null, binds, sets);
    intIn(body, 'allow_member_invite', 0, 1, null, binds, sets);
    intIn(body, 'allow_member_create_ai', 0, 1, null, binds, sets);

    if (body.welcome_message !== undefined) {
      sets.push('welcome_message = ?');
      binds.push(body.welcome_message === null ? null : String(body.welcome_message).slice(0, 4000));
    }
    if (body.rules !== undefined) {
      sets.push('rules = ?');
      binds.push(body.rules === null ? null : String(body.rules).slice(0, 4000));
    }
    if (body.theme !== undefined) {
      sets.push('theme = ?'); binds.push(body.theme === null ? null : String(body.theme).slice(0, 32));
    }
    if (body.background_image !== undefined) {
      sets.push('background_image = ?');
      binds.push(body.background_image === null ? null : String(body.background_image).slice(0, 512));
    }
    if (body.font_family !== undefined) {
      sets.push('font_family = ?');
      binds.push(body.font_family === null ? null : String(body.font_family).slice(0, 64));
    }

    if (!sets.length) throw err.invalidParams('没有需要修改的设置');
    sets.push('updated_at = ?'); binds.push(Date.now(), id);
    await env.DB.prepare(`UPDATE conversation_settings SET ${sets.join(', ')} WHERE conversation_id = ?`)
      .bind(...binds).run();

    const updated = await env.DB.prepare('SELECT * FROM conversation_settings WHERE conversation_id = ?')
      .bind(id).first();
    return ok({ settings: updated }, '群设置已更新');
  });

  router.post('/api/conversations/:id/settings/reset', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const { myMember } = await requireMember(env, user, id);
    if (myMember.role !== 'owner') throw err.forbidden('只有群主可以恢复默认设置');

    const now = Date.now();
    await env.DB.prepare('DELETE FROM conversation_settings WHERE conversation_id = ?').bind(id).run();
    await env.DB.prepare(
      `INSERT INTO conversation_settings (conversation_id, created_at, updated_at) VALUES (?, ?, ?)`
    ).bind(id, now, now).run();

    const settings = await env.DB.prepare('SELECT * FROM conversation_settings WHERE conversation_id = ?')
      .bind(id).first();
    return ok({ settings }, '已恢复默认设置');
  });
}


// ===== routes/worldbooks.js =====
/** 世界书（8+1 个接口） */

const MATCH_MODES = ['contains', 'starts_with', 'exact', 'regex'];
const POSITIONS = ['before_char', 'after_char'];

function safeArr(v) { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }

function wbOut(row) {
  return { id: row.id, user_id: row.user_id, name: row.name, description: row.description ?? null,
    is_public: !!row.is_public, is_active: !!row.is_active, entry_count: row.entry_count ?? undefined,
    created_at: row.created_at, updated_at: row.updated_at };
}

function entryOut(row) {
  return { id: row.id, worldbook_id: row.worldbook_id, key: row.key,
    secondary_keys: safeArr(row.secondary_keys), content: row.content, priority: row.priority,
    is_constant: !!row.is_constant, position: row.position, enabled: !!row.enabled,
    case_sensitive: !!row.case_sensitive, match_mode: row.match_mode,
    token_budget: row.token_budget, created_at: row.created_at, updated_at: row.updated_at };
}

async function getWbOr404(env, id) {
  const row = await env.DB.prepare('SELECT * FROM worldbooks WHERE id = ?').bind(id).first();
  if (!row) throw err.notFound('世界书不存在');
  return row;
}

async function getEntryOr404(env, wbId, entryId) {
  const row = await env.DB.prepare('SELECT * FROM worldbook_entries WHERE id = ? AND worldbook_id = ?').bind(entryId, wbId).first();
  if (!row) throw err.notFound('词条不存在');
  return row;
}

async function requireMember(env, user, conversationId) {
  const conv = await env.DB.prepare('SELECT * FROM conversations WHERE id = ?')
    .bind(conversationId).first();
  if (!conv) throw err.conversationNotFound();

  const mine = await env.DB.prepare(
    `SELECT * FROM conversation_members
      WHERE conversation_id = ? AND member_id = ? AND member_type = 'user' AND left_at IS NULL`
  ).bind(conversationId, user.id).first();
  if (!mine) throw err.forbidden('你不是该会话成员');
  return { conv, myMember: mine };
}

function registerWorldbookRoutes(router) {
  router.post('/api/worldbooks', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const body = await readJSON(request);
    const name = requireStr(body, 'name', { min: 1, max: 64 });
    const description = optStr(body, 'description', { max: 2000 });
    const isPublic = body.is_public ? 1 : 0;
    const id = newId('wbb');
    const now = Date.now();
    await env.DB.prepare(
      'INSERT INTO worldbooks (id, user_id, name, description, is_public, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
    ).bind(id, user.id, name, description, isPublic, now, now).run();
    const row = await getWbOr404(env, id);
    return ok({ worldbook: { ...wbOut(row), entry_count: 0 } }, '世界书已创建');
  });

  router.get('/api/worldbooks', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));
    const total = (await env.DB.prepare('SELECT COUNT(*) AS c FROM worldbooks WHERE user_id = ?').bind(user.id).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT w.*, (SELECT COUNT(*) FROM worldbook_entries e WHERE e.worldbook_id = w.id) AS entry_count FROM worldbooks w WHERE w.user_id = ? ORDER BY w.updated_at DESC LIMIT ? OFFSET ?`
    ).bind(user.id, size, (page - 1) * size).all();
    return okPage((results || []).map(wbOut), total, null, page * size < total);
  });

  router.get('/api/worldbooks/public', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const size = Math.min(100, Math.max(1, parseInt(url.searchParams.get('size') || '20', 10)));
    const keyword = url.searchParams.get('keyword')?.trim();
    let where = ' WHERE w.is_public = 1';
    const binds = [];
    if (keyword) { const e = keyword.replace(/[\\%_]/g, (c) => '\\' + c); where += ` AND (w.name LIKE ? ESCAPE '\\' OR w.description LIKE ? ESCAPE '\\')`; binds.push('%' + e + '%', '%' + e + '%'); }
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS c FROM worldbooks w${where}`).bind(...binds).first())?.c || 0;
    const { results } = await env.DB.prepare(
      `SELECT w.*, u.nickname AS owner_name, (SELECT COUNT(*) FROM worldbook_entries e WHERE e.worldbook_id = w.id) AS entry_count FROM worldbooks w LEFT JOIN users u ON u.id = w.user_id${where} ORDER BY w.updated_at DESC LIMIT ? OFFSET ?`
    ).bind(...binds, size, (page - 1) * size).all();
    const list = (results || []).map((r) => ({ ...wbOut(r), owner_name: r.owner_name || null }));
    return okPage(list, total, null, page * size < total);
  });

  router.put('/api/worldbooks/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getWbOr404(env, id);
    if (row.user_id !== user.id) throw err.forbidden('只有创建者可以编辑世界书');
    const body = await readJSON(request);
    const sets = []; const binds = [];
    if (body.name !== undefined) { sets.push('name = ?'); binds.push(requireStr(body, 'name', { max: 64 })); }
    if (body.description !== undefined) { sets.push('description = ?'); binds.push(body.description === null ? null : String(body.description).slice(0, 2000)); }
    if (body.is_public !== undefined) { sets.push('is_public = ?'); binds.push(body.is_public ? 1 : 0); }
    if (body.is_active !== undefined) { sets.push('is_active = ?'); binds.push(body.is_active ? 1 : 0); }
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    sets.push('updated_at = ?'); binds.push(Date.now(), id);
    await env.DB.prepare(`UPDATE worldbooks SET ${sets.join(', ')} WHERE id = ?`).bind(...binds).run();
    const updated = await getWbOr404(env, id);
    return ok({ worldbook: wbOut(updated) }, '世界书已更新');
  });

  router.delete('/api/worldbooks/:id', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const row = await getWbOr404(env, id);
    if (row.user_id !== user.id && !user.is_admin) throw err.forbidden('只有创建者可以删除世界书');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM worldbook_entries WHERE worldbook_id = ?').bind(id),
      env.DB.prepare('DELETE FROM conversation_worldbooks WHERE worldbook_id = ?').bind(id),
      env.DB.prepare('DELETE FROM worldbooks WHERE id = ?').bind(id),
    ]);
    return ok(null, '世界书已删除');
  });

  router.post('/api/worldbooks/:id/entries', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const wb = await getWbOr404(env, id);
    if (wb.user_id !== user.id) throw err.forbidden('只有创建者可以编辑词条');
    const body = await readJSON(request);
    const key = requireStr(body, 'key', { min: 1, max: 128 });
    const content = requireStr(body, 'content', { min: 1, max: 4000 });
    const secondaryKeys = Array.isArray(body.secondary_keys) ? body.secondary_keys.filter((x) => typeof x === 'string' && x.trim()).slice(0, 20).map((x) => x.trim()) : [];
    const priority = clampNum(body.priority, 0, 1000, 0);
    const isConstant = body.is_constant ? 1 : 0;
    const position = POSITIONS.includes(body.position) ? body.position : 'after_char';
    const enabled = body.enabled === false ? 0 : 1;
    const caseSensitive = body.case_sensitive ? 1 : 0;
    const matchMode = MATCH_MODES.includes(body.match_mode) ? body.match_mode : 'contains';
    const tokenBudget = clampNum(body.token_budget, 20, 4000, 200);
    const entryId = newId('wbe');
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO worldbook_entries (id, worldbook_id, key, secondary_keys, content, priority, is_constant, position, enabled, case_sensitive, match_mode, token_budget, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(entryId, id, key, JSON.stringify(secondaryKeys), content, priority, isConstant, position, enabled, caseSensitive, matchMode, tokenBudget, now, now).run();
    await env.DB.prepare('UPDATE worldbooks SET updated_at = ? WHERE id = ?').bind(now, id).run();
    const row = await env.DB.prepare('SELECT * FROM worldbook_entries WHERE id = ?').bind(entryId).first();
    return ok({ entry: entryOut(row) }, '词条已添加');
  });

  router.put('/api/worldbooks/:id/entries/:eid', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const eid = param(request, 'eid');
    const wb = await getWbOr404(env, id);
    if (wb.user_id !== user.id) throw err.forbidden('只有创建者可以编辑词条');
    await getEntryOr404(env, id, eid);
    const body = await readJSON(request);
    const sets = []; const binds = [];
    const push = (c, v) => { sets.push(c + ' = ?'); binds.push(v); };
    if (body.key !== undefined) push('key', requireStr(body, 'key', { max: 128 }));
    if (body.content !== undefined) push('content', requireStr(body, 'content', { max: 4000 }));
    if (body.secondary_keys !== undefined) {
      if (!Array.isArray(body.secondary_keys)) throw err.invalidParams('secondary_keys 必须是数组');
      push('secondary_keys', JSON.stringify(body.secondary_keys.filter((x) => typeof x === 'string').slice(0, 20)));
    }
    if (body.priority !== undefined) push('priority', clampNum(body.priority, 0, 1000, 0));
    if (body.is_constant !== undefined) push('is_constant', body.is_constant ? 1 : 0);
    if (body.position !== undefined) { if (!POSITIONS.includes(body.position)) throw err.invalidParams('position 取值错误'); push('position', body.position); }
    if (body.enabled !== undefined) push('enabled', body.enabled ? 1 : 0);
    if (body.case_sensitive !== undefined) push('case_sensitive', body.case_sensitive ? 1 : 0);
    if (body.match_mode !== undefined) { if (!MATCH_MODES.includes(body.match_mode)) throw err.invalidParams('match_mode 取值错误'); push('match_mode', body.match_mode); }
    if (body.token_budget !== undefined) push('token_budget', clampNum(body.token_budget, 20, 4000, 200));
    if (!sets.length) throw err.invalidParams('没有需要修改的字段');
    const now = Date.now();
    push('updated_at', now);
    await env.DB.prepare(`UPDATE worldbook_entries SET ${sets.join(', ')} WHERE id = ? AND worldbook_id = ?`).bind(...binds, eid, id).run();
    await env.DB.prepare('UPDATE worldbooks SET updated_at = ? WHERE id = ?').bind(now, id).run();
    const row = await env.DB.prepare('SELECT * FROM worldbook_entries WHERE id = ?').bind(eid).first();
    return ok({ entry: entryOut(row) }, '词条已更新');
  });

  router.delete('/api/worldbooks/:id/entries/:eid', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const eid = param(request, 'eid');
    const wb = await getWbOr404(env, id);
    if (wb.user_id !== user.id) throw err.forbidden('只有创建者可以删除词条');
    await getEntryOr404(env, id, eid);
    await env.DB.prepare('DELETE FROM worldbook_entries WHERE id = ? AND worldbook_id = ?').bind(eid, id).run();
    await env.DB.prepare('UPDATE worldbooks SET updated_at = ? WHERE id = ?').bind(Date.now(), id).run();
    return ok(null, '词条已删除');
  });

  router.post('/api/conversations/:id/worldbooks', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const body = await readJSON(request);
    const wbId = requireStr(body, 'worldbook_id', { max: 64 });
    const wb = await getWbOr404(env, wbId);
    if (wb.user_id !== user.id && !wb.is_public) throw err.forbidden('该世界书未公开');
    const exist = await env.DB.prepare('SELECT 1 AS x FROM conversation_worldbooks WHERE conversation_id = ? AND worldbook_id = ?').bind(id, wbId).first();
    if (exist) throw err.duplicate('该世界书已挂载');
    const maxRow = await env.DB.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM conversation_worldbooks WHERE conversation_id = ?').bind(id).first();
    await env.DB.prepare('INSERT INTO conversation_worldbooks (conversation_id, worldbook_id, sort_order) VALUES (?, ?, ?)').bind(id, wbId, (maxRow?.m ?? -1) + 1).run();
    return ok({ worldbook_id: wbId, sort_order: (maxRow?.m ?? -1) + 1 }, '世界书已挂载');
  });

  router.delete('/api/conversations/:id/worldbooks/:wid', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    const wid = param(request, 'wid');
    await requireMember(env, user, id);
    const r = await env.DB.prepare('DELETE FROM conversation_worldbooks WHERE conversation_id = ? AND worldbook_id = ?').bind(id, wid).run();
    if (!r.meta?.changes) throw err.notFound('该世界书未挂载在此会话');
    return ok(null, '世界书已卸载');
  });

  router.get('/api/conversations/:id/worldbooks', async (request, env, ctx) => {
    const user = await requireAuth(request, env, ctx);
    const id = param(request, 'id');
    await requireMember(env, user, id);
    const { results } = await env.DB.prepare(
      `SELECT w.id, w.name, w.description, w.is_public, w.user_id, cw.sort_order, (SELECT COUNT(*) FROM worldbook_entries e WHERE e.worldbook_id = w.id AND e.enabled = 1) AS active_entries FROM conversation_worldbooks cw JOIN worldbooks w ON w.id = cw.worldbook_id WHERE cw.conversation_id = ? ORDER BY cw.sort_order ASC`
    ).bind(id).all();
    return ok({ list: results || [] });
  });
}

function clampNum(v, min, max, dflt) {
  if (v === undefined || v === null) return dflt;
  const n = Number(v);
  if (!Number.isFinite(n)) throw err.invalidParams('数值参数格式错误');
  return Math.max(min, Math.min(max, Math.round(n)));
}


// ===== lib/router.js =====
/**
 * 极简路由：支持 /api/xxx/:id/yyy 形式的路径参数
 */
class Router {
  constructor() {
    this.routes = [];
  }

  add(method, path, handler) {
    const parts = path.split('/').filter(Boolean);
    this.routes.push({ method: method.toUpperCase(), parts, handler });
  }

  get(path, h) { this.add('GET', path, h); }
  post(path, h) { this.add('POST', path, h); }
  put(path, h) { this.add('PUT', path, h); }
  delete(path, h) { this.add('DELETE', path, h); }

  match(method, pathname) {
    const segs = pathname.split('/').filter(Boolean);
    for (const r of this.routes) {
      if (r.method !== method.toUpperCase()) continue;
      if (r.parts.length !== segs.length) continue;
      const params = {};
      let hit = true;
      for (let i = 0; i < r.parts.length; i++) {
        const p = r.parts[i];
        if (p.startsWith(':')) {
          params[p.slice(1)] = decodeURIComponent(segs[i]);
        } else if (p !== segs[i]) {
          hit = false;
          break;
        }
      }
      if (hit) return { handler: r.handler, params };
    }
    return null;
  }
}


// ===== index.js =====
/**
 * 夜航船 Cloudflare Worker 入口
 * 静态资源（Assets）+ API 路由 + 定时维护
 */

const router = new Router();

// ===== 路由注册 =====
registerAuthRoutes(router);
registerAuthPatchRoutes(router);
registerAgeRoutes(router);
registerCharacterRoutes(router);
registerConversationRoutes(router);
registerMemberRoutes(router);
registerSettingsRoutes(router);
registerMessageRoutes(router);
registerAiRoutes(router);
registerDraftRoutes(router);
registerApiConfigRoutes(router);
registerFriendRoutes(router);
registerNotificationRoutes(router);
registerRelationshipRoutes(router);
registerSceneRoutes(router);
registerCharacterStateRoutes(router);
registerWorldbookRoutes(router);
registerWorldbookPatchRoutes(router);
registerDataRoutes(router);
registerAdminRoutes(router);
registerBannedWordRoutes(router);
registerSpecialRoutes(router);
registerCharacterExRoutes(router);
registerGroupExRoutes(router);
registerSocialExRoutes(router);
registerGamifyExRoutes(router);
registerProductivityRoutes(router);
registerVisualSecurityRoutes(router);
registerUserRoutes(router);

// ===== 健康检查 =====
router.get('/api/health', () => ok({ status: 'up', time: Date.now() }));

function notFound(path) {
  return fail(40401, `接口不存在：${path}`, null, 404);
}

  /**
   * 请求入口：
   * 1. /api/* → 走 API 
// ===== 请求处理函数 =====
async function handleRequest(request, env, ctx) {

    const url = new URL(request.url);
    const pathname = url.pathname;

    // 静态资源请求：交给 Assets 处理（run_worker_first 已过滤，这里做兜底）
    if (!pathname.startsWith('/api/')) {
      if (env.ASSETS) {
        const resp = await env.ASSETS.fetch(request);
        return applySecurityHeaders(resp, { spa: true });
      }
      // 本地开发无 Assets 绑定时的兜底
      return new Response(DEV_FALLBACK_HTML, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    // API 请求
    if (request.method === 'OPTIONS') return preflight();
    try {
      const matched = router.match(request.method, pathname);
      if (!matched) return applySecurityHeaders(notFound(pathname));
      request.params = matched.params;

      // 鉴权（公开路径除外）
      if (!isPublicPath(pathname)) await requireAuth(request, env, ctx);

      // 全局限流
      await enforceRateLimit(request, env);

      const response = await matched.handler(request, env, ctx);
      const ct = response.headers.get('Content-Type') || '';
      // SSE 流不加安全头（避免缓冲）
      if (ct.includes('text/event-stream')) return response;
      return applySecurityHeaders(response);
    } catch (e) {
      if (e instanceof AppError) {
        return applySecurityHeaders(fail(e.code, e.message, e.data, e.status));
      }
      console.error('UNHANDLED_ERROR', pathname, e?.stack || e);
      return applySecurityHeaders(fail(50001, '服务器内部错误', null, 500));
    }
  
}
async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // 静态资源请求：交给 Assets 处理（run_worker_first 已过滤，这里做兜底）
    if (!pathname.startsWith('/api/')) {
      if (env.ASSETS) {
        const resp = await env.ASSETS.fetch(request);
        return applySecurityHeaders(resp, { spa: true });
      }
      // 本地开发无 Assets 绑定时的兜底
      return new Response(DEV_FALLBACK_HTML, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    // API 请求
    if (request.method === 'OPTIONS') return preflight();
    try {
      const matched = router.match(request.method, pathname);
      if (!matched) return applySecurityHeaders(notFound(pathname));
      request.params = matched.params;

      // 鉴权（公开路径除外）
      if (!isPublicPath(pathname)) await requireAuth(request, env, ctx);

      // 全局限流
      await enforceRateLimit(request, env);

      const response = await matched.handler(request, env, ctx);
      const ct = response.headers.get('Content-Type') || '';
      // SSE 流不加安全头（避免缓冲）
      if (ct.includes('text/event-stream')) return response;
      return applySecurityHeaders(response);
    } catch (e) {
      if (e instanceof AppError) {
        return applySecurityHeaders(fail(e.code, e.message, e.data, e.status));
      }
      console.error('UNHANDLED_ERROR', pathname, e?.stack || e);
      return applySecurityHeaders(fail(50001, '服务器内部错误', null, 500));
    }
  },

  /** 定时任务：每日 04:00 维护 */
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        const { runMaintenance } = runMaintenance;
        const results = await runMaintenance(env);
        console.log('MAINTENANCE_DONE', JSON.stringify(results));
      } catch (e) {
        console.error('MAINTENANCE_ERROR', e?.stack || e);
      }
    })());
  },
};

/** 本地开发兜底页 */
const DEV_FALLBACK_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>夜航船 - 本地开发</title>
  <style>
    body { font-family: -apple-system, 'Noto Sans SC', sans-serif; background: #13131e; color: #e8e8f0;
           display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
    .box { text-align: center; padding: 40px; }
    h1 { color: #7c6af5; font-size: 28px; }
    p { color: #a0a0b8; line-height: 1.8; }
    code { background: #252542; padding: 2px 8px; border-radius: 4px; color: #4ecdc4; }
  </style>
</head>
<body>
  <div class="box">
    <h1>🌙 夜航船</h1>
    <p>静态资源未绑定。<br>
    请运行 <code>wrangler dev</code> 或 <code>wrangler deploy</code> 部署后访问。</p>
    <p style="color:#6c6c88;font-size:13px">API 健康检查：<code>/api/health</code></p>
  </div>
</body>
</html>`;

// ===== lib/maintenance.js =====
/**
 * 维护任务（定时触发）
 */

const BATCH_LIMIT = 500;

async function runMaintenance(env) {
  const now = Date.now();
  const results = {};

  try {
    const deleted = await env.DB.prepare(
      `DELETE FROM messages WHERE is_deleted = 1 AND deleted_at < ? LIMIT ?`
    ).bind(now - 30 * 86400000, BATCH_LIMIT).run();
    results.purged_messages = deleted.meta?.changes || 0;
  } catch (e) {
    results.purged_messages_error = String(e?.message || e).slice(0, 100);
  }

  try {
    await env.DB.prepare(
      `DELETE FROM message_edit_history WHERE message_id NOT IN (SELECT id FROM messages) LIMIT ?`
    ).bind(BATCH_LIMIT).run();
    await env.DB.prepare(
      `DELETE FROM message_reactions WHERE message_id NOT IN (SELECT id FROM messages) LIMIT ?`
    ).bind(BATCH_LIMIT).run();
    await env.DB.prepare(
      `DELETE FROM message_reads WHERE message_id NOT IN (SELECT id FROM messages) LIMIT ?`
    ).bind(BATCH_LIMIT).run();
    await env.DB.prepare(
      `DELETE FROM message_bookmarks WHERE message_id NOT IN (SELECT id FROM messages) LIMIT ?`
    ).bind(BATCH_LIMIT).run();
    results.orphan_cleaned = true;
  } catch (e) {
    results.orphan_error = String(e?.message || e).slice(0, 100);
  }

  try {
    const unban = await env.DB.prepare(
      `UPDATE users SET is_banned = 0, ban_reason = NULL, ban_until = NULL, updated_at = ?
        WHERE is_banned = 1 AND ban_until IS NOT NULL AND ban_until > 0 AND ban_until < ?`
    ).bind(now, now).run();
    results.unbanned = unban.meta?.changes || 0;
  } catch (e) {
    results.unban_error = String(e?.message || e).slice(0, 100);
  }

  try {
    const sess = await env.DB.prepare(
      `DELETE FROM user_sessions WHERE expires_at < ? LIMIT ?`
    ).bind(now - 7 * 86400000, BATCH_LIMIT).run();
    results.purged_sessions = sess.meta?.changes || 0;
  } catch (e) {
    results.session_error = String(e?.message || e).slice(0, 100);
  }

  try {
    const audit = await env.DB.prepare(
      `DELETE FROM audit_logs WHERE created_at < ? LIMIT ?`
    ).bind(now - 90 * 86400000, BATCH_LIMIT).run();
    results.purged_audit = audit.meta?.changes || 0;
  } catch (e) {
    results.audit_error = String(e?.message || e).slice(0, 100);
  }

  try {
    const cfl = await env.DB.prepare(
      `DELETE FROM content_filter_logs WHERE created_at < ? LIMIT ?`
    ).bind(now - 30 * 86400000, BATCH_LIMIT).run();
    results.purged_filter_logs = cfl.meta?.changes || 0;
  } catch (e) {
    results.filter_error = String(e?.message || e).slice(0, 100);
  }

  try {
    const raw = await env.KV.get('cachekeys', 'json');
    if (Array.isArray(raw) && raw.length > 400) {
      await env.KV.put('cachekeys', JSON.stringify(raw.slice(0, 200)));
      results.cachekeys_trimmed = true;
    }
  } catch { /* ignore */ }

  await writeAudit(env, {
    actorId: 'system',
    action: 'system.maintenance',
    targetType: 'system',
    detail: results,
  });

  return results;
}

async function importBannedWords(env, adminId, words, level = 'warn', replacement = null) {
  let inserted = 0;
  let skipped = 0;
  const now = Date.now();
  const batch = [];
  for (const w of words.slice(0, 1000)) {
    const word = String(w).trim().slice(0, 64);
    if (!word) continue;
    const exist = await env.DB.prepare(
      'SELECT 1 AS x FROM banned_words WHERE word = ?'
    ).bind(word).first();
    if (exist) { skipped++; continue; }
    batch.push(env.DB.prepare(
      `INSERT INTO banned_words (id, word, level, replacement, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(`bw_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      word, level, replacement, adminId, now));
    inserted++;
    if (batch.length >= 100) {
      await env.DB.batch(batch.splice(0));
    }
  }
  if (batch.length) await env.DB.batch(batch);
  return { inserted, skipped };
}


// ===== lib/aiTriggerSmart.js =====
/**
 * smart 模式：AI 相关性判断
 */

const HEURISTIC_MIN_LEN = 20;

function dedupeKey(convId) {
  return `smart:${convId}`;
}

async function smartShouldTrigger(env, cfg, convId, message, aiNames) {
  for (const name of aiNames) {
    if (name && message.includes(`@${name}`)) {
      return { should: true, reason: 'mention' };
    }
  }

  try {
    const recent = await env.KV.get(dedupeKey(convId));
    if (recent === '1') return { should: false, reason: 'cooldown' };
  } catch { /* KV 失败不阻断 */ }

  try {
    const names = aiNames.filter(Boolean).slice(0, 8).join('、') || 'AI 角色';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    const res = await fetch(chatUrl(cfg.base_url), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${cfg.api_key}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          {
            role: 'system',
            content: '你是对话触发判断器。判断用户消息是否需要角色扮演 AI 回复。'
              + '只输出 JSON：{"reply": true} 或 {"reply": false}。'
              + '规则：明确向角色提问、推进剧情、描述动作与角色互动 → true；'
              + '纯系统指令（/roll、设置命令）、日常闲聊与角色无关、过短的语气词 → false。',
          },
          {
            role: 'user',
            content: `会话角色：${names}\n用户消息：${message.slice(0, 500)}`,
          },
        ],
        max_tokens: 16,
        temperature: 0,
        stream: false,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const text = (data?.choices?.[0]?.message?.content || '').trim();
      const m = text.match(/\{[^{}]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        const should = parsed.reply === true;
        await env.KV.put(dedupeKey(convId), '1', { expirationTtl: 5 }).catch(() => {});
        return { should, reason: 'llm_judge' };
      }
    }
  } catch {
    // 超时/网络错误 → 降级
  }

  await env.KV.put(dedupeKey(convId), '1', { expirationTtl: 5 }).catch(() => {});
  const mentioned = aiNames.some((n) => n && message.includes(n));
  const should = mentioned || message.length >= HEURISTIC_MIN_LEN;
  return { should, reason: 'heuristic_fallback' };
}

function chatUrl(baseUrl) {
  let u = (baseUrl || '').replace(/\/+$/, '');
  if (!u.endsWith('/v1')) u += '/v1';
  return `${u}/chat/completions`;
}


// ===== lib/aiTrigger.js =====
/**
 * AI 触发分发引擎 v4.0（第 11 项）
 * 5 种触发模式：mention / always / random / manual / smart
 * 群聊多 AI 逐个响应（带延迟）
 */

/**
 * 确定哪些 AI 角色应该回复
 * @param env - Worker 环境
 * @param conversationId - 会话 ID
 * @param triggerUserId - 触发用户 ID
 * @param userMessage - 用户消息内容
 * @param characters - 会话中的所有 AI 角色
 * @returns { charIds: string[], mode: string }
 */
async function determineResponders(env, conversationId, triggerUserId, userMessage, characters) {
  // 读取会话设置
  const settings = await env.DB.prepare(
    'SELECT * FROM conversation_settings WHERE conversation_id = ?'
  ).bind(conversationId).first() || {};

  const mode = settings.trigger_mode || settings.ai_reply_mode || 'smart';

  switch (mode) {
    case 'mention': {
      // 被 @ 的角色进队列
      const mentioned = findMentioned(characters, userMessage);
      return { charIds: mentioned, mode };
    }
    case 'always': {
      // 所有 AI 进队列
      return { charIds: characters.map((c) => c.id), mode };
    }
    case 'random': {
      // 掷概率，命中进队列
      const chance = settings.trigger_chance ?? 100;
      const roll = Math.random() * 100;
      if (roll < chance) {
        // 随机选一个
        const pick = characters[Math.floor(Math.random() * characters.length)];
        return { charIds: pick ? [pick.id] : [], mode };
      }
      return { charIds: [], mode };
    }
    case 'manual': {
      // 不触发（需手动点按钮）
      return { charIds: [], mode };
    }
    case 'smart': {
      // AI 判断相关性
      const result = await smartShouldTrigger(env, {
        conversationId,
        triggerUserId,
        userMessage,
        characters,
        settings,
      });
      return { charIds: result.charIds || [], mode };
    }
    default:
      return { charIds: [], mode };
  }
}

/** 从消息中找出被 @ 的角色 */
function findMentioned(characters, message) {
  if (!message) return [];
  const mentioned = [];
  for (const c of characters) {
    // 匹配 @角色名 或 @角色id
    const patterns = [
      new RegExp(`@${escapeRegExp(c.name)}\\b`, 'i'),
      new RegExp(`@${escapeRegExp(c.id)}`, 'i'),
      new RegExp(`@${escapeRegExp(c.nickname_in_chat || c.name)}\\b`, 'i'),
    ];
    if (patterns.some((p) => p.test(message))) {
      mentioned.push(c.id);
    }
  }
  return mentioned;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 应用每轮最大回复数限制
 */
function applyMaxReplies(charIds, maxReplies) {
  if (!maxReplies || maxReplies <= 0) return charIds;
  return charIds.slice(0, maxReplies);
}

/**
 * 获取延迟秒数
 */
function getReplyDelay(settings) {
  const delay = settings.ai_reply_delay ?? 2;
  return Math.max(0, Math.min(30, delay)) * 1000; // 毫秒
}

/**
 * 检查是否应该自动生成摘要
 * 触发条件：消息数达到 threshold（默认 40）且距上次摘要超过 N 条
 */
async function shouldAutoSummarize(env, conversationId, settings) {
  if (!settings.auto_summary) return false;
  const threshold = settings.summary_threshold || 40;

  const msgCount = (await env.DB.prepare(
    'SELECT COUNT(*) AS c FROM messages WHERE conversation_id = ? AND is_deleted = 0'
  ).bind(conversationId).first())?.c || 0;

  if (msgCount < threshold) return false;

  // 检查距上次摘要的消息数
  const lastSummary = await env.DB.prepare(
    'SELECT created_at, covered_to_id FROM conversation_summaries WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1'
  ).bind(conversationId).first();

  if (!lastSummary) return true;

  const msgsSinceSummary = (await env.DB.prepare(
    'SELECT COUNT(*) AS c FROM messages WHERE conversation_id = ? AND created_at > ? AND is_deleted = 0'
  ).bind(conversationId, lastSummary.created_at).first())?.c || 0;

  // 距上次摘要超过 threshold/2 条就再生成
  return msgsSinceSummary >= Math.floor(threshold / 2);
}

/**
 * 群聊多 AI 逐个响应队列
 * 由 messages.js 发送消息后调用
 */
async function queueMultiAiResponses(env, ctx, {
  conversationId,
  triggerUserId,
  userMessage,
}) {
  // 读取角色
  const { results: charRows } = await env.DB.prepare(
    `SELECT c.*, cm.nickname_in_chat FROM conversation_members cm
       JOIN characters c ON c.id = cm.member_id
      WHERE cm.conversation_id = ? AND cm.member_type = 'character' AND cm.left_at IS NULL
      ORDER BY cm.joined_at ASC`
  ).bind(conversationId).all();
  const characters = charRows || [];
  if (!characters.length) return { queued: 0 };

  // 确定回复者
  const { charIds, mode } = await determineResponders(
    env, conversationId, triggerUserId, userMessage, characters
  );
  if (!charIds.length) return { queued: 0, mode };

  // 读取设置
  const settings = await env.DB.prepare(
    'SELECT * FROM conversation_settings WHERE conversation_id = ?'
  ).bind(conversationId).first() || {};

  // 应用每轮最大回复数
  const maxReplies = settings.ai_max_replies_per_turn || 1;
  const queue = applyMaxReplies(charIds, maxReplies);

  // 检查是否已有生成任务
  const lockKey = `genlock:${conversationId}`;
  if (await env.KV.get(lockKey)) return { queued: 0, mode, reason: 'already_generating' };

  // 写入队列到 KV
  const queueData = {
    conversation_id: conversationId,
    trigger_user_id: triggerUserId,
    character_ids: queue,
    mode,
    delay_ms: getReplyDelay(settings),
    created_at: Date.now(),
  };
  await env.KV.put(`ai_queue:${conversationId}`, JSON.stringify(queueData), { expirationTtl: 300 });

  // 异步执行队列
  ctx?.waitUntil?.(executeAiQueue(env, conversationId));

  return { queued: queue.length, mode, queue };
}

/**
 * 执行 AI 回复队列（逐个响应）
 */
async function executeAiQueue(env, conversationId) {
  const raw = await env.KV.get(`ai_queue:${conversationId}`);
  if (!raw) return;

  let queueData;
  try { queueData = JSON.parse(raw); } catch { return; }

  const { character_ids: charIds, trigger_user_id: triggerUserId, delay_ms: delayMs } = queueData;
  if (!charIds?.length) return;

  // 释放锁（允许后续触发）
  await env.KV.delete(`genlock:${conversationId}`).catch(() => {});

  for (let i = 0; i < charIds.length; i++) {
    // 检查队列是否被取消
    const current = await env.KV.get(`ai_queue:${conversationId}`);
    if (!current) break;

    const charId = charIds[i];

    try {
      // 逐个生成（同步等待完成）
      await generateSingleAiReply(env, {
        conversationId,
        triggerUserId,
        characterId: charId,
      });
    } catch (e) {
      console.error('AI_QUEUE_ERROR', conversationId, charId, e?.message || e);
    }

    // 等待延迟（最后一个不用等）
    if (i < charIds.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  // 清理队列
  await env.KV.delete(`ai_queue:${conversationId}`).catch(() => {});
}

/** 生成单个 AI 回复 */
async function generateSingleAiReply(env, { conversationId, triggerUserId, characterId }) {
  // 动态导入避免循环依赖
  const { generateAiReplyForCharacter } = generateAiReplyForCharacter;
  await generateAiReplyForCharacter(env, {
    conversationId,
    triggerUserId,
    characterId,
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ===== lib/worldbook.js =====
/**
 * 世界书引擎
 */

const TOKEN_PER_CHAR = 1;

async function loadEntries(env, conversationId) {
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.key, e.secondary_keys, e.content, e.priority, e.is_constant,
            e.position, e.case_sensitive, e.match_mode, e.token_budget
       FROM conversation_worldbooks cw
       JOIN worldbook_entries e ON e.worldbook_id = cw.worldbook_id
      WHERE cw.conversation_id = ? AND e.enabled = 1
      ORDER BY cw.sort_order ASC, e.priority DESC`
  ).bind(conversationId).all();
  return results || [];
}

function matches(entry, corpus) {
  const flags = entry.case_sensitive ? 'g' : 'gi';
  const keys = [entry.key, ...safeArr(entry.secondary_keys)].filter(Boolean);
  for (let k of keys) {
    if (!entry.case_sensitive) k = k.toLowerCase();
    const text = entry.case_sensitive ? corpus : corpus.toLowerCase();
    switch (entry.match_mode) {
      case 'starts_with':
        if (text.startsWith(k)) return true;
        break;
      case 'exact':
        if (text === k) return true;
        break;
      case 'regex':
        try {
          if (new RegExp(k, flags).test(corpus)) return true;
        } catch { /* 非法正则静默跳过 */ }
        break;
      case 'contains':
      default:
        if (text.includes(k)) return true;
    }
  }
  return false;
}

function safeArr(v) {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; }
  catch { return []; }
}

function clip(text, budget) {
  const max = Math.max(50, (budget || 200) / TOKEN_PER_CHAR);
  return text.length > max ? text.slice(0, max) + '…' : text;
}

async function buildWorldbookBlocks(env, conversationId, corpus) {
  const entries = await loadEntries(env, conversationId);
  if (entries.length === 0) return { before: '', after: '' };

  const triggered = [];
  for (const e of entries) {
    if (e.is_constant || matches(e, corpus)) triggered.push(e);
  }
  const list = triggered.sort((a, b) => b.priority - a.priority);

  const before = [];
  const after = [];
  for (const e of list) {
    const block = `- ${clip(e.content, e.token_budget)}`;
    if (e.position === 'before_char') before.push(block);
    else after.push(block);
  }
  return {
    before: before.length ? `[世界书（前置）]\n${before.join('\n')}` : '',
    after: after.length ? `[世界书（后置）]\n${after.join('\n')}` : '',
  };
}



// ===== Worker 入口 =====
export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        const results = await runMaintenance(env);
        console.log('MAINTENANCE_DONE', JSON.stringify(results));
      } catch (e) {
        console.error('MAINTENANCE_ERROR', e?.stack || e);
      }
    })());
  },
};
