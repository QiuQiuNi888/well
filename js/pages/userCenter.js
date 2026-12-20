/**
 * 个人中心 — 覆盖 users / settings / auth / age / security / export / import / config /
 * batch / search / dashboard / notifications / invite-codes / blocks / account 系列接口
 * 每个接口都有完整 UI：参数表单 / 执行按钮 / 结果 JSON / 加载态 / 错误提示 / Toast
 */
import { api } from '../api.js';
import { showToast, escapeHtml, renderLoading } from '../ui.js';

// 面板定义：[标题, [[方法, 路径, body字段, 标签], ...]]
const PANELS = [
  ['账号与认证', [
    ['GET', '/auth/registration-status', '', '注册审核状态'],
    ['GET', '/auth/approval-status', '', '审批状态'],
    ['POST', '/auth/refresh', 'refresh_token', '刷新令牌'],
    ['POST', '/auth/verify-age', 'date_of_birth', '年龄验证'],
    ['POST', '/auth/redeem-clearance-key', 'key', '兑换清朗码'],
    ['GET', '/content/filter-status', '', '内容过滤状态'],
    ['DELETE', '/account', '', '注销账号'],
  ]],
  ['个人资料', [
    ['GET', '/users/:id/profile', '', '查看资料'],
    ['PUT', '/users/:id/status', 'status,detail', '设置状态'],
    ['PUT', '/users/birthday', 'birthday', '设置生日'],
    ['GET', '/users/visibility', '', '可见性设置'],
    ['GET', '/users/bubble-style', '', '气泡样式'],
    ['GET', '/users/search', '', '搜索用户'],
  ]],
  ['信誉与安全', [
    ['GET', '/users/reputation', '', '信誉分'],
    ['POST', '/users/reputation/adjust', 'user_id,delta,reason', '调整信誉分'],
    ['GET', '/security/alerts', '', '安全告警'],
    ['GET', '/security/login-history', '', '登录历史'],
  ]],
  ['黑名单与邀请码', [
    ['GET', '/blocks/list', '', '黑名单列表'],
    ['DELETE', '/blocks/:userId', '', '移出黑名单'],
    ['GET', '/invite-codes', '', '邀请码列表'],
    ['GET', '/invite-codes/:code/validate', '', '校验邀请码'],
  ]],
  ['通知与搜索', [
    ['POST', '/notifications/:id/read', '', '标记已读'],
    ['GET', '/search/advanced', '', '高级搜索'],
    ['GET', '/conversations/:id/search', '', '会话内搜索'],
    ['GET', '/dashboard/heatmap', '', '活跃热力图'],
  ]],
  ['批量操作', [
    ['POST', '/batch/characters', 'ids', '批量角色'],
    ['POST', '/batch/conversations', 'ids', '批量会话'],
    ['POST', '/conversations/:id/members/batch', 'user_ids', '批量成员'],
  ]],
  ['API 配置预设', [
    ['POST', '/config/presets', 'name,description,params', '创建预设'],
    ['DELETE', '/config/presets/:id', '', '删除预设'],
    ['POST', '/config/api/:id/test', '', '测试配置'],
  ]],
  ['数据导出导入', [
    ['GET', '/export/all', '', '导出全部'],
    ['GET', '/export/full', '', '完整导出'],
    ['GET', '/export/conversations/:id', '', '导出会话'],
    ['POST', '/import/full', 'data', '完整导入'],
    ['POST', '/import/characters', 'name,data,spec,character', '导入角色'],
  ]],
];

// 字段渲染元数据
const FIELD_META = {
  refresh_token: { type: 'text', label: 'refresh_token' },
  date_of_birth: { type: 'date', label: '出生日期' },
  key: { type: 'text', label: '清朗码' },
  status: { type: 'select', label: '状态', options: ['online', 'busy', 'away', 'offline'] },
  detail: { type: 'text', label: '状态说明' },
  birthday: { type: 'date', label: '生日' },
  user_id: { type: 'text', label: '用户 ID' },
  delta: { type: 'number', label: '信誉变化', value: 0 },
  reason: { type: 'text', label: '原因' },
  userId: { type: 'text', label: '用户 ID' },
  code: { type: 'text', label: '邀请码' },
  ids: { type: 'textarea', label: 'ID 列表(每行一个)' },
  user_ids: { type: 'textarea', label: '用户 ID 列表(每行一个)' },
  name: { type: 'text', label: '预设名称' },
  description: { type: 'text', label: '描述' },
  params: { type: 'textarea', label: '参数 JSON' },
  data: { type: 'textarea', label: '数据 JSON' },
  character: { type: 'textarea', label: '角色 JSON' },
  spec: { type: 'text', label: '规格' },
};

