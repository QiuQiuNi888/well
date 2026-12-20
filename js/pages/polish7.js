import { escapeHtml } from '../ui.js';
import { toast } from '../ui.js';

const TABS = ['按钮状态', '卡片表格', '间距圆角', '阴影系统', '配色层次', '背景纹理'];

const BUTTON_VARIANTS = [
  { name: 'primary', label: '主按钮', css: '渐变紫→青', colors: ['#7c6af5', '#4ecdc4'] },
  { name: 'secondary', label: '次按钮', css: '描边', colors: ['transparent', '#7c6af5'] },
  { name: 'ghost', label: '幽灵按钮', css: '透明', colors: ['transparent', 'transparent'] },
  { name: 'danger', label: '危险按钮', css: '红底白字', colors: ['#ff6b6b', '#ff8787'] },
  { name: 'icon', label: '图标按钮', css: '圆形', colors: ['#7c6af5', '#4ecdc4'] },
];

const BUTTON_STATES = ['默认', 'hover', 'active', 'disabled', 'loading'];

const SPACING = [
  { name: '--space-1', value: '4px' }, { name: '--space-2', value: '8px' },
  { name: '--space-3', value: '12px' }, { name: '--space-4', value: '16px' },
  { name: '--space-5', value: '20px' }, { name: '--space-6', value: '24px' },
  { name: '--space-7', value: '32px' }, { name: '--space-8', value: '40px' },
  { name: '--space-9', value: '48px' }, { name: '--space-10', value: '64px' },
];

const RADII = [
  { name: '--radius-sm', value: '6px', use: '输入框/小按钮' },
  { name: '--radius-md', value: '10px', use: '按钮/卡片内元素' },
  { name: '--radius-lg', value: '16px', use: '卡片/弹窗' },
  { name: '--radius-xl', value: '20px', use: '大弹窗/面板' },
  { name: '--radius-full', value: '50%', use: '头像/圆形按钮' },
];

const SHADOWS = [
  { name: '--shadow-sm', value: '0 1px 3px rgba(0,0,0,0.2)' },
  { name: '--shadow-md', value: '0 4px 12px rgba(0,0,0,0.25)' },
  { name: '--shadow-lg', value: '0 8px 30px rgba(0,0,0,0.3)' },
  { name: '--shadow-glow', value: '0 0 20px rgba(124,106,245,0.3)' },
];

const THEME_COLORS = [
  { name: '背景主色', dark: '#0f1117', light: '#f8f7f4' },
  { name: '背景次色', dark: '#161923', light: '#ffffff' },
  { name: '背景三色', dark: '#1e222e', light: '#f0efec' },
  { name: '主色', dark: '#7c6af5', light: '#6357d9' },
  { name: '辅色', dark: '#4ecdc4', light: '#3dbdb4' },
  { name: '金色', dark: '#d4a24e', light: '#b8863a' },
  { name: '文字主色', dark: '#e8e8f0', light: '#2d2d4a' },
  { name: '文字次色', dark: '#a0a0b8', light: '#6c6c88' },
  { name: '成功', dark: '#2ed573', light: '#26b862' },
  { name: '警告', dark: '#feca57', light: '#e8b830' },
  { name: '危险', dark: '#ff6b6b', light: '#e85a5a' },
  { name: '信息', dark: '#54a0ff', light: '#3d8ef0' },
];

