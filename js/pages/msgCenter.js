/**
 * 消息中心 — 覆盖 messages / quick-replies / scheduled-messages / stickers / reminders 系列接口
 * 消息操作（编辑历史/回复/转发/置顶/表情回应/收藏/待办/提醒/戳一戳/悄悄话/重新生成）
 * 图片语音消息、上下文定位、快捷回复、定时消息、表情包、提醒
 * 每个接口都有完整 UI：参数表单 / 执行按钮 / 结果 JSON / 加载态 / 错误提示 / Toast
 */
import { api } from '../api.js';
import { showToast, escapeHtml, renderLoading } from '../ui.js';

// 面板定义：[标题, [[方法, 路径, body字段, 标签], ...]]
const PANELS = [
  ['消息操作', [
    ['GET', '/conversations/:id/messages/around/:mid', '', '上下文定位'],
    ['GET', '/conversations/:id/messages/dates', '', '消息日期'],
    ['GET', '/messages/:id/edit-history', '', '编辑历史'],
    ['POST', '/messages/:id/reply', 'content', '回复消息'],
    ['POST', '/messages/:id/forward', 'to_conversation_id', '转发消息'],
    ['POST', '/messages/:id/pin', '', '置顶消息'],
    ['POST', '/messages/:id/react', 'emoji', '表情回应'],
    ['POST', '/messages/:id/bookmark', 'note', '收藏消息'],
    ['GET', '/messages/bookmarks', '', '收藏列表'],
    ['POST', '/messages/:id/todo', 'done', '标记待办'],
    ['POST', '/messages/:id/remind', 'minutes', '消息提醒'],
    ['POST', '/messages/:id/poke', '', '戳一戳'],
    ['POST', '/messages/:id/inner-thought', '', '内心独白'],
    ['POST', '/messages/:id/regenerate', '', '重新生成'],
    ['DELETE', '/messages/:id', '', '删除消息'],
  ]],
  ['富媒体消息', [
    ['POST', '/conversations/:id/messages/image', 'url,caption', '发送图片'],
    ['POST', '/conversations/:id/messages/voice', 'duration,audio_url', '发送语音'],
    ['POST', '/conversations/:id/messages/whisper', 'content,target_id', '悄悄话'],
  ]],
  ['快捷回复', [
    ['DELETE', '/quick-replies/:id', '', '删除快捷回复'],
  ]],
  ['定时消息', [
    ['PUT', '/scheduled-messages/:id', 'content,send_at', '修改定时消息'],
  ]],
  ['表情包与提醒', [
    ['DELETE', '/stickers/:id', '', '删除表情包'],
    ['DELETE', '/reminders/:id', '', '删除提醒'],
  ]],
];

const FIELD_META = {
  content: { type: 'textarea', label: '内容' },
  to_conversation_id: { type: 'text', label: '目标对话 ID' },
  emoji: { type: 'text', label: '表情', value: '👍' },
  note: { type: 'text', label: '备注' },
  minutes: { type: 'number', label: '提醒分钟数', value: 10 },
  done: { type: 'checkbox', label: '已完成' },
  url: { type: 'text', label: '图片 URL' },
  caption: { type: 'text', label: '图片说明' },
  duration: { type: 'number', label: '时长(秒)', value: 5 },
  audio_url: { type: 'text', label: '语音 URL' },
  target_id: { type: 'text', label: '悄悄话对象 ID' },
  send_at: { type: 'text', label: '发送时间' },
};

