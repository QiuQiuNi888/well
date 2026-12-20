import { escapeHtml } from '../ui.js';
import { toast } from '../ui.js';

const TABS = ['排版规则', '日期格式', '标点符号', '字体加载', '布局适配'];

// 5 种语言配置
const LANGS = [
  { id: 'zh-CN', name: '简体中文', fontStack: 'Noto Sans SC', titleFont: 'Noto Serif SC', letterSpacing: '0.02em', lineHeight: '1.8', punctuation: { comma: '，', period: '。', quote: '" "' }, dateFormat: 'YYYY年M月D日 HH:mm', dateSample: '2026年5月20日 14:30', btnWeight: 500, titleSpacing: '0.05em', bodySize: '15px', bodyLine: '1.8' },
  { id: 'zh-TW', name: '繁體中文', fontStack: 'Noto Sans TC', titleFont: 'Noto Serif TC', letterSpacing: '0.02em', lineHeight: '1.8', punctuation: { comma: '，', period: '。', quote: '「」' }, dateFormat: 'YYYY年M月D日 HH:mm', dateSample: '2026年5月20日 14:30', btnWeight: 500, titleSpacing: '0.05em', bodySize: '15px', bodyLine: '1.8' },
  { id: 'ja', name: '日本語', fontStack: 'Noto Sans JP', titleFont: 'Noto Serif JP', letterSpacing: '0.05em', lineHeight: '1.9', punctuation: { comma: '、', period: '。', quote: '「」' }, dateFormat: 'YYYY年M月D日 HH:mm', dateSample: '2026年5月20日 14:30', btnWeight: 500, titleSpacing: '0.05em', bodySize: '15px', bodyLine: '1.9' },
  { id: 'ko', name: '한국어', fontStack: 'Noto Sans KR', titleFont: 'Noto Serif KR', letterSpacing: '0.03em', lineHeight: '1.85', punctuation: { comma: '，', period: '。', quote: '" "' }, dateFormat: 'YYYY년 M월 D일 HH:mm', dateSample: '2026년 5월 20일 14:30', btnWeight: 500, titleSpacing: '0.03em', bodySize: '15px', bodyLine: '1.85' },
  { id: 'en', name: 'English', fontStack: 'Source Serif 4', titleFont: 'Cormorant Garamond', letterSpacing: '0.01em', lineHeight: '1.7', punctuation: { comma: ',', period: '.', quote: '" "' }, dateFormat: 'MMM D, YYYY h:mm A', dateSample: 'May 20, 2026 2:30 PM', btnWeight: 600, titleSpacing: '0.01em', bodySize: '14px', bodyLine: '1.7' },
];

