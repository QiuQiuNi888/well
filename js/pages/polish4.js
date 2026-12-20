import { escapeHtml } from '../ui.js';
import { toast } from '../ui.js';

const TABS = ['粒子效果库', '背景光效', '消息动画', '交互反馈', '特殊特效'];

export async function Polish4Page() {
  return `
  <div class="page polish4">
    <header class="page-header">
      <h1>✨ 全站动画极致化</h1>
      <p class="subtitle">9 种粒子效果 / 背景微粒 / 消息动画 / 交互反馈 / 成就解锁特效</p>
    </header>
    <div class="p4-tabs" id="p4-tabs">${TABS.map((t, i) => `<button class="p4-tab${i === 0 ? ' active' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>
    <div class="p4-content" id="p4-content"></div>
  </div>`;
}

// ── 粒子效果库（9 种）──
const PARTICLE_DEFS = [
  { id: 'fireworks', name: '烟花', desc: '多彩粒子爆炸 + 下落', trigger: '成就、节日', color: '#ff6b6b' },
  { id: 'snow', name: '飘雪', desc: '白色雪花缓慢飘落', trigger: '雪天场景', color: '#ffffff' },
  { id: 'rain', name: '飘雨', desc: '细雨丝线落下', trigger: '雨天场景', color: '#54a0ff' },
  { id: 'stars', name: '星星', desc: '金色星星闪烁', trigger: '好感度提升', color: '#feca57' },
  { id: 'hearts', name: '爱心', desc: '粉色爱心上升', trigger: '恋人关系', color: '#ff6b9d' },
  { id: 'fireflies', name: '萤火虫', desc: '黄绿色微光漂浮', trigger: '夜晚场景', color: '#a3d977' },
  { id: 'leaves', name: '落叶', desc: '棕色叶子旋转飘落', trigger: '秋天场景', color: '#d4a24e' },
  { id: 'sakura', name: '樱花', desc: '粉色花瓣飘落', trigger: '浪漫场景', color: '#ffb6c1' },
  { id: 'night', name: '暗夜', desc: '深蓝微粒缓慢移动', trigger: '默认背景', color: '#2d3a5c' },
];

function renderParticleGrid() {
  const container = document.getElementById('p4-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p4-section">
      <h3>粒子效果库（9 种 · Canvas 实时渲染）</h3>
      <div class="p4-particle-grid">
        ${PARTICLE_DEFS.map(p => `
          <div class="p4-particle-card" data-pid="${p.id}">
            <canvas class="p4-particle-canvas" width="200" height="140"></canvas>
            <div class="p4-particle-info">
              <div class="p4-particle-name">${p.name}</div>
              <div class="p4-particle-desc">${p.desc}</div>
              <div class="p4-particle-trigger">触发：${p.trigger}</div>
            </div>
          </div>`).join('')}
      </div>
    </div>`;
  // 初始化每个粒子 Canvas
  container.querySelectorAll('.p4-particle-card').forEach(card => {
    const id = card.dataset.pid;
    const canvas = card.querySelector('canvas');
    if (canvas) initParticle(canvas, id);
  });
}

