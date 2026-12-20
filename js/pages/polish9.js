import { escapeHtml } from '../ui.js';
import { toast } from '../ui.js';

const TABS = ['侧栏设计', '底部导航', '顶部栏', '弹窗系统', 'Toast', 'Tooltip', '右键菜单'];

const NAV_ITEMS = [
  { icon: 'lucide:home', label: '首页', path: '/', active: true, badge: 0 },
  { icon: 'lucide:message-circle', label: '对话', path: '/conversations', active: false, badge: 3 },
  { icon: 'lucide:user', label: '角色', path: '/characters', active: false, badge: 0 },
  { icon: 'lucide:users', label: '好友', path: '/friends', active: false, badge: 1 },
  { icon: 'lucide:settings', label: '设置', path: '/settings', active: false, badge: 0 },
];

const CONVERSATIONS = [
  { id: 1, name: '🌙 月夜精灵', preview: '今晚的星空真美啊...', unread: 2, online: true },
  { id: 2, name: '⚔️ 骑士团长', preview: '准备好了吗？冒险要开始了', unread: 0, online: true },
  { id: 3, name: '📚 图书管理员', preview: '这本书你可能会喜欢', unread: 1, online: false },
  { id: 4, name: '🎭 戏剧演员', preview: '今天演什么剧目呢', unread: 0, online: true },
  { id: 5, name: '🌸 花园守护者', preview: '春天来了，花开得好漂亮', unread: 0, online: false },
];

const MENU_ITEMS = [
  { icon: 'lucide:reply', label: '回复', shortcut: 'R' },
  { icon: 'lucide:copy', label: '复制', shortcut: 'Ctrl+C' },
  { icon: 'lucide:edit-3', label: '编辑', shortcut: 'E' },
  { icon: 'lucide:trash-2', label: '删除', shortcut: 'Del', danger: true },
  { icon: 'lucide:pin', label: '置顶', shortcut: 'P' },
  { icon: 'lucide:refresh-cw', label: '重新生成', shortcut: 'G' },
  { icon: 'lucide:forward', label: '转发', shortcut: 'F' },
  { icon: 'lucide:star', label: '收藏', shortcut: 'S' },
];

export async function Polish9Page() {
  return `
  <div class="page polish9">
    <header class="page-header">
      <h1>🏗️ 侧栏/导航/弹窗/浮层 完美</h1>
      <p class="subtitle">侧栏 · 底部导航 · 顶部栏 · 弹窗 · Toast · Tooltip · 右键菜单</p>
    </header>
    <div class="p9-tabs" id="p9-tabs">${TABS.map((t, i) => `<button class="p9-tab${i === 0 ? ' active' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>
    <div class="p9-content" id="p9-content"></div>
  </div>`;
}

// ── 侧栏设计 ──
function renderSidebar() {
  const container = document.getElementById('p9-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p9-section">
      <h3>侧栏（280px 可折叠 60px）</h3>
      <div class="p9-sidebar-demo" id="p9-sidebar">
        <div class="p9-sidebar-header">
          <div class="p9-brand">🌙 夜航船</div>
          <button class="p9-collapse-btn" id="p9-collapse">⇤</button>
        </div>
        <div class="p9-sidebar-search">
          <input type="text" placeholder="搜索对话..." class="p9-search-input">
        </div>
        <div class="p9-sidebar-section">
          <div class="p9-sidebar-label">📌 置顶</div>
          <div class="p9-conv-item pinned">
            <div class="p9-conv-avatar">🌙</div>
            <div class="p9-conv-info">
              <div class="p9-conv-name">月夜精灵</div>
              <div class="p9-conv-preview">今晚的星空真美啊...</div>
            </div>
          </div>
        </div>
        <div class="p9-sidebar-section">
          <div class="p9-sidebar-label">💬 全部对话</div>
          ${CONVERSATIONS.map(c => `
            <div class="p9-conv-item${c.id === 1 ? ' active' : ''}">
              <div class="p9-conv-avatar ${c.online ? 'online' : ''}">${c.name.split(' ')[0]}</div>
              <div class="p9-conv-info">
                <div class="p9-conv-name">${c.name.split(' ')[1]}</div>
                <div class="p9-conv-preview">${c.preview}</div>
              </div>
              ${c.unread > 0 ? `<span class="p9-conv-badge">${c.unread}</span>` : ''}
            </div>`).join('')}
        </div>
      </div>
      <div class="p9-hint">点击 ⇤ 折叠侧栏（280px → 60px）</div>
    </div>
    <div class="p9-section">
      <h3>侧栏设计规范</h3>
      <div class="p9-specs">
        <div class="p9-spec-item"><span class="p9-spec-label">宽度</span><span class="p9-spec-value">280px（折叠 60px）</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">品牌区</span><span class="p9-spec-value">🌙 夜航船 · 金色光晕</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">选中态</span><span class="p9-spec-value">主题色背景 + 左侧 3px 竖线 + 加粗</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">未读数</span><span class="p9-spec-value">红色圆点 + 数字</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">预览</span><span class="p9-spec-value">最后消息单行省略</span></div>
      </div>
    </div>`;
  // 折叠功能
  const collapseBtn = document.getElementById('p9-collapse');
  const sidebar = document.getElementById('p9-sidebar');
  if (collapseBtn && sidebar) {
    collapseBtn.addEventListener('click', () => {
      sidebar.classList.toggle('collapsed');
      collapseBtn.textContent = sidebar.classList.contains('collapsed') ? '⇥' : '⇤';
    });
  }
}

