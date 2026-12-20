import { escapeHtml, escapeAttr, escHtml } from '../ui.js';
import { api } from '../api.js';
import { toast } from '../ui.js';

const TABS = ['消息气泡', '分组与分隔', '提及与代码', '图片与语音', '输入框工具'];

export async function Polish3Page() {
  return `
  <div class="page polish3">
    <header class="page-header">
      <h1>💬 聊天界面完璧</h1>
      <p class="subtitle">气泡 / 分组 / 分隔线 / @提及 / 代码块 / 图片网格 / 语音波形 / 输入框工具栏</p>
    </header>
    <div class="p3-tabs" id="p3-tabs">${TABS.map((t, i) => `<button class="p3-tab${i === 0 ? ' active' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>
    <div class="p3-content" id="p3-content"></div>
  </div>`;
}

// ── 气泡类型 ──
const MSGS = [
  { id: 1, side: 'ai', text: '*她缓缓转过身，银灰色的眼睛在烛光中闪烁*', kind: 'action', time: '14:32', name: '艾莉娅', avatar: '🧙', emotion: '平静', rel: null },
  { id: 2, side: 'ai', text: '你终于来了，我等了很久。', kind: 'normal', time: '14:33', name: '艾莉娅', avatar: '🧙', emotion: '喜悦', rel: '+3' },
  { id: 3, side: 'user', text: '抱歉路上耽搁了，森林里起了雾。', kind: 'normal', time: '14:33', name: '你', avatar: '🧑', emotion: null, rel: null },
  { id: 4, side: 'ai', text: '（她皱了皱眉，指尖轻敲桌面）', kind: 'thought', time: '14:34', name: '艾莉娅', avatar: '🧙', emotion: '担忧', rel: '-1' },
  { id: 5, side: 'ai', text: '【场景：古老的图书馆，烛光摇曳，书架高耸入云】', kind: 'scene', time: '14:34', name: '艾莉娅', avatar: '🧙', emotion: null, rel: null },
  { id: 6, side: 'user', text: '[[OOC：这个图书馆有隐藏房间吗？]]', kind: 'ooc', time: '14:35', name: '你', avatar: '🧑', emotion: null, rel: null },
  { id: 7, side: 'ai', text: '我看见你衣角沾了露水——森林深处的那条路，很少有人走。', kind: 'normal', time: '14:36', name: '艾莉娅', avatar: '🧙', emotion: '好奇', rel: '+1' },
];

function renderBubble(m) {
  const side = m.side === 'user' ? 'user' : 'ai';
  const kindClass = m.kind === 'action' ? ' msg-action' : m.kind === 'thought' ? ' msg-thought' : m.kind === 'scene' ? ' msg-scene' : m.kind === 'ooc' ? ' msg-ooc' : '';
  const emoji = m.kind === 'action' ? '✨' : m.kind === 'thought' ? '💭' : m.kind === 'scene' ? '📖' : m.kind === 'ooc' ? '💬' : '';
  return `
  <div class="msg-row ${side}" data-mid="${m.id}">
    <div class="msg-avatar">${m.avatar}</div>
    <div class="msg-bubble${kindClass}" data-mid="${m.id}">
      ${m.name ? `<div class="msg-name">${escapeHtml(m.name)}${m.emotion ? `<span class="msg-emotion" title="情绪">${m.emotion}</span>` : ''}</div>` : ''}
      ${kindClass ? `<div class="msg-kind-tag">${emoji} ${m.kind === 'action' ? '动作' : m.kind === 'thought' ? '心理' : m.kind === 'scene' ? '场景' : 'OOC'}</div>` : ''}
      <div class="msg-text">${escapeHtml(m.text)}</div>
      ${m.rel ? `<div class="msg-rel ${m.rel.startsWith('+') ? 'pos' : 'neg'}">${m.rel.startsWith('+') ? '❤️ 好感度 ' : '💔 '} ${m.rel}</div>` : ''}
      <div class="msg-meta">
        <span class="msg-time">${m.time}</span>
        ${side === 'user' ? '<span class="msg-status">✓✓</span>' : ''}
        <div class="msg-actions">
          <button class="msg-act" title="点赞">♡</button>
          <button class="msg-act" title="复制">📋</button>
          <button class="msg-act" title="重新生成">🔄</button>
          <button class="msg-act" title="编辑">✏️</button>
          <button class="msg-act" title="删除">🗑️</button>
          <button class="msg-act" title="置顶">📌</button>
        </div>
      </div>
    </div>
  </div>`;
}

// ── 气泡面板 ──
function renderBubbles() {
  const container = document.getElementById('p3-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p3-section">
      <h3>消息气泡（用户渐变 / AI 金色边框 / 小三角）</h3>
      <div class="p3-chat">
        <div class="p3-msg-list" id="p3-msgs">${MSGS.map(renderBubble).join('')}</div>
        <div class="p3-input-bar">
          <div class="p3-toolbar">
            <button class="p3-tool" title="提及">@</button>
            <button class="p3-tool" title="表情">😊</button>
            <button class="p3-tool" title="图片">🖼️</button>
            <button class="p3-tool" title="语音">🎤</button>
            <button class="p3-tool" title="附件">📎</button>
            <span class="p3-tool-sep"></span>
            <span class="p3-ai-model">AI: GPT-4o ▾</span>
            <button class="p3-tool" title="设置">⚙️</button>
          </div>
          <textarea class="p3-textarea" id="p3-input" placeholder="在这里输入你的消息...（无字数限制）" rows="1"></textarea>
          <div class="p3-input-foot">
            <span class="p3-draft" id="p3-draft"></span>
            <button class="p3-send" id="p3-send">➤ 发送</button>
          </div>
        </div>
      </div>
    </div>`;
  // 交互：消息 hover 显示操作、@提及、草稿保存
  const input = container.querySelector('#p3-input');
  const draft = container.querySelector('#p3-draft');
  const msgsEl = container.querySelector('#p3-msgs');
  if (input) {
    input.addEventListener('input', () => {
      input.style.height = 'auto';
      input.style.height = Math.min(400, Math.max(52, input.scrollHeight)) + 'px';
      if (draft) draft.textContent = '草稿已保存';
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); }
    });
  }
  function doSend() {
    const v = (input?.value || '').trim();
    if (!v) return;
    const el = document.createElement('div');
    el.className = 'msg-row user';
    el.innerHTML = `<div class="msg-avatar">🧑</div><div class="msg-bubble user"><div class="msg-name">你</div><div class="msg-text">${escapeHtml(v)}</div><div class="msg-meta"><span class="msg-time">现在</span><span class="msg-status">✓</span></div></div>`;
    msgsEl?.appendChild(el);
    if (input) input.value = '';
    msgsEl?.scrollTo({ top: msgsEl.scrollHeight, behavior: 'smooth' });
  }
  container.querySelector('#p3-send')?.addEventListener('click', doSend);
}

