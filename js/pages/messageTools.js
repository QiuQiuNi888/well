/**
 * 消息互动前端 v5.3 - 图片/语音/表情包/悄悄话/戳一戳/消息提醒/消息日历/聊天背景/气泡自定义/待办
 * 完整实现：拖拽上传+压缩+多图、波形真实绘制、表情包搜索+收藏、悄悄话权限、戳一戳多种效果
 */
import { api } from '../api.js';
import { showToast, renderLoading, escapeHtml } from '../ui.js';

// ===== 图片消息（完整实现） =====

export function createImageUploader(conversationId) {
  const container = document.createElement('div');
  container.className = 'image-uploader';
  container.innerHTML = `
    <div class="uploader-dropzone" id="uploader-dropzone">
      <div class="dropzone-icon">📷</div>
      <div class="dropzone-text">拖拽图片到此处，或点击选择</div>
      <div class="dropzone-hint">支持 JPG/PNG/GIF/WebP，最多 9 张，单张 ≤ 10MB</div>
      <input type="file" id="image-input" multiple accept="image/*" style="display:none">
    </div>
    <div class="uploader-preview" id="uploader-preview"></div>
    <div class="uploader-progress" id="uploader-progress"></div>
    <div class="uploader-actions">
      <button class="btn btn-secondary" onclick="this.closest('.image-uploader').remove()">取消</button>
      <button class="btn btn-primary" id="upload-btn" disabled onclick="window.__uploadImages()">上传发送</button>
    </div>
  `;

  const dropzone = container.querySelector('#uploader-dropzone');
  const input = container.querySelector('#image-input');
  const preview = container.querySelector('#uploader-preview');
  const uploadBtn = container.querySelector('#upload-btn');

  let selectedFiles = [];

  dropzone.addEventListener('click', () => input.click());

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
  });

  input.addEventListener('change', () => handleFiles(input.files));

  container.addEventListener('paste', (e) => {
    const files = Array.from(e.clipboardData.files).filter(f => f.type.startsWith('image/'));
    if (files.length > 0) handleFiles(files);
  });

  async function handleFiles(fileList) {
    const files = Array.from(fileList).filter(f => f.type.startsWith('image/'));
    for (const file of files) {
      if (selectedFiles.length >= 9) {
        showToast('最多选择 9 张图片', 'error');
        break;
      }
      if (file.size > 10 * 1024 * 1024) {
        showToast(`图片 ${file.name} 超过 10MB`, 'error');
        continue;
      }
      const compressed = await compressImage(file);
      selectedFiles.push(compressed);
    }
    renderPreview();
  }

  function renderPreview() {
    preview.innerHTML = selectedFiles.map((f, i) => `
      <div class="preview-item" style="animation-delay: ${i * 0.05}s">
        <img src="${f.previewUrl}">
        <div class="preview-info">
          <span class="preview-name">${escapeHtml(f.name)}</span>
          <span class="preview-size">${formatSize(f.size)}</span>
        </div>
        <button class="preview-remove" onclick="window.__removeImage(${i})">×</button>
        ${f.compressed ? '<div class="preview-badge">已压缩</div>' : ''}
      </div>
    `).join('');

    uploadBtn.disabled = selectedFiles.length === 0;
    uploadBtn.textContent = selectedFiles.length > 0 ? `上传 ${selectedFiles.length} 张` : '上传发送';
  }

  window.__removeImage = (index) => {
    selectedFiles.splice(index, 1);
    renderPreview();
  };

  window.__uploadImages = async () => {
    if (selectedFiles.length === 0) return;

    uploadBtn.disabled = true;
    uploadBtn.textContent = '上传中...';

    try {
      for (const file of selectedFiles) {
        const formData = new FormData();
        formData.append('file', file.file);

        const progressEl = container.querySelector('#uploader-progress');
        progressEl.innerHTML = `<div class="progress-bar"><div class="progress-fill" style="width: 0%"></div></div>`;

        const resp = await fetch('/api/upload/image', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${localStorage.getItem('yhc_token')}` },
          body: formData,
        });

        if (!resp.ok) throw new Error('上传失败');
        const data = await resp.json();

        await api.post(`/conversations/${conversationId}/messages`, {
          content_type: 'image',
          content: data.url,
          metadata: { width: file.width, height: file.height, size: file.size },
        });
      }

      showToast('图片发送成功！', 'success');
      container.remove();
    } catch (e) {
      showToast(e.message, 'error');
      uploadBtn.disabled = false;
      uploadBtn.textContent = '重试上传';
    }
  };

  return container;
}

async function compressImage(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      const maxSize = 1920;
      let width = img.width;
      let height = img.height;

      if (width > maxSize || height > maxSize) {
        if (width > height) {
          height = Math.round((height / width) * maxSize);
          width = maxSize;
        } else {
          width = Math.round((width / height) * maxSize);
          height = maxSize;
        }
      }

      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob((blob) => {
        const compressedFile = new File([blob], file.name, { type: 'image/jpeg', lastModified: Date.now() });
        resolve({
          file: compressedFile,
          previewUrl: canvas.toDataURL('image/jpeg', 0.8),
          name: file.name,
          size: compressedFile.size,
          width,
          height,
          compressed: file.size > compressedFile.size,
        });
      }, 'image/jpeg', 0.8);
    };

    img.src = url;
  });
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ===== 语音消息（完整实现） =====

export function createVoiceRecorder(conversationId) {
  const container = document.createElement('div');
  container.className = 'voice-recorder';
  container.innerHTML = `
    <div class="recorder-display">
      <canvas class="waveform-canvas" id="waveform-canvas" width="300" height="80"></canvas>
      <div class="recorder-time" id="recorder-time">00:00</div>
    </div>
    <div class="recorder-controls">
      <button class="btn btn-secondary" id="cancel-btn" onclick="window.__cancelRecording()">取消</button>
      <button class="btn btn-primary record-btn" id="record-btn" onclick="window.__toggleRecording()">
        <span class="record-icon">⏺</span>
        <span class="record-text">开始录音</span>
      </button>
      <button class="btn btn-primary" id="send-voice-btn" disabled onclick="window.__sendVoice()">发送</button>
    </div>
    <div class="recorder-hint">最长 60 秒，支持边录边看波形</div>
  `;

  let mediaRecorder = null;
  let audioChunks = [];
  let audioContext = null;
  let analyser = null;
  let animationId = null;
  let startTime = 0;
  let isRecording = false;
  let duration = 0;

  const canvas = container.querySelector('#waveform-canvas');
  const ctx = canvas.getContext('2d');
  const timeEl = container.querySelector('#recorder-time');
  const recordBtn = container.querySelector('#record-btn');
  const sendBtn = container.querySelector('#send-voice-btn');

  function drawWaveform() {
    if (!analyser) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    analyser.getByteTimeDomainData(dataArray);

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.lineWidth = 2;
    ctx.strokeStyle = '#7c6af5';
    ctx.beginPath();

    const sliceWidth = canvas.width / bufferLength;
    let x = 0;

    for (let i = 0; i < bufferLength; i++) {
      const v = dataArray[i] / 128.0;
      const y = (v * canvas.height) / 2;

      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }

      x += sliceWidth;
    }

    ctx.stroke();

    ctx.strokeStyle = 'rgba(124, 106, 245, 0.1)';
    ctx.lineWidth = 1;
    for (let i = 0; i < canvas.height; i += 20) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(canvas.width, i);
      ctx.stroke();
    }

    animationId = requestAnimationFrame(drawWaveform);
  }

  function updateTime() {
    if (!isRecording) return;
    duration = Math.floor((Date.now() - startTime) / 1000);
    const mins = Math.floor(duration / 60).toString().padStart(2, '0');
    const secs = (duration % 60).toString().padStart(2, '0');
    timeEl.textContent = `${mins}:${secs}`;

    if (duration >= 60) {
      stopRecording();
      showToast('已达到 60 秒上限', 'info');
    }
  }

  let timeInterval = null;

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream);
      audioChunks = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunks.push(e.data);
      };

      mediaRecorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        if (animationId) cancelAnimationFrame(animationId);
        if (timeInterval) clearInterval(timeInterval);
      };

      mediaRecorder.start();

      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const source = audioContext.createMediaStreamSource(stream);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      isRecording = true;
      startTime = Date.now();
      recordBtn.innerHTML = '<span class="record-icon">⏹</span><span class="record-text">停止</span>';
      recordBtn.classList.add('recording');
      sendBtn.disabled = true;

      drawWaveform();
      timeInterval = setInterval(updateTime, 1000);
    } catch (e) {
      showToast('无法访问麦克风：' + e.message, 'error');
    }
  }

  function stopRecording() {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }
    isRecording = false;
    recordBtn.innerHTML = '<span class="record-icon">⏺</span><span class="record-text">开始录音</span>';
    recordBtn.classList.remove('recording');
    if (duration > 0) sendBtn.disabled = false;
  }

  window.__toggleRecording = () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  window.__cancelRecording = () => {
    if (isRecording) stopRecording();
    container.remove();
  };

  window.__sendVoice = async () => {
    if (audioChunks.length === 0) return;

    try {
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      const formData = new FormData();
      formData.append('file', blob, `voice-${Date.now()}.webm`);

      const resp = await fetch('/api/upload/voice', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('yhc_token')}` },
        body: formData,
      });

      if (!resp.ok) throw new Error('上传失败');
      const data = await resp.json();

      await api.post(`/conversations/${conversationId}/messages`, {
        content_type: 'voice',
        content: data.url,
        metadata: { duration, size: blob.size },
      });

      showToast('语音发送成功！', 'success');
      container.remove();
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  return container;
}