// ── 底部导航 ──
function renderBottomNav() {
  const container = document.getElementById('p9-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p9-section">
      <h3>底部 Tab 导航（手机端）</h3>
      <div class="p9-phone-frame">
        <div class="p9-phone-screen">
          <div class="p9-phone-content">内容区域</div>
          <div class="p9-bottom-nav" id="p9-bottom-nav">
            ${NAV_ITEMS.map(item => `
              <button class="p9-nav-item${item.active ? ' active' : ''}" data-path="${item.path}">
                <div class="p9-nav-icon"><Icon name="${item.icon}" size="20" /></div>
                <div class="p9-nav-label">${item.label}</div>
                ${item.badge > 0 ? `<span class="p9-nav-badge">${item.badge}</span>` : ''}
              </button>`).join('')}
          </div>
        </div>
      </div>
      <div class="p9-hint">点击 Tab 切换（当前 Tab 主题色 + 图标放大 + 弹跳动画）</div>
    </div>
    <div class="p9-section">
      <h3>导航规范</h3>
      <div class="p9-specs">
        <div class="p9-spec-item"><span class="p9-spec-label">数量</span><span class="p9-spec-value">5 个图标 + 文字</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">当前</span><span class="p9-spec-value">主题色 + 图标放大 + 弹跳</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">未读</span><span class="p9-spec-value">红色圆点 + 数字</span></div>
      </div>
    </div>`;
  // Tab 切换
  const nav = document.getElementById('p9-bottom-nav');
  if (nav) {
    nav.addEventListener('click', (e) => {
      const item = e.target.closest('.p9-nav-item');
      if (!item) return;
      nav.querySelectorAll('.p9-nav-item').forEach(b => b.classList.remove('active'));
      item.classList.add('active');
      toast(`切换到：${item.querySelector('.p9-nav-label').textContent}`, 'success');
    });
  }
}

// ── 顶部栏 ──
function renderTopbar() {
  const container = document.getElementById('p9-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p9-section">
      <h3>顶部栏（毛玻璃）</h3>
      <div class="p9-topbar-demo" id="p9-topbar">
        <div class="p9-topbar-left">
          <button class="p9-topbar-btn" title="返回">←</button>
          <div class="p9-topbar-title">月夜精灵</div>
          <div class="p9-topbar-status online">在线</div>
        </div>
        <div class="p9-topbar-right">
          <button class="p9-topbar-btn" title="通知">🔔<span class="p9-topbar-dot">3</span></button>
          <button class="p9-topbar-btn" title="主题">🌙</button>
          <button class="p9-topbar-btn" title="语言">🌐</button>
          <button class="p9-topbar-btn p9-user-menu-btn" id="p9-user-menu-btn">🧑</button>
          <div class="p9-user-dropdown" id="p9-user-dropdown">
            <div class="p9-dropdown-item">👤 个人资料</div>
            <div class="p9-dropdown-item">⚙️ 设置</div>
            <div class="p9-dropdown-item">🛡️ 管理后台</div>
            <div class="p9-dropdown-divider"></div>
            <div class="p9-dropdown-item danger">🚪 退出</div>
          </div>
        </div>
      </div>
      <div class="p9-hint">点击 🧑 打开用户菜单下拉</div>
    </div>
    <div class="p9-section">
      <h3>顶部栏规范</h3>
      <div class="p9-specs">
        <div class="p9-spec-item"><span class="p9-spec-label">背景</span><span class="p9-spec-value">毛玻璃 backdrop-filter: blur(12px)</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">左侧</span><span class="p9-spec-value">会话名称 + 状态</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">右侧</span><span class="p9-spec-value">通知铃铛(红点) + 主题 + 语言 + 用户菜单</span></div>
      </div>
    </div>`;
  // 用户菜单
  const btn = document.getElementById('p9-user-menu-btn');
  const dropdown = document.getElementById('p9-user-dropdown');
  if (btn && dropdown) {
    btn.addEventListener('click', () => dropdown.classList.toggle('show'));
    document.addEventListener('click', (e) => {
      if (!btn.contains(e.target) && !dropdown.contains(e.target)) dropdown.classList.remove('show');
    });
    dropdown.querySelectorAll('.p9-dropdown-item').forEach(item => {
      item.addEventListener('click', () => {
        toast(`点击：${item.textContent.trim()}`, 'success');
        dropdown.classList.remove('show');
      });
    });
  }
}

// ── 弹窗系统 ──
function renderModal() {
  const container = document.getElementById('p9-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p9-section">
      <h3>弹窗系统</h3>
      <div class="p9-modal-demo">
        <button class="p9-demo-btn primary" id="p9-open-modal">打开弹窗</button>
        <div class="p9-modal-mask" id="p9-modal-mask">
          <div class="p9-modal" id="p9-modal">
            <div class="p9-modal-header" id="p9-modal-header">
              <div class="p9-modal-icon">🌙</div>
              <div class="p9-modal-title">夜航船</div>
              <button class="p9-modal-close" id="p9-modal-close">✕</button>
            </div>
            <div class="p9-modal-body">
              <p>这是一个毛玻璃遮罩 + 圆角 20px + 可拖拽的弹窗。</p>
              <p>支持 ESC 关闭、焦点锁定、关闭动画缩放 0.95 + 淡出。</p>
            </div>
            <div class="p9-modal-footer">
              <button class="p9-demo-btn ghost" id="p9-modal-cancel">取消</button>
              <button class="p9-demo-btn primary" id="p9-modal-confirm">确定</button>
            </div>
          </div>
        </div>
      </div>
      <div class="p9-hint">点击"打开弹窗" → 拖拽标题栏移动 → ESC 关闭</div>
    </div>
    <div class="p9-section">
      <h3>弹窗规范</h3>
      <div class="p9-specs">
        <div class="p9-spec-item"><span class="p9-spec-label">遮罩</span><span class="p9-spec-value">rgba(0,0,0,0.6) + blur(8px)</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">圆角</span><span class="p9-spec-value">20px</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">阴影</span><span class="p9-spec-value">0 20px 60px rgba(0,0,0,0.5)</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">交互</span><span class="p9-spec-value">可拖拽 + ESC + 焦点锁定</span></div>
      </div>
    </div>`;
  // 弹窗逻辑
  const openBtn = document.getElementById('p9-open-modal');
  const mask = document.getElementById('p9-modal-mask');
  const modal = document.getElementById('p9-modal');
  const closeBtn = document.getElementById('p9-modal-close');
  const cancelBtn = document.getElementById('p9-modal-cancel');
  const confirmBtn = document.getElementById('p9-modal-confirm');
  const header = document.getElementById('p9-modal-header');
  if (!openBtn || !mask || !modal) return;
  openBtn.addEventListener('click', () => {
    mask.classList.add('show');
    setTimeout(() => modal.classList.add('show'), 10);
  });
  function closeModal() {
    modal.classList.remove('show');
    setTimeout(() => mask.classList.remove('show'), 200);
  }
  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
  if (confirmBtn) confirmBtn.addEventListener('click', () => { toast('✅ 确认操作', 'success'); closeModal(); });
  mask.addEventListener('click', (e) => { if (e.target === mask) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mask.classList.contains('show')) closeModal();
  });
  // 拖拽
  if (header) {
    let isDragging = false, startX, startY, origX, origY;
    header.addEventListener('mousedown', (e) => {
      if (e.target.closest('.p9-modal-close')) return;
      isDragging = true;
      startX = e.clientX; startY = e.clientY;
      const rect = modal.getBoundingClientRect();
      origX = rect.left; origY = rect.top;
      modal.style.position = 'fixed';
      modal.style.left = origX + 'px';
      modal.style.top = origY + 'px';
      modal.style.transform = 'none';
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      modal.style.left = (origX + e.clientX - startX) + 'px';
      modal.style.top = (origY + e.clientY - startY) + 'px';
    });
    document.addEventListener('mouseup', () => { isDragging = false; });
  }
}

// ── Toast ──
function renderToast() {
  const container = document.getElementById('p9-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p9-section">
      <h3>Toast 通知（4 级别）</h3>
      <div class="p9-toast-demo">
        <button class="p9-demo-btn primary" onclick="window.__p9Toast('success')">✅ 成功</button>
        <button class="p9-demo-btn primary" style="background:linear-gradient(135deg,#feca57,#ff9f43)" onclick="window.__p9Toast('warning')">⚠️ 警告</button>
        <button class="p9-demo-btn primary" style="background:linear-gradient(135deg,#ff6b6b,#ee5253)" onclick="window.__p9Toast('error')">❌ 错误</button>
        <button class="p9-demo-btn primary" style="background:linear-gradient(135deg,#54a0ff,#2e86de)" onclick="window.__p9Toast('info')">ℹ️ 信息</button>
      </div>
      <div class="p9-hint">点击按钮触发 Toast（从右上角滑入，3 秒自动消失）</div>
    </div>
    <div class="p9-section">
      <h3>Toast 规范</h3>
      <div class="p9-specs">
        <div class="p9-spec-item"><span class="p9-spec-label">级别</span><span class="p9-spec-value">成功绿 / 警告黄 / 错误红 / 信息蓝</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">动画</span><span class="p9-spec-value">右滑入 250ms · 消失 200ms</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">堆叠</span><span class="p9-spec-value">多个 Toast 叠加显示</span></div>
      </div>
    </div>`;
  // 绑定
  window.__p9Toast = (type) => {
    const messages = { success: '操作成功', warning: '请注意', error: '操作失败', info: '提示信息' };
    toast(messages[type], type);
  };
}

// ── Tooltip ──
function renderTooltip() {
  const container = document.getElementById('p9-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p9-section">
      <h3>Tooltip（300ms 延迟）</h3>
      <div class="p9-tooltip-demo">
        <div class="p9-tooltip-trigger" data-tip="这是一个提示">hover 我</div>
        <div class="p9-tooltip-trigger" data-tip="支持任意内容">另一个</div>
        <div class="p9-tooltip-trigger" data-tip="延迟 300ms 显示">再一个</div>
      </div>
      <div class="p9-hint">鼠标悬停 300ms 后显示黑色半透明提示框</div>
    </div>
    <div class="p9-section">
      <h3>Tooltip 规范</h3>
      <div class="p9-specs">
        <div class="p9-spec-item"><span class="p9-spec-label">背景</span><span class="p9-spec-value">黑色半透明 + 白字 + 小箭头</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">延迟</span><span class="p9-spec-value">300ms 显示</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">动画</span><span class="p9-spec-value">淡入 + 轻微下移 150ms</span></div>
      </div>
    </div>`;
  // Tooltip 逻辑
  container.querySelectorAll('.p9-tooltip-trigger').forEach(el => {
    const tip = document.createElement('div');
    tip.className = 'p9-tooltip-bubble';
    tip.textContent = el.dataset.tip;
    el.appendChild(tip);
    let timer;
    el.addEventListener('mouseenter', () => { timer = setTimeout(() => tip.classList.add('show'), 300); });
    el.addEventListener('mouseleave', () => { clearTimeout(timer); tip.classList.remove('show'); });
  });
}

// ── 右键菜单 ──
function renderContextMenu() {
  const container = document.getElementById('p9-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p9-section">
      <h3>右键菜单（自定义样式）</h3>
      <div class="p9-context-area" id="p9-context-area">
        <div class="p9-context-placeholder">👆 在此区域点击鼠标右键</div>
        <div class="p9-context-menu" id="p9-context-menu">
          ${MENU_ITEMS.map(item => `
            <div class="p9-context-item${item.danger ? ' danger' : ''}" data-label="${item.label}">
              <div class="p9-context-icon"><Icon name="${item.icon}" size="16" /></div>
              <div class="p9-context-label">${item.label}</div>
              <div class="p9-context-shortcut">${item.shortcut}</div>
            </div>`).join('')}
        </div>
      </div>
      <div class="p9-hint">右键点击区域 → 菜单弹出（圆角卡片 + 阴影 + 快捷键提示 + 分隔线）</div>
    </div>
    <div class="p9-section">
      <h3>菜单规范</h3>
      <div class="p9-specs">
        <div class="p9-spec-item"><span class="p9-spec-label">样式</span><span class="p9-spec-value">圆角卡片 + 阴影 + 分组分隔线</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">内容</span><span class="p9-spec-value">图标 + 文字 + 快捷键提示</span></div>
        <div class="p9-spec-item"><span class="p9-spec-label">交互</span><span class="p9-spec-value">hover 高亮 · 点击关闭</span></div>
      </div>
    </div>`;
  // 右键菜单逻辑
  const area = document.getElementById('p9-context-area');
  const menu = document.getElementById('p9-context-menu');
  if (!area || !menu) return;
  area.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    menu.style.left = e.clientX - area.getBoundingClientRect().left + 'px';
    menu.style.top = e.clientY - area.getBoundingClientRect().top + 'px';
    menu.classList.add('show');
  });
  document.addEventListener('click', () => menu.classList.remove('show'));
  menu.querySelectorAll('.p9-context-item').forEach(item => {
    item.addEventListener('click', () => {
      toast(`执行：${item.dataset.label}`, 'success');
      menu.classList.remove('show');
    });
  });
}

// ── 挂载 ──
export async function mountPolish9() {
  const tabsEl = document.getElementById('p9-tabs');
  const contentEl = document.getElementById('p9-content');
  if (!tabsEl || !contentEl) return;
  const renderers = [renderSidebar, renderBottomNav, renderTopbar, renderModal, renderToast, renderTooltip, renderContextMenu];
  function render(i) {
    tabsEl.querySelectorAll('.p9-tab').forEach((b, j) => b.classList.toggle('active', j === i));
    renderers[i]();
  }
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.p9-tab');
    if (btn) render(Number(btn.dataset.tab));
  });
  render(0);
}