export async function Polish5Page() {
  return `
  <div class="page polish5">
    <header class="page-header">
      <h1>🌐 五种语言排版</h1>
      <p class="subtitle">简体中文 / 繁體中文 / 日本語 / 한국어 / English · 字体 + 日期 + 标点 + 布局适配</p>
    </header>
    <div class="p5-tabs" id="p5-tabs">${TABS.map((t, i) => `<button class="p5-tab${i === 0 ? ' active' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>
    <div class="p5-content" id="p5-content"></div>
  </div>`;
}

// ── 排版规则面板 ──
function renderRules() {
  const container = document.getElementById('p5-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p5-section">
      <h3>5 种语言排版规则对比</h3>
      <div class="p5-rules-table">
        <table class="p5-table">
          <thead><tr><th>语言</th><th>字体栈</th><th>标题字体</th><th>字间距</th><th>行高</th><th>按钮字重</th><th>正文字号</th></tr></thead>
          <tbody>${LANGS.map(l => `
            <tr>
              <td><strong>${l.name}</strong></td>
              <td class="mono">${l.fontStack}</td>
              <td class="mono">${l.titleFont}</td>
              <td>${l.letterSpacing}</td>
              <td>${l.lineHeight}</td>
              <td>${l.btnWeight}</td>
              <td>${l.bodySize} / ${l.bodyLine}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
    <div class="p5-section">
      <h3>语言切换预览（点击切换）</h3>
      <div class="p5-lang-switcher">
        ${LANGS.map(l => `<button class="p5-lang-btn${l.id === 'zh-CN' ? ' active' : ''}" data-lang="${l.id}">${l.name}</button>`).join('')}
      </div>
      <div class="p5-preview-card" id="p5-preview" data-lang="zh-CN">
        <div class="p5-preview-title" id="p5-preview-title">夜航船 — 你的 AI 伴侣</div>
        <div class="p5-preview-body" id="p5-preview-body">在星海之间，与你相遇。每一次对话都是一次航行。</div>
        <div class="p5-preview-btn-row">
          <button class="p5-preview-btn" id="p5-preview-btn">开始对话</button>
          <button class="p5-preview-btn secondary" id="p5-preview-btn2">了解更多</button>
        </div>
        <div class="p5-preview-meta" id="p5-preview-meta">2026年5月20日 14:30</div>
      </div>
    </div>`;
  container.querySelectorAll('.p5-lang-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.p5-lang-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const lang = LANGS.find(l => l.id === btn.dataset.lang);
      if (lang) updatePreview(lang);
    });
  });
}

function updatePreview(lang) {
  const card = document.getElementById('p5-preview');
  const title = document.getElementById('p5-preview-title');
  const body = document.getElementById('p5-preview-body');
  const btn = document.getElementById('p5-preview-btn');
  const btn2 = document.getElementById('p5-preview-btn2');
  const meta = document.getElementById('p5-preview-meta');
  if (!card || !title || !body || !btn || !btn2 || !meta) return;
  const samples = {
    'zh-CN': { title: '夜航船 — 你的 AI 伴侣', body: '在星海之间，与你相遇。每一次对话都是一次航行。', btn: '开始对话', btn2: '了解更多', meta: '2026年5月20日 14:30' },
    'zh-TW': { title: '夜航船 — 你的 AI 伴侶', body: '在星海之間，與你相遇。每一次對話都是一次航行。', btn: '開始對話', btn2: '了解更多', meta: '2026年5月20日 14:30' },
    'ja': { title: '夜航船 — あなたの AI パートナー', body: '星の海で、あなたと出会う。すべての会話がひとつの航海です。', btn: '会話を始める', btn2: '詳細を見る', meta: '2026年5月20日 14:30' },
    'ko': { title: '야항선 — 당신의 AI 파트너', body: '별의 바다에서, 당신과 만나다. 모든 대화가 하나의 항해입니다.', btn: '대화 시작', btn2: '더 알아보기', meta: '2026년 5월 20일 14:30' },
    'en': { title: 'Night Ferry — Your AI Companion', body: 'Across the sea of stars, we meet. Every conversation is a voyage.', btn: 'Start Chat', btn2: 'Learn More', meta: 'May 20, 2026 2:30 PM' },
  };
  const s = samples[lang.id];
  title.textContent = s.title;
  body.textContent = s.body;
  btn.textContent = s.btn;
  btn2.textContent = s.btn2;
  meta.textContent = s.meta;
  card.dataset.lang = lang.id;
  card.style.fontFamily = lang.fontStack;
  card.style.letterSpacing = lang.letterSpacing;
  card.style.lineHeight = lang.lineHeight;
  title.style.fontFamily = lang.titleFont;
  title.style.letterSpacing = lang.titleSpacing;
  btn.style.fontWeight = lang.btnWeight;
  btn2.style.fontWeight = lang.btnWeight;
  body.style.fontSize = lang.bodySize;
  body.style.lineHeight = lang.bodyLine;
}

// ── 日期格式面板 ──
function renderDates() {
  const container = document.getElementById('p5-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p5-section">
      <h3>5 种语言日期格式</h3>
      <div class="p5-dates-grid">
        ${LANGS.map(l => `
          <div class="p5-date-card">
            <div class="p5-date-lang">${l.name}</div>
            <div class="p5-date-format mono">${l.dateFormat}</div>
            <div class="p5-date-sample">${l.dateSample}</div>
          </div>`).join('')}
      </div>
    </div>
    <div class="p5-section">
      <h3>日期格式化函数预览</h3>
      <div class="p5-date-fn">
        <div class="p5-date-fn-code">
          <code>formatDate(date, lang) → <span class="kw">"${LANGS[0].dateFormat}"</span></code>
        </div>
        <div class="p5-date-fn-result">输入：2026-05-20T14:30:00 → 输出：<strong>2026年5月20日 14:30</strong></div>
      </div>
    </div>`;
}

