/**
 * 角色工坊 — 覆盖 characters / character-drafts / scenes / relationships / timelines /
 * worldview-nodes / proactive / character-states / trpg 系列接口
 * 每个接口都有完整 UI：参数表单 / 执行按钮 / 结果 JSON / 加载态 / 错误提示 / Toast
 */
import { api } from '../api.js';
import { showToast, escapeHtml, renderLoading } from '../ui.js';

// 面板定义：[标题, [[方法, 路径, body字段, 标签], ...]]
const PANELS = [
  ['角色基础', [
    ['POST', '/characters/:id/clone', '', '克隆角色'],
    ['POST', '/characters/:id/favorite', '', '收藏角色'],
    ['POST', '/characters/:id/like', '', '点赞角色'],
    ['POST', '/characters/:id/review', 'rating,content', '发表评价'],
    ['GET', '/characters/:id/versions', '', '版本历史'],
    ['POST', '/characters/:id/rollback/:ver', '', '回滚版本'],
    ['GET', '/characters/:id/model-info', '', '模型信息'],
    ['PUT', '/characters/:id/binding', 'bound_api_config_id,bound_model,bound_params', '绑定模型'],
    ['POST', '/admin/characters/:id/autorate', '', '自动评级'],
    ['POST', '/batch/characters', 'ids', '批量操作'],
    ['POST', '/import/characters', 'name,data,spec,character', '导入角色'],
  ]],
  ['草稿与版本', [
    ['GET', '/character-drafts', '', '草稿列表'],
    ['DELETE', '/character-drafts/:id', '', '删除草稿'],
    ['POST', '/character-drafts/:id/publish', '', '发布草稿'],
  ]],
  ['心情与成长', [
    ['PUT', '/characters/:id/mood', 'intensity,note', '设置心情'],
    ['POST', '/characters/:id/mood/log', 'intensity,note', '记录心情'],
    ['GET', '/characters/:id/growth', '', '成长树'],
    ['POST', '/characters/:id/growth/earn', 'amount,reason', '赚取成长值'],
    ['GET', '/characters/:id/voice', '', '语音配置'],
    ['PUT', '/characters/:id/portraits', 'portraits', '立绘管理'],
    ['PUT', '/characters/:id/proactive', 'enabled,interval_hours,messages', '主动对话'],
    ['GET', '/proactive/due', '', '待发主动消息'],
    ['POST', '/proactive/:characterId/sent', '', '标记已发送'],
  ]],
  ['状态与关系', [
    ['GET', '/conversations/:id/character-states', '', '角色状态列表'],
    ['PUT', '/conversations/:id/character-states/:cid', 'mood,emotion,energy,health_status,inventory,buffs', '更新状态'],
    ['GET', '/conversations/:id/character-states/:cid/history', '', '状态历史'],
    ['POST', '/conversations/:id/character-states/:cid/reset', '', '重置状态'],
    ['GET', '/conversations/:id/relationships', '', '会话关系'],
    ['GET', '/relationships/graph', '', '关系图谱'],
  ]],
  ['时间线与世界观', [
    ['POST', '/timelines', 'name,description', '创建时间线'],
    ['DELETE', '/timelines/:id', '', '删除时间线'],
    ['POST', '/timelines/:id/events', 'title,time_label,description,color,linked_to,sort_order', '添加事件'],
    ['DELETE', '/timeline-events/:id', '', '删除事件'],
    ['POST', '/worldview-nodes', 'title,content,icon,parent_id,root_id,sort_order', '创建世界观节点'],
    ['DELETE', '/worldview-nodes/:id', '', '删除节点'],
  ]],
  ['跑团 TRPG', [
    ['GET', '/trpg/characters', '', '跑团角色列表'],
    ['GET', '/trpg/:id', '', '跑团角色详情'],
    ['POST', '/trpg/:id/check', 'stat,difficulty', '属性检定'],
    ['POST', '/trpg/:id/damage', 'amount', '造成伤害'],
  ]],
];

