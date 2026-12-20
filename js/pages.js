/**
 * 页面路由注册 - 16 个页面
 */

import { navigate } from './router.js';
import { getState, setState, subscribe } from './state.js';
import { requireAuth, requireAdmin, checkAuth } from './auth.js';
import { showToast, showModal, renderAvatar, renderEmpty, renderLoading, renderSkeletonCards, escapeHtml, escapeAttr, formatTime, formatNumber, debounce } from './ui.js';
import { api } from './api.js';
import * as C from './components.js';

// ========== 1. 登录页 ==========
function LoginPage() {
  return `
    <div class="auth-page">
      <div class="auth-card">
        <div class="auth-header">
          <div class="logo">🌙 夜航船</div>
          <h1>欢迎回来</h1>
          <p class="subtitle">登录你的夜航船账号</p>
        </div>

        <form id="login-form" class="auth-form">
          <div class="form-group">
            <label for="login-username">用户名</label>
            <input type="text" id="login-username" class="input" placeholder="输入用户名" required autocomplete="username" />
          </div>

          <div class="form-group">
            <label for="login-password">密码</label>
            <input type="password" id="login-password" class="input" placeholder="输入密码" required autocomplete="current-password" />
          </div>

          <div id="login-error" class="form-error" style="display:none;"></div>

          <button type="submit" class="btn btn-primary btn-block">登录</button>
        </form>

        <div class="auth-divider"><span>或</span></div>

        <button class="btn btn-outline btn-block" id="check-status-btn">
          查询注册审核状态
        </button>

        <div id="approval-status" class="approval-status" style="display:none;"></div>

        <div class="auth-footer">
          <span>还没有账号？</span>
          <a href="#/register" class="link">注册新账号</a>
        </div>
      </div>
    </div>
  `;
}

function mountLogin(container) {
  container.querySelector('#login-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.innerHTML = '<div class="spinner spinner-sm"></div> 登录中...';
    try {
      const { api: apiClient } = await import('./api.js');
      const { login } = await import('./auth.js');
      const username = container.querySelector('#login-username').value.trim();
      const password = container.querySelector('#login-password').value;
      await login(username, password);
      showToast('登录成功', 'success');
      navigate('/');
    } catch (err) {
      showToast(err.message || '登录失败', 'error');
      btn.disabled = false;
      btn.textContent = '登录';
    }
  });
}

// ========== 2. 注册页 ==========
function RegisterPage() {
  return `
    <div class="auth-page">
      <div class="auth-card">
        <div class="auth-header">
          <div class="logo">🌙 夜航船</div>
          <h1>创建账号</h1>
          <p class="subtitle">注册后需管理员审核通过才能登录</p>
        </div>

        <div class="approval-notice">
          <span class="notice-icon">⏳</span>
          <span>提交注册申请后，管理员审核通过你才能登录。请耐心等待通知。</span>
        </div>

        <form id="register-form" class="auth-form">
          <div class="form-group">
            <label for="reg-username">用户名 *</label>
            <input type="text" id="reg-username" class="input" placeholder="3-32位，字母数字下划线或中文" required minlength="3" maxlength="32" />
          </div>

          <div class="form-group">
            <label for="reg-nickname">昵称 *</label>
            <input type="text" id="reg-nickname" class="input" placeholder="显示名称" required maxlength="32" />
          </div>

          <div class="form-group">
            <label for="reg-password">密码 *</label>
            <input type="password" id="reg-password" class="input" placeholder="至少8位，含字母和数字" required minlength="8" />
            <div class="password-strength" id="password-strength"></div>
          </div>

          <div class="form-group">
            <label for="reg-confirm">确认密码 *</label>
            <input type="password" id="reg-confirm" class="input" placeholder="再次输入密码" required />
          </div>

          <div class="form-group">
            <label for="reg-dob">出生日期 *</label>
            <input type="date" id="reg-dob" class="input" required />
            <div class="hint">用于年龄分级，确保你达到法定年龄</div>
          </div>

          <div class="form-group">
            <label for="reg-email">邮箱（可选）</label>
            <input type="email" id="reg-email" class="input" placeholder="用于找回密码，可不填" />
          </div>

          <div class="form-group">
            <label for="reg-reason">申请理由（可选）</label>
            <textarea id="reg-reason" class="textarea" rows="2" placeholder="简单介绍一下自己，有助于审核通过"></textarea>
          </div>

          <button type="submit" class="btn btn-primary btn-block">提交注册申请</button>
        </form>

        <div class="auth-footer">
          <span>已有账号？</span>
          <a href="#/login" class="link">立即登录</a>
        </div>

        <div id="register-result" class="register-result" style="display:none;"></div>
      </div>
    </div>
  `;
}

function mountRegister(container) {
  container.querySelector('#register-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const username = container.querySelector('#reg-username').value.trim();
    const nickname = container.querySelector('#reg-nickname').value.trim();
    const email = container.querySelector('#reg-email').value.trim();
    const password = container.querySelector('#reg-password').value;
    const password2 = container.querySelector('#reg-password2').value;
    if (password !== password2) { showToast('两次密码不一致', 'error'); return; }
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.innerHTML = '<div class="spinner spinner-sm"></div> 注册中...';
    try {
      const { register } = await import('./auth.js');
      await register(username, email, password, nickname || username);
      showToast('注册成功，请登录', 'success');
      navigate('/login');
    } catch (err) {
      showToast(err.message || '注册失败', 'error');
      btn.disabled = false;
      btn.textContent = '注册';
    }
  });
}

// ========== 3. 首页 ==========
function HomePage() {
  return `
    <div>
      <div class="page-header">
        <div>
          <h1 class="page-title">首页</h1>
          <p class="page-subtitle">欢迎回来，探索你的世界线</p>
        </div>
      </div>
      <div id="home-content">
        ${renderSkeletonCards(6)}
      </div>
    </div>
  `;
}

async function mountHome(container) {
  const content = container.querySelector('#home-content');
  try {
    const [characters, conversations] = await Promise.all([
      api.get('/characters?visibility=public&limit=8&sort=popular').catch(() => []),
      api.get('/conversations?limit=5').catch(() => []),
    ]);
    const chars = Array.isArray(characters) ? characters : (characters?.items || []);
    const convs = Array.isArray(conversations) ? conversations : (conversations?.items || []);
    content.innerHTML = `
      ${convs.length ? `
        <div class="mb-6">
          <div class="flex items-center justify-between mb-3">
            <h2 class="text-lg text-bold">继续对话</h2>
            <a href="#/conversations" class="text-sm text-accent">查看全部</a>
          </div>
          <div class="card">
            <div class="card-body" style="padding:var(--space-2)">
              ${convs.map(c => C.conversationItem(c)).join('')}
            </div>
          </div>
        </div>
      ` : ''}
      <div>
        <div class="flex items-center justify-between mb-3">
          <h2 class="text-lg text-bold">热门角色</h2>
          <a href="#/characters" class="text-sm text-accent">查看全部</a>
        </div>
        <div class="grid grid-3 char-grid" style="gap:var(--space-4)">
          ${chars.length ? chars.map(c => C.characterCard(c)).join('') : renderEmpty('🎭', '暂无角色', '还没有公开的角色，来创建第一个吧')}
        </div>
      </div>
    `;
  } catch (e) {
    content.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
  }
}