function apiCard(method, path, bodyFields, label, idx) {
  const fields = bodyFields ? bodyFields.split(',').filter(Boolean) : [];
  const inputsHtml = fields.map(f => {
    const meta = FIELD_META[f] || { type: 'text', label: f };
    const fid = 'f' + idx + '_' + f.replace(/[^a-z0-9]/gi, '_');
    if (meta.type === 'checkbox') {
      return `<label class="flex items-center gap-2 text-sm"><input type="checkbox" id="${fid}" data-field="${f}" /> ${escapeHtml(meta.label)}</label>`;
    }
    if (meta.type === 'textarea') {
      return `<div><label class="text-xs text-muted" for="${fid}">${escapeHtml(meta.label)}</label><textarea id="${fid}" data-field="${f}" class="input mt-1" rows="2" placeholder="${escapeHtml(meta.label)}"></textarea></div>`;
    }
    return `<div><label class="text-xs text-muted" for="${fid}">${escapeHtml(meta.label)}</label><input type="${meta.type || 'text'}" id="${fid}" data-field="${f}" class="input mt-1" value="${meta.value !== undefined ? meta.value : ''}" placeholder="${escapeHtml(meta.label)}" /></div>`;
  }).join('');

  const cid = 'card' + idx;
  const badgeCls = method === 'GET' ? 'badge-info' : method === 'DELETE' ? 'badge-danger' : 'badge-primary';
  return `
    <div class="card" id="${cid}" style="display:flex;flex-direction:column;">
      <div class="card-header flex items-center justify-between" style="gap:8px;">
        <div class="flex items-center gap-2">
          <span class="badge ${badgeCls}">${method}</span>
          <span class="text-bold text-sm">${escapeHtml(label)}</span>
        </div>
        <code class="text-xs text-muted" style="word-break:break-all;">${escapeHtml(path)}</code>
      </div>
      <div class="card-body" style="flex:1;display:flex;flex-direction:column;gap:8px;">
        ${fields.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;">${inputsHtml}</div>` : '<div class="text-muted text-sm">无需参数</div>'}
        <div class="flex gap-2">
          <button class="btn btn-primary btn-sm api-run" data-cid="${cid}" data-method="${method}" data-path="${escapeHtml(path)}" data-body="${escapeHtml(bodyFields || '')}">执行</button>
          <button class="btn btn-ghost btn-sm api-copy" data-path="${escapeHtml(path)}">复制</button>
        </div>
        <div class="api-result" style="display:none;"></div>
      </div>
    </div>`;
}

export function MsgCenterPage() {
  const tabs = PANELS.map(p => p[0]);
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">💬 消息中心</h1>
          <p class="page-subtitle">消息操作 · 富媒体 · 快捷回复 · 定时消息 · 表情包 · 提醒 — 全部消息接口控制台</p>
        </div>
        <div class="page-actions">
          <input type="text" id="mc-cid" class="input" placeholder="对话 ID" style="width:180px;" />
          <input type="text" id="mc-mid" class="input" placeholder="消息 ID" style="width:180px;" />
          <button class="btn btn-primary btn-sm" id="mc-load">应用</button>
        </div>
      </div>

      <div class="mb-4">
        <input type="text" id="mc-filter" class="input" placeholder="🔍 过滤接口（名称 / 路径 / 方法）" />
      </div>

      <div class="flex flex-wrap gap-2 mb-4" id="mc-tabs">
        ${tabs.map((t, i) => `<button class="btn btn-sm ${i === 0 ? 'btn-primary' : 'btn-ghost'}" data-tab="${i}">${escapeHtml(t)}</button>`).join('')}
      </div>

      <div id="mc-body">${renderLoading('加载接口面板…')}</div>
    </div>`;
}