// 字段渲染元数据
const FIELD_META = {
  rating: { type: 'select', label: '评分', options: ['1', '2', '3', '4', '5'] },
  content: { type: 'textarea', label: '评价内容' },
  bound_api_config_id: { type: 'text', label: 'API 配置 ID' },
  bound_model: { type: 'text', label: '模型名' },
  bound_params: { type: 'textarea', label: '模型参数 JSON' },
  ids: { type: 'textarea', label: 'ID 列表(每行一个)' },
  name: { type: 'text', label: '名称' },
  data: { type: 'textarea', label: '数据 JSON' },
  spec: { type: 'text', label: '规格' },
  character: { type: 'textarea', label: '角色 JSON' },
  intensity: { type: 'select', label: '强度', options: ['1', '2', '3', '4', '5'] },
  note: { type: 'text', label: '备注' },
  amount: { type: 'number', label: '数值', value: 10 },
  reason: { type: 'text', label: '原因' },
  enabled: { type: 'checkbox', label: '启用' },
  interval_hours: { type: 'number', label: '间隔(小时)', value: 24 },
  messages: { type: 'textarea', label: '主动消息模板(每行一条)' },
  portraits: { type: 'textarea', label: '立绘 JSON 数组' },
  mood: { type: 'text', label: '心情' },
  emotion: { type: 'text', label: '情绪' },
  energy: { type: 'number', label: '精力', value: 100 },
  health_status: { type: 'text', label: '健康状态' },
  inventory: { type: 'textarea', label: '背包 JSON' },
  buffs: { type: 'text', label: '增益(逗号分隔)' },
  title: { type: 'text', label: '标题' },
  description: { type: 'textarea', label: '描述' },
  time_label: { type: 'text', label: '时间标签' },
  color: { type: 'text', label: '颜色(#hex)' },
  linked_to: { type: 'text', label: '关联 ID' },
  sort_order: { type: 'number', label: '排序', value: 0 },
  content_wv: { type: 'textarea', label: '内容' },
  icon: { type: 'text', label: '图标' },
  parent_id: { type: 'text', label: '父节点 ID' },
  root_id: { type: 'text', label: '根节点 ID' },
  stat: { type: 'select', label: '属性', options: ['strength', 'agility', 'intelligence', 'constitution', 'charisma', 'luck'] },
  difficulty: { type: 'select', label: '难度', options: ['简单', '普通', '困难', '史诗'] },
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
export function CharStudioPage() {
  const tabs = PANELS.map(p => p[0]);
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">🎭 角色工坊</h1>
          <p class="page-subtitle">克隆 · 版本 · 心情成长 · 状态关系 · 时间线世界观 · 跑团 — 全部角色接口可视化控制台</p>
        </div>
        <div class="page-actions">
          <input type="text" id="cs-cid" class="input" placeholder="角色 ID (cid)" style="width:200px;" />
          <input type="text" id="cs-conv" class="input" placeholder="会话 ID" style="width:200px;" />
          <button class="btn btn-primary btn-sm" id="cs-load">应用</button>
        </div>
      </div>

      <div class="mb-4">
        <input type="text" id="cs-filter" class="input" placeholder="🔍 过滤接口（名称 / 路径 / 方法）" />
      </div>

      <div class="flex flex-wrap gap-2 mb-4" id="cs-tabs">
        ${tabs.map((t, i) => `<button class="btn btn-sm ${i === 0 ? 'btn-primary' : 'btn-ghost'}" data-tab="${i}">${escapeHtml(t)}</button>`).join('')}
      </div>

      <div id="cs-body">${renderLoading('加载接口面板…')}</div>
    </div>`;
}

export async function mountCharStudio() {
  const bodyEl = document.querySelector('#cs-body');
  const tabsEl = document.querySelector('#cs-tabs');
  const filterEl = document.querySelector('#cs-filter');
  const cidEl = document.querySelector('#cs-cid');
  const convEl = document.querySelector('#cs-conv');
  if (!bodyEl) return;

  let activeTab = 0;
  const fromUrl = new URLSearchParams(location.hash.split('?')[1] || '');
  const cid0 = fromUrl.get('cid') || localStorage.getItem('yhc_active_char') || '';
  const conv0 = fromUrl.get('conv') || localStorage.getItem('yhc_active_conv') || '';
  if (cidEl && cid0) cidEl.value = cid0;
  if (convEl && conv0) convEl.value = conv0;

  // 占位符替换
  function resolvePath(p) {
    let out = p;
    const cid = (cidEl && cidEl.value.trim()) || '';
    const conv = (convEl && convEl.value.trim()) || '';
    if (p.includes(':id') && !cid) return null;
    if (p.includes('/conversations/:id') && !conv) return null;
    // 会话路径优先用会话 ID
    if (p.includes('/conversations/:id')) out = out.replace(/:id/g, conv);
    else if (p.includes('/characters/:id') || p.includes('/character-drafts/:id') || p.includes('/trpg/:id')) out = out.replace(/:id/g, cid);
    else out = out.replace(/:id/g, cid || conv);
    out = out.replace(/:cid/g, cid).replace(/:ver/g, '__VER__').replace(/:wid/g, '__WID__').replace(/:characterId/g, cid);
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
          showToast('请先填写角色 ID / 会话 ID', 'warning');
          (path.includes('/conversations') ? convEl : cidEl)?.focus();
          return;
        }

        const body = {};
        bodyFields.forEach(f => {
          const el = card.querySelector('[data-field="' + f + '"]');
          if (!el) return;
          if (el.type === 'checkbox') { body[f] = el.checked; return; }
          if (el.type === 'number') { body[f] = Number(el.value || 0); return; }
          if (f === 'ids' || f === 'messages') { body[f] = el.value.split('\n').map(s => s.trim()).filter(Boolean); return; }
          if (['data', 'character', 'portraits', 'inventory', 'bound_params'].includes(f)) {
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

  document.querySelector('#cs-load')?.addEventListener('click', () => {
    const c = cidEl.value.trim(), v = convEl.value.trim();
    if (c) localStorage.setItem('yhc_active_char', c);
    if (v) localStorage.setItem('yhc_active_conv', v);
    showToast('ID 已应用', 'success');
    renderPanel();
  });

  renderPanel();
}
