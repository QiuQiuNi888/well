import { escapeHtml } from '../ui.js';
import { toast } from '../ui.js';

const TABS = ['字体渲染', '滚动条', '图标系统', '加载状态', '空状态', '声音反馈'];

const ICONS = [
  { name: 'lucide:home', desc: '首页' },
  { name: 'lucide:message-circle', desc: '消息' },
  { name: 'lucide:user', desc: '用户' },
  { name: 'lucide:settings', desc: '设置' },
  { name: 'lucide:search', desc: '搜索' },
  { name: 'lucide:bell', desc: '通知' },
  { name: 'lucide:heart', desc: '收藏' },
  { name: 'lucide:star', desc: '星标' },
  { name: 'lucide:send', desc: '发送' },
  { name: 'lucide:image', desc: '图片' },
  { name: 'lucide:mic', desc: '语音' },
  { name: 'lucide:paperclip', desc: '附件' },
  { name: 'lucide:trash-2', desc: '删除' },
  { name: 'lucide:edit-3', desc: '编辑' },
  { name: 'lucide:copy', desc: '复制' },
  { name: 'lucide:download', desc: '下载' },
  { name: 'lucide:plus', desc: '添加' },
  { name: 'lucide:check', desc: '确认' },
  { name: 'lucide:x', desc: '关闭' },
  { name: 'lucide:chevron-right', desc: '右箭头' },
];

const SOUNDS = [
  { name: '发送消息', desc: '轻柔"叮"', freq: [880, 1100], dur: 0.15 },
  { name: '收到消息', desc: '轻柔"咚"', freq: [660, 880], dur: 0.15 },
  { name: '成就解锁', desc: '清脆"叮叮叮"', freq: [880, 1100, 1320], dur: 0.4 },
  { name: '签到成功', desc: '上扬音阶', freq: [660, 880, 1100, 1320], dur: 0.5 },
  { name: '错误', desc: '低沉"嗡"', freq: [220, 180], dur: 0.3 },
];

export async function Polish8Page() {
  return `
  <div class="page polish8">
    <header class="page-header">
      <h1>✨ 细节打磨 — 完璧级</h1>
      <p class="subtitle">字体渲染 · 滚动条 · 图标系统 · 加载状态 · 空状态 · 声音反馈</p>
    </header>
    <div class="p8-tabs" id="p8-tabs">${TABS.map((t, i) => `<button class="p8-tab${i === 0 ? ' active' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>
    <div class="p8-content" id="p8-content"></div>
  </div>`;
}

// ── 字体渲染面板 ──
function renderFont() {
  const container = document.getElementById('p8-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p8-section">
      <h3>字体渲染优化规则</h3>
      <div class="p8-code-block">
        <pre><code>-webkit-font-smoothing: antialiased;
-moz-osx-font-smoothing: grayscale;
text-rendering: optimizeLegibility;
font-feature-settings: 'kern' 1, 'liga' 1;</code></pre>
      </div>
    </div>
    <div class="p8-section">
      <h3>渲染对比</h3>
      <div class="p8-font-compare">
        <div class="p8-font-item" style="font-family: -apple-system, BlinkMacSystemFont, sans-serif;">
          <div class="p8-font-label">系统默认</div>
          <div class="p8-font-sample">夜航船 YehangChuan 12345</div>
        </div>
        <div class="p8-font-item" style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;">
          <div class="p8-font-label">优化后</div>
          <div class="p8-font-sample">夜航船 YehangChuan 12345</div>
        </div>
      </div>
    </div>
    <div class="p8-section">
      <h3>字体栈定义</h3>
      <div class="p8-font-stacks">
        <div class="p8-font-stack"><span class="p8-stack-name">中文</span><code>font-family: 'Noto Sans SC', sans-serif;</code></div>
        <div class="p8-font-stack"><span class="p8-stack-name">日文</span><code>font-family: 'Noto Sans JP', sans-serif;</code></div>
        <div class="p8-font-stack"><span class="p8-stack-name">韩文</span><code>font-family: 'Noto Sans KR', sans-serif;</code></div>
        <div class="p8-font-stack"><span class="p8-stack-name">英文</span><code>font-family: 'Source Serif 4', serif;</code></div>
        <div class="p8-font-stack"><span class="p8-stack-name">代码</span><code>font-family: 'DM Mono', monospace;</code></div>
      </div>
    </div>`;
}