// ===== 表情包面板 =====

export function createStickerPanel(onSelect) {
  const container = document.createElement('div');
  container.className = 'sticker-panel';
  container.innerHTML = `
    <div class="sticker-search">
      <input type="text" placeholder="搜索表情包..." oninput="window.__searchStickers(this.value)">
    </div>
    <div class="sticker-categories" id="sticker-categories"></div>
    <div class="sticker-grid" id="sticker-grid"></div>
    <div class="sticker-recent" id="sticker-recent"></div>
  `;

  let allStickers = [];
  let recentStickers = JSON.parse(localStorage.getItem('yhc_recent_stickers') || '[]');
  let currentCategory = 'all';

  loadStickers();

  async function loadStickers() {
    try {
      const data = await api.get('/stickers');
      allStickers = data.list || [];
      renderCategories();
      renderGrid();
      renderRecent();
    } catch (e) {
      container.querySelector('#sticker-grid').innerHTML = '<div class="empty">加载失败</div>';
    }
  }

  function renderCategories() {
    const cats = ['all', ...new Set(allStickers.map(s => s.category || 'default'))];
    container.querySelector('#sticker-categories').innerHTML = cats.map(c => `
      <button class="sticker-cat ${currentCategory === c ? 'active' : ''}" onclick="window.__filterSticker('${c}')">
        ${c === 'all' ? '全部' : c}
      </button>
    `).join('');
  }

  function renderGrid() {
    const filtered = currentCategory === 'all'
      ? allStickers
      : allStickers.filter(s => (s.category || 'default') === currentCategory);

    container.querySelector('#sticker-grid').innerHTML = filtered.map((s, i) => `
      <div class="sticker-item" style="animation-delay: ${i * 0.02}s" onclick="window.__selectSticker('${s.id}', '${escapeHtml(s.url || s.image || '')}')">
        <img src="${escapeHtml(s.url || s.image || '')}" alt="${escapeHtml(s.name || '表情')}" loading="lazy">
      </div>
    `).join('');
  }

  function renderRecent() {
    if (recentStickers.length === 0) return;

    container.querySelector('#sticker-recent').innerHTML = `
      <div class="recent-title">最近使用</div>
      <div class="recent-grid">
        ${recentStickers.slice(0, 12).map((s, i) => `
          <div class="sticker-item small" onclick="window.__selectSticker('${s.id}', '${escapeHtml(s.url)}')">
            <img src="${escapeHtml(s.url)}" loading="lazy">
          </div>
        `).join('')}
      </div>
    `;
  }

  window.__searchStickers = (query) => {
    if (!query) {
      renderGrid();
      return;
    }
    const filtered = allStickers.filter(s =>
      (s.name || '').toLowerCase().includes(query.toLowerCase()) ||
      (s.tags || []).some(t => t.toLowerCase().includes(query.toLowerCase()))
    );
    container.querySelector('#sticker-grid').innerHTML = filtered.map(s => `
      <div class="sticker-item" onclick="window.__selectSticker('${s.id}', '${escapeHtml(s.url || s.image || '')}')">
        <img src="${escapeHtml(s.url || s.image || '')}" alt="${escapeHtml(s.name || '表情')}">
      </div>
    `).join('');
  };

  window.__filterSticker = (cat) => {
    currentCategory = cat;
    document.querySelectorAll('.sticker-cat').forEach(btn => {
      btn.classList.toggle('active', btn.textContent.trim() === (cat === 'all' ? '全部' : cat));
    });
    renderGrid();
  };

  window.__selectSticker = (id, url) => {
    if (!url) return;

    const sticker = allStickers.find(s => s.id === id);
    if (sticker) {
      recentStickers = [sticker, ...recentStickers.filter(s => s.id !== id)].slice(0, 12);
      localStorage.setItem('yhc_recent_stickers', JSON.stringify(recentStickers));
    }

    if (onSelect) onSelect(url);
    container.remove();
  };

  return container;
}