// 生成单个接口卡片
function apiCard(method, path, bodyFields, label, idx) {
  const fields = bodyFields ? bodyFields.split(',').filter(Boolean) : [];
  const inputsHtml = fields.map(f => {
    const meta = FIELD_META[f] || { type: 'text', label: f };
    const fid = 'f' + idx + '_' + f.replace(/[^a-z0-9]/gi, '_');
    if (meta.type === 'checkbox') {
      return `<label class="flex items-center gap-2 text-sm"><input type="checkbox" id="${fid}" data-field="${f}" /> ${escapeHtml(meta.label)}</label>`;
    }
    if (meta.type === 'select') {
      return `<div><label class="text-xs text-muted" for="${fid}">${escapeHtml(meta.label)}</label><select id="${fid}" data-field="${f}" class="input mt-1">${(meta.options || []).map(o => `<option value="${o}">${o}</option>`).join('')}</select></div>`;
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

// 页面骨架
export function UserCenterPage() {
  const tabs = PANELS.map(p => p[0]);
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">👤 个人中心</h1>
          <p class="page-subtitle">账号认证 · 资料 · 信誉安全 · 黑名单 · 通知搜索 · 批量 · 导出导入 — 全部用户接口控制台</p>
        </div>
        <div class="page-actions">
          <input type="text" id="uc-id" class="input" placeholder="用户/对象 ID" style="width:200px;" />
          <button class="btn btn-primary btn-sm" id="uc-load">应用</button>
        </div>
      </div>

      <div class="mb-4">
        <input type="text" id="uc-filter" class="input" placeholder="🔍 过滤接口（名称 / 路径 / 方法）" />
      </div>

      <div class="flex flex-wrap gap-2 mb-4" id="uc-tabs">
        ${tabs.map((t, i) => `<button class="btn btn-sm ${i === 0 ? 'btn-primary' : 'btn-ghost'}" data-tab="${i}">${escapeHtml(t)}</button>`).join('')}
      </div>

      <div id="uc-body">${renderLoading('加载接口面板…')}</div>
    </div>`;
}

export async function mountUserCenter() {
  const bodyEl = document.querySelector('#uc-body');
  const tabsEl = document.querySelector('#uc-tabs');
  const filterEl = document.querySelector('#uc-filter');
  const idEl = document.querySelector('#uc-id');
  if (!bodyEl) return;

  let activeTab = 0;
  const fromUrl = new URLSearchParams(location.hash.split('?')[1] || '');
  const id0 = fromUrl.get('id') || localStorage.getItem('yhc_active_user') || '';
  if (idEl && id0) idEl.value = id0;

  function resolvePath(p) {
    let out = p;
    const id = (idEl && idEl.value.trim()) || '';
    // 需要 ID 的路径
    if (/:id|:userId|:code/.test(p)) {
      if (!id) return null;
      out = out.replace(/:id/g, id).replace(/:userId/g, id).replace(/:code/g, id);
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
          showToast('请先填写 ID', 'warning');
          idEl?.focus();
          return;
        }

        const body = {};
        bodyFields.forEach(f => {
          const el = card.querySelector('[data-field="' + f + '"]');
          if (!el) return;
          if (el.type === 'checkbox') { body[f] = el.checked; return; }
          if (el.type === 'number') { body[f] = Number(el.value || 0); return; }
          if (['ids', 'user_ids'].includes(f)) { body[f] = el.value.split('\n').map(s => s.trim()).filter(Boolean); return; }
          if (['data', 'character', 'params'].includes(f)) {
            try { body[f] = JSON.parse(el.value); } catch { body[f] = el.value; }
            return;
          }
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

  document.querySelector('#uc-load')?.addEventListener('click', () => {
    const v = idEl.value.trim();
    if (v) localStorage.setItem('yhc_active_user', v);
    showToast(v ? 'ID 已应用' : 'ID 已清空', 'success');
    renderPanel();
  });

  renderPanel();
}