// ── 粒子引擎 ──
const particleAnims = {};
function initParticle(canvas, type) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  let particles = [];
  let raf;
  const def = PARTICLE_DEFS.find(p => p.id === type);

  function spawn() {
    switch (type) {
      case 'fireworks':
        for (let i = 0; i < 30; i++) {
          const a = Math.random() * Math.PI * 2, sp = Math.random() * 3 + 1;
          particles.push({ x: W/2, y: H/2, vx: Math.cos(a)*sp, vy: Math.sin(a)*sp, life: 1, color: ['#ff6b6b','#feca57','#4ecdc4','#7c6af5','#ff6b9d'][Math.floor(Math.random()*5)], r: Math.random()*3+1 });
        }
        break;
      case 'snow':
        for (let i = 0; i < 25; i++) particles.push({ x: Math.random()*W, y: Math.random()*H, vx: (Math.random()-0.5)*0.3, vy: Math.random()*0.6+0.2, life: 1, color: '#ffffff', r: Math.random()*2+1 });
        break;
      case 'rain':
        for (let i = 0; i < 30; i++) particles.push({ x: Math.random()*W, y: Math.random()*H, vx: 0.5, vy: Math.random()*4+3, life: 1, color: '#54a0ff', r: 1, len: Math.random()*8+4 });
        break;
      case 'stars':
        for (let i = 0; i < 20; i++) particles.push({ x: Math.random()*W, y: Math.random()*H, vx: 0, vy: 0, life: Math.random(), color: '#feca57', r: Math.random()*2+0.5, twinkle: Math.random()*Math.PI*2 });
        break;
      case 'hearts':
        for (let i = 0; i < 12; i++) particles.push({ x: Math.random()*W, y: H+10, vx: (Math.random()-0.5)*0.5, vy: -(Math.random()*1+0.5), life: 1, color: '#ff6b9d', r: Math.random()*6+4 });
        break;
      case 'fireflies':
        for (let i = 0; i < 15; i++) particles.push({ x: Math.random()*W, y: Math.random()*H, vx: (Math.random()-0.5)*0.4, vy: (Math.random()-0.5)*0.4, life: 1, color: '#a3d977', r: Math.random()*2+1, glow: Math.random()*Math.PI*2 });
        break;
      case 'leaves':
        for (let i = 0; i < 15; i++) particles.push({ x: Math.random()*W, y: -10, vx: Math.random()*0.5-0.2, vy: Math.random()*0.8+0.3, life: 1, color: '#d4a24e', r: Math.random()*4+2, rot: Math.random()*Math.PI*2, vr: (Math.random()-0.5)*0.1 });
        break;
      case 'sakura':
        for (let i = 0; i < 18; i++) particles.push({ x: Math.random()*W, y: -10, vx: Math.random()*0.6-0.3, vy: Math.random()*0.7+0.2, life: 1, color: '#ffb6c1', r: Math.random()*3+2, rot: Math.random()*Math.PI*2, vr: (Math.random()-0.5)*0.08 });
        break;
      case 'night':
        for (let i = 0; i < 20; i++) particles.push({ x: Math.random()*W, y: Math.random()*H, vx: (Math.random()-0.5)*0.2, vy: (Math.random()-0.5)*0.2, life: 1, color: '#2d3a5c', r: Math.random()*2+1 });
        break;
    }
  }

  function step() {
    ctx.clearRect(0, 0, W, H);
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy;
      if (p.twinkle !== undefined) p.twinkle += 0.05;
      if (p.glow !== undefined) p.glow += 0.03;
      if (p.rot !== undefined) p.rot += p.vr;
      if (p.life <= 0) return;
      ctx.save();
      ctx.globalAlpha = p.life;
      ctx.fillStyle = p.color;
      if (type === 'rain') {
        ctx.strokeStyle = p.color; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.vx*2, p.y + p.len); ctx.stroke();
      } else if (type === 'hearts') {
        ctx.font = `${p.r*2}px serif`; ctx.fillText('♥', p.x, p.y);
      } else if (type === 'leaves' || type === 'sakura') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r*0.6, 0, 0, Math.PI*2); ctx.fill();
      } else if (type === 'stars') {
        const tw = 0.5 + Math.sin(p.twinkle)*0.5;
        ctx.globalAlpha = tw;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
      } else if (type === 'fireflies') {
        const gl = 0.4 + Math.sin(p.glow)*0.6;
        ctx.globalAlpha = gl;
        ctx.shadowColor = p.color; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
      } else if (type === 'fireworks') {
        p.life -= 0.02; p.vy += 0.05;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
      }
      ctx.restore();
    });
    // 移除死亡粒子
    particles = particles.filter(p => p.life > 0 && p.y < H + 20 && p.y > -20 && p.x > -20 && p.x < W + 20);
    if (particles.length < 5) spawn();
    raf = requestAnimationFrame(step);
  }
  spawn();
  step();
  particleAnims[type] = raf;
}

