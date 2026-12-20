/**
 * 特殊功能前端库 v5.1（完整版）
 * 导出图片 / TTS朗读 / 消息翻译 / 双模型对比 / 存档读档 / 正则脚本 / PNG内嵌 / 拖拽排序 / PWA
 */
import { api } from './api.js';
import { t, formatNumber, formatRelativeTime } from './i18n.js';
import { showToast, escapeHtml, renderLoading } from './ui.js';

// ========== 1. 导出图片（Canvas 长图） ==========
export async function exportChatAsImage(messages, options = {}) {
  const width = options.width || 720;
  const padding = 32;
  const lineHeight = 24;
  const avatarSize = 36;
  const gap = 16;

  // 加载头像图片（预加载）
  const avatarCache = new Map();
  async function loadAvatar(url) {
    if (!url) return null;
    if (avatarCache.has(url)) return avatarCache.get(url);
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => { avatarCache.set(url, img); resolve(img); };
      img.onerror = () => { avatarCache.set(url, null); resolve(null); };
      img.src = url;
    });
  }

  // 计算文本换行
  function wrapText(ctx, text, maxWidth) {
    const lines = [];
    let line = '';
    for (const char of text) {
      const testLine = line + char;
      if (ctx.measureText(testLine).width > maxWidth && line) {
        lines.push(line);
        line = char;
      } else {
        line = testLine;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  // 预加载所有头像
  const avatars = new Map();
  for (const m of messages) {
    if (m.sender_avatar && !avatars.has(m.sender_avatar)) {
      avatars.set(m.sender_avatar, await loadAvatar(m.sender_avatar));
    }
  }

  // 第一遍：计算总高度
  const tempCanvas = document.createElement('canvas');
  const tempCtx = tempCanvas.getContext('2d');
  tempCtx.font = '14px "Noto Sans SC", sans-serif';

  let totalHeight = padding * 2 + 60; // 标题区
  const layout = [];
  for (const m of messages) {
    const isUser = m.sender_type === 'user';
    const maxTextWidth = width - padding * 2 - avatarSize - gap - 24;
    const lines = wrapText(tempCtx, m.content || '', maxTextWidth);
    const msgHeight = Math.max(avatarSize, lines.length * lineHeight) + gap;
    layout.push({ msg: m, lines, height: msgHeight, isUser });
    totalHeight += msgHeight;
  }
  totalHeight += 40; // 底部水印

  // 第二遍：绘制
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');

  // 背景
  const bgGrad = ctx.createLinearGradient(0, 0, 0, totalHeight);
  bgGrad.addColorStop(0, '#13131e');
  bgGrad.addColorStop(1, '#1a1a2e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, totalHeight);

  // 标题
  ctx.fillStyle = '#7c6af5';
  ctx.font = 'bold 20px "Noto Serif SC", serif';
  ctx.fillText('🌙 夜航船', padding, padding + 24);
  ctx.fillStyle = '#a0a0b8';
  ctx.font = '12px "Noto Sans SC", sans-serif';
  ctx.fillText(new Date().toLocaleString('zh-CN'), padding, padding + 44);

  let y = padding + 70;
  for (const item of layout) {
    const { msg, lines, height, isUser } = item;
    const avatar = avatars.get(msg.sender_avatar);

    // 头像
    const avatarX = isUser ? width - padding - avatarSize : padding;
    if (avatar) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(avatarX + avatarSize / 2, y + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(avatar, avatarX, y, avatarSize, avatarSize);
      ctx.restore();
    } else {
      ctx.fillStyle = isUser ? '#7c6af5' : '#4ecdc4';
      ctx.beginPath();
      ctx.arc(avatarX + avatarSize / 2, y + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText((msg.sender_name_snapshot || '?').charAt(0), avatarX + avatarSize / 2, y + avatarSize / 2 + 6);
      ctx.textAlign = 'left';
    }

    // 气泡
    const bubbleMaxWidth = width - padding * 2 - avatarSize - gap - 24;
    const textX = isUser ? padding + 8 : padding + avatarSize + gap + 8;
    const bubbleWidth = Math.min(bubbleMaxWidth, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 24);
    const bubbleHeight = lines.length * lineHeight + 16;

    ctx.fillStyle = isUser ? 'rgba(124,106,245,0.25)' : 'rgba(30,30,50,0.9)';
    ctx.strokeStyle = isUser ? 'rgba(124,106,245,0.5)' : 'rgba(45,45,74,1)';
    ctx.lineWidth = 1;
    const bx = isUser ? width - padding - avatarSize - gap - bubbleWidth : textX;
    roundRect(ctx, bx, y, bubbleWidth, bubbleHeight, 12);
    ctx.fill();
    ctx.stroke();

    // 昵称
    ctx.fillStyle = isUser ? '#9585ff' : '#4ecdc4';
    ctx.font = 'bold 12px "Noto Sans SC", sans-serif';
    ctx.fillText(msg.sender_name_snapshot || '', bx + 12, y + 18);

    // 文本
    ctx.fillStyle = '#e8e8f0';
    ctx.font = '14px "Noto Sans SC", sans-serif';
    lines.forEach((line, i) => {
      ctx.fillText(line, bx + 12, y + 36 + i * lineHeight);
    });

    y += height;
  }

  // 水印
  ctx.fillStyle = '#555577';
  ctx.font = '11px "Noto Sans SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('夜航船 · AI 角色扮演平台', width / 2, totalHeight - 16);
  ctx.textAlign = 'left';

  // 下载
  const link = document.createElement('a');
  link.download = `夜航船聊天记录_${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();

  return { width, height: totalHeight };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ========== 2. TTS 朗读（完整控制面板） ==========
let currentUtterance = null;
let currentVoice = null;

/** 语音类型映射（角色声音匹配） */
const VOICE_PROFILES = {
  deep: { pitch: 0.7, rate: 0.9, label: '低沉' },
  crisp: { pitch: 1.3, rate: 1.1, label: '清脆' },
  husky: { pitch: 0.85, rate: 0.95, label: '沙哑' },
  gentle: { pitch: 1.0, rate: 0.9, label: '温柔' },
  bright: { pitch: 1.4, rate: 1.15, label: '明亮' },
  mysterious: { pitch: 0.75, rate: 0.85, label: '神秘' },
  warm: { pitch: 1.05, rate: 1.0, label: '温暖' },
};

export function getVoices() {
  return window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
}

export function speak(text, options = {}) {
  if (!window.speechSynthesis) {
    showToast('浏览器不支持语音合成', 'error');
    return null;
  }
  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = options.lang || 'zh-CN';
  utterance.rate = options.rate || 1;
  utterance.pitch = options.pitch || 1;
  utterance.volume = options.volume ?? 1;

  // 选择语音
  const voices = getVoices();
  if (options.voiceName) {
    const v = voices.find((v) => v.name === options.voiceName);
    if (v) utterance.voice = v;
  } else if (options.voiceType && VOICE_PROFILES[options.voiceType]) {
    const profile = VOICE_PROFILES[options.voiceType];
    utterance.pitch = profile.pitch;
    utterance.rate = profile.rate;
    // 尝试匹配语言的语音
    const langVoices = voices.filter((v) => v.lang.startsWith('zh'));
    if (langVoices.length) utterance.voice = langVoices[0];
  }

  utterance.onend = () => { currentUtterance = null; options.onEnd?.(); };
  utterance.onerror = (e) => {
    currentUtterance = null;
    if (e.error !== 'canceled') showToast('朗读失败', 'error');
    options.onError?.(e);
  };

  currentUtterance = utterance;
  window.speechSynthesis.speak(utterance);
  return utterance;
}

export function stopSpeaking() {
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  currentUtterance = null;
}

export function pauseSpeaking() {
  if (window.speechSynthesis) window.speechSynthesis.pause();
}

export function resumeSpeaking() {
  if (window.speechSynthesis) window.speechSynthesis.resume();
}

export function isSpeaking() {
  return window.speechSynthesis ? window.speechSynthesis.speaking : false;
}

/** 打开 TTS 控制面板 */
export function openTTSPanel(text, options = {}) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal modal-sm">
      <div class="modal-header">
        <h3>🔊 ${escapeHtml(t('chat.tts'))}</h3>
        <button class="icon-btn tts-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">语音类型</label>
          <select class="input" id="tts-voice-type">
            ${Object.entries(VOICE_PROFILES).map(([k, v]) =>
              `<option value="${k}" ${options.voiceType === k ? 'selected' : ''}>${v.label}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">语速: <span id="tts-rate-val">${options.rate || 1}</span>x</label>
          <input type="range" id="tts-rate" min="0.5" max="2" step="0.1" value="${options.rate || 1}" />
        </div>
        <div class="form-group">
          <label class="form-label">音调: <span id="tts-pitch-val">${options.pitch || 1}</span></label>
          <input type="range" id="tts-pitch" min="0.5" max="2" step="0.1" value="${options.pitch || 1}" />
        </div>
        <div class="form-group">
          <label class="form-label">音量: <span id="tts-vol-val">${options.volume ?? 1}</span></label>
          <input type="range" id="tts-volume" min="0" max="1" step="0.1" value="${options.volume ?? 1}" />
        </div>
        <div class="flex gap-2 mt-4">
          <button class="btn btn-primary" id="tts-play">▶ 播放</button>
          <button class="btn btn-outline" id="tts-pause">⏸ 暂停</button>
          <button class="btn btn-ghost" id="tts-stop">⏹ 停止</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const $ = (sel) => overlay.querySelector(sel);
  $('#tts-close')?.addEventListener('click', () => { stopSpeaking(); overlay.remove(); });
  overlay.addEventListener('click', (e) => { if (e.target === overlay) { stopSpeaking(); overlay.remove(); } });

  // 滑块实时更新
  $('#tts-rate')?.addEventListener('input', (e) => { $('#tts-rate-val').textContent = e.target.value; });
  $('#tts-pitch')?.addEventListener('input', (e) => { $('#tts-pitch-val').textContent = e.target.value; });
  $('#tts-volume')?.addEventListener('input', (e) => { $('#tts-vol-val').textContent = e.target.value; });

  $('#tts-play')?.addEventListener('click', () => {
    speak(text, {
      voiceType: $('#tts-voice-type').value,
      rate: parseFloat($('#tts-rate').value),
      pitch: parseFloat($('#tts-pitch').value),
      volume: parseFloat($('#tts-volume').value),
    });
  });
  $('#tts-pause')?.addEventListener('click', pauseSpeaking);
  $('#tts-stop')?.addEventListener('click', stopSpeaking);

  return overlay;
}

// ========== 3. 消息翻译 ==========
const TRANSLATE_LANGS = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
];

export async function translateMessage(text, targetLang = 'en') {
  if (!('translator' in window)) {
    // 回退：使用简单词典或提示
    showToast('浏览器不支持内置翻译，请手动翻译', 'info');
    return null;
  }
  try {
    const translator = await window.translator.create({
      sourceLanguage: 'auto',
      targetLanguage: targetLang,
    });
    const result = await translator.translate(text);
    translator.destroy();
    return result;
  } catch (e) {
    console.error('翻译失败', e);
    showToast('翻译失败', 'error');
    return null;
  }
}

/** 打开翻译浮层 */
export function openTranslatePanel(text, onTranslated) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal modal-sm">
      <div class="modal-header">
        <h3>🌍 ${escapeHtml(t('chat.translate'))}</h3>
        <button class="icon-btn translate-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">目标语言</label>
          <select class="input" id="translate-lang">
            ${TRANSLATE_LANGS.map((l) => `<option value="${l.code}">${l.label}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">原文</label>
          <div class="translate-original text-sm" style="max-height:120px;overflow:auto;padding:8px;background:var(--bg-3);border-radius:8px">${escapeHtml(text)}</div>
        </div>
        <div class="form-group">
          <label class="form-label">译文</label>
          <div id="translate-result" class="text-sm" style="min-height:60px;padding:8px;background:var(--bg-3);border-radius:8px">${renderLoading('40px')}</div>
        </div>
        <div class="flex gap-2 mt-4">
          <button class="btn btn-primary" id="translate-go">翻译</button>
          <button class="btn btn-outline" id="translate-copy" disabled>复制译文</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const $ = (sel) => overlay.querySelector(sel);
  let translated = '';
  $('.translate-close')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  $('#translate-go')?.addEventListener('click', async () => {
    const lang = $('#translate-lang').value;
    $('#translate-result').innerHTML = renderLoading('40px');
    translated = await translateMessage(text, lang);
    if (translated) {
      $('#translate-result').textContent = translated;
      $('#translate-copy').disabled = false;
      onTranslated?.(translated);
    } else {
      $('#translate-result').textContent = '翻译失败';
    }
  });

  $('#translate-copy')?.addEventListener('click', async () => {
    if (!translated) return;
    try {
      await navigator.clipboard.writeText(translated);
      showToast(t('common.copied'), 'success');
    } catch {
      showToast('复制失败', 'error');
    }
  });

  return overlay;
}

// ========== 4. 双模型对比 ==========
export async function compareModels(prompt, configs) {
  // configs: [{ name, base_url, api_key, model, temperature }]
  const results = await Promise.allSettled(
    configs.map(async (cfg) => {
      const res = await fetch(`${cfg.base_url.replace(/\/+$/, '')}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.api_key}` },
        body: JSON.stringify({
          model: cfg.model,
          messages: [{ role: 'user', content: prompt }],
          temperature: cfg.temperature ?? 0.9,
          max_tokens: cfg.max_tokens ?? 1024,
          stream: false,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return { name: cfg.name, content: data.choices?.[0]?.message?.content || '', usage: data.usage || {} };
    })
  );

  return results.map((r, i) =>
    r.status === 'fulfilled' ? r.value : { name: configs[i].name, content: `错误: ${r.reason.message}`, usage: {} }
  );
}

/** 打开双模型对比界面 */
export async function openComparePanel(prompt) {
  const configs = await api.get('/config/api');
  const list = configs.list || [];
  if (list.length < 2) {
    showToast('需要至少 2 个 API 配置', 'error');
    return;
  }

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal" style="max-width:900px">
      <div class="modal-header">
        <h3>⚖️ 双模型对比</h3>
        <button class="icon-btn compare-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">选择两个模型</label>
          <div class="flex gap-2">
            <select class="input" id="cmp-a">${list.map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.model)})</option>`).join('')}</select>
            <select class="input" id="cmp-b">${list.map((c, i) => `<option value="${c.id}" ${i === 1 ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.model)})</option>`).join('')}</select>
          </div>
        </div>
        <div class="grid grid-2 mt-4">
          <div class="card">
            <div class="card-header"><h4 id="cmp-a-name">模型 A</h4></div>
            <div class="card-body"><div id="cmp-a-result" style="min-height:200px;white-space:pre-wrap"></div></div>
          </div>
          <div class="card">
            <div class="card-header"><h4 id="cmp-b-name">模型 B</h4></div>
            <div class="card-body"><div id="cmp-b-result" style="min-height:200px;white-space:pre-wrap"></div></div>
          </div>
        </div>
        <div class="flex gap-2 mt-4">
          <button class="btn btn-primary" id="cmp-run">开始对比</button>
          <button class="btn btn-outline" id="cmp-pick-a" disabled>选择 A 胜出</button>
          <button class="btn btn-outline" id="cmp-pick-b" disabled>选择 B 胜出</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const $ = (sel) => overlay.querySelector(sel);
  $('.compare-close')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  $('#cmp-run')?.addEventListener('click', async () => {
    const aId = $('#cmp-a').value;
    const bId = $('#cmp-b').value;
    const aCfg = list.find((c) => c.id === aId);
    const bCfg = list.find((c) => c.id === bId);
    if (!aCfg || !bCfg) return;

    $('#cmp-a-name').textContent = `${aCfg.name} (${aCfg.model})`;
    $('#cmp-b-name').textContent = `${bCfg.name} (${bCfg.model})`;
    $('#cmp-a-result').innerHTML = renderLoading('100px');
    $('#cmp-b-result').innerHTML = renderLoading('100px');

    const [ra, rb] = await compareModels(prompt, [
      { name: aCfg.name, base_url: aCfg.base_url, api_key: aCfg.api_key, model: aCfg.model },
      { name: bCfg.name, base_url: bCfg.base_url, api_key: bCfg.api_key, model: bCfg.model },
    ]);

    $('#cmp-a-result').textContent = ra.content;
    $('#cmp-b-result').textContent = rb.content;
    $('#cmp-pick-a').disabled = false;
    $('#cmp-pick-b').disabled = false;
  });

  $('#cmp-pick-a')?.addEventListener('click', () => {
    showToast('已选择模型 A', 'success');
    overlay.remove();
  });
  $('#cmp-pick-b')?.addEventListener('click', () => {
    showToast('已选择模型 B', 'success');
    overlay.remove();
  });

  return overlay;
}

// ========== 5. 存档读档 ==========
const SAVE_KEY_PREFIX = 'yhc_save_';

export function saveGame(conversationId, data, name = null) {
  const saves = getSaves(conversationId);
  const save = {
    id: `save_${Date.now()}`,
    name: name || `存档 ${new Date().toLocaleString('zh-CN')}`,
    data,
    created_at: Date.now(),
    thumbnail: data.thumbnail || null,
  };
  saves.unshift(save);
  // 最多保留 20 个存档
  localStorage.setItem(SAVE_KEY_PREFIX + conversationId, JSON.stringify(saves.slice(0, 20)));
  return save;
}

export function loadGame(conversationId, saveId) {
  const saves = getSaves(conversationId);
  const save = saves.find((s) => s.id === saveId);
  return save ? save.data : null;
}

export function getSaves(conversationId) {
  try {
    return JSON.parse(localStorage.getItem(SAVE_KEY_PREFIX + conversationId) || '[]');
  } catch {
    return [];
  }
}

export function deleteSave(conversationId, saveId) {
  const saves = getSaves(conversationId).filter((s) => s.id !== saveId);
  localStorage.setItem(SAVE_KEY_PREFIX + conversationId, JSON.stringify(saves));
  return saves;
}

export function renameSave(conversationId, saveId, newName) {
  const saves = getSaves(conversationId);
  const save = saves.find((s) => s.id === saveId);
  if (save) {
    save.name = newName;
    localStorage.setItem(SAVE_KEY_PREFIX + conversationId, JSON.stringify(saves));
  }
  return saves;
}

/** 打开存档管理界面 */
export function openSaveManager(conversationId) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <h3>💾 存档管理</h3>
        <button class="icon-btn save-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="flex gap-2 mb-4">
          <button class="btn btn-primary" id="save-new">💾 新建存档</button>
          <button class="btn btn-outline" id="save-auto">⏱ 自动存档</button>
        </div>
        <div id="save-list"></div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const $ = (sel) => overlay.querySelector(sel);
  $('.save-close')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  function renderSaves() {
    const saves = getSaves(conversationId);
    $('#save-list').innerHTML = saves.length === 0
      ? '<div class="text-muted text-center py-4">暂无存档</div>'
      : saves.map((s) => `
        <div class="list-item save-item" data-id="${s.id}">
          <div class="list-item-text">
            <div class="text-bold">${escapeHtml(s.name)}</div>
            <div class="text-muted text-xs">${new Date(s.created_at).toLocaleString('zh-CN')}</div>
          </div>
          <div class="flex gap-2">
            <button class="btn btn-sm btn-primary save-load">读取</button>
            <button class="btn btn-sm btn-ghost save-rename">重命名</button>
            <button class="btn btn-sm btn-danger save-del">删除</button>
          </div>
        </div>`).join('');

    // 绑定事件
    $('#save-list').querySelectorAll('.save-item').forEach((item) => {
      const id = item.dataset.id;
      item.querySelector('.save-load')?.addEventListener('click', () => {
        const data = loadGame(conversationId, id);
        if (data) {
          showToast('存档已读取', 'success');
          window.dispatchEvent(new CustomEvent('yhc:load-save', { detail: { conversationId, data } }));
          overlay.remove();
        }
      });
      item.querySelector('.save-rename')?.addEventListener('click', () => {
        const name = prompt('新名称:', item.querySelector('.text-bold').textContent);
        if (name) { renameSave(conversationId, id, name); renderSaves(); }
      });
      item.querySelector('.save-del')?.addEventListener('click', () => {
        if (confirm('确定删除此存档?')) { deleteSave(conversationId, id); renderSaves(); }
      });
    });
  }

  $('#save-new')?.addEventListener('click', () => {
    const name = prompt('存档名称:', `存档 ${new Date().toLocaleString('zh-CN')}`);
    if (name !== null) {
      saveGame(conversationId, { messages: [], timestamp: Date.now() }, name);
      renderSaves();
      showToast('存档已创建', 'success');
    }
  });

  $('#save-auto')?.addEventListener('click', () => {
    saveGame(conversationId, { messages: [], timestamp: Date.now(), auto: true }, '自动存档');
    renderSaves();
    showToast('自动存档已创建', 'success');
  });

  renderSaves();
  return overlay;
}