// ========== 4. 对话列表页 ==========
function ConversationsPage() {
  return `
    <div class="chat-layout">
      <div class="chat-sidebar">
        <div class="p-4" style="border-bottom:1px solid var(--border)">
          <div class="flex items-center justify-between mb-3">
            <h2 class="text-lg text-bold">对话</h2>
            <button class="btn btn-sm btn-primary" id="new-conv-btn">+ 新对话</button>
          </div>
          <div class="search-bar">
            <span class="search-bar-icon">🔍</span>
            <input type="text" class="input" id="conv-search" placeholder="搜索对话..." style="padding-left:32px">
          </div>
        </div>
        <div id="conv-list" class="scroll-y flex-1" style="padding:var(--space-2)">
          ${renderLoading()}
        </div>
      </div>
      <div class="chat-main" id="chat-main">
        <div class="flex items-center justify-center h-full">
          ${renderEmpty('💬', '选择一个对话', '从左侧选择一个对话开始聊天')}
        </div>
      </div>
    </div>
  `;
}

async function mountConversations(container) {
  const listEl = container.querySelector('#conv-list');
  const searchEl = container.querySelector('#conv-search');

  async function loadConversations(filter = '') {
    try {
      const data = await api.get(`/conversations?limit=50${filter ? `&q=${encodeURIComponent(filter)}` : ''}`);
      const convs = Array.isArray(data) ? data : (data?.items || []);
      if (!convs.length) {
        listEl.innerHTML = renderEmpty('💬', '暂无对话', '开始一段新的对话吧');
        return;
      }
      listEl.innerHTML = convs.map(c => C.conversationItem(c)).join('');
      listEl.querySelectorAll('[data-conv-id]').forEach(el => {
        el.addEventListener('click', () => {
          location.hash = '/chat/' + el.dataset.convId;
        });
      });
    } catch (e) {
      listEl.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
    }
  }

  loadConversations();
  searchEl?.addEventListener('input', debounce(e => loadConversations(e.target.value), 300));
  container.querySelector('#new-conv-btn')?.addEventListener('click', () => navigate('/characters'));
}

// ========== 5. 聊天页 ==========
function ChatPage(params) {
  return `
    <div class="chat-layout">
      <div class="chat-sidebar" id="chat-sidebar">
        <div class="p-4" style="border-bottom:1px solid var(--border)">
          <div class="flex items-center justify-between mb-3">
            <h2 class="text-lg text-bold">对话</h2>
            <button class="btn btn-sm btn-primary" id="new-conv-btn">+ 新对话</button>
          </div>
        </div>
        <div id="conv-list" class="scroll-y flex-1" style="padding:var(--space-2)"></div>
      </div>
      <div class="chat-main">
        <div id="chat-header" class="flex items-center gap-3 p-4" style="border-bottom:1px solid var(--border);background:var(--bg-secondary)">
          ${renderLoading('40px')}
        </div>
        <div id="chat-messages" class="scroll-y flex-1" style="padding:var(--space-4)">
          ${renderLoading()}
        </div>
        <div id="chat-input-area" class="p-4" style="border-top:1px solid var(--border);background:var(--bg-secondary)">
          <div class="flex gap-2">
            <textarea class="textarea" id="chat-input" placeholder="输入消息... (Enter 发送, Shift+Enter 换行)" rows="1" style="resize:none;max-height:120px"></textarea>
            <button class="btn btn-primary" id="send-btn" style="align-self:flex-end">发送</button>
          </div>
        </div>
      </div>
      <div class="chat-detail" id="chat-detail">
        <div class="p-4" style="border-bottom:1px solid var(--border)">
          <h3 class="text-bold">角色信息</h3>
        </div>
        <div id="char-detail" class="scroll-y flex-1 p-4">
          ${renderLoading()}
        </div>
      </div>
    </div>
  `;
}