// ── 背景光效面板 ──
function renderBackgroundFX() {
  const container = document.getElementById('p4-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p4-section">
      <h3>背景微粒（金色微粒缓慢飘浮 · 25 个）</h3>
      <div class="p4-bg-demo" id="p4-bg-demo">
        <canvas id="p4-bg-canvas" width="700" height="240"></canvas>
        <div class="p4-bg-title">🌙 夜航船</div>
      </div>
    </div>
    <div class="p4-section">
      <h3>标题光效（金色光晕脉动）</h3>
      <div class="p4-title-glow">夜航船</div>
    </div>
    <div class="p4-section">
      <h3>按钮光效（hover 光线扫过）</h3>
      <div class="p4-btn-row">
        <button class="p4-btn primary">主按钮</button>
        <button class="p4-btn secondary">次按钮</button>
        <button class="p4-btn ghost">幽灵按钮</button>
        <button class="p4-btn danger">危险按钮</button>
      </div>
    </div>`;
  // 背景微粒 Canvas
  const canvas = document.getElementById('p4-bg-canvas');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const pts = Array.from({ length: 25 }, () => ({ x: Math.random()*W, y: Math.random()*H, vx: (Math.random()-0.5)*0.3, vy: (Math.random()-0.5)*0.3, r: Math.random()*2+0.5, a: Math.random()*0.5+0.2 }));
    (function stepBg() {
      ctx.clearRect(0, 0, W, H);
      pts.forEach(p => {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0) p.x = W; if (p.x > W) p.x = 0;
        if (p.y < 0) p.y = H; if (p.y > H) p.y = 0;
        ctx.globalAlpha = p.a;
        ctx.fillStyle = '#d4a24e';
        ctx.shadowColor = '#d4a24e'; ctx.shadowBlur = 6;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
      });
      requestAnimationFrame(stepBg);
    })();
  }
}

// ── 消息动画面板 ──
function renderMessageAnim() {
  const container = document.getElementById('p4-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p4-section">
      <h3>消息入场 / 发送 / 流式 / 好感度飘字 / 删除</h3>
      <div class="p4-anim-demo">
        <button class="p4-demo-btn" data-anim="enter">入场</button>
        <button class="p4-demo-btn" data-anim="send">发送</button>
        <button class="p4-demo-btn" data-anim="stream">流式</button>
        <button class="p4-demo-btn" data-anim="rel">好感度</button>
        <button class="p4-demo-btn" data-anim="delete">删除</button>
        <button class="p4-demo-btn" data-anim="typing">输入中</button>
      </div>
      <div class="p4-anim-stage" id="p4-anim-stage">
        <div class="p4-anim-msg" id="p4-anim-msg" style="display:none;">
          <div class="p4-anim-avatar">🧙</div>
          <div class="p4-anim-bubble">这条消息有动画效果 ✨</div>
        </div>
        <div class="p4-typing" id="p4-typing" style="display:none;">
          <div class="p4-typing-dot"></div><div class="p4-typing-dot"></div><div class="p4-typing-dot"></div>
        </div>
      </div>
    </div>`;
  container.querySelectorAll('.p4-demo-btn').forEach(btn => {
    btn.addEventListener('click', () => playAnim(btn.dataset.anim, container));
  });
}

function playAnim(type, container) {
  const msg = container.querySelector('#p4-anim-msg');
  const typing = container.querySelector('#p4-typing');
  if (!msg) return;
  msg.style.display = 'flex';
  msg.className = 'p4-anim-msg';
  typing.style.display = 'none';
  switch (type) {
    case 'enter': msg.classList.add('anim-enter'); break;
    case 'send': msg.classList.add('anim-send'); break;
    case 'stream': {
      const t = msg.querySelector('.p4-anim-bubble');
      t.textContent = '';
      const full = '逐字显示的流式输出效果...';
      let i = 0;
      const iv = setInterval(() => { t.textContent = full.slice(0, ++i); if (i >= full.length) clearInterval(iv); }, 50);
      break;
    }
    case 'rel': {
      const el = document.createElement('div');
      el.className = 'p4-rel-float';
      el.textContent = '❤️ +3';
      msg.appendChild(el);
      setTimeout(() => el.remove(), 1500);
      break;
    }
    case 'delete': msg.classList.add('anim-delete'); setTimeout(() => { msg.style.display = 'none'; }, 300); break;
    case 'typing': msg.style.display = 'none'; typing.style.display = 'flex'; break;
  }
}

// ── 交互反馈面板 ──
function renderInteractionFX() {
  const container = document.getElementById('p4-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p4-section">
      <h3>按钮 hover / 点击 / 列表 hover / 卡片 hover / 输入 focus / 表单错误 / 开关</h3>
      <div class="p4-interact-grid">
        <div class="p4-interact-card"><button class="p4-demo-btn">hover 上浮</button><div class="p4-hint">微上浮 2px + 颜色过渡</div></div>
        <div class="p4-interact-card"><div class="p4-list-demo"><div class="p4-list-item">列表项 1</div><div class="p4-list-item">列表项 2</div><div class="p4-list-item">列表项 3</div></div><div class="p4-hint">hover 背景变色 + 左移 4px</div></div>
        <div class="p4-interact-card"><div class="p4-card-demo">卡片 hover 上浮 4px</div><div class="p4-hint">上浮 + 阴影加深</div></div>
        <div class="p4-interact-card"><input class="p4-input-demo" placeholder="focus 边框变色 + 光晕"><div class="p4-hint">边框变色 + 光晕扩散</div></div>
        <div class="p4-interact-card"><button class="p4-demo-btn danger" id="p4-shake-btn">表单错误抖动</button><div class="p4-hint">shake 300ms</div></div>
        <div class="p4-interact-card"><div class="p4-switch" id="p4-switch"><div class="p4-switch-knob"></div></div><div class="p4-hint">开关切换动画</div></div>
      </div>
    </div>`;
  container.querySelector('#p4-shake-btn')?.addEventListener('click', (e) => { e.target.classList.add('shake'); setTimeout(() => e.target.classList.remove('shake'), 300); });
  container.querySelector('#p4-switch')?.addEventListener('click', (e) => e.currentTarget.classList.toggle('on'));
}

// ── 特殊特效面板 ──
function renderSpecialFX() {
  const container = document.getElementById('p4-content');
  if (!container) return;
  container.innerHTML = `
    <div class="p4-section">
      <h3>成就解锁 / 签到 / 等级提升 / 角色登场 / 场景切换</h3>
      <div class="p4-special-row">
        <button class="p4-demo-btn primary" data-fx="achievement">🏆 成就解锁</button>
        <button class="p4-demo-btn primary" data-fx="checkin">📅 签到成功</button>
        <button class="p4-demo-btn primary" data-fx="levelup">⬆️ 等级提升</button>
        <button class="p4-demo-btn primary" data-fx="entrance">🧙 角色登场</button>
        <button class="p4-demo-btn primary" data-fx="scene">🌊 场景切换</button>
      </div>
      <div class="p4-fx-stage" id="p4-fx-stage"></div>
    </div>`;
  container.querySelectorAll('[data-fx]').forEach(btn => {
    btn.addEventListener('click', () => playSpecialFX(btn.dataset.fx, container));
  });
}

function playSpecialFX(type, container) {
  const stage = container.querySelector('#p4-fx-stage');
  if (!stage) return;
  stage.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'p4-fx-overlay';
  switch (type) {
    case 'achievement':
      el.innerHTML = `<div class="p4-fx-card achievement"><div class="p4-fx-icon">🏆</div><div class="p4-fx-title">成就解锁！</div><div class="p4-fx-sub">初来乍到 · 第一次对话</div></div>`;
      break;
    case 'checkin':
      el.innerHTML = `<div class="p4-fx-card checkin"><div class="p4-fx-icon">📅</div><div class="p4-fx-title">签到成功！</div><div class="p4-fx-sub">+50 积分 · 连续 3 天 🔥</div></div>`;
      break;
    case 'levelup':
      el.innerHTML = `<div class="p4-fx-card levelup"><div class="p4-fx-icon">⬆️</div><div class="p4-fx-title">等级提升！</div><div class="p4-fx-sub">Lv.5 → Lv.6 · 新徽章解锁</div></div>`;
      break;
    case 'entrance':
      el.innerHTML = `<div class="p4-fx-card entrance"><div class="p4-fx-icon">🧙</div><div class="p4-fx-title">艾莉娅</div><div class="p4-fx-sub">登场</div></div>`;
      break;
    case 'scene':
      el.innerHTML = `<div class="p4-fx-card scene"><div class="p4-fx-icon">🌊</div><div class="p4-fx-title">场景切换</div><div class="p4-fsub">古老的图书馆</div></div>`;
      break;
  }
  stage.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ── 挂载 ──
export async function mountPolish4() {
  const tabsEl = document.getElementById('p4-tabs');
  const contentEl = document.getElementById('p4-content');
  if (!tabsEl || !contentEl) return;
  let active = 0;
  const renderers = [renderParticleGrid, renderBackgroundFX, renderMessageAnim, renderInteractionFX, renderSpecialFX];
  function render(i) {
    active = i;
    tabsEl.querySelectorAll('.p4-tab').forEach((b, j) => b.classList.toggle('active', j === i));
    // 清理旧粒子动画
    Object.values(particleAnims).forEach(id => cancelAnimationFrame(id));
    renderers[i]();
  }
  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.p4-tab');
    if (btn) render(Number(btn.dataset.tab));
  });
  render(0);
}