// ── 分组与分隔面板 ──
const GROUP_MSGS = [
  { id: 1, side: 'ai', text: '今晚的月色很美。', time: '20:12', name: '艾莉娅', avatar: '🧙', group: 'g1' },
  { id: 2, side: 'ai', text: '像你的眼睛一样。', time: '20:12', name: '艾莉娅', avatar: '🧙', group: 'g1', last: true },
  { id: 3, side: 'user', text: '你也会说情话？', time: '20:13', name: '你', avatar: '🧑', group: 'g2' },
  { id: 4, side: 'ai', text: '我只是在陈述事实。', time: '20:13', name: '艾莉娅', avatar: '🧙', group: 'g3' },
  { id: 5, side: 'ai', text: '……别误会。', time: '20:13', name: '艾莉娅', avatar: '🧙', group: 'g3', last: true },
];

function renderGroupMsg(m) {
  const side = m.side === 'user' ? 'user' : 'ai';
  const showAvatar = !m.last;
  return `
  <div class="msg-row ${side}${m.last ? ' last' : ''}">
    <div class="msg-avatar${showAvatar ? '' : ' hidden'}">${m.avatar}</div>
    <div class="msg-bubble ${side}">
      ${showAvatar ? `<div class="msg-name">${escapeHtml(m.name)}</div>` : ''}
      <div class="msg-text">${escapeHtml(m.text)}</div>
      ${m.last ? `<div class="msg-meta"><span class="msg-time">${m.time}</span></div>` : ''}
    </div>
  </div>`;
}