async function mountChat(container, params) {
  const convId = params.id;
  const messagesEl = container.querySelector('#chat-messages');
  const inputEl = container.querySelector('#chat-input');
  const sendBtn = container.querySelector('#send-btn');
  const headerEl = container.querySelector('#chat-header');
  const detailEl = container.querySelector('#char-detail');

  // 加载对话
  let conversation;
  try {
    conversation = await api.get(`/conversations/${convId}`);
    setState('activeConversation', conversation);
  } catch (e) {
    messagesEl.innerHTML = renderEmpty('⚠️', '对话不存在', e.message);
    return;
  }

  // 渲染头部
  headerEl.innerHTML = `
    ${renderAvatar({ nickname: conversation.character_name, avatar: conversation.character_avatar }, 'md')}
    <div style="flex:1;min-width:0">
      <div class="text-bold">${escapeHtml(conversation.character_name || '未知角色')}</div>
      <div class="text-sm text-faint">${escapeHtml(conversation.character_description || '')}</div>
    </div>
    <button class="btn btn-sm btn-ghost" id="toggle-detail">详情</button>
  `;

  // 加载角色详情
  if (conversation.character_id) {
    try {
      const char = await api.get(`/characters/${conversation.character_id}`);
      detailEl.innerHTML = `
        <div class="text-center mb-4">
          ${renderAvatar(char, '2xl')}
          <div class="text-bold mt-2">${escapeHtml(char.name)}</div>
          <div class="text-sm text-muted">${escapeHtml(char.description || '')}</div>
        </div>
        <div class="hud-section">
          <div class="hud-section-title">标签</div>
          <div class="flex flex-wrap gap-2">${C.characterCard(char).match(/class="tag[^"]*"[^>]*>[^<]+/g)?.map(t => t.replace(/class="tag[^"]*"/, 'class="tag"').replace('>', '>')).join('') || ''}</div>
        </div>
      `;
    } catch {}
  }

  // 加载消息
  async function loadMessages() {
    try {
      const data = await api.get(`/messages?conversation_id=${convId}&limit=50`);
      const msgs = Array.isArray(data) ? data : (data?.items || []);
      const user = getState().user;
      messagesEl.innerHTML = msgs.length
        ? msgs.reverse().map(m => C.messageBubble(m, m.sender_id === user?.id)).join('')
        : renderEmpty('💬', '开始对话', '发送第一条消息吧');
      messagesEl.scrollTop = messagesEl.scrollHeight;
    } catch (e) {
      messagesEl.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
    }
  }

  loadMessages();

  // 发送消息
  async function sendMessage() {
    const content = inputEl.value.trim();
    if (!content) return;
    inputEl.value = '';
    sendBtn.disabled = true;

    // 立即显示用户消息
    const user = getState().user;
    const tempMsg = { id: 'temp-' + Date.now(), content, sender_id: user?.id, created_at: Date.now(), type: 'user' };
    messagesEl.insertAdjacentHTML('beforeend', C.messageBubble(tempMsg, true));
    messagesEl.scrollTop = messagesEl.scrollHeight;

    try {
      // 发送消息
      const sentMsg = await api.post('/messages', { conversation_id: convId, content, type: 'text' });

      // 触发 AI 回复
      try {
        const aiResp = await api.post(`/conversations/${convId}/ai-reply`, { character_id: charId || undefined });
        if (aiResp?.content) {
          const aiMsg = { id: 'ai-' + Date.now(), content: aiResp.content, sender_id: null, created_at: Date.now(), type: 'ai' };
          messagesEl.insertAdjacentHTML('beforeend', C.messageBubble(aiMsg, false));
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      } catch (aiErr) {
        // AI 回复失败不阻塞
        console.warn('AI reply failed:', aiErr);
      }
    } catch (e) {
      showToast(e.message || '发送失败', 'error');
      inputEl.value = content;
    } finally {
      sendBtn.disabled = false;
      inputEl.focus();
    }
  }

  sendBtn?.addEventListener('click', sendMessage);
  inputEl?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
}

// ========== 6. 角色列表页 ==========
function CharactersPage() {
  return `
    <div>
      <div class="page-header">
        <div>
          <h1 class="page-title">角色</h1>
          <p class="page-subtitle">发现和创建 AI 角色</p>
        </div>
        <div class="page-actions">
          <div class="search-bar">
            <span class="search-bar-icon">🔍</span>
            <input type="text" class="input" id="char-search" placeholder="搜索角色..." style="padding-left:32px;width:240px">
          </div>
          <select class="select" id="char-sort" style="width:120px">
            <option value="popular">热门</option>
            <option value="newest">最新</option>
            <option value="updated">最近更新</option>
          </select>
          <button class="btn btn-primary" id="create-char-btn">+ 创建角色</button>
        </div>
      </div>
      <div id="char-grid" class="grid grid-3 char-grid" style="gap:var(--space-4)">
        ${renderSkeletonCards(6)}
      </div>
      <div id="char-pagination"></div>
    </div>
  `;
}

async function mountCharacters(container) {
  const gridEl = container.querySelector('#char-grid');
  const searchEl = container.querySelector('#char-search');
  const sortEl = container.querySelector('#char-sort');
  let page = 1;

  async function loadCharacters() {
    const q = searchEl?.value?.trim();
    const sort = sortEl?.value || 'popular';
    try {
      const data = await api.get(`/characters?visibility=public&page=${page}&limit=12&sort=${sort}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
      const chars = Array.isArray(data) ? data : (data?.items || []);
      const total = data?.total || chars.length;
      const totalPages = Math.ceil(total / 12);
      gridEl.innerHTML = chars.length
        ? chars.map(c => C.characterCard(c)).join('')
        : renderEmpty('🎭', '暂无角色', '还没有公开的角色');
      container.querySelector('#char-pagination').innerHTML = totalPages > 1 ? C.pagination(page, totalPages, p => { page = p; loadCharacters(); }) : '';
      // 绑定分页
      container.querySelectorAll('.page-btn[data-page]').forEach(btn => {
        btn.addEventListener('click', () => { page = parseInt(btn.dataset.page); loadCharacters(); });
      });
    } catch (e) {
      gridEl.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
    }
  }

  loadCharacters();
  searchEl?.addEventListener('input', debounce(() => { page = 1; loadCharacters(); }, 300));
  sortEl?.addEventListener('change', () => { page = 1; loadCharacters(); });
  container.querySelector('#create-char-btn')?.addEventListener('click', () => navigate('/characters/new'));
}

// ========== 7. 角色详情页 ==========
function CharacterDetailPage(params) {
  return `
    <div id="char-detail-page">
      ${renderLoading('60vh')}
    </div>
  `;
}

async function mountCharacterDetail(container, params) {
  const el = container.querySelector('#char-detail-page');
  try {
    const char = await api.get(`/characters/${params.id}`);
    const tags = char.tags ? (typeof char.tags === 'string' ? JSON.parse(char.tags || '[]') : char.tags) : [];
    el.innerHTML = `
      <div class="flex items-center gap-2 mb-4">
        <button class="btn btn-sm btn-ghost" onclick="history.back()">← 返回</button>
      </div>
      <div class="card mb-4">
        ${char.cover_image ? `<div style="height:200px;overflow:hidden"><img src="${escapeAttr(char.cover_image)}" alt="" style="width:100%;height:100%;object-fit:cover"></div>` : ''}
        <div class="card-body">
          <div class="flex items-start gap-4">
            ${renderAvatar(char, '2xl')}
            <div style="flex:1;min-width:0">
              <div class="flex items-center gap-2 flex-wrap">
                <h1 class="text-2xl text-bold">${escapeHtml(char.name)}</h1>
                ${char.is_featured ? '<span class="badge badge-primary">精选</span>' : ''}
                <span class="badge badge-neutral">${char.content_rating || 'safe'}</span>
              </div>
              <div class="text-muted mt-1">by ${escapeHtml(char.creator_name || '匿名')}</div>
              <div class="text-sm text-faint mt-1">
                💬 ${formatNumber(char.message_count || 0)} · ❤️ ${formatNumber(char.like_count || 0)} · 👁 ${formatNumber(char.view_count || 0)}
              </div>
            </div>
            <div class="flex gap-2">
              <button class="btn btn-primary" id="start-chat-btn">开始对话</button>
            </div>
          </div>
          <div class="mt-4">
            <p class="text-muted" style="line-height:1.8">${escapeHtml(char.description || '暂无描述')}</p>
          </div>
          ${tags.length ? `<div class="flex flex-wrap gap-2 mt-4">${tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          ${char.persona ? `
            <div class="mt-4">
              <div class="text-bold mb-2">人设</div>
              <div class="text-sm text-muted" style="line-height:1.8;white-space:pre-wrap">${escapeHtml(char.persona)}</div>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    el.querySelector('#start-chat-btn')?.addEventListener('click', async () => {
      try {
        const conv = await api.post('/conversations', { character_id: char.id });
        navigate('/chat/' + conv.id);
      } catch (e) {
        showToast(e.message || '创建对话失败', 'error');
      }
    });
  } catch (e) {
    el.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
  }
}

// ========== 8. 角色创建页 ==========
function CharacterCreatePage() {
  return `
    <div>
      <div class="page-header">
        <div>
          <h1 class="page-title">创建角色</h1>
          <p class="page-subtitle">设计你的 AI 角色</p>
        </div>
      </div>

      <div class="character-form">
        <!-- 基础信息 -->
        <div class="form-section">
          <h3>基础信息</h3>
          <div class="form-row">
            <div class="form-group">
              <label>角色名 *</label>
              <input type="text" id="char-name" class="input" placeholder="角色名称" required maxlength="64" />
            </div>
            <div class="form-group">
              <label>头像（Emoji）</label>
              <input type="text" id="char-avatar" class="input" placeholder="🎭" maxlength="8" />
            </div>
          </div>

          <div class="form-group">
            <label>基础人设 *</label>
            <textarea id="char-desc" class="textarea" rows="4" placeholder="性格、外貌、身份等基础描述"></textarea>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label>性格</label>
              <input type="text" id="char-personality" class="input" placeholder="如：温柔、傲娇、冷静" />
            </div>
            <div class="form-group">
              <label>文风</label>
              <input type="text" id="char-style" class="input" placeholder="如：文艺、口语化、古风" />
            </div>
          </div>

          <div class="form-group">
            <label>场景设定</label>
            <input type="text" id="char-scenario" class="input" placeholder="故事发生的背景场景" />
          </div>

          <div class="form-group">
            <label>开场白 *</label>
            <textarea id="char-greeting" class="textarea" rows="3" placeholder="角色的第一句话"></textarea>
          </div>
        </div>

        <!-- 扩展描述 -->
        <div class="form-section">
          <h3>扩展描述（可选）</h3>
          <div class="form-group">
            <label>世界观设定</label>
            <textarea id="char-worldview" class="textarea" rows="4" placeholder="历史、地理、种族、魔法体系、社会制度等"></textarea>
            <div class="hint">群聊中如果群组设了世界观，会优先使用群组的</div>
          </div>

          <div class="form-group">
            <label>性格细节</label>
            <textarea id="char-personality-detail" class="textarea" rows="3" placeholder="喜好、厌恶、口头禅、习惯动作"></textarea>
          </div>

          <div class="form-group">
            <label>背景故事</label>
            <textarea id="char-background-story" class="textarea" rows="3" placeholder="过去经历、重要事件"></textarea>
          </div>

          <div class="form-group">
            <label>与用户关系</label>
            <input type="text" id="char-relationship" class="input" placeholder="如：青梅竹马、师徒、陌生人" />
          </div>

          <div class="form-group">
            <label>外貌细节</label>
            <textarea id="char-appearance" class="textarea" rows="2" placeholder="服装、饰品、体态"></textarea>
          </div>

          <div class="form-group">
            <label>能力技能</label>
            <textarea id="char-abilities" class="textarea" rows="2" placeholder="特殊能力、技能设定"></textarea>
          </div>

          <div class="form-group">
            <label>禁忌</label>
            <textarea id="char-taboos" class="textarea" rows="2" placeholder="不能做的事（AI 会避免）"></textarea>
          </div>
        </div>

        <!-- 模型绑定 -->
        <div class="form-section">
          <h3>模型绑定（可选）</h3>
          <div class="hint">不绑定则使用触发对话的用户的 API 配置</div>

          <div class="form-row">
            <div class="form-group">
              <label>API 配置</label>
              <select id="char-bound-config" class="select">
                <option value="">使用触发者默认配置</option>
              </select>
            </div>
            <div class="form-group">
              <label>绑定模型</label>
              <input type="text" id="char-bound-model" class="input" placeholder="如：gpt-4o、claude-3-opus" />
            </div>
          </div>

          <div class="form-group">
            <label>独立参数（JSON，可选）</label>
            <textarea id="char-bound-params" class="textarea" rows="2" placeholder='{"temperature": 0.9, "top_p": 1.0}'></textarea>
          </div>
        </div>

        <!-- 标签与分级 -->
        <div class="form-section">
          <h3>标签与分级</h3>
          <div class="form-row">
            <div class="form-group">
              <label>标签（逗号分隔）</label>
              <input type="text" id="char-tags" class="input" placeholder="奇幻,冒险,恋爱" />
            </div>
            <div class="form-group">
              <label>内容分级</label>
              <select id="char-rating" class="select">
                <option value="safe">safe（安全）</option>
                <option value="mild">mild（轻度）</option>
                <option value="mature">mature（成熟）</option>
                <option value="explicit">explicit（限制级）</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label>可见性</label>
            <select id="char-visibility" class="select">
              <option value="private">私密（仅自己）</option>
              <option value="unlisted">不公开列出</option>
              <option value="public">公开</option>
            </select>
          </div>
        </div>

        <div class="form-actions">
          <button class="btn btn-outline" onclick="history.back()">取消</button>
          <button class="btn btn-primary" id="save-char-btn" onclick="saveCharacter()">创建角色</button>
        </div>
      </div>
    </div>
  `;
}

function mountCharacterCreate(container) {
  container.querySelector('#create-char-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.innerHTML = '<div class="spinner spinner-sm"></div> 创建中...';
    try {
      const tags = container.querySelector('#char-tags').value.split(',').map(t => t.trim()).filter(Boolean);
      const char = await api.post('/characters', {
        name: container.querySelector('#char-name').value.trim(),
        description: container.querySelector('#char-desc').value.trim(),
        persona: container.querySelector('#char-persona').value.trim(),
        avatar: container.querySelector('#char-avatar').value.trim() || null,
        cover_image: container.querySelector('#char-cover').value.trim() || null,
        tags: JSON.stringify(tags),
        content_rating: container.querySelector('#char-rating').value,
        visibility: container.querySelector('#char-visibility').value,
      });
      showToast('角色创建成功', 'success');
      navigate('/characters/' + char.id);
    } catch (err) {
      showToast(err.message || '创建失败', 'error');
      btn.disabled = false;
      btn.textContent = '创建角色';
    }
  });
}

// ========== 9. 世界线索引页 ==========
function WorldbooksPage() {
  return `
    <div>
      <div class="page-header">
        <div>
          <h1 class="page-title">世界线</h1>
          <p class="page-subtitle">管理你的世界线索引</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="create-wb-btn">+ 创建世界线</button>
        </div>
      </div>
      <div id="wb-list">
        ${renderSkeletonCards(4)}
      </div>
    </div>
  `;
}

async function mountWorldbooks(container) {
  const listEl = container.querySelector('#wb-list');
  try {
    const data = await api.get('/worldbooks');
    const items = Array.isArray(data) ? data : (data?.items || []);
    listEl.innerHTML = items.length
      ? items.map(wb => `
        <div class="card mb-3 card-clickable" onclick="location.hash='/worldbooks/${escapeAttr(wb.id)}'">
          <div class="card-body">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-3">
                <span style="font-size:var(--font-xl)">📖</span>
                <div>
                  <div class="text-bold">${escapeHtml(wb.name)}</div>
                  <div class="text-sm text-muted">${escapeHtml(wb.description || '暂无描述')}</div>
                </div>
              </div>
              <div class="flex items-center gap-3 text-sm text-faint">
                <span>${wb.entry_count || 0} 条词条</span>
                <span>${formatTime(wb.updated_at)}</span>
              </div>
            </div>
          </div>
        </div>
      `).join('')
      : renderEmpty('📖', '暂无世界线', '创建你的第一个世界线索引', '<button class="btn btn-primary" onclick="location.hash='/worldbooks'">创建世界线</button>');
  } catch (e) {
    listEl.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
  }

  container.querySelector('#create-wb-btn')?.addEventListener('click', () => {
    showModal({
      title: '创建世界线',
      content: `
        <div class="field">
          <label class="label">名称</label>
          <input type="text" class="input" id="wb-name" placeholder="世界线名称">
        </div>
        <div class="field">
          <label class="label">描述</label>
          <textarea class="textarea" id="wb-desc" placeholder="描述这个世界线..." rows="3"></textarea>
        </div>
      `,
      footer: `
        <button class="btn btn-secondary" data-close>取消</button>
        <button class="btn btn-primary" id="wb-create-confirm">创建</button>
      `,
    });
    document.querySelector('#wb-create-confirm')?.addEventListener('click', async () => {
      const name = document.querySelector('#wb-name')?.value?.trim();
      if (!name) { showToast('请输入名称', 'error'); return; }
      try {
        await api.post('/worldbooks', { name, description: document.querySelector('#wb-desc')?.value?.trim() });
        showToast('创建成功', 'success');
        document.querySelector('.modal-overlay')?.remove();
        mountWorldbooks(container);
      } catch (e) {
        showToast(e.message, 'error');
      }
    });
  });
}

// ========== 10. 世界线编辑页 ==========
function WorldbookEditPage(params) {
  return `
    <div id="wb-edit-page">
      ${renderLoading('60vh')}
    </div>
  `;
}

async function mountWorldbookEdit(container, params) {
  const el = container.querySelector('#wb-edit-page');
  try {
    const wb = await api.get(`/worldbooks/${params.id}`);
    const entries = wb.entries || [];
    el.innerHTML = `
      <div class="flex items-center justify-between mb-4">
        <div class="flex items-center gap-3">
          <button class="btn btn-sm btn-ghost" onclick="history.back()">← 返回</button>
          <h1 class="text-xl text-bold">${escapeHtml(wb.name)}</h1>
        </div>
        <button class="btn btn-primary btn-sm" id="add-entry-btn">+ 添加词条</button>
      </div>
      <div class="text-muted mb-4">${escapeHtml(wb.description || '')}</div>
      <div id="wb-entries">
        ${entries.length
          ? entries.map(e => C.worldbookEntryItem(e)).join('')
          : renderEmpty('📝', '暂无词条', '添加第一个词条来丰富这个世界线')}
      </div>
    `;
  } catch (e) {
    el.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
  }
}

// ========== 11. 设置页 ==========
function SettingsPage() {
  return `
    <div>
      <div class="page-header">
        <div>
          <h1 class="page-title">设置</h1>
          <p class="page-subtitle">个性化你的体验</p>
        </div>
      </div>

      <div class="settings-layout">
        <nav class="settings-nav">
          <button class="settings-tab active" data-tab="profile">个人资料</button>
          <button class="settings-tab" data-tab="appearance">外观与语言</button>
          <button class="settings-tab" data-tab="ai">AI 接口配置</button>
          <button class="settings-tab" data-tab="account">账号安全</button>
          <button class="settings-tab" data-tab="data">数据管理</button>
        </nav>

        <div class="settings-content">
          <div id="settings-panel" class="settings-panel">
            ${renderLoading('300px')}
          </div>
        </div>
      </div>
    </div>
  `;
}

async function mountSettings(container) {
  const el = container.querySelector('#settings-content') || container;
  
  // 渲染设置页结构
  el.innerHTML = SettingsPage().replace(/^\s*<div>\s*<div class="page-header">.*?<\/div>\s*<\/div>/s, '');
  
  // 绑定 tab
  const tabs = el.querySelectorAll('.settings-tab');
  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabs.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadSettingsTab(btn.dataset.tab);
    });
  });
  
  await loadSettingsTab('profile');
}

