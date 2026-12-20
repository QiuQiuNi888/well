/**
 * 快捷键系统 v4.0（第 18 项）
 * 完整快捷键 + 帮助面板 + 自定义 + 冲突检测
 */

const DEFAULT_SHORTCUTS = {
  'enter': { label: '发送消息', context: 'chat', description: '在输入框中发送消息' },
  'shift+enter': { label: '换行', context: 'chat', description: '在输入框中换行' },
  'ctrl+k': { label: '全局搜索', context: 'global', description: '打开全局搜索' },
  'ctrl+n': { label: '新建对话', context: 'global', description: '创建新对话' },
  'ctrl+b': { label: '切换侧栏', context: 'global', description: '展开/收起侧边栏' },
  'ctrl+/': { label: '快捷键帮助', context: 'global', description: '打开快捷键帮助面板' },
  'ctrl+shift+m': { label: '管理后台', context: 'global', description: '打开管理后台（需权限）' },
  'ctrl+e': { label: '导出对话', context: 'chat', description: '导出当前对话' },
  'ctrl+f': { label: '对话内搜索', context: 'chat', description: '在当前对话中搜索' },
  'ctrl+shift+a': { label: '切换AI模式', context: 'chat', description: '切换AI回复触发模式' },
  'ctrl+1': { label: '切换会话1', context: 'global', description: '切换到第1个会话' },
  'ctrl+2': { label: '切换会话2', context: 'global', description: '切换到第2个会话' },
  'ctrl+3': { label: '切换会话3', context: 'global', description: '切换到第3个会话' },
  'ctrl+4': { label: '切换会话4', context: 'global', description: '切换到第4个会话' },
  'ctrl+5': { label: '切换会话5', context: 'global', description: '切换到第5个会话' },
  'ctrl+arrowup': { label: '历史输入↑', context: 'chat', description: '翻阅历史输入（上一条）' },
  'ctrl+arrowdown': { label: '历史输入↓', context: 'chat', description: '翻阅历史输入（下一条）' },
  'escape': { label: '关闭弹窗', context: 'global', description: '关闭弹窗/取消操作' },
  'ctrl+shift+d': { label: '切换主题', context: 'global', description: '切换暗色/亮色主题' },
  'ctrl+shift+l': { label: '切换语言', context: 'global', description: '切换界面语言' },
  'ctrl+shift+p': { label: '参数面板', context: 'chat', description: '打开AI参数面板' },
  'f1': { label: '帮助', context: 'global', description: '打开帮助' },
  'alt+arrowup': { label: '上一条消息', context: 'chat', description: '选中上一条消息' },
  'alt+arrowdown': { label: '下一条消息', context: 'chat', description: '选中下一条消息' },
  'ctrl+shift+x': { label: '全屏', context: 'global', description: '切换全屏模式' },
  'ctrl+shift+c': { label: '复制最后消息', context: 'chat', description: '复制最后一条AI消息' },
  'ctrl+shift+r': { label: '重新生成', context: 'chat', description: '重新生成最后一条AI回复' },
};

// ===== 状态 =====
let customShortcuts = {};
let historyIndex = -1;
let historyBuffer = [];

// ===== 初始化 =====
export function initShortcuts() {
  // 加载自定义快捷键
  try {
    customShortcuts = JSON.parse(localStorage.getItem('yhc_shortcuts') || '{}');
  } catch {
    customShortcuts = {};
  }

  // 绑定全局键盘事件
  document.addEventListener('keydown', handleKeyDown);

  // 初始化历史输入缓冲
  initHistoryBuffer();
}

// ===== 获取快捷键配置 =====
export function getShortcuts() {
  const merged = { ...DEFAULT_SHORTCUTS };
  // 应用自定义覆盖
  for (const [action, config] of Object.entries(customShortcuts)) {
    if (merged[action]) {
      merged[action] = { ...merged[action], ...config };
    } else {
      merged[action] = config;
    }
  }
  return merged;
}

// ===== 设置自定义快捷键 =====
export function setShortcut(action, keys) {
  customShortcuts[action] = { ...(customShortcuts[action] || {}), keys };
  localStorage.setItem('yhc_shortcuts', JSON.stringify(customShortcuts));
  
  // 检测冲突
  const conflicts = detectConflicts();
  if (conflicts.length > 0) {
    console.warn('快捷键冲突:', conflicts);
    return { success: false, conflicts };
  }
  
  return { success: true };
}

// ===== 检测冲突 =====
export function detectConflicts() {
  const shortcuts = getShortcuts();
  const keyMap = {};
  const conflicts = [];
  
  for (const [action, config] of Object.entries(shortcuts)) {
    const keys = config.keys || action; // keys 是自定义的，否则用 action 本身
    if (keyMap[keys] && keyMap[keys] !== action) {
      conflicts.push({
        keys,
        actions: [keyMap[keys], action],
      });
    }
    keyMap[keys] = action;
  }
  
  return conflicts;
}