function renderGrouping() {
  const container = document.getElementById('p3-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p3-section">
      <h3>消息分组（5 分钟内合并头像）</h3>
      <div class="p3-chat">
        <div class="p3-msg-list">${GROUP_MSGS.map(renderGroupMsg).join('')}</div>
      </div>
    </div>
    <div class="p3-section">
      <h3>消息分隔线</h3>
      <div class="p3-dividers">
        <div class="p3-divider"><span>2026年5月20日 星期三</span></div>
        <div class="p3-divider hour"><span>14:00</span></div>
        <div class="p3-divider"><span>2026年5月21日 星期四</span></div>
      </div>
    </div>`;
}

// ── 提及与代码面板 ──
function renderMentionCode() {
  const container = document.getElementById('p3-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p3-section">
      <h3>@提及（金色高亮 + 胶囊）</h3>
      <div class="p3-mention-demo">
        <div class="p3-mention-line">@艾莉娅 你看这个</div>
        <div class="p3-mention-line">@系统 提醒我明天</div>
      </div>
    </div>
    <div class="p3-section">
      <h3>代码块（语言标签 + 复制 + 高亮）</h3>
      <div class="p3-code-block">
        <div class="p3-code-head"><span class="p3-code-lang">JavaScript</span><button class="p3-copy-btn">复制</button></div>
        <pre class="p3-code"><code><span class="kw">async function</span> <span class="fn">sendMessage</span>(<span class="param">text</span>) {
  <span class="kw">const</span> res = <span class="kw">await</span> api.<span class="fn">post</span>(<span class="str">'/messages'</span>, { text });
  <span class="kw">return</span> res.data;
}</code></pre>
      </div>
    </div>`;
  container.querySelector('.p3-copy-btn')?.addEventListener('click', () => toast('代码已复制', 'success'));
}

// ── 图片与语音面板 ──
function renderImageVoice() {
  const container = document.getElementById('p3-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p3-section">
      <h3>图片网格（1/2/3/4/9 宫格）</h3>
      <div class="p3-img-grids">
        <div class="p3-img-grid n1"><div class="p3-img-cell">🖼️</div></div>
        <div class="p3-img-grid n2"><div class="p3-img-cell">🖼️</div><div class="p3-img-cell">🖼️</div></div>
        <div class="p3-img-grid n3"><div class="p3-img-cell big">🖼️</div><div class="p3-img-cell">🖼️</div><div class="p3-img-cell">🖼️</div></div>
        <div class="p3-img-grid n4"><div class="p3-img-cell">🖼️</div><div class="p3-img-cell">🖼️</div><div class="p3-img-cell">🖼️</div><div class="p3-img-cell">🖼️</div></div>
      </div>
    </div>
    <div class="p3-section">
      <h3>语音消息（波形 + 播放）</h3>
      <div class="p3-voice-msg">
        <button class="p3-voice-play">▶</button>
        <div class="p3-voice-wave">${Array.from({ length: 24 }, (_, i) => `<span class="p3-wave-bar" style="height:${20 + Math.abs(Math.sin(i * 0.6)) * 30}%"></span>`).join('')}</div>
        <span class="p3-voice-dur">0:12</span>
      </div>
    </div>`;
  container.querySelector('.p3-voice-play')?.addEventListener('click', (e) => {
    e.target.textContent = e.target.textContent === '▶' ? '⏸' : '▶';
    container.querySelectorAll('.p3-wave-bar').forEach((b, i) => {
      b.style.animation = e.target.textContent === '⏸' ? `wavePulse 0.6s ease-in-out ${i * 0.03}s infinite alternate` : 'none';
    });
  });
}

// ── 输入框工具面板 ──
function renderInputTools() {
  const container = document.getElementById('p3-content');
  if (!container) return;
  const emojis = ['😀','😂','🥰','😎','🤔','😢','😡','🥳','😴','🤗','😏','🙃','❤️','🔥','⭐','🌙','🌊','🍀','🎵','☕','🍕','🎮','📚','✈️'];
  container.innerHTML = `
    <div class="p3-section">
      <h3>输入框（无字数限制 + 自适应高度）</h3>
      <div class="p3-input-demo">
        <textarea class="p3-textarea big" placeholder="想打多少字就打多少字，没有限制..."></textarea>
      </div>
    </div>
    <div class="p3-section">
      <h3>表情面板（分类 + 网格）</h3>
      <div class="p3-emoji-panel">
        <div class="p3-emoji-cats">
          <button class="p3-emoji-cat active">最近</button>
          <button class="p3-emoji-cat">常用</button>
          <button class="p3-emoji-cat">表情</button>
          <button class="p3-emoji-cat">物品</button>
          <button class="p3-emoji-cat">符号</button>
        </div>
        <div class="p3-emoji-grid">${emojis.map(e => `<button class="p3-emoji">${e}</button>`).join('')}</div>
      </div>
    </div>
    <div class="p3-section">
      <h3>@提及浮窗</h3>
      <div class="p3-mention-popup">
        <div class="p3-mention-search">搜索成员...</div>
        <div class="p3-mention-item"><span class="p3-mention-avatar">🧙</span><span>艾莉娅</span><span class="p3-mention-tag">AI</span></div>
        <div class="p3-mention-item"><span class="p3-mention-avatar">🧑</span><span>小明</span></div>
        <div class="p3-mention-item"><span class="p3-mention-avatar">👩</span><span>小红</span></div>
      </div>
    </div>`;
  container.querySelectorAll('.p3-emoji').forEach(b => {
    b.addEventListener('click', () => toast('已插入 ' + b.textContent, 'info'));
  });
}

// ── 挂载 ──
export async function mountPolish3() {
  const tabsEl = document.getElementById('p3-tabs');
  const contentEl = document.getElementById('p3-content');
  if (!tabsEl || !contentEl) return;
  let active = 0;
  const renderers = [renderBubbles, renderGrouping, renderMentionCode, renderImageVoice, renderInputTools];
  function render(i) {
    active = i;
    tabsEl.querySelectorAll('.p3-tab').forEach((b, j) => b.classList.toggle('active', j === i));
    renderers[i]();
  }
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.p3-tab');
    if (btn) render(Number(btn.dataset.tab));
  });
  render(0);
}