async function loadSettingsTab(tab) {
  const panel = document.getElementById('settings-panel');
  if (!panel) return;
  panel.innerHTML = renderLoading('300px');

  try {
    const state = getState();
    const user = state.user;
    switch (tab) {
      case 'profile': renderProfileSettings(panel, user); break;
      case 'appearance': renderAppearanceSettings(panel, user); break;
      case 'ai': await renderAiSettings(panel); break;
      case 'account': renderAccountSettings(panel, user); break;
      case 'data': renderDataSettings(panel); break;
    }
  } catch (e) {
    panel.innerHTML = `<div class="error-state"><p>${e.message}</p></div>`;
  }
}

function renderProfileSettings(panel, user) {
  panel.innerHTML = `
    <div class="settings-section">
      <h3>个人资料</h3>
      <div class="form-group">
        <label>昵称</label>
        <input type="text" id="profile-nickname" class="input" value="${escapeHtml(user?.nickname || '')}" maxlength="32" />
      </div>
      <div class="form-group">
        <label>头像（Emoji）</label>
        <input type="text" id="profile-avatar" class="input" value="${escapeHtml(user?.avatar || '👤')}" maxlength="8" />
      </div>
      <div class="form-group">
        <label>个人简介</label>
        <textarea id="profile-bio" class="textarea" rows="3" maxlength="500">${escapeHtml(user?.bio || '')}</textarea>
      </div>
      <div class="form-group">
        <label>邮箱（用于找回密码）</label>
        <input type="email" id="profile-email" class="input" value="${escapeHtml(user?.email || '')}" placeholder="可选" />
      </div>
      <button class="btn btn-primary" onclick="saveProfile()">保存资料</button>
    </div>
  `;
}

