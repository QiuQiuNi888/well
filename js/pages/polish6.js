import { escapeHtml } from '../ui.js';
import { toast } from '../ui.js';

const TABS = ['断点规则', '安全区域', '键盘适配', '触控操作', '专属布局', 'HUD 抽屉'];

// 三个响应式断点
const BREAKPOINTS = [
  { name: '桌面端', range: '> 1200px', layout: '三栏（侧栏+内容+HUD）', sidebar: '固定展开', nav: '顶部' },
  { name: '平板端', range: '768~1200px', layout: '两栏', sidebar: '可收起', nav: '顶部' },
  { name: '手机端', range: '< 768px', layout: '单栏', sidebar: '抽屉式', nav: '底部 Tab' },
];

// 手机端专属 7 项适配
const MOBILE_FEATURES = [
  { id: 'safe-area', icon: '📐', title: '安全区域适配', desc: 'iPhone 刘海屏/底部横条不遮挡内容', tech: 'env(safe-area-inset-top/bottom) + viewport-fit=cover' },
  { id: 'keyboard', icon: '⌨️', title: '键盘弹出适配', desc: '输入框自动跟着键盘上移，消息自动滚到底部', tech: 'visualViewport API + scrollIntoView' },
  { id: 'longpress', icon: '👆', title: '消息长按菜单', desc: '长按弹出操作菜单（回复/复制/编辑/删除/置顶/重新生成/转发/收藏），替代手机端 hover', tech: 'touchstart + 500ms timer + contextmenu' },
  { id: 'dblclick', icon: '❤️', title: '双击消息点赞', desc: '双击气泡 = 点赞，有爱心飘出动画', tech: 'dblclick + CSS heart animation' },
  { id: 'swipe', icon: '👆', title: '左右滑动消息', desc: '左滑 = 回复，右滑 = 删除，跟手动画 + 松手回弹', tech: 'touchstart/touchmove/touchend + transform' },
  { id: 'layout', icon: '📱', title: '手机端专属布局', desc: '角色列表变大图卡片、好友列表变卡片流、管理后台表格变卡片+折叠面板', tech: 'CSS grid auto-fill + media query' },
  { id: 'hud', icon: '📊', title: '手机端 HUD', desc: '底部上滑抽屉查看好感度/场景', tech: 'touchmove + translateY + backdrop-filter' },
];

export async function Polish6Page() {
  return `
  <div class="page polish6">
    <header class="page-header">
      <h1>📱 响应式 + 触摸优化</h1>
      <p class="subtitle">三个断点 · 安全区域 · 键盘适配 · 长按/双击/滑动 · 手机端专属布局 · HUD 抽屉</p>
    </header>
    <div class="p6-tabs" id="p6-tabs">${TABS.map((t, i) => `<button class="p6-tab${i === 0 ? ' active' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>
    <div class="p6-content" id="p6-content"></div>
  </div>`;
}

// ── 断点规则面板 ──
function renderBreakpoints() {
  const container = document.getElementById('p6-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p6-section">
      <h3>三个响应式断点</h3>
      <div class="p6-bp-grid">
        ${BREAKPOINTS.map(b => `
          <div class="p6-bp-card">
            <div class="p6-bp-name">${b.name}</div>
            <div class="p6-bp-range mono">${b.range}</div>
            <div class="p6-bp-row"><span class="lbl">布局</span><span>${b.layout}</span></div>
            <div class="p6-bp-row"><span class="lbl">侧栏</span><span>${b.sidebar}</span></div>
            <div class="p6-bp-row"><span class="lbl">导航</span><span>${b.nav}</span></div>
          </div>`).join('')}
      </div>
    </div>
    <div class="p6-section">
      <h3>CSS 断点定义</h3>
      <div class="p6-code-block">
        <pre><code>@media (min-width: 1201px) { /* 桌面：三栏 */ }
@media (max-width: 1200px) { /* 平板：两栏 */ }
@media (max-width: 768px)  { /* 手机：单栏 + 底部 Tab */ }
@media (max-width: 480px)  { /* 小屏：紧凑布局 */ }</code></pre>
      </div>
    </div>
    <div class="p6-section">
      <h3>设备宽度模拟（拖动查看）</h3>
      <div class="p6-device-sim">
        <input type="range" min="320" max="1920" value="375" id="p6-device-slider" class="p6-slider">
        <div class="p6-device-label" id="p6-device-label">375px · iPhone</div>
        <div class="p6-device-preview" id="p6-device-preview">
          <div class="p6-dev-sidebar" id="p6-dev-sidebar">侧栏</div>
          <div class="p6-dev-content" id="p6-dev-content">内容</div>
          <div class="p6-dev-hud" id="p6-dev-hud">HUD</div>
        </div>
      </div>
    </div>`;
  const slider = document.getElementById('p6-device-slider');
  const label = document.getElementById('p6-device-label');
  const preview = document.getElementById('p6-device-preview');
  if (!slider || !label || !preview) return;
  slider.addEventListener('input', () => {
    const w = Number(slider.value);
    const names = { 375: 'iPhone', 390: 'iPhone 14', 414: 'iPhone Plus', 768: 'iPad', 1024: 'iPad Pro', 1280: '笔记本', 1920: '桌面' };
    label.textContent = w + 'px · ' + (names[w] || (w < 768 ? '手机' : w < 1200 ? '平板' : '桌面'));
    preview.style.width = Math.min(w, 100) + '%';
    preview.className = 'p6-device-preview ' + (w < 768 ? 'mobile' : w < 1200 ? 'tablet' : 'desktop');
  });
}