// ===== 核心处理 =====
function handleKeyDown(e) {
  // 忽略输入框中的默认行为（除了特殊快捷键）
  const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName);
  const isContentEditable = e.target.isContentEditable;
  
  // 构建快捷键字符串
  const key = buildKeyString(e);
  
  // 获取所有快捷键
  const shortcuts = getShortcuts();
  
  // 查找匹配的快捷键
  for (const [action, config] of Object.entries(shortcuts)) {
    const shortcutKeys = config.keys || action;
    if (key === shortcutKeys) {
      // 检查上下文
      if (config.context === 'chat' && !isInChat()) continue;
      
      // 阻止默认行为
      e.preventDefault();
      e.stopPropagation();
      
      // 执行动作
      executeAction(action, config, e);
      return;
    }
  }
  
  // 特殊处理：在输入框中的 Enter 发送
  if (key === 'enter' && isInput && isInChat()) {
    e.preventDefault();
    sendMessage();
    return;
  }
  
  // 特殊处理：Shift+Enter 换行
  if (key === 'shift+enter' && isInput) {
    // 允许默认换行行为
    return;
  }
  
  // 历史输入（在输入框中）
  if (isInput && (key === 'ctrl+arrowup' || key === 'ctrl+arrowdown')) {
    e.preventDefault();
    navigateHistory(key === 'ctrl+arrowup' ? -1 : 1);
    return;
  }
}

// ===== 构建快捷键字符串 =====
function buildKeyString(e) {
  const parts = [];
  
  if (e.ctrlKey || e.metaKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey) parts.push('shift');
  
  let key = e.key;
  if (key === ' ') key = 'space';
  if (key === 'ArrowUp') key = 'arrowup';
  if (key === 'ArrowDown') key = 'arrowdown';
  if (key === 'ArrowLeft') key = 'arrowleft';
  if (key === 'ArrowRight') key = 'arrowright';
  
  // 单个字母/数字键转小写
  if (key.length === 1) key = key.toLowerCase();
  
  // 不添加纯修饰键
  if (['control', 'alt', 'shift', 'meta'].includes(key)) return '';
  
  parts.push(key);
  return parts.join('+');
}

// ===== 执行动作 =====
function executeAction(action, config, e) {
  switch (action) {
    case 'enter':
      sendMessage();
      break;
      
    case 'ctrl+k':
      openGlobalSearch();
      break;
      
    case 'ctrl+n':
      createNewChat();
      break;
      
    case 'ctrl+b':
      toggleSidebar();
      break;
      
    case 'ctrl+/':
    case 'f1':
      showShortcutHelp();
      break;
      
    case 'ctrl+shift+m':
      navigate('/admin');
      break;
      
    case 'ctrl+e':
      exportChat();
      break;
      
    case 'ctrl+f':
      openChatSearch();
      break;
      
    case 'ctrl+shift+a':
      toggleAiMode();
      break;
      
    case 'ctrl+1':
    case 'ctrl+2':
    case 'ctrl+3':
    case 'ctrl+4':
    case 'ctrl+5': {
      const index = parseInt(action.slice(-1), 10) - 1;
      switchSession(index);
      break;
    }
      
    case 'escape':
      closeModals();
      break;
      
    case 'ctrl+shift+d':
      toggleTheme();
      break;
      
    case 'ctrl+shift+l':
      cycleLanguage();
      break;
      
    case 'ctrl+shift+p':
      openParamsPanel();
      break;
      
    case 'ctrl+shift+x':
      toggleFullscreen();
      break;
      
    case 'ctrl+shift+c':
      copyLastMessage();
      break;
      
    case 'ctrl+shift+r':
      regenerateLast();
      break;
      
    case 'alt+arrowup':
      selectPrevMessage();
      break;
      
    case 'alt+arrowdown':
      selectNextMessage();
      break;
  }
}

// ===== 动作实现 =====
function isInChat() {
  return location.hash.startsWith('#/chat/') || document.querySelector('.chat-page');
}

function sendMessage() {
  const input = document.getElementById('chat-input') || document.querySelector('.chat-input textarea');
  if (!input) return;
  
  const content = input.value.trim();
  if (!content) return;
  
  // 触发发送
  const sendBtn = document.getElementById('send-btn') || document.querySelector('.send-btn');
  if (sendBtn) {
    sendBtn.click();
  } else {
    // 直接调用发送函数
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  }
  
  // 记录历史
  if (content && historyBuffer[historyBuffer.length - 1] !== content) {
    historyBuffer.push(content);
    if (historyBuffer.length > 100) historyBuffer.shift();
    localStorage.setItem('yhc_input_history', JSON.stringify(historyBuffer));
  }
  historyIndex = -1;
}