// ── 标点符号面板 ──
function renderPunctuation() {
  const container = document.getElementById('p5-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p5-section">
      <h3>5 种语言标点符号</h3>
      <div class="p5-punct-table">
        <table class="p5-table">
          <thead><tr><th>语言</th><th>逗号</th><th>句号</th><th>引号</th></tr></thead>
          <tbody>${LANGS.map(l => `
            <tr>
              <td><strong>${l.name}</strong></td>
              <td class="p5-punct-cell">${l.punctuation.comma}</td>
              <td class="p5-punct-cell">${l.punctuation.period}</td>
              <td class="p5-punct-cell">${l.punctuation.quote}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
    <div class="p5-section">
      <h3>标点使用示例</h3>
      <div class="p5-punct-examples">
        ${LANGS.map(l => `
          <div class="p5-punct-example">
            <div class="p5-punct-lang">${l.name}</div>
            <div class="p5-punct-text" data-lang="${l.id}">你好${l.punctuation.comma}世界${l.punctuation.period}今天天气不错${l.punctuation.comma}我们出去走走吧${l.punctuation.period}</div>
          </div>`).join('')}
      </div>
    </div>`;
}

// ── 字体加载面板 ──
function renderFonts() {
  const container = document.getElementById('p5-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p5-section">
      <h3>Google Fonts 加载（index.html 引入）</h3>
      <div class="p5-fonts-list">
        ${LANGS.map(l => `
          <div class="p5-font-item">
            <div class="p5-font-name">${l.fontStack}</div>
            <div class="p5-font-sample" style="font-family: '${l.fontStack}', serif">夜航船 Night Ferry 12345</div>
          </div>`).join('')}
        <div class="p5-font-item">
          <div class="p5-font-name">Cormorant Garamond</div>
          <div class="p5-font-sample" style="font-family: 'Cormorant Garamond', serif">Night Ferry 12345</div>
        </div>
        <div class="p5-font-item">
          <div class="p5-font-name">DM Mono</div>
          <div class="p5-font-sample" style="font-family: 'DM Mono', monospace">const x = 42; // 代码字体</div>
        </div>
      </div>
    </div>
    <div class="p5-section">
      <h3>字体栈定义</h3>
      <div class="p5-font-stack-code">
        <pre><code>--font-zh: 'Noto Sans SC', 'PingFang SC', sans-serif;
--font-zh-title: 'Noto Serif SC', 'Songti SC', serif;
--font-ja: 'Noto Sans JP', 'Hiragino Sans', sans-serif;
--font-ko: 'Noto Sans KR', 'Apple SD Gothic Neo', sans-serif;
--font-en: 'Source Serif 4', Georgia, serif;
--font-mono: 'DM Mono', 'Fira Code', monospace;</code></pre>
      </div>
    </div>`;
}

// ── 布局适配面板 ──
function renderLayout() {
  const container = document.getElementById('p5-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p5-section">
      <h3>语言布局适配规则</h3>
      <div class="p5-layout-rules">
        <div class="p5-layout-rule">
          <div class="p5-rule-title">按钮文字</div>
          <div class="p5-rule-desc">中文/日/韩 500 字重，英语 600 字重</div>
        </div>
        <div class="p5-layout-rule">
          <div class="p5-rule-title">标题字间距</div>
          <div class="p5-rule-desc">中文 0.05em，英语小型大写字母</div>
        </div>
        <div class="p5-layout-rule">
          <div class="p5-rule-title">正文行高</div>
          <div class="p5-rule-desc">中文 15px/1.8，英语 14px/1.7</div>
        </div>
        <div class="p5-layout-rule">
          <div class="p5-rule-title">数字嵌入</div>
          <div class="p5-rule-desc">中/日/韩文本中嵌入英文数字用 DM Mono</div>
        </div>
        <div class="p5-layout-rule">
          <div class="p5-rule-title">按钮宽度</div>
          <div class="p5-rule-desc">日语/韩语按钮可能较长，宽度自适应 + 最小宽度</div>
        </div>
        <div class="p5-layout-rule">
          <div class="p5-rule-title">标题长度</div>
          <div class="p5-rule-desc">英语标题比中文长 30~50%，布局留足空间</div>
        </div>
      </div>
    </div>
    <div class="p5-section">
      <h3>溢出测试（5 种语言同按钮）</h3>
      <div class="p5-overflow-test">
        ${LANGS.map(l => `
          <button class="p5-test-btn" data-lang="${l.id}" style="font-family: '${l.fontStack}'; font-weight: ${l.btnWeight};">
            ${l.id === 'zh-CN' ? '开始对话' : l.id === 'zh-TW' ? '開始對話' : l.id === 'ja' ? '会話を始める' : l.id === 'ko' ? '대화 시작' : 'Start Chat'}
          </button>`).join('')}
      </div>
    </div>`;
}

// ── 挂载 ──
export async function mountPolish5() {
  const tabsEl = document.getElementById('p5-tabs');
  const contentEl = document.getElementById('p5-content');
  if (!tabsEl || !contentEl) return;
  let active = 0;
  const renderers = [renderRules, renderDates, renderPunctuation, renderFonts, renderLayout];
  function render(i) {
    active = i;
    tabsEl.querySelectorAll('.p5-tab').forEach((b, j) => b.classList.toggle('active', j === i));
    renderers[i]();
  }
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.p5-tab');
    if (btn) render(Number(btn.dataset.tab));
  });
  render(0);
}