function renderAppearanceSettings(panel, user) {
  const currentLang = localStorage.getItem('yhc_lang') || 'zh-CN';
  const currentTheme = user?.theme || 'dark';
  const currentFontSize = user?.font_size || 'medium';
  const currentDensity = user?.density || 'comfortable';

  panel.innerHTML = `
    <div class="settings-section">
      <h3>语言</h3>
      <div class="form-group">
        <label>界面语言</label>
        <select id="setting-lang" class="select" onchange="changeLanguage(this.value)">
          <option value="zh-CN" ${currentLang === 'zh-CN' ? 'selected' : ''}>简体中文</option>
          <option value="zh-TW" ${currentLang === 'zh-TW' ? 'selected' : ''}>繁體中文</option>
          <option value="ja" ${currentLang === 'ja' ? 'selected' : ''}>日本語</option>
          <option value="ko" ${currentLang === 'ko' ? 'selected' : ''}>한국어</option>
          <option value="en" ${currentLang === 'en' ? 'selected' : ''}>English</option>
        </select>
      </div>
    </div>

    <div class="settings-section">
      <h3>主题</h3>
      <div class="theme-options">
        <label class="theme-option ${currentTheme === 'dark' ? 'active' : ''}">
          <input type="radio" name="theme" value="dark" ${currentTheme === 'dark' ? 'checked' : ''} onchange="changeTheme('dark')" />
          <div class="theme-preview dark-preview"></div>
          <span>暗色</span>
        </label>
        <label class="theme-option ${currentTheme === 'light' ? 'active' : ''}">
          <input type="radio" name="theme" value="light" ${currentTheme === 'light' ? 'checked' : ''} onchange="changeTheme('light')" />
          <div class="theme-preview light-preview"></div>
          <span>亮色</span>
        </label>
        <label class="theme-option ${currentTheme === 'auto' ? 'active' : ''}">
          <input type="radio" name="theme" value="auto" ${currentTheme === 'auto' ? 'checked' : ''} onchange="changeTheme('auto')" />
          <div class="theme-preview auto-preview"></div>
          <span>跟随系统</span>
        </label>
      </div>
    </div>

    <div class="settings-section">
      <h3>字体大小</h3>
      <div class="form-group">
        <select class="select" onchange="savePreference('font_size', this.value)">
          <option value="small" ${currentFontSize === 'small' ? 'selected' : ''}>小</option>
          <option value="medium" ${currentFontSize === 'medium' ? 'selected' : ''}>中</option>
          <option value="large" ${currentFontSize === 'large' ? 'selected' : ''}>大</option>
        </select>
      </div>
    </div>

    <div class="settings-section">
      <h3>密度</h3>
      <div class="form-group">
        <select class="select" onchange="savePreference('density', this.value)">
          <option value="comfortable" ${currentDensity === 'comfortable' ? 'selected' : ''}>宽松</option>
          <option value="compact" ${currentDensity === 'compact' ? 'selected' : ''}>紧凑</option>
        </select>
      </div>
    </div>
  `;
}

async function renderAiSettings(panel) {
  try {
    const { list } = await api.get('/config/api');
    panel.innerHTML = `
      <div class="settings-section">
        <h3>AI 接口配置</h3>
        <p class="hint">配置你自己的 API，用于 AI 对话</p>
        
        <div class="api-config-list">
          ${list.length ? list.map((cfg) => `
            <div class="api-config-item ${cfg.is_default ? 'default' : ''}">
              <div class="config-info">
                <div class="config-name">${escapeHtml(cfg.name)} ${cfg.is_default ? '⭐' : ''}</div>
                <div class="config-meta">${escapeHtml(cfg.base_url)} · ${escapeHtml(cfg.model)}</div>
                <div class="config-key">${escapeHtml(cfg.api_key_masked)}</div>
              </div>
              <div class="config-actions">
                ${!cfg.is_default ? `<button class="btn btn-sm btn-outline" onclick="setDefaultConfig('${cfg.id}')">设为默认</button>` : ''}
                <button class="btn btn-sm btn-danger" onclick="deleteConfig('${cfg.id}')">删除</button>
              </div>
            </div>
          `).join('') : '<div class="empty-state">还没有配置，点击下方添加</div>'}
        </div>

        <button class="btn btn-primary" onclick="showAddConfigModal()">+ 添加配置</button>
      </div>
    `;
  } catch (e) {
    panel.innerHTML = `<div class="error-state"><p>${e.message}</p></div>`;
  }
}

function renderAccountSettings(panel, user) {
  panel.innerHTML = `
    <div class="settings-section">
      <h3>修改密码</h3>
      <div class="form-group">
        <label>当前密码</label>
        <input type="password" id="old-password" class="input" />
      </div>
      <div class="form-group">
        <label>新密码</label>
        <input type="password" id="new-password" class="input" placeholder="至少8位，含字母和数字" />
      </div>
      <div class="form-group">
        <label>确认新密码</label>
        <input type="password" id="confirm-password" class="input" />
      </div>
      <button class="btn btn-primary" onclick="changePassword()">修改密码</button>
    </div>

    <div class="settings-section">
      <h3>登录设备</h3>
      <div id="sessions-list">${renderLoading('100px')}</div>
      <button class="btn btn-danger" onclick="logoutAll()">退出所有设备</button>
    </div>

    <div class="settings-section danger-zone">
      <h3>危险操作</h3>
      <p>注销账号后所有数据将被删除，无法恢复。</p>
      <button class="btn btn-danger" onclick="deleteAccount()">注销账号</button>
    </div>
  `;

  loadSessions();
}