// ── 安全区域面板 ──
function renderSafeArea() {
  const container = document.getElementById('p6-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p6-section">
      <h3>📐 安全区域适配（iPhone 刘海屏/底部横条）</h3>
      <div class="p6-safe-demo">
        <div class="p6-phone-frame">
          <div class="p6-phone-notch"></div>
          <div class="p6-phone-screen">
            <div class="p6-phone-safe-top">safe-area-inset-top</div>
            <div class="p6-phone-content">内容区域</div>
            <div class="p6-phone-safe-bottom">safe-area-inset-bottom</div>
          </div>
        </div>
        <div class="p6-safe-rules">
          <div class="p6-safe-rule">
            <div class="p6-safe-title">viewport-fit=cover</div>
            <div class="p6-safe-code mono">&lt;meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover"&gt;</div>
          </div>
          <div class="p6-safe-rule">
            <div class="p6-safe-title">顶部安全区</div>
            <div class="p6-safe-code mono">padding-top: env(safe-area-inset-top);</div>
          </div>
          <div class="p6-safe-rule">
            <div class="p6-safe-title">底部安全区</div>
            <div class="p6-safe-code mono">padding-bottom: env(safe-area-inset-bottom);</div>
          </div>
          <div class="p6-safe-rule">
            <div class="p6-safe-title">输入框贴底</div>
            <div class="p6-safe-code mono">bottom: calc(0px + env(safe-area-inset-bottom));</div>
          </div>
        </div>
      </div>
    </div>`;
}

// ── 键盘适配面板 ──
function renderKeyboard() {
  const container = document.getElementById('p6-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p6-section">
      <h3>⌨️ 键盘弹出适配</h3>
      <div class="p6-kb-demo">
        <div class="p6-kb-phone">
          <div class="p6-kb-messages" id="p6-kb-messages">
            <div class="p6-kb-msg">你好呀</div>
            <div class="p6-kb-msg ai">我是夜航船 AI</div>
            <div class="p6-kb-msg">今天天气真不错</div>
          </div>
          <div class="p6-kb-input-row" id="p6-kb-input-row">
            <input type="text" placeholder="输入消息..." id="p6-kb-input" class="p6-kb-input">
            <button class="p6-kb-send" id="p6-kb-send">➤</button>
          </div>
          <div class="p6-kb-keyboard" id="p6-kb-keyboard" style="display:none;">
            <div class="p6-kb-keys">
              ${['Q','W','E','R','T','Y','U','I','O','P','A','S','D','F','G','H','J','K','L','Z','X','C','V','B','N','M'].map(k => `<button class="p6-kb-key">${k}</button>`).join('')}
            </div>
          </div>
        </div>
        <div class="p6-kb-rules">
          <div class="p6-kb-rule">
            <div class="p6-kb-title">visualViewport 监听</div>
            <div class="p6-kb-code mono">window.visualViewport.addEventListener('resize', () => { const kb = window.innerHeight - visualViewport.height; input.style.bottom = kb + 'px'; });</div>
          </div>
          <div class="p6-kb-rule">
            <div class="p6-kb-title">消息自动滚到底部</div>
            <div class="p6-kb-code mono">msgContainer.scrollTop = msgContainer.scrollHeight;</div>
          </div>
          <div class="p6-kb-rule">
            <div class="p6-kb-title">输入框自适应高度</div>
            <div class="p6-kb-code mono">textarea.style.height = 'auto'; textarea.style.height = textarea.scrollHeight + 'px';</div>
          </div>
        </div>
      </div>
      <div class="p6-kb-demo-btn-row">
        <button class="p6-kb-demo-btn" id="p6-kb-toggle">模拟键盘弹出</button>
      </div>
    </div>`;
  const input = document.getElementById('p6-kb-input');
  const kb = document.getElementById('p6-kb-keyboard');
  const toggle = document.getElementById('p6-kb-toggle');
  const msgs = document.getElementById('p6-kb-messages');
  if (!input || !kb || !toggle || !msgs) return;
  let kbVisible = false;
  toggle.addEventListener('click', () => {
    kbVisible = !kbVisible;
    kb.style.display = kbVisible ? 'block' : 'none';
    toggle.textContent = kbVisible ? '模拟键盘收起' : '模拟键盘弹出';
    if (kbVisible) {
      input.focus();
      msgs.scrollTop = msgs.scrollHeight;
      toast('键盘已弹出，输入框自动上移', 'success');
    }
  });
  input.addEventListener('focus', () => {
    if (!kbVisible) { kb.style.display = 'block'; kbVisible = true; toggle.textContent = '模拟键盘收起'; }
    msgs.scrollTop = msgs.scrollHeight;
  });
}

// ── 触控操作面板（长按/双击/滑动） ──
function renderTouchOps() {
  const container = document.getElementById('p6-content');
  if (!container) return;
  const demoMsgs = [
    { id: 1, text: '你好呀，今天天气真不错 ☀️', side: 'user' },
    { id: 2, text: '嗯，确实很好呢。要不要出去走走？', side: 'ai' },
    { id: 3, text: '好啊，去哪里？', side: 'user' },
    { id: 4, text: '去海边吧，听说今天有日落。🌅', side: 'ai' },
  ];
  container.innerHTML = `
    <div class="p6-section">
      <h3>👆 触控操作演示（手机端）</h3>
      <div class="p6-touch-demo">
        <div class="p6-touch-hints">
          <div class="p6-touch-hint"><span class="p6-hint-icon">👆</span> 长按消息 → 弹出操作菜单</div>
          <div class="p6-touch-hint"><span class="p6-hint-icon">❤️</span> 双击气泡 → 点赞 + 爱心飘出</div>
          <div class="p6-touch-hint"><span class="p6-hint-icon">👈</span> 左滑消息 → 回复</div>
          <div class="p6-touch-hint"><span class="p6-hint-icon">👉</span> 右滑消息 → 删除</div>
        </div>
        <div class="p6-touch-msgs" id="p6-touch-msgs">
          ${demoMsgs.map(m => `
            <div class="p6-touch-msg ${m.side}" data-id="${m.id}" data-text="${escapeHtml(m.text)}">
              <div class="p6-touch-bubble">${escapeHtml(m.text)}</div>
            </div>`).join('')}
        </div>
        <div class="p6-touch-actions" id="p6-touch-actions"></div>
      </div>
    </div>
    <div class="p6-section">
      <h3>触控操作技术实现</h3>
      <div class="p6-touch-tech">
        <div class="p6-tech-item">
          <div class="p6-tech-title">长按菜单</div>
          <div class="p6-tech-code mono">touchstart → setTimeout(500ms) → 显示菜单；touchend/touchmove → 取消</div>
        </div>
        <div class="p6-tech-item">
          <div class="p6-tech-title">双击点赞</div>
          <div class="p6-tech-code mono">dblclick → 心元素 .heart-float 动画（上飘 40px + 渐隐）</div>
        </div>
        <div class="p6-tech-item">
          <div class="p6-tech-title">左右滑动</div>
          <div class="p6-tech-code mono">touchmove → translateX(跟手)；touchend → |dx|>80 ? 执行操作 : 回弹</div>
        </div>
        <div class="p6-tech-item">
          <div class="p6-tech-title">触摸优化</div>
          <div class="p6-tech-code mono">按钮最小 44×44px · touch-action: manipulation · -webkit-tap-highlight-color: transparent</div>
        </div>
      </div>
    </div>`;
  bindTouchOps();
}

function bindTouchOps() {
  const msgsEl = document.getElementById('p6-touch-msgs');
  const actionsEl = document.getElementById('p6-touch-actions');
  if (!msgsEl || !actionsEl) return;
  const msgs = Array.from(msgsEl.querySelectorAll('.p6-touch-msg'));
  let activeId = null;

  // 长按菜单
  function showMenu(id, x, y) {
    activeId = id;
    const menu = document.createElement('div');
    menu.className = 'p6-longpress-menu';
    menu.id = 'p6-longpress-menu';
    const items = ['回复', '复制', '编辑', '删除', '置顶', '重新生成', '转发', '收藏'];
    menu.innerHTML = items.map(i => `<button class="p6-lp-item" data-action="${i}">${i}</button>`).join('');
    menu.style.left = Math.min(x, window.innerWidth - 140) + 'px';
    menu.style.top = y + 'px';
    document.body.appendChild(menu);
    menu.addEventListener('click', (e) => {
      const btn = e.target.closest('.p6-lp-item');
      if (btn) {
        toast(`已执行：${btn.dataset.action}`, 'success');
        menu.remove();
      }
    });
    setTimeout(() => {
      if (document.body.contains(menu)) menu.remove();
    }, 3000);
  }

  msgs.forEach(msg => {
    const id = msg.dataset.id;
    let pressTimer = null;
    let startX = 0, startY = 0, dx = 0, dy = 0, isDragging = false, isLongPress = false;

    // 长按
    msg.addEventListener('touchstart', (e) => {
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      dx = 0; dy = 0; isDragging = false; isLongPress = false;
      pressTimer = setTimeout(() => {
        isLongPress = true;
        const touch = e.touches[0];
        showMenu(id, touch.clientX, touch.clientY);
      }, 500);
    }, { passive: true });

    msg.addEventListener('touchmove', (e) => {
      dx = e.touches[0].clientX - startX;
      dy = e.touches[0].clientY - startY;
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        clearTimeout(pressTimer);
        isLongPress = false;
      }
      if (Math.abs(dx) > 10 && Math.abs(dy) < 30) {
        isDragging = true;
        msg.style.transform = `translateX(${dx}px)`;
        msg.style.opacity = Math.max(0.4, 1 - Math.abs(dx) / 300);
      }
    }, { passive: true });

    msg.addEventListener('touchend', () => {
      clearTimeout(pressTimer);
      if (isDragging && !isLongPress) {
        if (dx < -80) {
          toast(`左滑 → 回复：${msg.dataset.text.slice(0, 15)}...`, 'info');
        } else if (dx > 80) {
          msg.style.transition = 'all .25s';
          msg.style.transform = 'translateX(120%)';
          msg.style.opacity = '0';
          setTimeout(() => msg.remove(), 250);
          toast('右滑 → 删除消息', 'error');
          return;
        }
      }
      msg.style.transition = 'transform .2s';
      msg.style.transform = 'translateX(0)';
      msg.style.opacity = '1';
    });

    // 双击点赞
    let lastTap = 0;
    msg.addEventListener('click', () => {
      const now = Date.now();
      if (now - lastTap < 300) {
        // 双击 → 点赞
        msg.classList.add('p6-liked');
        const heart = document.createElement('div');
        heart.className = 'p6-heart-float';
        heart.textContent = '❤️';
        msg.appendChild(heart);
        setTimeout(() => heart.remove(), 1200);
        toast('已点赞 ❤️', 'success');
      }
      lastTap = now;
    });

    // 桌面端右键菜单
    msg.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu(id, e.clientX, e.clientY);
    });
  });
}

