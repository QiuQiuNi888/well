/**
 * 可复用 UI 组件
 */

import { escapeHtml, escapeAttr, formatTime, renderAvatar, renderTags, formatNumber } from './ui.js';

// ========== 角色卡片 ==========
export function characterCard(char) {
  const tags = char.tags ? (typeof char.tags === 'string' ? JSON.parse(char.tags || '[]') : char.tags) : [];
  return `
    <div class="char-card card-clickable" data-char-id="${escapeAttr(char.id)}" onclick="location.hash='/characters/${escapeAttr(char.id)}'">
      <div class="char-card-cover">
        ${char.cover_image ? `<img src="${escapeAttr(char.cover_image)}" alt="${escapeAttr(char.name)}" loading="lazy">` : ''}
      </div>
      <div class="char-card-info">
        <div class="flex items-center gap-3" style="margin-top:-24px">
          <div class="char-card-avatar">
            ${char.avatar
              ? `<div class="avatar avatar-lg"><img src="${escapeAttr(char.avatar)}" alt="${escapeAttr(char.name)}"></div>`
              : `<div class="avatar avatar-lg">${escapeHtml((char.name || '?').charAt(0))}</div>`}
          </div>
          <div style="flex:1;min-width:0">
            <div class="flex items-center gap-2">
              <div class="char-card-name">${escapeHtml(char.name)}</div>
              ${char.is_featured ? '<span class="badge badge-primary">精选</span>' : ''}
              ${char.visibility === 'public' ? '' : `<span class="badge badge-neutral">${char.visibility === 'private' ? '私密' : '链接'}</span>`}
            </div>
          </div>
        </div>
        <div class="char-card-desc" style="margin-top:var(--space-2)">${escapeHtml(char.description || '暂无描述')}</div>
        <div class="char-card-tags">
          ${renderTags(tags.slice(0, 4))}
          ${tags.length > 4 ? `<span class="tag">+${tags.length - 4}</span>` : ''}
        </div>
      </div>
      <div class="char-card-stats">
        <span>💬 ${formatNumber(char.message_count || 0)}</span>
        <span>❤️ ${formatNumber(char.like_count || 0)}</span>
        <span>👁 ${formatNumber(char.view_count || 0)}</span>
        <span class="ml-auto text-xs">${formatTime(char.updated_at)}</span>
      </div>
    </div>
  `;
}

// ========== 会话列表项 ==========
export function conversationItem(conv, active = false) {
  const lastMsg = conv.last_message || {};
  return `
    <div class="flex items-center gap-3 p-3 ${active ? '' : ''}" style="border-radius:var(--radius-md);cursor:pointer;background:${active ? 'var(--accent-primary-muted)' : 'transparent'};transition:background var(--transition-fast)" data-conv-id="${escapeAttr(conv.id)}" onmouseover="this.style.background='var(--bg-tertiary)'" onmouseout="this.style.background='${active ? 'var(--accent-primary-muted)' : 'transparent'}'">
      ${conv.character_avatar
        ? `<div class="avatar avatar-md"><img src="${escapeAttr(conv.character_avatar)}" alt="${escapeAttr(conv.character_name)}"></div>`
        : `<div class="avatar avatar-md">${escapeHtml((conv.character_name || '?').charAt(0))}</div>`}
      <div style="flex:1;min-width:0">
        <div class="flex items-center justify-between gap-2">
          <span class="text-bold text-ellipsis">${escapeHtml(conv.character_name || '未知角色')}</span>
          <span class="text-xs text-faint flex-shrink-0">${formatTime(conv.updated_at)}</span>
        </div>
        <div class="flex items-center justify-between gap-2 mt-1">
          <span class="text-sm text-muted text-ellipsis">${escapeHtml(lastMsg.content || '开始新的对话')}</span>
          ${conv.unread_count > 0 ? `<span class="badge badge-primary flex-shrink-0">${conv.unread_count > 99 ? '99+' : conv.unread_count}</span>` : ''}
        </div>
      </div>
    </div>
  `;
}

// ========== 消息气泡 ==========
export function messageBubble(msg, isOwn) {
  const time = formatTime(msg.created_at);
  if (msg.type === 'system') {
    return `<div class="text-center py-2"><span class="text-xs text-faint">${escapeHtml(msg.content)}</span></div>`;
  }
  return `
    <div class="flex ${isOwn ? 'justify-end' : 'justify-start'} mb-4" data-msg-id="${escapeAttr(msg.id)}">
      <div style="max-width:75%;display:flex;gap:var(--space-2);flex-direction:${isOwn ? 'row-reverse' : 'row'}">
        ${renderAvatar(msg.sender, 'sm')}
        <div>
          <div style="background:${isOwn ? 'var(--accent-primary)' : 'var(--bg-card)'};color:${isOwn ? '#fff' : 'var(--text-primary)'};padding:var(--space-3) var(--space-4);border-radius:var(--radius-lg);border:${isOwn ? 'none' : '1px solid var(--border)'};line-height:1.6;word-break:break-word">
            ${escapeHtml(msg.content)}
          </div>
          <div class="text-xs text-faint mt-1" style="text-align:${isOwn ? 'right' : 'left'}">${time}</div>
        </div>
      </div>
    </div>
  `;
}