function renderDataSettings(panel) {
  panel.innerHTML = `
    <div class="settings-section">
      <h3>数据导出</h3>
      <p>导出你的所有对话、角色数据</p>
      <button class="btn btn-primary" onclick="exportData()">导出全部数据 (JSON)</button>
    </div>

    <div class="settings-section">
      <h3>数据导入</h3>
      <p>从 JSON 文件导入对话数据</p>
      <input type="file" id="import-file" accept=".json" class="input" onchange="importData(this.files)" />
    </div>
  `;
}

// ===== 设置页全局函数 =====
window.saveProfile = async function() {
  try {
    const body = {
      nickname: document.getElementById('profile-nickname')?.value,
      avatar: document.getElementById('profile-avatar')?.value,
      bio: document.getElementById('profile-bio')?.value,
      email: document.getElementById('profile-email')?.value || null,
    };
    await api.put('/auth/profile', body);
    showToast('资料已保存', 'success');
  } catch (e) {
    showToast('保存失败：' + e.message, 'error');
  }
};

window.changeLanguage = function(lang) {
  import('./i18n.js').then((mod) => {
    mod.setLanguage(lang);
    showToast('语言已切换', 'success');
    setTimeout(() => location.reload(), 300);
  });
};

window.changeTheme = async function(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('yhc_theme', theme);
  try { await api.put('/auth/preferences', { theme }); } catch {}
  document.querySelectorAll('.theme-option').forEach((el) => {
    el.classList.toggle('active', el.querySelector('input')?.value === theme);
  });
};

window.savePreference = async function(key, value) {
  try {
    await api.put('/auth/preferences', { [key]: value });
    showToast('已保存', 'success');
  } catch (e) {
    showToast('保存失败', 'error');
  }
};

window.setDefaultConfig = async function(id) {
  try {
    await api.put(`/config/api/${id}`, { is_default: true });
    showToast('已设为默认', 'success');
    loadSettingsTab('ai');
  } catch (e) {
    showToast('设置失败', 'error');
  }
};

window.deleteConfig = async function(id) {
  if (!confirm('确定删除该配置吗？')) return;
  try {
    await api.del(`/config/api/${id}`);
    showToast('已删除', 'success');
    loadSettingsTab('ai');
  } catch (e) {
    showToast('删除失败', 'error');
  }
};

window.showAddConfigModal = function() {
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <h3>添加 API 配置</h3>
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label>名称 *</label>
          <input type="text" id="cfg-name" class="input" placeholder="如：OpenAI 主号" />
        </div>
        <div class="form-group">
          <label>Base URL *</label>
          <input type="text" id="cfg-base-url" class="input" placeholder="https://api.openai.com/v1" />
        </div>
        <div class="form-group">
          <label>API Key *</label>
          <input type="password" id="cfg-api-key" class="input" placeholder="sk-..." />
        </div>
        <div class="form-group">
          <label>默认模型 *</label>
          <input type="text" id="cfg-model" class="input" placeholder="gpt-4o-mini" />
        </div>
        <div class="form-group">
          <label><input type="checkbox" id="cfg-default" /> 设为默认</label>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" onclick="this.closest('.modal-overlay').remove()">取消</button>
        <button class="btn btn-primary" onclick="submitAddConfig()">添加</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
};

window.submitAddConfig = async function() {
  const name = document.getElementById('cfg-name')?.value?.trim();
  const baseUrl = document.getElementById('cfg-base-url')?.value?.trim();
  const apiKey = document.getElementById('cfg-api-key')?.value?.trim();
  const model = document.getElementById('cfg-model')?.value?.trim();
  const isDefault = document.getElementById('cfg-default')?.checked;

  if (!name || !baseUrl || !apiKey || !model) {
    showToast('请填写所有必填项', 'error');
    return;
  }

  try {
    await api.post('/config/api', { name, base_url: baseUrl, api_key: apiKey, model, is_default: isDefault });
    showToast('配置已添加', 'success');
    document.querySelector('.modal-overlay')?.remove();
    loadSettingsTab('ai');
  } catch (e) {
    showToast('添加失败：' + e.message, 'error');
  }
};

window.changePassword = async function() {
  const oldPwd = document.getElementById('old-password')?.value;
  const newPwd = document.getElementById('new-password')?.value;
  const confirmPwd = document.getElementById('confirm-password')?.value;

  if (!oldPwd || !newPwd || !confirmPwd) { showToast('请填写所有字段', 'error'); return; }
  if (newPwd !== confirmPwd) { showToast('两次密码不一致', 'error'); return; }
  if (newPwd.length < 8 || !/[A-Za-z]/.test(newPwd) || !/\d/.test(newPwd)) {
    showToast('密码至少8位，需包含字母和数字', 'error'); return;
  }

  try {
    await api.put('/auth/password', { old_password: oldPwd, new_password: newPwd });
    showToast('密码已修改', 'success');
    ['old-password', 'new-password', 'confirm-password'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
  } catch (e) {
    showToast('修改失败：' + e.message, 'error');
  }
};

async function loadSessions() {
  try {
    const { list } = await api.get('/auth/sessions');
    const container = document.getElementById('sessions-list');
    if (container) {
      container.innerHTML = list.length ? list.map((s) => `
        <div class="session-item">
          <div class="session-info">
            <div class="session-device">${escapeHtml(s.device_info || '未知设备')}</div>
            <div class="session-meta">${escapeHtml(s.ip || '')} · 最后活跃 ${formatTime(s.last_used_at)}</div>
          </div>
        </div>
      `).join('') : '<div class="empty-state">没有其他登录设备</div>';
    }
  } catch {}
}

window.logoutAll = async function() {
  if (!confirm('确定退出所有设备吗？')) return;
  try {
    await api.post('/auth/logout-all');
    showToast('已退出所有设备', 'success');
    setTimeout(() => { api.clearAuth(); location.hash = '#/login'; }, 500);
  } catch (e) {
    showToast('操作失败', 'error');
  }
};

window.deleteAccount = async function() {
  const confirmText = prompt('此操作不可恢复！请输入 "DELETE" 确认：');
  if (confirmText !== 'DELETE') {
    if (confirmText !== null) showToast('输入不正确', 'error');
    return;
  }
  try {
    await api.del('/account');
    showToast('账号已注销', 'success');
    setTimeout(() => { api.clearAuth(); location.hash = '#/login'; }, 500);
  } catch (e) {
    showToast('注销失败：' + e.message, 'error');
  }
};

window.exportData = async function() {
  try {
    showToast('正在导出...', 'info');
    const res = await fetch('/api/export/all', {
      headers: { 'Authorization': `Bearer ${api.getTokens().access_token}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `yehangchuan-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('导出完成', 'success');
  } catch (e) {
    showToast('导出失败：' + e.message, 'error');
  }
};

window.importData = async function(files) {
  if (!files?.length) return;
  const file = files[0];
  if (!confirm(`确定导入 ${file.name} 吗？`)) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    await api.post('/import/conversations', data);
    showToast('导入完成', 'success');
  } catch (e) {
    showToast('导入失败：' + e.message, 'error');
  }
};

// ========== 12. 好友页 ==========
function FriendsPage() {
  return `
    <div>
      <div class="page-header">
        <div>
          <h1 class="page-title">好友</h1>
          <p class="page-subtitle">管理你的好友关系</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="add-friend-btn">+ 添加好友</button>
        </div>
      </div>
      <div class="tabs mb-4">
        <button class="tab active" data-tab="friends">好友列表</button>
        <button class="tab" data-tab="requests">好友请求</button>
      </div>
      <div id="friends-content">
        ${renderLoading('300px')}
      </div>
    </div>
  `;
}

async function mountFriends(container) {
  const contentEl = container.querySelector('#friends-content');
  let currentTab = 'friends';

  async function loadData() {
    try {
      if (currentTab === 'friends') {
        const data = await api.get('/friends');
        const friends = Array.isArray(data) ? data : (data?.items || []);
        contentEl.innerHTML = friends.length
          ? friends.map(f => C.friendItem(f)).join('')
          : renderEmpty('👥', '暂无好友', '添加一些好友一起探索世界线');
      } else {
        const data = await api.get('/friends/requests');
        const requests = Array.isArray(data) ? data : (data?.items || []);
        contentEl.innerHTML = requests.length
          ? requests.map(r => `
            <div class="flex items-center gap-3 p-3" style="border-bottom:1px solid var(--border)" data-req-id="${escapeAttr(r.id)}">
              ${renderAvatar(r, 'md')}
              <div style="flex:1">
                <div class="text-bold">${escapeHtml(r.nickname || r.username)}</div>
                <div class="text-sm text-faint">${escapeHtml(r.message || '')}</div>
              </div>
              <div class="flex gap-2">
                <button class="btn btn-sm btn-primary" data-action="accept">接受</button>
                <button class="btn btn-sm btn-ghost" data-action="reject">拒绝</button>
              </div>
            </div>
          `).join('')
          : renderEmpty('📭', '暂无请求', '没有新的好友请求');
      }
    } catch (e) {
      contentEl.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
    }
  }

  loadData();

  container.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      container.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      currentTab = tab.dataset.tab;
      loadData();
    });
  });

  container.querySelector('#add-friend-btn')?.addEventListener('click', () => {
    showModal({
      title: '添加好友',
      content: `
        <div class="field">
          <label class="label">用户名或邮箱</label>
          <input type="text" class="input" id="friend-search-input" placeholder="输入用户名搜索">
        </div>
        <div id="friend-search-results"></div>
      `,
      footer: `<button class="btn btn-secondary" data-close>关闭</button>`,
    });
  });
}