function navigateHistory(direction) {
  const input = document.getElementById('chat-input') || document.querySelector('.chat-input textarea');
  if (!input) return;
  
  if (historyBuffer.length === 0) return;
  
  if (direction === -1) {
    // 上一条
    if (historyIndex < historyBuffer.length - 1) {
      historyIndex++;
      input.value = historyBuffer[historyBuffer.length - 1 - historyIndex];
    }
  } else {
    // 下一条
    if (historyIndex > 0) {
      historyIndex--;
      input.value = historyBuffer[historyBuffer.length - 1 - historyIndex];
    } else if (historyIndex === 0) {
      historyIndex = -1;
      input.value = '';
    }
  }
}

function initHistoryBuffer() {
  try {
    historyBuffer = JSON.parse(localStorage.getItem('yhc_input_history') || '[]');
  } catch {
    historyBuffer = [];
  }
}

// ===== UI 动作 =====
function openGlobalSearch() {
  window.dispatchEvent(new CustomEvent('shortcut:globalSearch'));
}

function createNewChat() {
  navigate('/conversations/new');
}

function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  if (sidebar) {
    sidebar.classList.toggle('collapsed');
    localStorage.setItem('yhc_sidebar_collapsed', sidebar.classList.contains('collapsed') ? '1' : '0');
  }
}

function showShortcutHelp() {
  const shortcuts = getShortcuts();
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.innerHTML = `
    <div class="modal modal-lg">
      <div class="modal-header">
        <h3>⌨️ 快捷键帮助</h3>
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
      </div>
      <div class="modal-body">
        <div class="shortcut-help">
          ${renderShortcutSection('全局', Object.entries(shortcuts).filter(([, c]) => c.context === 'global'))}
          ${renderShortcutSection('聊天', Object.entries(shortcuts).filter(([, c]) => c.context === 'chat'))}
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-outline" onclick="this.closest('.modal-overlay').remove()">关闭</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}

function renderShortcutSection(title, entries) {
  return `
    <div class="shortcut-section">
      <h4>${title}</h4>
      <div class="shortcut-list">
        ${entries.map(([action, config]) => `
          <div class="shortcut-item">
            <div class="shortcut-keys">
              ${formatKeys(config.keys || action)}
            </div>
            <div class="shortcut-desc">
              <div class="shortcut-label">${config.label}</div>
              <div class="shortcut-hint">${config.description}</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function formatKeys(keys) {
  return keys.split('+').map((k) => {
    const map = {
      'ctrl': 'Ctrl',
      'alt': 'Alt',
      'shift': 'Shift',
      'arrowup': '↑',
      'arrowdown': '↓',
      'arrowleft': '←',
      'arrowright': '→',
      'escape': 'Esc',
      'enter': 'Enter',
      'space': 'Space',
    };
    return `<kbd>${map[k] || k.toUpperCase()}</kbd>`;
  }).join(' + ');
}

function exportChat() {
  window.dispatchEvent(new CustomEvent('shortcut:export'));
}

function openChatSearch() {
  window.dispatchEvent(new CustomEvent('shortcut:chatSearch'));
}

function toggleAiMode() {
  window.dispatchEvent(new CustomEvent('shortcut:toggleAiMode'));
}

function switchSession(index) {
  window.dispatchEvent(new CustomEvent('shortcut:switchSession', { detail: { index } }));
}

function closeModals() {
  document.querySelectorAll('.modal-overlay').forEach((m) => m.remove());
  window.dispatchEvent(new CustomEvent('shortcut:close'));
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('yhc_theme', next);
  showToast(`已切换到${next === 'dark' ? '暗色' : '亮色'}主题`, 'success');
}

function cycleLanguage() {
  const langs = ['zh-CN', 'zh-TW', 'ja', 'ko', 'en'];
  const current = localStorage.getItem('yhc_lang') || 'zh-CN';
  const idx = langs.indexOf(current);
  const next = langs[(idx + 1) % langs.length];
  
  import('./i18n.js').then((mod) => {
    mod.setLanguage(next);
    showToast(`已切换语言：${mod.LANG_NAMES[next]}`, 'success');
    setTimeout(() => location.reload(), 300);
  });
}

function openParamsPanel() {
  window.dispatchEvent(new CustomEvent('shortcut:params'));
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

function copyLastMessage() {
  const messages = document.querySelectorAll('.message-content');
  const last = messages[messages.length - 1];
  if (last) {
    navigator.clipboard.writeText(last.textContent).then(() => {
      showToast('已复制最后一条消息', 'success');
    });
  }
}

function regenerateLast() {
  window.dispatchEvent(new CustomEvent('shortcut:regenerate'));
}

function selectPrevMessage() {
  window.dispatchEvent(new CustomEvent('shortcut:selectPrev'));
}

function selectNextMessage() {
  window.dispatchEvent(new CustomEvent('shortcut:selectNext'));
}

// ===== 工具 =====
function navigate(path) {
  location.hash = '#' + path;
}

function showToast(msg, type = 'info') {
  window.dispatchEvent(new CustomEvent('toast', { detail: { message: msg, type } }));
}

// ===== 导出 =====
export {
  DEFAULT_SHORTCUTS,
  showShortcutHelp,
  detectConflicts,
  setShortcut,
};