// ========== 通知项 ==========
export function notificationItem(n) {
  const icons = { system: '⚙️', moderation: '🛡️', friend: '👥', worldbook: '📖', ai: '🤖' };
  return `
    <div class="flex items-start gap-3 p-4" style="border-bottom:1px solid var(--border);${n.is_read ? 'opacity:0.6' : ''}" data-notif-id="${escapeAttr(n.id)}">
      <span style="font-size:var(--font-lg);margin-top:2px">${icons[n.type] || '🔔'}</span>
      <div style="flex:1;min-width:0">
        <div class="text-bold">${escapeHtml(n.title)}</div>
        <div class="text-sm text-muted mt-1">${escapeHtml(n.content || '')}</div>
        <div class="text-xs text-faint mt-1">${formatTime(n.created_at)}</div>
      </div>
      ${n.is_read ? '' : '<div style="width:8px;height:8px;border-radius:50%;background:var(--accent-primary);flex-shrink:0;margin-top:6px"></div>'}
    </div>
  `;
}

// ========== 好友项 ==========
export function friendItem(friend) {
  return `
    <div class="flex items-center gap-3 p-3" style="border-bottom:1px solid var(--border)" data-friend-id="${escapeAttr(friend.id)}">
      ${renderAvatar(friend, 'md')}
      <div style="flex:1;min-width:0">
        <div class="text-bold text-ellipsis">${escapeHtml(friend.nickname || friend.username)}</div>
        <div class="text-sm text-faint">${escapeHtml(friend.status || '在线')}</div>
      </div>
      <button class="btn btn-sm btn-secondary">发消息</button>
    </div>
  `;
}

// ========== 世界线索引项 ==========
export function worldbookEntryItem(entry) {
  const priorityColors = { low: 'var(--text-tertiary)', medium: 'var(--info)', high: 'var(--warning)', critical: 'var(--danger)' };
  return `
    <div class="card mb-3" data-entry-id="${escapeAttr(entry.id)}">
      <div class="card-body">
        <div class="flex items-center justify-between gap-2 mb-2">
          <div class="flex items-center gap-2">
            <span class="text-bold">${escapeHtml(entry.keyword || entry.title || '未命名')}</span>
            <span class="badge badge-${entry.is_active ? 'success' : 'neutral'}">${entry.is_active ? '激活' : '停用'}</span>
          </div>
          <span class="text-xs" style="color:${priorityColors[entry.priority] || 'var(--text-tertiary)'}">${entry.priority || 'medium'}</span>
        </div>
        ${entry.content ? `<div class="text-sm text-muted text-clamp-2">${escapeHtml(entry.content)}</div>` : ''}
        <div class="flex items-center gap-2 mt-2">
          ${entry.trigger_count ? `<span class="text-xs text-faint">触发 ${entry.trigger_count} 次</span>` : ''}
          ${entry.last_triggered_at ? `<span class="text-xs text-faint">· ${formatTime(entry.last_triggered_at)}</span>` : ''}
        </div>
      </div>
    </div>
  `;
}

// ========== 分页 ==========
export function pagination(current, total, onPage) {
  const pages = [];
  const start = Math.max(1, current - 2);
  const end = Math.min(total, current + 2);
  if (start > 1) pages.push(`<button class="page-btn" data-page="1">1</button>`, start > 2 ? '<span class="text-faint">…</span>' : '');
  for (let i = start; i <= end; i++) {
    pages.push(`<button class="page-btn ${i === current ? 'active' : ''}" data-page="${i}">${i}</button>`);
  }
  if (end < total) pages.push(end < total - 1 ? '<span class="text-faint">…</span>' : '', `<button class="page-btn" data-page="${total}">${total}</button>`);
  return `
    <div class="pagination">
      <button class="page-btn" data-page="${current - 1}" ${current <= 1 ? 'disabled' : ''}>‹</button>
      ${pages.join('')}
      <button class="page-btn" data-page="${current + 1}" ${current >= total ? 'disabled' : ''}>›</button>
    </div>
  `;
}

// ========== 标签选择器 ==========
export function tagSelector(id, selected = []) {
  return `
    <div id="${id}" class="flex flex-wrap gap-2" data-selected='${JSON.stringify(selected)}'>
      ${selected.map(t => `<span class="tag tag-clickable" data-tag="${escapeAttr(t)}" onclick="this.remove()">${escapeHtml(t)} ×</span>`).join('')}
    </div>
  `;
}

// ========== 确认对话框 ==========
export function confirmDialog(message) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="max-width:400px">
        <div class="modal-body">
          <p style="color:var(--text-secondary)">${escapeHtml(message)}</p>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" data-cancel>取消</button>
          <button class="btn btn-danger" data-confirm>确认</button>
        </div>
      </div>
    `;
    overlay.addEventListener('click', e => {
      if (e.target === overlay || e.target.hasAttribute('data-cancel')) { overlay.remove(); resolve(false); }
      if (e.target.hasAttribute('data-confirm')) { overlay.remove(); resolve(true); }
    });
    document.getElementById('modal-root')?.appendChild(overlay);
  });
}