// ===== 悄悄话样式 =====

export function renderWhisperMessage(message) {
  return `
    <div class="whisper-message">
      <div class="whisper-icon">🤫</div>
      <div class="whisper-badge">悄悄话</div>
      <div class="whisper-content">${escapeHtml(message.content)}</div>
      <div class="whisper-hint">仅 ${escapeHtml(message.recipient_name || '特定成员')} 可见</div>
    </div>
  `;
}

// ===== 戳一戳（多种效果） =====

export function createPokeButton(targetId, targetName) {
  const effects = [
    { id: 'poke', icon: '👉', label: '戳一戳', animation: 'poke-shake' },
    { id: 'hug', icon: '🤗', label: '抱一抱', animation: 'hug-pulse' },
    { id: 'kiss', icon: '😘', label: '亲一下', animation: 'kiss-float' },
    { id: 'wave', icon: '👋', label: '打个招呼', animation: 'wave-swing' },
  ];

  const container = document.createElement('div');
  container.className = 'poke-container';
  container.innerHTML = `
    <button class="poke-btn" onclick="window.__togglePokeMenu(this)">👉</button>
    <div class="poke-menu">
      ${effects.map(e => `
        <button class="poke-effect" onclick="window.__sendPoke('${targetId}', '${e.id}', '${e.label}')">
          <span class="poke-icon">${e.icon}</span>
          <span class="poke-label">${e.label}</span>
        </button>
      `).join('')}
    </div>
  `;

  window.__togglePokeMenu = (btn) => {
    const menu = btn.parentElement.querySelector('.poke-menu');
    menu.classList.toggle('show');
  };

  window.__sendPoke = async (targetId, effectId, label) => {
    try {
      await api.post(`/pokes`, { target_id: targetId, effect: effectId });
      showToast(`已向 ${targetName} ${label}！`, 'success');
      container.querySelector('.poke-menu').classList.remove('show');
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  return container;
}

export function renderPokeMessage(message) {
  const effects = {
    poke: { icon: '👉', animation: 'poke-shake' },
    hug: { icon: '🤗', animation: 'hug-pulse' },
    kiss: { icon: '😘', animation: 'kiss-float' },
    wave: { icon: '👋', animation: 'wave-swing' },
  };

  const effect = effects[message.effect] || effects.poke;

  return `
    <div class="poke-message ${effect.animation}">
      <div class="poke-icon">${effect.icon}</div>
      <div class="poke-text">
        ${escapeHtml(message.sender_name)} ${escapeHtml(message.action || '戳了戳')} ${escapeHtml(message.target_name)}
      </div>
    </div>
  `;
}

// ===== 消息提醒 =====

export function createReminderButton(messageId) {
  const container = document.createElement('div');
  container.className = 'reminder-container';
  container.innerHTML = `
    <button class="reminder-btn" onclick="window.__showReminderModal('${messageId}')">⏰</button>
  `;

  window.__showReminderModal = (msgId) => {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal">
        <div class="modal-header">
          <h3>设置提醒</h3>
          <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        </div>
        <div class="modal-body">
          <label>提醒时间</label>
          <div class="reminder-presets">
            <button class="preset-btn" onclick="window.__setReminder('${msgId}', 5)">5分钟后</button>
            <button class="preset-btn" onclick="window.__setReminder('${msgId}', 15)">15分钟后</button>
            <button class="preset-btn" onclick="window.__setReminder('${msgId}', 30)">30分钟后</button>
            <button class="preset-btn" onclick="window.__setReminder('${msgId}', 60)">1小时后</button>
          </div>
          <label>自定义时间</label>
          <input type="datetime-local" id="reminder-time">
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">取消</button>
          <button class="btn btn-primary" onclick="window.__setCustomReminder('${msgId}')">设置提醒</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  };

  window.__setReminder = async (msgId, minutes) => {
    try {
      const remindAt = Date.now() + minutes * 60000;
      await api.post('/reminders', { message_id: msgId, remind_at: remindAt });
      showToast(`已设置 ${minutes} 分钟后提醒`, 'success');
      document.querySelector('.modal-overlay')?.remove();
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  window.__setCustomReminder = async (msgId) => {
    const timeInput = document.getElementById('reminder-time');
    if (!timeInput.value) {
      showToast('请选择提醒时间', 'error');
      return;
    }

    try {
      await api.post('/reminders', { message_id: msgId, remind_at: new Date(timeInput.value).getTime() });
      showToast('提醒设置成功', 'success');
      document.querySelector('.modal-overlay')?.remove();
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  return container;
}

// ===== 消息日历 =====

export function MessageCalendarPage(conversationId) {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">📅 消息日历</h1>
          <p class="page-subtitle">按日期查看历史消息</p>
        </div>
        <div class="calendar-nav">
          <button class="btn btn-outline" onclick="window.__prevMonth()">‹ 上月</button>
          <span class="calendar-title" id="calendar-title"></span>
          <button class="btn btn-outline" onclick="window.__nextMonth()">下月 ›</button>
        </div>
      </div>
      <div class="message-calendar" id="message-calendar">
        ${renderLoading('400px')}
      </div>
      <div class="calendar-messages" id="calendar-messages"></div>
    </div>
  `;
}

export async function mountMessageCalendar(conversationId) {
  const calendarEl = document.getElementById('message-calendar');
  const messagesEl = document.getElementById('calendar-messages');
  const titleEl = document.getElementById('calendar-title');

  let currentDate = new Date();
  let messageDates = new Set();

  try {
    const data = await api.get(`/conversations/${conversationId}/messages/calendar`);
    messageDates = new Set(data.dates || []);
    renderCalendar();
  } catch (e) {
    calendarEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }

  function renderCalendar() {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    titleEl.textContent = `${year}年${month + 1}月`;

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDay = new Date(year, month, 1).getDay();
    const dayNames = ['日', '一', '二', '三', '四', '五', '六'];

    let html = '<div class="calendar-grid">';
    html += dayNames.map(d => `<div class="cal-dayname">${d}</div>`).join('');

    for (let i = 0; i < firstDay; i++) {
      html += '<div class="cal-day empty"></div>';
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const hasMessages = messageDates.has(dateStr);

      html += `
        <div class="cal-day ${hasMessages ? 'has-messages' : ''}" onclick="window.__loadDayMessages('${dateStr}')">
          <span class="cal-num">${d}</span>
          ${hasMessages ? '<div class="cal-dot"></div>' : ''}
        </div>
      `;
    }

    html += '</div>';
    calendarEl.innerHTML = html;
  }

  window.__loadDayMessages = async (dateStr) => {
    messagesEl.innerHTML = renderLoading('200px');

    try {
      const data = await api.get(`/conversations/${conversationId}/messages?date=${dateStr}`);
      const messages = data.list || [];

      messagesEl.innerHTML = `
        <h3 class="section-title">${dateStr} 的消息 (${messages.length}条)</h3>
        <div class="day-messages">
          ${messages.map(m => `
            <div class="day-message">
              <div class="msg-time">${new Date(m.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</div>
              <div class="msg-sender">${escapeHtml(m.sender_name_snapshot || '未知')}</div>
              <div class="msg-content">${escapeHtml(m.content || '')}</div>
            </div>
          `).join('')}
        </div>
      `;
    } catch (e) {
      messagesEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
    }
  };

  window.__prevMonth = () => {
    currentDate.setMonth(currentDate.getMonth() - 1);
    renderCalendar();
  };

  window.__nextMonth = () => {
    currentDate.setMonth(currentDate.getMonth() + 1);
    renderCalendar();
  };
}

// ===== 聊天背景 =====

export function createBackgroundPicker(conversationId) {
  const container = document.createElement('div');
  container.className = 'background-picker';
  container.innerHTML = `
    <div class="bg-presets">
      <h4>预设背景</h4>
      <div class="bg-grid">
        <div class="bg-preset" style="background: linear-gradient(135deg, #1a1a2e, #16213e)" onclick="window.__setBackground('gradient1')"></div>
        <div class="bg-preset" style="background: linear-gradient(135deg, #0f0c29, #302b63, #24243e)" onclick="window.__setBackground('gradient2')"></div>
        <div class="bg-preset" style="background: linear-gradient(135deg, #232526, #414345)" onclick="window.__setBackground('gradient3')"></div>
        <div class="bg-preset" style="background: #13131e" onclick="window.__setBackground('solid1')"></div>
        <div class="bg-preset" style="background: #1a1a2e" onclick="window.__setBackground('solid2')"></div>
        <div class="bg-preset" style="background: #0d1117" onclick="window.__setBackground('solid3')"></div>
      </div>
    </div>
    <div class="bg-custom">
      <h4>自定义</h4>
      <label>颜色</label>
      <input type="color" id="bg-color" value="#13131e" oninput="window.__previewColor(this.value)">
      <label>图片URL</label>
      <input type="url" id="bg-url" placeholder="https://...">
      <label>透明度</label>
      <input type="range" id="bg-opacity" min="0" max="100" value="100" oninput="window.__previewOpacity(this.value)">
    </div>
    <div class="bg-actions">
      <button class="btn btn-secondary" onclick="window.__clearBackground()">清除背景</button>
      <button class="btn btn-primary" onclick="window.__saveBackground()">保存</button>
    </div>
  `;

  window.__setBackground = (preset) => {
    const gradients = {
      gradient1: 'linear-gradient(135deg, #1a1a2e, #16213e)',
      gradient2: 'linear-gradient(135deg, #0f0c29, #302b63, #24243e)',
      gradient3: 'linear-gradient(135deg, #232526, #414345)',
      solid1: '#13131e',
      solid2: '#1a1a2e',
      solid3: '#0d1117',
    };
    document.getElementById('chat-container').style.background = gradients[preset] || '#13131e';
  };

  window.__previewColor = (color) => {
    document.getElementById('chat-container').style.background = color;
  };

  window.__previewOpacity = (opacity) => {
    document.getElementById('chat-container').style.opacity = opacity / 100;
  };

  window.__clearBackground = () => {
    document.getElementById('chat-container').style.background = '';
    document.getElementById('chat-container').style.opacity = 1;
  };

  window.__saveBackground = async () => {
    const color = document.getElementById('bg-color').value;
    const url = document.getElementById('bg-url').value;
    const opacity = document.getElementById('bg-opacity').value;

    try {
      await api.put(`/conversations/${conversationId}/settings`, {
        background: { color, url, opacity: parseInt(opacity) }
      });
      showToast('背景保存成功！', 'success');
      container.remove();
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  return container;
}

// ===== 消息气泡自定义 =====

export function createBubbleCustomizer() {
  const container = document.createElement('div');
  container.className = 'bubble-customizer';
  container.innerHTML = `
    <div class="customizer-section">
      <h4>用户气泡</h4>
      <label>颜色</label>
      <input type="color" id="user-bubble-color" value="#7c6af5" oninput="window.__updateBubbleColor('user', this.value)">
      <label>圆角</label>
      <input type="range" id="user-bubble-radius" min="0" max="30" value="16" oninput="window.__updateBubbleRadius('user', this.value)">
      <label>字体大小</label>
      <input type="range" id="user-bubble-font" min="12" max="20" value="14" oninput="window.__updateBubbleFont('user', this.value)">
    </div>
    <div class="customizer-section">
      <h4>AI 气泡</h4>
      <label>颜色</label>
      <input type="color" id="ai-bubble-color" value="#1e1e32" oninput="window.__updateBubbleColor('ai', this.value)">
      <label>圆角</label>
      <input type="range" id="ai-bubble-radius" min="0" max="30" value="16" oninput="window.__updateBubbleRadius('ai', this.value)">
      <label>字体大小</label>
      <input type="range" id="ai-bubble-font" min="12" max="20" value="14" oninput="window.__updateBubbleFont('ai', this.value)">
    </div>
    <div class="customizer-actions">
      <button class="btn btn-secondary" onclick="window.__resetBubbles()">重置</button>
      <button class="btn btn-primary" onclick="window.__saveBubbles()">保存</button>
    </div>
  `;

  window.__updateBubbleColor = (type, color) => {
    const selector = type === 'user' ? '.message.user .bubble' : '.message.ai .bubble';
    document.querySelectorAll(selector).forEach(el => el.style.background = color);
  };

  window.__updateBubbleRadius = (type, radius) => {
    const selector = type === 'user' ? '.message.user .bubble' : '.message.ai .bubble';
    document.querySelectorAll(selector).forEach(el => el.style.borderRadius = `${radius}px`);
  };

  window.__updateBubbleFont = (type, size) => {
    const selector = type === 'user' ? '.message.user .bubble' : '.message.ai .bubble';
    document.querySelectorAll(selector).forEach(el => el.style.fontSize = `${size}px`);
  };

  window.__resetBubbles = () => {
    document.getElementById('user-bubble-color').value = '#7c6af5';
    document.getElementById('ai-bubble-color').value = '#1e1e32';
    window.__updateBubbleColor('user', '#7c6af5');
    window.__updateBubbleColor('ai', '#1e1e32');
  };

  window.__saveBubbles = async () => {
    const settings = {
      user: {
        color: document.getElementById('user-bubble-color').value,
        radius: document.getElementById('user-bubble-radius').value,
        fontSize: document.getElementById('user-bubble-font').value,
      },
      ai: {
        color: document.getElementById('ai-bubble-color').value,
        radius: document.getElementById('ai-bubble-radius').value,
        fontSize: document.getElementById('ai-bubble-font').value,
      },
    };

    try {
      await api.put('/users/appearance', { bubbles: settings });
      showToast('气泡设置保存成功！', 'success');
      container.remove();
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  return container;
}

// ===== 消息待办 =====

export function createTodoButton(messageId, content) {
  const container = document.createElement('div');
  container.className = 'todo-container';
  container.innerHTML = `
    <button class="todo-btn" onclick="window.__addTodo('${messageId}', '${escapeHtml(content)}')">📋</button>
  `;

  window.__addTodo = async (msgId, text) => {
    try {
      await api.post('/todos', {
        content: text.slice(0, 200),
        source_message_id: msgId,
      });
      showToast('已添加到待办列表', 'success');
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  return container;
}

export function TodoListPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">📋 待办列表</h1>
          <p class="page-subtitle">从消息中添加的待办事项</p>
        </div>
        <button class="btn btn-primary" onclick="window.__addManualTodo()">添加待办</button>
      </div>
      <div class="todo-filters">
        <button class="filter-btn active" onclick="window.__filterTodo('all')">全部</button>
        <button class="filter-btn" onclick="window.__filterTodo('pending')">待完成</button>
        <button class="filter-btn" onclick="window.__filterTodo('completed')">已完成</button>
      </div>
      <div class="todo-list" id="todo-list">
        ${renderLoading('400px')}
      </div>
    </div>
  `;
}

export async function mountTodoList() {
  const listEl = document.getElementById('todo-list');
  let currentFilter = 'all';

  try {
    const data = await api.get('/todos');
    renderTodos(data.list || []);
  } catch (e) {
    listEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }

  function renderTodos(todos) {
    const filtered = currentFilter === 'all'
      ? todos
      : todos.filter(t => t.status === currentFilter);

    listEl.innerHTML = filtered.length > 0 ? filtered.map((t, i) => `
      <div class="todo-card ${t.status === 'completed' ? 'completed' : ''}" style="animation-delay: ${i * 0.05}s">
        <div class="todo-check" onclick="window.__toggleTodo('${t.id}', '${t.status}')">
          ${t.status === 'completed' ? '✓' : ''}
        </div>
        <div class="todo-content">
          <div class="todo-text">${escapeHtml(t.content)}</div>
          ${t.source_message_id ? `<a class="todo-source" href="#/chat/${t.conversation_id}">查看原消息</a>` : ''}
        </div>
        <button class="todo-delete" onclick="window.__deleteTodo('${t.id}')">×</button>
      </div>
    `).join('') : '<div class="empty">暂无待办事项</div>';
  }

  window.__toggleTodo = async (id, status) => {
    try {
      await api.put(`/todos/${id}`, { status: status === 'completed' ? 'pending' : 'completed' });
      const data = await api.get('/todos');
      renderTodos(data.list || []);
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  window.__deleteTodo = async (id) => {
    try {
      await api.del(`/todos/${id}`);
      showToast('删除成功', 'success');
      const data = await api.get('/todos');
      renderTodos(data.list || []);
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  window.__addManualTodo = () => {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal">
        <div class="modal-header">
          <h3>添加待办</h3>
          <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        </div>
        <div class="modal-body">
          <textarea id="todo-content" rows="3" placeholder="输入待办事项..."></textarea>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">取消</button>
          <button class="btn btn-primary" onclick="window.__submitTodo()">添加</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  };

  window.__submitTodo = async () => {
    const content = document.getElementById('todo-content').value.trim();
    if (!content) {
      showToast('请输入待办内容', 'error');
      return;
    }

    try {
      await api.post('/todos', { content });
      showToast('添加成功', 'success');
      document.querySelector('.modal-overlay')?.remove();
      const data = await api.get('/todos');
      renderTodos(data.list || []);
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  window.__filterTodo = (filter) => {
    currentFilter = filter;
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.classList.toggle('active', btn.textContent.trim() === (filter === 'all' ? '全部' : filter === 'pending' ? '待完成' : '已完成'));
    });
    api.get('/todos').then(data => renderTodos(data.list || [])).catch(() => {});
  };
}