// ── 滚动条面板 ──
function renderScrollbar() {
  const container = document.getElementById('p8-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p8-section">
      <h3>滚动条美化 CSS</h3>
      <div class="p8-code-block">
        <pre><code>::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb {
  background: rgba(212,162,78,0.2);
  border-radius: 3px;
}
::-webkit-scrollbar-thumb:hover {
  background: rgba(212,162,78,0.4);
}</code></pre>
      </div>
    </div>
    <div class="p8-section">
      <h3>滚动条实时预览</h3>
      <div class="p8-scrollbar-preview" id="p8-scrollbar-preview">
        ${Array.from({length: 15}, (_, i) => `<div class="p8-scrollbar-row">滚动条条目 ${i+1} — 金色 thumb · 6px 宽</div>`).join('')}
      </div>
      <div class="p8-hint">👆 向下滚动查看自定义滚动条</div>
    </div>
    <div class="p8-section">
      <h3>选中文字样式</h3>
      <div class="p8-selection-demo">
        <div class="p8-selection-text">🖱️ 选中这段文字试试 → ::selection { background: rgba(124,106,245,0.3); color: #fff; }</div>
      </div>
    </div>
    <div class="p8-section">
      <h3>焦点可见性</h3>
      <div class="p8-focus-demo">
        <input type="text" placeholder="Tab 到这里 → :focus-visible { outline: 2px solid #7c6af5; outline-offset: 2px; }" class="p8-focus-input">
        <button class="p8-demo-btn">Tab 试试</button>
      </div>
    </div>`;
}

// ── 图标系统面板 ──
function renderIcons() {
  const container = document.getElementById('p8-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p8-section">
      <h3>Lucide 图标系统（${ICONS.length} 个图标）</h3>
      <div class="p8-icon-grid">
        ${ICONS.map(icon => `
          <div class="p8-icon-item">
            <div class="p8-icon-box"><Icon name="${icon.name}" size="20" /></div>
            <div class="p8-icon-name">${icon.desc}</div>
            <div class="p8-icon-id mono">${icon.name}</div>
          </div>`).join('')}
      </div>
    </div>
    <div class="p8-section">
      <h3>图标规范</h3>
      <div class="p8-icon-specs">
        <div class="p8-spec-item"><span class="p8-spec-label">尺寸</span><span class="p8-spec-value">16px / 20px / 24px</span></div>
        <div class="p8-spec-item"><span class="p8-spec-label">颜色</span><span class="p8-spec-value">跟随文字色 · hover 微放大 1.1</span></div>
        <div class="p8-spec-item"><span class="p8-spec-label">渲染</span><span class="p8-spec-value">内联 SVG · 不用 emoji</span></div>
      </div>
    </div>`;
}

// ── 加载状态面板 ──
function renderLoading() {
  const container = document.getElementById('p8-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p8-section">
      <h3>按钮加载状态</h3>
      <div class="p8-loading-demo">
        <button class="p8-demo-btn primary"><span class="p8-spinner"></span></button>
        <span class="p8-loading-label">转圈 + 文字消失</span>
      </div>
    </div>
    <div class="p8-section">
      <h3>页面加载状态</h3>
      <div class="p8-page-loading">
        <div class="p8-loading-logo">🌙</div>
        <div class="p8-loading-text">夜航船正在起航...</div>
        <div class="p8-loading-dots"><span>.</span><span>.</span><span>.</span></div>
      </div>
    </div>
    <div class="p8-section">
      <h3>骨架屏加载</h3>
      <div class="p8-skeleton-demo">
        <div class="p8-skeleton-card">
          <div class="p8-skeleton-avatar skeleton"></div>
          <div class="p8-skeleton-lines">
            <div class="p8-skeleton-line skeleton" style="width:80%"></div>
            <div class="p8-skeleton-line skeleton" style="width:60%"></div>
          </div>
        </div>
        <div class="p8-skeleton-card">
          <div class="p8-skeleton-avatar skeleton"></div>
          <div class="p8-skeleton-lines">
            <div class="p8-skeleton-line skeleton" style="width:70%"></div>
            <div class="p8-skeleton-line skeleton" style="width:50%"></div>
          </div>
        </div>
      </div>
    </div>
    <div class="p8-section">
      <h3>图片加载（blur → 渐显）</h3>
      <div class="p8-img-loading">
        <div class="p8-img-placeholder skeleton">图片加载中...</div>
      </div>
    </div>`;
}

// ── 空状态面板 ──
function renderEmpty() {
  const container = document.getElementById('p8-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p8-section">
      <h3>空状态设计</h3>
      <div class="p8-empty-grid">
        <div class="p8-empty-item">
          <div class="p8-empty-icon">💬</div>
          <div class="p8-empty-title">暂无消息</div>
          <div class="p8-empty-desc">开始一段新的对话吧</div>
          <button class="p8-demo-btn primary">新建对话</button>
        </div>
        <div class="p8-empty-item">
          <div class="p8-empty-icon">👥</div>
          <div class="p8-empty-title">暂无好友</div>
          <div class="p8-empty-desc">邀请朋友加入夜航船</div>
          <button class="p8-demo-btn primary">邀请好友</button>
        </div>
        <div class="p8-empty-item">
          <div class="p8-empty-icon">🏆</div>
          <div class="p8-empty-title">暂无成就</div>
          <div class="p8-empty-desc">完成任务解锁成就</div>
          <button class="p8-demo-btn primary">查看任务</button>
        </div>
      </div>
    </div>
    <div class="p8-section">
      <h3>错误状态</h3>
      <div class="p8-error-demo">
        <div class="p8-error-icon">⚠️</div>
        <div class="p8-error-title">加载失败</div>
        <div class="p8-error-desc">网络连接异常，请检查网络后重试</div>
        <div class="p8-error-actions">
          <button class="p8-demo-btn primary">重试</button>
          <button class="p8-demo-btn ghost">回到首页</button>
        </div>
      </div>
    </div>`;
}

// ── 声音反馈面板 ──
function renderSounds() {
  const container = document.getElementById('p8-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p8-section">
      <h3>声音反馈系统（Web Audio API）</h3>
      <div class="p8-sound-grid">
        ${SOUNDS.map(s => `
          <div class="p8-sound-item">
            <div class="p8-sound-name">${s.name}</div>
            <div class="p8-sound-desc">${s.desc}</div>
            <button class="p8-demo-btn primary p8-sound-btn" data-freq="${s.freq.join(',')}" data-dur="${s.dur}">▶ 播放</button>
          </div>`).join('')}
      </div>
    </div>
    <div class="p8-section">
      <h3>全局音量控制</h3>
      <div class="p8-volume-control">
        <label class="p8-volume-label">音量</label>
        <input type="range" min="0" max="100" value="70" class="p8-volume-slider" id="p8-volume">
        <span class="p8-volume-value" id="p8-volume-value">70%</span>
        <button class="p8-demo-btn ghost" id="p8-mute-btn">🔇 静音</button>
      </div>
      <div class="p8-hint">点击任意"播放"按钮试听效果（Web Audio API 实时合成）</div>
    </div>`;
  // 绑定音效
  container.querySelectorAll('.p8-sound-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const freqs = btn.dataset.freq.split(',').map(Number);
      const dur = Number(btn.dataset.dur);
      playSound(freqs, dur);
      toast('🔊 播放中...', 'success');
    });
  });
  const volSlider = document.getElementById('p8-volume');
  const volValue = document.getElementById('p8-volume-value');
  if (volSlider && volValue) {
    volSlider.addEventListener('input', () => { volValue.textContent = volSlider.value + '%'; });
  }
}

// ── Web Audio 音效合成 ──
let audioCtx = null;
function playSound(freqs, dur) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const vol = (Number(document.getElementById('p8-volume')?.value) || 70) / 100;
    freqs.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.value = 0;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      const t0 = audioCtx.currentTime + (i * dur / freqs.length);
      gain.gain.linearRampToValueAtTime(vol * 0.3, t0 + 0.01);
      gain.gain.linearRampToValueAtTime(0, t0 + dur / freqs.length);
      osc.start(t0);
      osc.stop(t0 + dur / freqs.length + 0.05);
    });
  } catch (e) { /* 静默失败 */ }
}

// ── 挂载 ──
export async function mountPolish8() {
  const tabsEl = document.getElementById('p8-tabs');
  const contentEl = document.getElementById('p8-content');
  if (!tabsEl || !contentEl) return;
  const renderers = [renderFont, renderScrollbar, renderIcons, renderLoading, renderEmpty, renderSounds];
  function render(i) {
    tabsEl.querySelectorAll('.p8-tab').forEach((b, j) => b.classList.toggle('active', j === i));
    renderers[i]();
  }
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.p8-tab');
    if (btn) render(Number(btn.dataset.tab));
  });
  render(0);
}