export async function Polish7Page() {
  return `
  <div class="page polish7">
    <header class="page-header">
      <h1>🎨 CSS 组件完美状态 + 全局视觉统一</h1>
      <p class="subtitle">按钮 5×5 状态 · 卡片表格弹窗 · 间距/圆角/阴影系统 · 配色层次 · 背景纹理</p>
    </header>
    <div class="p7-tabs" id="p7-tabs">${TABS.map((t, i) => `<button class="p7-tab${i === 0 ? ' active' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>
    <div class="p7-content" id="p7-content"></div>
  </div>`;
}

// ── 按钮状态面板 ──
function renderButtons() {
  const container = document.getElementById('p7-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p7-section">
      <h3>5 变体 × 5 状态 = 25 种按钮状态</h3>
      <div class="p7-btn-grid">
        <div class="p7-btn-header"></div>
        ${BUTTON_STATES.map(s => `<div class="p7-btn-header">${s}</div>`).join('')}
        ${BUTTON_VARIANTS.map(v => `
          <div class="p7-btn-label">${v.label}<span class="p7-btn-css mono">${v.css}</span></div>
          <div class="p7-btn-cell"><button class="p7-demo-btn ${v.name}">按钮</button></div>
          <div class="p7-btn-cell"><button class="p7-demo-btn ${v.name} btn-hover">按钮</button></div>
          <div class="p7-btn-cell"><button class="p7-demo-btn ${v.name} btn-active">按钮</button></div>
          <div class="p7-btn-cell"><button class="p7-demo-btn ${v.name}" disabled>按钮</button></div>
          <div class="p7-btn-cell"><button class="p7-demo-btn ${v.name} btn-loading"><span class="p7-spinner"></span></button></div>
        `).join('')}
      </div>
    </div>
    <div class="p7-section">
      <h3>按钮交互演示（hover/active 实时生效）</h3>
      <div class="p7-btn-live">
        ${BUTTON_VARIANTS.map(v => `<button class="p7-demo-btn ${v.name} p7-live-btn">${v.label}</button>`).join('')}
      </div>
    </div>`;
}