export async function mountMsgCenter() {
  const bodyEl = document.querySelector('#mc-body');
  const tabsEl = document.querySelector('#mc-tabs');
  const filterEl = document.querySelector('#mc-filter');
  const cidEl = document.querySelector('#mc-cid');
  const midEl = document.querySelector('#mc-mid');
  if (!bodyEl) return;

  let activeTab = 0;
  const fromUrl = new URLSearchParams(location.hash.split('?')[1] || '');
  const c0 = fromUrl.get('cid') || localStorage.getItem('yhc_msg_cid') || '';
  const m0 = fromUrl.get('mid') || localStorage.getItem('yhc_msg_mid') || '';
  if (cidEl && c0) cidEl.value = c0;
  if (midEl && m0) midEl.value = m0;

  function resolvePath(p) {
    let out = p;
    const cid = (cidEl && cidEl.value.trim()) || '';
    const mid = (midEl && midEl.value.trim()) || '';
    if (/\/:id\//.test(p) || /\/:mid/.test(p)) {
      // 消息类路径：:id 是消息 ID
      if (/:id/.test(p) && !mid) return null;
      out = out.replace(/:mid/g, mid);
    }
    if (/:id/.test(out)) {
      const id = mid || cid;
      if (!id) return null;
      out = out.replace(/:id/g, id);
    }
    if (/:cid/.test(out)) {
      if (!cid) return null;
      out = out.replace(/:cid/g, cid);
    }
    return out;
  }

  function renderPanel() {
    const panel = PANELS[activeTab];
    const cards = panel[1].map(([m, p, b, l], i) => apiCard(m, p, b, l, activeTab * 100 + i)).join('');
    bodyEl.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:14px;">${cards}</div>`;
    bindCards();
  }

  function label_of(p) {
    for (const panel of PANELS) for (const row of panel[1]) if (row[1] === p) return row[3];
    return p;
  }

  function bindCards() {
    bodyEl.querySelectorAll('.api-run').forEach(btn => {
      btn.addEventListener('click', async () => {
        const card = document.getElementById(btn.dataset.cid);
        const method = btn.dataset.method;
        const path = btn.dataset.path;
        const bodyFields = btn.dataset.body ? btn.dataset.body.split(',').filter(Boolean) : [];
        const resultEl = card.querySelector('.api-result');

        const finalPath = resolvePath(path);
        if (!finalPath) {
          showToast('请先填写对话 ID / 消息 ID', 'warning');
          (path.includes(':mid') || /messages\/:id/.test(path) ? midEl : cidEl)?.focus();
          return;
        }

        const body = {};
        bodyFields.forEach(f => {
          const el = card.querySelector('[data-field="' + f + '"]');
          if (!el) return;
          if (el.type === 'checkbox') { body[f] = el.checked; return; }
          if (el.type === 'number') { body[f] = Number(el.value || 0); return; }
          body[f] = el.value;
        });

        btn.disabled = true;
        btn.textContent = '执行中…';
        resultEl.style.display = 'block';
        resultEl.innerHTML = renderLoading('请求中…');

        try {
          let data;
          if (method === 'GET') data = await api.get(finalPath);
          else if (method === 'POST') data = await api.post(finalPath, Object.keys(body).length ? body : undefined);
          else if (method === 'PUT') data = await api.put(finalPath, body);
          else if (method === 'DELETE') data = await api.del(finalPath);
          else data = await api.patch(finalPath, body);

          resultEl.innerHTML = '<pre class="text-xs" style="max-height:260px;overflow:auto;background:var(--bg-2,#f6f7f9);padding:10px;border-radius:8px;margin:0;white-space:pre-wrap;word-break:break-all;">' + escapeHtml(JSON.stringify(data, null, 2)) + '</pre>';
          showToast('✅ ' + label_of(path), 'success');
        } catch (e) {
          resultEl.innerHTML = '<div class="text-danger text-sm">❌ ' + escapeHtml(e.message || String(e)) + '</div>';
          showToast('失败: ' + (e.message || e), 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = '执行';
        }
      });
    });

    bodyEl.querySelectorAll('.api-copy').forEach(btn => {
      btn.addEventListener('click', () => {
        navigator.clipboard && navigator.clipboard.writeText(btn.dataset.path);
        showToast('已复制路径', 'info');
      });
    });
  }

  tabsEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    activeTab = Number(btn.dataset.tab);
    tabsEl.querySelectorAll('button').forEach(b => b.classList.remove('btn-primary'));
    btn.classList.add('btn-primary');
    renderPanel();
  });

  filterEl.addEventListener('input', () => {
    const q = filterEl.value.trim().toLowerCase();
    bodyEl.querySelectorAll('.card').forEach(card => {
      const text = card.textContent.toLowerCase();
      card.style.display = (!q || text.includes(q)) ? '' : 'none';
    });
  });

  document.querySelector('#mc-load')?.addEventListener('click', () => {
    const c = cidEl.value.trim(), m = midEl.value.trim();
    if (c) localStorage.setItem('yhc_msg_cid', c);
    if (m) localStorage.setItem('yhc_msg_mid', m);
    showToast('ID 已应用', 'success');
    renderPanel();
  });

  renderPanel();
}
