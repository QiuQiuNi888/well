/**
 * 运营后台 — 覆盖 admin / appeals / moderation 系列接口
 * 管理员列表、申诉处理、备份管理、角色自动评级、功能开关、内容审核扫描
 * 每个接口都有完整 UI：参数表单 / 执行按钮 / 结果 JSON / 加载态 / 错误提示 / Toast
 */
import { api } from '../api.js';
import { showToast, escapeHtml, renderLoading } from '../ui.js';

// 面板定义：[标题, [[方法, 路径, body字段, 标签], ...]]
const PANELS = [
  ['管理员', [
    ['GET', '/admin/admins', '', '管理员列表'],
  ]],
  ['申诉处理', [
    ['GET', '/admin/appeals', '', '申诉列表'],
    ['PUT', '/admin/appeals/:id', 'reply', '回复申诉'],
    ['POST', '/appeals', 'content', '提交申诉'],
    ['GET', '/appeals/my', '', '我的申诉'],
  ]],
  ['备份管理', [
    ['GET', '/admin/backups', '', '备份列表'],
    ['DELETE', '/admin/backups/:id', '', '删除备份'],
  ]],
  ['角色评级与开关', [
    ['POST', '/admin/characters/:id/autorate', '', '自动评级'],
    ['PUT', '/admin/features/:key', 'enabled,description,rollout_percent,whitelist', '功能开关'],
  ]],
  ['内容审核', [
    ['POST', '/admin/moderation/scan', 'text', '审核扫描'],
  ]],
];

const FIELD_META = {
  reply: { type: 'textarea', label: '回复内容' },
  content: { type: 'textarea', label: '申诉内容' },
  text: { type: 'textarea', label: '待审核文本' },
  enabled: { type: 'checkbox', label: '启用' },
  description: { type: 'text', label: '描述' },
  rollout_percent: { type: 'number', label: '灰度百分比', value: 100 },
  whitelist: { type: 'textarea', label: '白名单(每行一个)' },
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

export function AdminOpsPage() {
  const tabs = PANELS.map(p => p[0]);
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">🛡 运营后台</h1>
          <p class="page-subtitle">管理员 · 申诉 · 备份 · 评级 · 功能开关 · 内容审核 — 全部运营接口控制台</p>
        </div>
        <div class="page-actions">
          <input type="text" id="ao-id" class="input" placeholder="对象 ID" style="width:200px;" />
          <button class="btn btn-primary btn-sm" id="ao-load">应用</button>
        </div>
      </div>

      <div class="mb-4">
        <input type="text" id="ao-filter" class="input" placeholder="🔍 过滤接口（名称 / 路径 / 方法）" />
      </div>

      <div class="flex flex-wrap gap-2 mb-4" id="ao-tabs">
        ${tabs.map((t, i) => `<button class="btn btn-sm ${i === 0 ? 'btn-primary' : 'btn-ghost'}" data-tab="${i}">${escapeHtml(t)}</button>`).join('')}
      </div>

      <div id="ao-body">${renderLoading('加载接口面板…')}</div>
    </div>`;
}

export async function mountAdminOps() {
  const bodyEl = document.querySelector('#ao-body');
  const tabsEl = document.querySelector('#ao-tabs');
  const filterEl = document.querySelector('#ao-filter');
  const idEl = document.querySelector('#ao-id');
  if (!bodyEl) return;

  let activeTab = 0;
  const fromUrl = new URLSearchParams(location.hash.split('?')[1] || '');
  const id0 = fromUrl.get('id') || localStorage.getItem('yhc_active_admin_id') || '';
  if (idEl && id0) idEl.value = id0;

  function resolvePath(p) {
    let out = p;
    const id = (idEl && idEl.value.trim()) || '';
    if (/:id|:key/.test(p)) {
      if (!id) return null;
      out = out.replace(/:id/g, id).replace(/:key/g, id);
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
          showToast('请先填写对象 ID', 'warning');
          idEl?.focus();
          return;
        }

        const body = {};
        bodyFields.forEach(f => {
          const el = card.querySelector('[data-field="' + f + '"]');
          if (!el) return;
          if (el.type === 'checkbox') { body[f] = el.checked; return; }
          if (el.type === 'number') { body[f] = Number(el.value || 0); return; }
          if (f === 'whitelist') { body[f] = el.value.split('\n').map(s => s.trim()).filter(Boolean); return; }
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

  document.querySelector('#ao-load')?.addEventListener('click', () => {
    const v = idEl.value.trim();
    if (v) localStorage.setItem('yhc_active_admin_id', v);
    showToast(v ? 'ID 已应用' : 'ID 已清空', 'success');
    renderPanel();
  });

  renderPanel();
}