// ========== 13. 通知页 ==========
function NotificationsPage() {
  return `
    <div>
      <div class="page-header">
        <div>
          <h1 class="page-title">通知</h1>
          <p class="page-subtitle">查看最新消息</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-sm btn-ghost" id="mark-all-read">全部已读</button>
        </div>
      </div>
      <div class="card">
        <div id="notif-list">
          ${renderLoading('300px')}
        </div>
      </div>
    </div>
  `;
}

async function mountNotifications(container) {
  const listEl = container.querySelector('#notif-list');
  try {
    const data = await api.get('/notifications');
    const items = Array.isArray(data) ? data : (data?.items || []);
    listEl.innerHTML = items.length
      ? items.map(n => C.notificationItem(n)).join('')
      : renderEmpty('🔔', '暂无通知', '你很安静呢');
  } catch (e) {
    listEl.innerHTML = renderEmpty('⚠️', '加载失败', e.message);
  }

  container.querySelector('#mark-all-read')?.addEventListener('click', async () => {
    try {
      await api.post('/notifications/read-all');
      showToast('已全部标记为已读', 'success');
      mountNotifications(container);
    } catch (e) {
      showToast(e.message, 'error');
    }
  });
}

// ========== 14. 管理后台页 ==========
function AdminPage() {
  // 委托给 adminPages.js 模块
  return `<div id="admin-root"></div>`;
}

async function mountAdmin() {
  const root = document.getElementById('admin-root');
  if (!root) return;
  
  try {
    const mod = await import('./adminPages.js');
    root.innerHTML = mod.AdminPage();
    
    // 渲染第一个可见 tab
    const firstTab = document.querySelector('.admin-tab.active');
    if (firstTab) {
      await mod.mountAdminTab(firstTab.dataset.tab);
    }
    
    // 绑定 tab 切换
    document.querySelectorAll('.admin-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.admin-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        mod.mountAdminTab(btn.dataset.tab);
      });
    });
  } catch (e) {
    root.innerHTML = `<div class="error-state">
      <p>管理后台加载失败：${e.message}</p>
      <button class="btn btn-primary" onclick="mountAdmin()">重试</button>
    </div>`;
  }
}

// ========== 导出路由定义 ==========
// ===== 懒加载页面模块（按需 import，修复 mount 收到对象的问题）=====
const MODULE_FILES = {
  gamify: './pages/gamify.js',
  messageTools: './pages/messageTools.js',
  chatHub: './pages/chatHub.js',
  charStudio: './pages/charStudio.js',
  userCenter: './pages/userCenter.js',
  adminOps: './pages/adminOps.js',
  msgCenter: './pages/msgCenter.js',
  gameHub: './pages/gameHub.js',
  groupX: './pages/groupX.js',
  socialX: './pages/socialX.js',
  aiTools: './pages/aiTools.js',
  missingUI: './pages/missingUI.js',
  groupPolish: './pages/groupPolish.js',
  polish2: './pages/polish2.js',
  polish3: './pages/polish3.js',
  polish4: './pages/polish4.js',
  polish5: './pages/polish5.js',
  polish6: './pages/polish6.js',
  polish7: './pages/polish7.js',
  polish8: './pages/polish8.js',
  polish9: './pages/polish9.js',
};
const lazyModules = {};
function loadModule(name) {
  if (!lazyModules[name]) lazyModules[name] = import(MODULE_FILES[name]);
  return lazyModules[name];
}
// 关键修复：路由传入的是 params 对象（{id:'x'}），mount 函数签名是 (id)
// 这里做单参数展开，只把 params 的值传下去，避免 [object Object]
async function lazyRoute(moduleName, exportName, params) {
  const mod = await loadModule(moduleName);
  const fn = mod[exportName];
  if (typeof fn !== 'function') throw new Error('未找到导出: ' + moduleName + '.' + exportName);
  if (params && typeof params === 'object' && !Array.isArray(params)) {
    const keys = Object.keys(params);
    // 单参数路由 → 直接传值；多参数 → 传整个对象
    return keys.length === 1 ? fn(params[keys[0]]) : fn(params);
  }
  return fn(params);
}