// ── 卡片表格弹窗面板 ──
function renderCards() {
  const container = document.getElementById('p7-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p7-section">
      <h3>卡片（圆角 16px + 边框 + hover 上浮）</h3>
      <div class="p7-card-demo">
        <div class="p7-card">
          <div class="p7-card-title">默认卡片</div>
          <div class="p7-card-body">hover 我试试 → 上浮 4px + 阴影加深</div>
        </div>
        <div class="p7-card p7-card-filled">
          <div class="p7-card-title">填充卡片</div>
          <div class="p7-card-body">背景比页面亮一档</div>
        </div>
        <div class="p7-card p7-card-glow">
          <div class="p7-card-title">微光边框卡片</div>
          <div class="p7-card-body">重要卡片金色微光</div>
        </div>
      </div>
    </div>
    <div class="p7-section">
      <h3>表格（斑马纹 + 表头固定 + hover 高亮）</h3>
      <div class="p7-table-wrap">
        <table class="p7-table">
          <thead><tr><th>#</th><th>名称</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>
            <tr><td>1</td><td>月夜</td><td><span class="tag green">在线</span></td><td><button class="p7-mini-btn">查看</button></td></tr>
            <tr><td>2</td><td>剑客</td><td><span class="tag yellow">离线</span></td><td><button class="p7-mini-btn">查看</button></td></tr>
            <tr><td>3</td><td>AI 助手</td><td><span class="tag green">在线</span></td><td><button class="p7-mini-btn">查看</button></td></tr>
          </tbody>
        </table>
      </div>
    </div>
    <div class="p7-section">
      <h3>弹窗（毛玻璃遮罩 + 圆角 20px）</h3>
      <button class="p7-demo-btn primary" id="p7-open-modal">打开弹窗</button>
      <div class="p7-modal-overlay" id="p7-modal" style="display:none;">
        <div class="p7-modal">
          <div class="p7-modal-title">🌙 弹窗标题</div>
          <div class="p7-modal-body">遮罩 rgba(0,0,0,0.6) + backdrop-filter: blur(8px)<br>背景 #1a1e2a · 圆角 20px · 阴影 0 20px 60px</div>
          <div class="p7-modal-actions">
            <button class="p7-demo-btn ghost" id="p7-close-modal">取消</button>
            <button class="p7-demo-btn primary" id="p7-close-modal2">确定</button>
          </div>
        </div>
      </div>
    </div>`;
  const modal = document.getElementById('p7-modal');
  const openBtn = document.getElementById('p7-open-modal');
  const closeBtn = document.getElementById('p7-close-modal');
  const closeBtn2 = document.getElementById('p7-close-modal2');
  if (!modal || !openBtn) return;
  openBtn.addEventListener('click', () => { modal.style.display = 'flex'; });
  if (closeBtn) closeBtn.addEventListener('click', () => { modal.style.display = 'none'; });
  if (closeBtn2) closeBtn2.addEventListener('click', () => { modal.style.display = 'none'; toast('弹窗已关闭', 'success'); });
}

// ── 间距圆角面板 ──
function renderSpacing() {
  const container = document.getElementById('p7-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p7-section">
      <h3>间距系统（8px 基数）</h3>
      <div class="p7-space-grid">
        ${SPACING.map(s => `
          <div class="p7-space-item">
            <div class="p7-space-bar" style="width:${parseInt(s.value)}px"></div>
            <div class="p7-space-name mono">${s.name}</div>
            <div class="p7-space-value">${s.value}</div>
          </div>`).join('')}
      </div>
    </div>
    <div class="p7-section">
      <h3>圆角系统</h3>
      <div class="p7-radius-grid">
        ${RADII.map(r => `
          <div class="p7-radius-item">
            <div class="p7-radius-preview" style="border-radius:${r.value}"></div>
            <div class="p7-radius-name mono">${r.name}</div>
            <div class="p7-radius-value">${r.value}</div>
            <div class="p7-radius-use">${r.use}</div>
          </div>`).join('')}
      </div>
    </div>`;
}

// ── 阴影系统面板 ──
function renderShadows() {
  const container = document.getElementById('p7-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p7-section">
      <h3>阴影系统</h3>
      <div class="p7-shadow-grid">
        ${SHADOWS.map(s => `
          <div class="p7-shadow-item">
            <div class="p7-shadow-preview" style="box-shadow:${s.value}"></div>
            <div class="p7-shadow-name mono">${s.name}</div>
            <div class="p7-shadow-value mono">${s.value}</div>
          </div>`).join('')}
      </div>
    </div>
    <div class="p7-section">
      <h3>阴影应用示例</h3>
      <div class="p7-shadow-demo">
        <div class="p7-shadow-card sm">shadow-sm · 卡片默认</div>
        <div class="p7-shadow-card md">shadow-md · hover 状态</div>
        <div class="p7-shadow-card lg">shadow-lg · 弹窗</div>
        <div class="p7-shadow-card glow">shadow-glow · 主按钮</div>
      </div>
    </div>`;
}

// ── 配色层次面板 ──
function renderTheme() {
  const container = document.getElementById('p7-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p7-section">
      <h3>暗色 / 亮色 主题配色对照</h3>
      <div class="p7-theme-grid">
        <div class="p7-theme-col">
          <div class="p7-theme-title">🌙 暗色主题（默认）</div>
          ${THEME_COLORS.map(c => `
            <div class="p7-theme-row">
              <div class="p7-theme-swatch" style="background:${c.dark}"></div>
              <div class="p7-theme-info"><div class="p7-theme-name">${c.name}</div><div class="p7-theme-hex mono">${c.dark}</div></div>
            </div>`).join('')}
        </div>
        <div class="p7-theme-col">
          <div class="p7-theme-title">☀️ 亮色主题</div>
          ${THEME_COLORS.map(c => `
            <div class="p7-theme-row">
              <div class="p7-theme-swatch" style="background:${c.light}; border:1px solid var(--border)"></div>
              <div class="p7-theme-info"><div class="p7-theme-name">${c.name}</div><div class="p7-theme-hex mono">${c.light}</div></div>
            </div>`).join('')}
        </div>
      </div>
    </div>
    <div class="p7-section">
      <h3>三层背景层次</h3>
      <div class="p7-layers">
        <div class="p7-layer" style="background:#0f1117"><span>页面底色（最深）#0f1117</span></div>
        <div class="p7-layer" style="background:#161923"><span>卡片/侧栏（中间）#161923</span></div>
        <div class="p7-layer" style="background:#1e222e"><span>输入框/hover（最亮）#1e222e</span></div>
      </div>
    </div>
    <div class="p7-section">
      <h3>文字层级</h3>
      <div class="p7-text-hierarchy">
        <div class="p7-text-item" style="font-size:24px;font-weight:600;color:#f0f0f8">标题 · 24px 600</div>
        <div class="p7-text-item" style="font-size:16px;font-weight:500;color:#c8c8d8">副标题 · 16px 500</div>
        <div class="p7-text-item" style="font-size:15px;color:#e8e8f0">正文 · 15px 400</div>
        <div class="p7-text-item" style="font-size:13px;color:#a0a0b8">次要 · 13px 400</div>
        <div class="p7-text-item" style="font-size:11px;color:#6c6c88">弱化 · 11px 400</div>
      </div>
    </div>`;
}

// ── 背景纹理面板 ──
function renderTexture() {
  const container = document.getElementById('p7-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p7-section">
      <h3>全局背景纹理（SVG noise）</h3>
      <div class="p7-tex-demo">
        <div class="p7-tex-card dark">
          <div class="p7-tex-title">暗色主题噪点</div>
          <div class="p7-tex-desc">opacity 0.03 · 深色噪点</div>
          <div class="p7-tex-sample p7-tex-dark"></div>
        </div>
        <div class="p7-tex-card light">
          <div class="p7-tex-title">亮色主题噪点</div>
          <div class="p7-tex-desc">opacity 0.03 · 浅色噪点</div>
          <div class="p7-tex-sample p7-tex-light"></div>
        </div>
      </div>
    </div>
    <div class="p7-section">
      <h3>噪点纹理 CSS 实现</h3>
      <div class="p7-code-block">
        <pre><code>body::before {
  content: '';
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 9999;
  opacity: 0.03;
  background-image: url("data:image/svg+xml,...");
  /* SVG feTurbulence 噪点 */
}</code></pre>
      </div>
    </div>
    <div class="p7-section">
      <h3>字体渲染优化</h3>
      <div class="p7-font-demo">
        <div class="p7-font-sample">夜航船 YehangChuan — antialiased · optimizeLegibility · kern · liga</div>
        <div class="p7-font-rules mono">-webkit-font-smoothing: antialiased;<br>-moz-osx-font-smoothing: grayscale;<br>text-rendering: optimizeLegibility;<br>font-feature-settings: 'kern' 1, 'liga' 1;</div>
      </div>
    </div>
    <div class="p7-section">
      <h3>滚动条美化</h3>
      <div class="p7-scrollbar-demo" id="p7-scrollbar-demo">
        ${Array.from({length: 20}, (_, i) => `<div class="p7-scrollbar-item">滚动条条目 ${i+1}</div>`).join('')}
      </div>
      <div class="p7-font-rules mono" style="margin-top:12px;">::-webkit-scrollbar { width: 6px; }<br>::-webkit-scrollbar-thumb { background: rgba(212,162,78,0.2); border-radius: 3px; }</div>
    </div>
    <div class="p7-section">
      <h3>选中文字 + 焦点可见性</h3>
      <div class="p7-focus-demo">
        <div class="p7-focus-item">🖱️ 选中我试试：::selection { background: rgba(124,106,245,0.3); }</div>
        <div class="p7-focus-item"><input type="text" placeholder="Tab 到我 → :focus-visible { outline: 2px solid #7c6af5; }" class="p7-focus-input"></div>
      </div>
    </div>`;
}

// ── 挂载 ──
export async function mountPolish7() {
  const tabsEl = document.getElementById('p7-tabs');
  const contentEl = document.getElementById('p7-content');
  if (!tabsEl || !contentEl) return;
  const renderers = [renderButtons, renderCards, renderSpacing, renderShadows, renderTheme, renderTexture];
  function render(i) {
    tabsEl.querySelectorAll('.p7-tab').forEach((b, j) => b.classList.toggle('active', j === i));
    renderers[i]();
  }
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.p7-tab');
    if (btn) render(Number(btn.dataset.tab));
  });
  render(0);
}