// ========== 6. 正则脚本替换 ==========
export function applyRegexScript(text, rules) {
  let result = text;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    try {
      const flags = rule.flags || 'g';
      const regex = new RegExp(rule.pattern, flags);
      result = result.replace(regex, rule.replacement || '');
    } catch (e) {
      console.warn('正则脚本错误:', rule.pattern, e);
    }
  }
  return result;
}

export function getRegexScripts() {
  try {
    return JSON.parse(localStorage.getItem('yhc_regex_scripts') || '[]');
  } catch {
    return [];
  }
}

export function saveRegexScripts(scripts) {
  localStorage.setItem('yhc_regex_scripts', JSON.stringify(scripts));
}

export function addRegexScript(script) {
  const scripts = getRegexScripts();
  scripts.push({ id: `rule_${Date.now()}`, enabled: true, ...script });
  saveRegexScripts(scripts);
  return scripts;
}

export function updateRegexScript(id, updates) {
  const scripts = getRegexScripts().map((s) => s.id === id ? { ...s, ...updates } : s);
  saveRegexScripts(scripts);
  return scripts;
}

export function deleteRegexScript(id) {
  const scripts = getRegexScripts().filter((s) => s.id !== id);
  saveRegexScripts(scripts);
  return scripts;
}

/** 打开正则脚本管理界面 */
export function openRegexManager() {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal" style="max-width:600px">
      <div class="modal-header">
        <h3>🔧 正则脚本替换</h3>
        <button class="icon-btn regex-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="flex gap-2 mb-4">
          <button class="btn btn-primary" id="regex-add">+ 添加规则</button>
          <button class="btn btn-outline" id="regex-import">导入</button>
          <button class="btn btn-ghost" id="regex-export">导出</button>
        </div>
        <div id="regex-list"></div>
        <div class="mt-4">
          <label class="form-label">测试文本</label>
          <textarea class="input" id="regex-test-input" rows="2" placeholder="输入测试文本..."></textarea>
          <button class="btn btn-sm btn-outline mt-2" id="regex-test-run">测试</button>
          <div id="regex-test-result" class="text-sm mt-2" style="padding:8px;background:var(--bg-3);border-radius:8px;display:none"></div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const $ = (sel) => overlay.querySelector(sel);
  $('.regex-close')?.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

  function renderRules() {
    const scripts = getRegexScripts();
    $('#regex-list').innerHTML = scripts.length === 0
      ? '<div class="text-muted text-center py-4">暂无规则</div>'
      : scripts.map((s) => `
        <div class="list-item" data-id="${s.id}">
          <div class="list-item-text">
            <div class="flex items-center gap-2">
              <label class="switch"><input type="checkbox" ${s.enabled ? 'checked' : ''} class="regex-toggle"><span class="switch-slider"></span></label>
              <code class="text-xs">${escapeHtml(s.pattern)}</code>
            </div>
            <div class="text-muted text-xs">→ ${escapeHtml(s.replacement || '(删除)')}</div>
          </div>
          <div class="flex gap-2">
            <button class="btn btn-sm btn-ghost regex-edit">编辑</button>
            <button class="btn btn-sm btn-danger regex-del">删除</button>
          </div>
        </div>`).join('');

    $('#regex-list').querySelectorAll('.list-item').forEach((item) => {
      const id = item.dataset.id;
      item.querySelector('.regex-toggle')?.addEventListener('change', (e) => {
        updateRegexScript(id, { enabled: e.target.checked });
      });
      item.querySelector('.regex-edit')?.addEventListener('click', () => {
        const script = getRegexScripts().find((s) => s.id === id);
        showRuleForm(script);
      });
      item.querySelector('.regex-del')?.addEventListener('click', () => {
        if (confirm('删除此规则?')) { deleteRegexScript(id); renderRules(); }
      });
    });
  }

  function showRuleForm(script = null) {
    const formOverlay = document.createElement('div');
    formOverlay.className = 'modal-overlay';
    formOverlay.innerHTML = `
      <div class="modal modal-sm">
        <div class="modal-header"><h3>${script ? '编辑' : '添加'}规则</h3></div>
        <div class="modal-body">
          <div class="form-group">
            <label class="form-label">正则表达式</label>
            <input class="input" id="rule-pattern" value="${escapeHtml(script?.pattern || '')}" placeholder="例如: \bhello\b" />
          </div>
          <div class="form-group">
            <label class="form-label">替换为</label>
            <input class="input" id="rule-replacement" value="${escapeHtml(script?.replacement || '')}" placeholder="留空则删除匹配" />
          </div>
          <div class="form-group">
            <label class="form-label">标志</label>
            <input class="input" id="rule-flags" value="${escapeHtml(script?.flags || 'g')}" placeholder="g, i, m" />
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" onclick="this.closest('.modal-overlay').remove()">取消</button>
          <button class="btn btn-primary" id="rule-save">保存</button>
        </div>
      </div>`;
    document.body.appendChild(formOverlay);
    formOverlay.querySelector('#rule-save').addEventListener('click', () => {
      const pattern = formOverlay.querySelector('#rule-pattern').value.trim();
      if (!pattern) { showToast('请输入正则表达式', 'error'); return; }
      const data = {
        pattern,
        replacement: formOverlay.querySelector('#rule-replacement').value,
        flags: formOverlay.querySelector('#rule-flags').value || 'g',
      };
      if (script) updateRegexScript(script.id, data);
      else addRegexScript(data);
      formOverlay.remove();
      renderRules();
      showToast('规则已保存', 'success');
    });
  }

  $('#regex-add')?.addEventListener('click', () => showRuleForm());
  $('#regex-import')?.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result);
          if (Array.isArray(imported)) {
            saveRegexScripts([...getRegexScripts(), ...imported]);
            renderRules();
            showToast('导入成功', 'success');
          }
        } catch { showToast('导入失败', 'error'); }
      };
      reader.readAsText(file);
    };
    input.click();
  });
  $('#regex-export')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(getRegexScripts(), null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'regex_scripts.json';
    link.click();
  });

  $('#regex-test-run')?.addEventListener('click', () => {
    const text = $('#regex-test-input').value;
    if (!text) return;
    const result = applyRegexScript(text, getRegexScripts());
    $('#regex-test-result').style.display = 'block';
    $('#regex-test-result').textContent = result;
  });

  renderRules();
  return overlay;
}