export function getRoutes() {
  return [
    // 认证
    { path: '/login', component: LoginPage, onMount: mountLogin, meta: { title: '登录' } },
    { path: '/register', component: RegisterPage, onMount: mountRegister, meta: { title: '注册' } },
    // 需要登录
    { path: '/', component: HomePage, onMount: mountHome, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '首页' } },
    { path: '/conversations', component: ConversationsPage, onMount: mountConversations, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '对话' } },
    { path: '/chat/:id', component: ChatPage, onMount: mountChat, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '聊天' } },
    { path: '/characters', component: CharactersPage, onMount: mountCharacters, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '角色' } },
    { path: '/characters/new', component: CharacterCreatePage, onMount: mountCharacterCreate, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '创建角色' } },
    { path: '/characters/:id', component: CharacterDetailPage, onMount: mountCharacterDetail, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '角色详情' } },
    { path: '/worldbooks', component: WorldbooksPage, onMount: mountWorldbooks, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '世界线' } },
    { path: '/worldbooks/:id', component: WorldbookEditPage, onMount: mountWorldbookEdit, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '世界线编辑' } },
    { path: '/settings', component: SettingsPage, onMount: mountSettings, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '设置' } },
    { path: '/friends', component: FriendsPage, onMount: mountFriends, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '好友' } },
    { path: '/notifications', component: NotificationsPage, onMount: mountNotifications, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '通知' } },
    { path: '/admin', component: AdminPage, onMount: mountAdmin, beforeEnter: () => { return requireAuth() || false; }, meta: { title: '管理后台' } },
    // ===== 懒加载：游戏化 9 页（gamify.js）=====
    { path: '/achievement', component: p => lazyRoute('gamify', 'AchievementPage', p), onMount: p => lazyRoute('gamify', 'mountAchievement', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '成就系统' } },
    { path: '/checkin', component: p => lazyRoute('gamify', 'CheckinPage', p), onMount: p => lazyRoute('gamify', 'mountCheckin', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '每日签到' } },
    { path: '/points', component: p => lazyRoute('gamify', 'PointsPage', p), onMount: p => lazyRoute('gamify', 'mountPoints', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '积分中心' } },
    { path: '/level', component: p => lazyRoute('gamify', 'LevelPage', p), onMount: p => lazyRoute('gamify', 'mountLevel', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '等级' } },
    { path: '/collection', component: p => lazyRoute('gamify', 'CollectionPage', p), onMount: p => lazyRoute('gamify', 'mountCollection', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '收集册' } },
    { path: '/daily-tasks', component: p => lazyRoute('gamify', 'DailyTasksPage', p), onMount: p => lazyRoute('gamify', 'mountDailyTasks', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '每日任务' } },
    { path: '/leaderboard', component: p => lazyRoute('gamify', 'GlobalLeaderboardPage', p), onMount: p => lazyRoute('gamify', 'mountGlobalLeaderboard', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '排行榜' } },
    { path: '/events', component: p => lazyRoute('gamify', 'EventsPage', p), onMount: p => lazyRoute('gamify', 'mountEvents', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '活动' } },
    { path: '/story-achievements', component: p => lazyRoute('gamify', 'StoryAchievementPage', p), onMount: p => lazyRoute('gamify', 'mountStoryAchievement', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '剧情成就' } },
    // ===== 懒加载：消息工具 2 页（messageTools.js）=====
    { path: '/message-calendar', component: p => lazyRoute('messageTools', 'MessageCalendarPage', p), onMount: p => lazyRoute('messageTools', 'mountMessageCalendar', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '消息日历' } },
    { path: '/todos', component: p => lazyRoute('messageTools', 'TodoListPage', p), onMount: p => lazyRoute('messageTools', 'mountTodoList', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '待办清单' } },
    // ===== 懒加载：对话操作台 =====
    { path: '/chat-ops', component: p => lazyRoute('chatHub', 'ChatOpsPage', p), onMount: p => lazyRoute('chatHub', 'mountChatOps', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '对话操作台' } },
    // ===== 懒加载：角色工坊 =====
    { path: '/char-studio', component: p => lazyRoute('charStudio', 'CharStudioPage', p), onMount: p => lazyRoute('charStudio', 'mountCharStudio', p), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '角色工坊' } },
    // ===== 懒加载：个人中心 =====
    { path: '/user-center', component: p2 => lazyRoute('userCenter', 'UserCenterPage', p2), onMount: p2 => lazyRoute('userCenter', 'mountUserCenter', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '个人中心' } },
    // ===== 懒加载：运营后台 =====
    { path: '/admin-ops', component: p2 => lazyRoute('adminOps', 'AdminOpsPage', p2), onMount: p2 => lazyRoute('adminOps', 'mountAdminOps', p2), beforeEnter: () => { return requireAdmin() || false; }, meta: { title: '运营后台' } },
    // ===== 懒加载：消息中心 =====
    { path: '/msg-center', component: p2 => lazyRoute('msgCenter', 'MsgCenterPage', p2), onMount: p2 => lazyRoute('msgCenter', 'mountMsgCenter', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '消息中心' } },
    // ===== 懒加载：游戏中心 =====
    { path: '/game-hub', component: p2 => lazyRoute('gameHub', 'GameHubPage', p2), onMount: p2 => lazyRoute('gameHub', 'mountGameHub', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '游戏中心' } },
    // ===== 懒加载：群组扩展 =====
    { path: '/group-x', component: p2 => lazyRoute('groupX', 'GroupXPage', p2), onMount: p2 => lazyRoute('groupX', 'mountGroupX', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '群组扩展' } },
    // ===== 懒加载：社交扩展 =====
    { path: '/social-x', component: p2 => lazyRoute('socialX', 'SocialXPage', p2), onMount: p2 => lazyRoute('socialX', 'mountSocialX', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '社交扩展' } },
    // ===== 懒加载：AI 工具箱 =====
    { path: '/ai-tools', component: p2 => lazyRoute('aiTools', 'AiToolsPage', p2), onMount: p2 => lazyRoute('aiTools', 'mountAiTools', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: 'AI 工具箱' } },
    // ===== 懒加载：缺失功能补全 =====
    { path: '/missing-ui', component: p2 => lazyRoute('missingUI', 'MissingUIPage', p2), onMount: p2 => lazyRoute('missingUI', 'mountMissingUI', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '缺失功能补全' } },
    // ===== 懒加载：群组交互界面 =====
    { path: '/group-polish', component: p2 => lazyRoute('groupPolish', 'GroupPolishPage', p2), onMount: p2 => lazyRoute('groupPolish', 'mountGroupPolish', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '群组交互界面' } },
    // ===== 懒加载：精修2 =====
    { path: '/polish2', component: p2 => lazyRoute('polish2', 'Polish2Page', p2), onMount: p2 => lazyRoute('polish2', 'mountPolish2', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '精修2 · 成就与图谱' } },
    // ===== 懒加载：聊天界面完璧 =====
    { path: '/polish3', component: p2 => lazyRoute('polish3', 'Polish3Page', p2), onMount: p2 => lazyRoute('polish3', 'mountPolish3', p2), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '聊天界面完璧' } },
    // ===== 懒加载：全站动画 =====
    { path: '/polish4', component: p3 => lazyRoute('polish4', 'Polish4Page', p3), onMount: p3 => lazyRoute('polish4', 'mountPolish4', p3), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '全站动画' } },
    // ===== 懒加载：五种语言排版 =====
    { path: '/polish5', component: p3 => lazyRoute('polish5', 'Polish5Page', p3), onMount: p3 => lazyRoute('polish5', 'mountPolish5', p3), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '五种语言排版' } },
    // ===== 懒加载：响应式+触摸优化 =====
    { path: '/polish6', component: p3 => lazyRoute('polish6', 'Polish6Page', p3), onMount: p3 => lazyRoute('polish6', 'mountPolish6', p3), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '响应式+触摸优化' } },
    // ===== 懒加载：CSS 组件+视觉统一 =====
    { path: '/polish7', component: p3 => lazyRoute('polish7', 'Polish7Page', p3), onMount: p3 => lazyRoute('polish7', 'mountPolish7', p3), beforeEnter: () => { return requireAuth() || false; }, meta: { title: 'CSS 组件+视觉统一' } },
    // ===== 懒加载：细节打磨 =====
    { path: '/polish8', component: p3 => lazyRoute('polish8', 'Polish8Page', p3), onMount: p3 => lazyRoute('polish8', 'mountPolish8', p3), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '细节打磨' } },
    // ===== 懒加载：侧栏导航弹窗 =====
    { path: '/polish9', component: p3 => lazyRoute('polish9', 'Polish9Page', p3), onMount: p3 => lazyRoute('polish9', 'mountPolish9', p3), beforeEnter: () => { return requireAuth() || false; }, meta: { title: '侧栏导航弹窗' } },
    // 404
    { path: '*', component: () => renderEmpty('🌙', '页面不存在', '请检查链接是否正确', '<a href="#/" class="btn btn-primary">回到首页</a>'), meta: { title: '404' } },
  ];
}