// ── 手机端专属布局面板 ──
function renderMobileLayout() {
  const container = document.getElementById('p6-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p6-section">
      <h3>📱 手机端专属布局</h3>
      <div class="p6-ml-grid">
        <div class="p6-ml-card">
          <div class="p6-ml-title">角色列表 → 大图卡片</div>
          <div class="p6-ml-demo">
            <div class="p6-ml-role-card">
              <div class="p6-ml-role-avatar">🌙</div>
              <div class="p6-ml-role-name">月夜</div>
              <div class="p6-ml-role-desc">温柔的 AI 伴侣</div>
            </div>
            <div class="p6-ml-role-card">
              <div class="p6-ml-role-avatar">⚔️</div>
              <div class="p6-ml-role-name">剑客</div>
              <div class="p6-ml-role-desc">冷酷的战士</div>
            </div>
          </div>
        </div>
        <div class="p6-ml-card">
          <div class="p6-ml-title">好友列表 → 卡片流</div>
          <div class="p6-ml-demo">
            <div class="p6-ml-friend-card"><div class="p6-ml-friend-avatar">🧑</div><div><div class="p6-ml-friend-name">小明</div><div class="p6-ml-friend-status online">在线</div></div></div>
            <div class="p6-ml-friend-card"><div class="p6-ml-friend-avatar">👩</div><div><div class="p6-ml-friend-name">小红</div><div class="p6-ml-friend-status">离线</div></div></div>
          </div>
        </div>
        <div class="p6-ml-card">
          <div class="p6-ml-title">管理后台 → 表格变卡片+折叠</div>
          <div class="p6-ml-demo">
            <div class="p6-ml-acc">
              <div class="p6-ml-acc-head" data-acc="1">用户管理 <span>▾</span></div>
              <div class="p6-ml-acc-body" id="p6-acc-1">
                <div class="p6-ml-acc-row"><span>小明</span><span class="tag green">正常</span></div>
                <div class="p6-ml-acc-row"><span>小红</span><span class="tag yellow">待审</span></div>
              </div>
            </div>
            <div class="p6-ml-acc">
              <div class="p6-ml-acc-head" data-acc="2">角色审核 <span>▾</span></div>
              <div class="p6-ml-acc-body" id="p6-acc-2" style="display:none;">
                <div class="p6-ml-acc-row"><span>月夜</span><span class="tag green">已过</span></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  container.querySelectorAll('.p6-ml-acc-head').forEach(h => {
    h.addEventListener('click', () => {
      const body = document.getElementById('p6-acc-' + h.dataset.acc);
      if (body) {
        const open = body.style.display !== 'none';
        body.style.display = open ? 'none' : 'block';
        h.querySelector('span').textContent = open ? '▸' : '▾';
      }
    });
  });
}

// ── HUD 抽屉面板 ──
function renderHudDrawer() {
  const container = document.getElementById('p6-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p6-section">
      <h3>📊 手机端 HUD 底部抽屉</h3>
      <div class="p6-hud-demo">
        <div class="p6-hud-phone">
          <div class="p6-hud-screen">
            <div class="p6-hud-chat">聊天内容区域<br><br>...</div>
            <div class="p6-hud-drawer" id="p6-hud-drawer">
              <div class="p6-hud-handle" id="p6-hud-handle">▲ 上滑查看 HUD</div>
              <div class="p6-hud-body">
                <div class="p6-hud-item"><span>❤️ 好感度</span><div class="p6-hud-bar"><div style="width:72%"></div></div><span>72</span></div>
                <div class="p6-hud-item"><span>😊 心情</span><div class="p6-hud-bar"><div style="width:85%"></div></div><span>开心</span></div>
                <div class="p6-hud-item"><span>📍 场景</span><span>海边 · 日落</span></div>
                <div class="p6-hud-item"><span>🕐 时间</span><span>黄昏</span></div>
              </div>
            </div>
          </div>
        </div>
        <div class="p6-hud-rules">
          <div class="p6-hud-rule">
            <div class="p6-hud-title">上滑手势</div>
            <div class="p6-hud-code mono">touchmove → translateY(负值) · 超过 60px 展开</div>
          </div>
          <div class="p6-hud-rule">
            <div class="p6-hud-title">毛玻璃背景</div>
            <div class="p6-hud-code mono">backdrop-filter: blur(16px); background: rgba(22,25,35,0.92);</div>
          </div>
          <div class="p6-hud-rule">
            <div class="p6-hud-title">把手指示</div>
            <div class="p6-hud-code mono">顶部把手 40×4px 圆角 · 点击/上滑展开</div>
          </div>
        </div>
      </div>
      <div class="p6-hud-demo-btn-row">
        <button class="p6-hud-demo-btn" id="p6-hud-toggle">模拟上滑展开 HUD</button>
      </div>
    </div>`;
  const drawer = document.getElementById('p6-hud-drawer');
  const toggle = document.getElementById('p6-hud-toggle');
  const handle = document.getElementById('p6-hud-handle');
  if (!drawer || !toggle) return;
  let open = false;
  function setOpen(o) {
    open = o;
    drawer.classList.toggle('open', o);
    toggle.textContent = o ? '模拟下滑收起 HUD' : '模拟上滑展开 HUD';
    if (handle) handle.textContent = o ? '▼ 下滑收起' : '▲ 上滑查看 HUD';
  }
  toggle.addEventListener('click', () => setOpen(!open));
  if (handle) handle.addEventListener('click', () => setOpen(!open));
}

// ── 挂载 ──
export async function mountPolish6() {
  const tabsEl = document.getElementById('p6-tabs');
  const contentEl = document.getElementById('p6-content');
  if (!tabsEl || !contentEl) return;
  const renderers = [renderBreakpoints, renderSafeArea, renderKeyboard, renderTouchOps, renderMobileLayout, renderHudDrawer];
  function render(i) {
    tabsEl.querySelectorAll('.p6-tab').forEach((b, j) => b.classList.toggle('active', j === i));
    renderers[i]();
  }
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.p6-tab');
    if (btn) render(Number(btn.dataset.tab));
  });
  render(0);
}