// ========== 7. PNG 角色卡内嵌 ==========
export async function exportCharacterCardPng(character) {
  // 编码角色卡为 PNG tEXt 块（chara_card_v2 格式）
  const card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: character.name,
      description: character.desc || '',
      personality: character.personality || '',
      scenario: character.scenario || '',
      first_mes: character.greeting || '',
      mes_example: character.example || '',
      creator_notes: character.system_prompt || '',
      system_prompt: character.system_prompt || '',
      alternate_greetings: character.alternate_greetings || [],
      tags: character.tags || [],
      creator: character.creator_name || '',
      character_version: '1.0',
      extensions: {
        worldview: character.worldview || '',
        personality_detail: character.personality_detail || '',
        background_story: character.background_story || '',
        taboos: character.taboos || '',
      },
    },
  };

  const json = JSON.stringify(card);
  const encoder = new TextEncoder();
  const dataBytes = encoder.encode(json);
  const keyword = encoder.encode('chara');
  const nullByte = new Uint8Array([0]);
  const compressed = pako.deflate(dataBytes);

  // 构建 PNG
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR（1x1 像素）
  const ihdrData = new Uint8Array(13);
  const dv = new DataView(ihdrData.buffer);
  dv.setUint32(0, 1); // width
  dv.setUint32(4, 1); // height
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type RGBA
  const ihdr = makeChunk('IHDR', ihdrData);

  // tEXt 块
  const textData = new Uint8Array(keyword.length + 1 + compressed.length);
  textData.set(keyword, 0);
  textData[keyword.length] = 0;
  textData.set(compressed, keyword.length + 1);
  const textChunk = makeChunk('tEXt', textData);

  // IDAT（最小图像数据）
  const rawData = new Uint8Array([0, 0, 0, 0, 0]); // 1x1 RGBA
  const idat = makeChunk('IDAT', pako.deflate(rawData));

  // IEND
  const iend = makeChunk('IEND', new Uint8Array(0));

  const png = new Blob([signature, ihdr, textChunk, idat, iend], { type: 'image/png' });
  const url = URL.createObjectURL(png);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${character.name || 'character'}.png`;
  link.click();
  URL.revokeObjectURL(url);

  return { size: png.size };
}

function makeChunk(type, data) {
  const typeBytes = new TextEncoder().encode(type);
  const length = data.length;
  const chunk = new Uint8Array(4 + 4 + length + 4);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, length);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  // CRC32
  const crcData = new Uint8Array(4 + length);
  crcData.set(typeBytes, 0);
  crcData.set(data, 4);
  dv.setUint32(8 + length, crc32(crcData));
  return chunk;
}

function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// ========== 8. 拖拽排序 ==========
export function makeDraggable(container, itemSelector, onReorder) {
  let draggedItem = null;
  let placeholder = null;

  container.addEventListener('dragstart', (e) => {
    const item = e.target.closest(itemSelector);
    if (!item) return;
    draggedItem = item;
    item.classList.add('dragging');
    // 占位符
    placeholder = document.createElement('div');
    placeholder.className = 'drag-placeholder';
    placeholder.style.height = item.offsetHeight + 'px';
    item.after(placeholder);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
  });

  container.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (!draggedItem) return;
    const afterElement = getDragAfterElement(container, e.clientY, itemSelector);
    if (afterElement == null) {
      container.appendChild(placeholder);
    } else {
      container.insertBefore(placeholder, afterElement);
    }
  });

  container.addEventListener('dragend', () => {
    if (!draggedItem) return;
    draggedItem.classList.remove('dragging');
    // 放置到占位符位置
    if (placeholder && placeholder.parentNode) {
      placeholder.parentNode.replaceChild(draggedItem, placeholder);
    }
    placeholder?.remove();
    placeholder = null;
    draggedItem = null;
    // 通知重排
    const items = [...container.querySelectorAll(itemSelector)];
    onReorder?.(items);
  });

  function getDragAfterElement(container, y, selector) {
    const draggableElements = [...container.querySelectorAll(`${selector}:not(.dragging)`)];
    return draggableElements.reduce((closest, child) => {
      const box = child.getBoundingClientRect();
      const offset = y - box.top - box.height / 2;
      if (offset < 0 && offset > closest.offset) {
        return { offset, element: child };
      }
      return closest;
    }, { offset: Number.NEGATIVE_INFINITY, element: null }).element;
  }
}

// ========== 9. PWA ==========
export function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
    navigator.serviceWorker.register('/sw.js')
      .then((reg) => console.log('SW registered:', reg.scope))
      .catch((e) => console.warn('SW registration failed:', e));
  }
}

// ========== 10. 冷却时间 ==========
const COOLDOWN_KEY = 'yhc_cooldown_';

export function startCooldown(key, seconds) {
  const expires = Date.now() + seconds * 1000;
  localStorage.setItem(COOLDOWN_KEY + key, String(expires));
  return expires;
}

export function isOnCooldown(key) {
  const expires = parseInt(localStorage.getItem(COOLDOWN_KEY + key) || '0', 10);
  return Date.now() < expires;
}

export function getCooldownRemaining(key) {
  const expires = parseInt(localStorage.getItem(COOLDOWN_KEY + key) || '0', 10);
  return Math.max(0, Math.ceil((expires - Date.now()) / 1000));
}

// ========== 11. 人设切换 ==========
export async function getUserPersonas() {
  const data = await api.get('/user/personas');
  return data.list || [];
}

export async function switchPersona(personaId) {
  await api.put('/user/personas/active', { persona_id: personaId });
  showToast('人设已切换', 'success');
}

// ========== 12. 回复打分 ==========
export async function rateReply(messageId, score, comment = '') {
  const data = await api.post(`/messages/${messageId}/rate`, { score, comment });
  return data;
}

// ========== 13. 关系维度 ==========
export async function getRelationshipDimensions() {
  const data = await api.get('/relationships/dimensions');
  return data.list || [];
}

export async function createRelationshipDimension(data) {
  return api.post('/relationships/dimensions', data);
}

export async function updateRelationshipDimension(id, data) {
  return api.put(`/relationships/dimensions/${id}`, data);
}

export async function deleteRelationshipDimension(id) {
  return api.del(`/relationships/dimensions/${id}`);
}

// ========== 14. 场景历史 ==========
export async function getSceneHistory(conversationId) {
  const data = await api.get(`/conversations/${conversationId}/scene/history`);
  return data.list || [];
}

export async function revertScene(conversationId, historyId) {
  return api.post(`/conversations/${conversationId}/scene/revert`, { history_id: historyId });
}

// ========== 15. 剧情标记 ==========
export async function getPlotMarkers(conversationId) {
  const data = await api.get(`/conversations/${conversationId}/plot`);
  return data.list || [];
}

export async function addPlotMarker(conversationId, data) {
  return api.post(`/conversations/${conversationId}/plot`, data);
}
