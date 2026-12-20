/**
 * 对话操作台 — 覆盖 conversations / votes / tasks / notices / albums / mutes 系列接口
 * 每个接口都有完整 UI：参数表单 / 执行按钮 / 结果 JSON / 加载态 / 错误提示 / Toast
 */
import { api } from '../api.js';
import { showToast, escapeHtml, renderLoading } from '../ui.js';

// 面板定义：[标题, [[方法, 路径, body字段, 标签], ...]]
const PANELS = [
  ['剧情与世界观', [
    ['GET', '/conversations/:id/story', '', '剧情状态'],
    ['PUT', '/conversations/:id/story', 'enabled,chapter,plot_state', '配置剧情'],
    ['POST', '/conversations/:id/story/advance', 'event,choice', '推进剧情'],
    ['POST', '/conversations/:id/story/check', 'difficulty,modifier', '剧情检定'],
    ['GET', '/conversations/:id/scene/history', '', '场景历史'],
    ['PUT', '/conversations/:id/scene', 'location,time_of_day,weather,atmosphere,description,plot_stage,present_characters', '设置场景'],
    ['PUT', '/conversations/:id/world-state', 'story_time,weather,weather_note', '世界状态'],
    ['GET', '/conversations/:id/worldbooks', '', '关联世界书'],
    ['POST', '/conversations/:id/worldbooks', 'worldbook_id', '挂载世界书'],
    ['DELETE', '/conversations/:id/worldbooks/:wid', '', '卸载世界书'],
    ['PUT', '/conversations/:id/host', 'host_character_id', '设置主持人'],
  ]],
  ['成员管理', [
    ['GET', '/conversations/:id/members', '', '成员列表'],
    ['POST', '/conversations/:id/members', 'user_id', '邀请成员'],
    ['POST', '/conversations/:id/members/batch', 'user_ids', '批量邀请'],
    ['PUT', '/conversations/:id/members/:mid', 'role,nickname_in_chat,notification_level,is_muted', '成员设置'],
    ['POST', '/conversations/:id/members/:mid/transfer', '', '转让群主'],
    ['POST', '/conversations/:id/leave', '', '退出群聊'],
    ['GET', '/conversations/:id/mutes', '', '禁言列表'],
    ['POST', '/conversations/:id/mutes', 'duration_minutes', '禁言成员'],
    ['DELETE', '/mutes/:id', '', '解除禁言'],
    ['GET', '/conversations/:id/online', '', '在线成员'],
  ]],
  ['投票 / 任务 / 公告', [
    ['GET', '/conversations/:id/votes', '', '投票列表'],
    ['POST', '/conversations/:id/votes', 'options,duration_hours', '发起投票'],
    ['POST', '/votes/:id/ballot', 'option_index', '投票'],
    ['DELETE', '/votes/:id', '', '删除投票'],
    ['GET', '/conversations/:id/tasks', '', '任务列表'],
    ['POST', '/conversations/:id/tasks', 'title,description,reward', '创建任务'],
    ['PUT', '/tasks/:id', 'title,description,progress,status', '更新任务'],
    ['DELETE', '/tasks/:id', '', '删除任务'],
    ['GET', '/conversations/:id/notices', '', '公告列表'],
    ['POST', '/conversations/:id/notices', 'title,content,pinned', '发布公告'],
    ['DELETE', '/notices/:id', '', '删除公告'],
    ['GET', '/conversations/:id/albums', '', '相册'],
    ['POST', '/conversations/:id/albums', 'url,caption', '上传相册'],
    ['DELETE', '/albums/:id', '', '删除相片'],
  ]],
  ['消息增强', [
    ['GET', '/conversations/:id/messages/around/:mid', '', '消息上下文'],
    ['GET', '/conversations/:id/messages/dates', '', '消息日期'],
    ['GET', '/conversations/:id/pinned-messages', '', '置顶消息'],
    ['POST', '/conversations/:id/pin', '', '置顶会话'],
    ['POST', '/conversations/:id/archive', '', '归档会话'],
    ['POST', '/conversations/:id/mute', '', '静音会话'],
    ['POST', '/conversations/:id/messages/image', 'url,caption', '图片消息'],
    ['POST', '/conversations/:id/messages/voice', 'audio_url,duration', '语音消息'],
    ['POST', '/conversations/:id/messages/whisper', 'content,target_id', '悄悄话'],
    ['GET', '/conversations/:id/search', '', '会话搜索'],
    ['GET', '/conversations/:id/draft', '', '读取草稿'],
    ['PUT', '/conversations/:id/draft', 'content', '保存草稿'],
  ]],
  ['AI 与数据', [
    ['POST', '/conversations/:id/ai-reply/stop', '', '停止生成'],
    ['GET', '/conversations/:id/ai-status', '', 'AI 状态'],
    ['POST', '/conversations/:id/summarize', 'message_count', '生成摘要'],
    ['POST', '/conversations/:id/memory', 'content,importance', '写入记忆'],
    ['POST', '/conversations/:id/memories', 'memories', '批量记忆'],
    ['GET', '/conversations/:id/memory-graph', '', '记忆图谱'],
    ['GET', '/conversations/:id/stats', '', '群统计'],
    ['GET', '/conversations/:id/levels', '', '等级'],
    ['POST', '/conversations/:id/levels/earn', 'amount', '赚取经验'],
    ['GET', '/conversations/:id/relationships', '', '关系网'],
    ['POST', '/conversations/:id/settings/reset', '', '重置设置'],
    ['GET', '/conversations/:id/background', '', '读取背景'],
    ['PUT', '/conversations/:id/background', 'type,opacity', '设置背景'],
    ['PUT', '/conversations/:id/bgm', 'url,volume,enabled', '设置 BGM'],
    ['GET', '/export/conversations/:id', '', '导出会话'],
  ]],
];

// 字段渲染元数据
const FIELD_META = {
  enabled: { type: 'checkbox', label: '启用剧情' },
  chapter: { type: 'number', label: '章节', value: 1 },
  plot_state: { type: 'textarea', label: '剧情状态 JSON' },
  event: { type: 'text', label: '剧情事件' },
  choice: { type: 'text', label: '玩家选择' },
  difficulty: { type: 'select', label: '难度', options: ['简单', '普通', '困难', '史诗'] },
  modifier: { type: 'number', label: '修正值', value: 0 },
  location: { type: 'text', label: '地点' },
  time_of_day: { type: 'select', label: '时间', options: ['清晨', '上午', '正午', '下午', '黄昏', '夜晚', '深夜'] },
  weather: { type: 'select', label: '天气', options: ['clear', 'rain', 'snow', 'storm', 'fog', 'wind'] },
  atmosphere: { type: 'text', label: '氛围' },
  description: { type: 'textarea', label: '描述' },
  plot_stage: { type: 'text', label: '剧情阶段' },
  present_characters: { type: 'text', label: '在场角色(逗号分隔)' },
  story_time: { type: 'text', label: '故事时间' },
  weather_note: { type: 'text', label: '天气备注' },
  worldbook_id: { type: 'text', label: '世界书 ID' },
  host_character_id: { type: 'text', label: '主持人角色 ID' },
  user_id: { type: 'text', label: '用户 ID' },
  user_ids: { type: 'textarea', label: '用户 ID 列表(每行一个)' },
  role: { type: 'select', label: '身份', options: ['owner', 'admin', 'member'] },
  nickname_in_chat: { type: 'text', label: '群内昵称' },
  notification_level: { type: 'select', label: '通知等级', options: ['all', 'mention', 'none'] },
  is_muted: { type: 'checkbox', label: '禁言' },
  duration_minutes: { type: 'number', label: '禁言时长(分钟)', value: 60 },
  options: { type: 'textarea', label: '选项(每行一个)' },
  duration_hours: { type: 'number', label: '持续小时', value: 24 },
  option_index: { type: 'number', label: '选项序号', value: 0 },
  title: { type: 'text', label: '标题' },
  content: { type: 'textarea', label: '内容' },
  reward: { type: 'text', label: '奖励' },
  progress: { type: 'number', label: '进度(%)', value: 0 },
  status: { type: 'select', label: '状态', options: ['todo', 'doing', 'done'] },
  pinned: { type: 'checkbox', label: '置顶' },
  url: { type: 'text', label: '图片 URL' },
  caption: { type: 'text', label: '图片说明' },
  audio_url: { type: 'text', label: '音频 URL' },
  duration: { type: 'number', label: '时长(秒)', value: 0 },
  target_id: { type: 'text', label: '目标成员 ID' },
  amount: { type: 'number', label: '经验值', value: 10 },
  importance: { type: 'select', label: '重要度', options: ['low', 'normal', 'high'] },
  memories: { type: 'textarea', label: '记忆(JSON 数组)' },
  message_count: { type: 'number', label: '消息条数', value: 20 },
  type: { type: 'select', label: '背景类型', options: ['none', 'gradient', 'image', 'color'] },
  opacity: { type: 'number', label: '透明度', value: 100 },
  volume: { type: 'number', label: '音量', value: 80 },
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
export function ChatOpsPage() {
  const tabs = PANELS.map(p => p[0]);
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">💬 对话操作台</h1>
          <p class="page-subtitle">剧情 · 成员 · 投票任务公告 · 消息增强 · AI 数据 — 全部对话接口可视化控制台</p>
        </div>
        <div class="page-actions">
          <input type="text" id="chatops-cid" class="input" placeholder="会话 ID (cid)" style="width:220px;" />
          <button class="btn btn-primary btn-sm" id="chatops-load">应用</button>
        </div>
      </div>

      <div class="mb-4">
        <input type="text" id="chatops-filter" class="input" placeholder="🔍 过滤接口（名称 / 路径 / 方法）" />
      </div>

      <div class="flex flex-wrap gap-2 mb-4" id="chatops-tabs">
        ${tabs.map((t, i) => `<button class="btn btn-sm ${i === 0 ? 'btn-primary' : 'btn-ghost'}" data-tab="${i}">${escapeHtml(t)}</button>`).join('')}
      </div>

      <div id="chatops-body">${renderLoading('加载接口面板…')}</div>
    </div>`;
}

export async function mountChatOps() {
  const bodyEl = document.querySelector('#chatops-body');
  const tabsEl = document.querySelector('#chatops-tabs');
  const filterEl = document.querySelector('#chatops-filter');
  const cidEl = document.querySelector('#chatops-cid');
  if (!bodyEl) return;

  let activeTab = 0;
  // 从 URL 参数或 localStorage 恢复会话 ID
  const fromUrl = new URLSearchParams(location.hash.split('?')[1] || '').get('cid');
  const cid0 = fromUrl || localStorage.getItem('yhc_active_conv') || '';
  if (cidEl && cid0) cidEl.value = cid0;

  // 把 :id / :cid 占位符替换成当前会话 ID
  function resolvePath(p) {
    const cid = (cidEl && cidEl.value.trim()) || '';
    if (!cid) return null;
    return p.replace(/:id/g, cid).replace(/:cid/g, cid).replace(/:mid/g, '__MID__').replace(/:wid/g, '__WID__');
  }

  function renderPanel() {
    const panel = PANELS[activeTab];
    const cards = panel[1].map(([m, p, b, l], i) => apiCard(m, p, b, l, activeTab * 100 + i)).join('');
    bodyEl.innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:14px;">${cards}</div>`;
    bindCards();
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
          showToast('请先填写会话 ID', 'warning');
          cidEl?.focus();
          return;
        }

        // 收集 body 字段
        const body = {};
        bodyFields.forEach(f => {
          const el = card.querySelector('[data-field="' + f + '"]');
          if (!el) return;
          if (el.type === 'checkbox') { body[f] = el.checked; return; }
          if (el.type === 'number') { body[f] = Number(el.value || 0); return; }
          if (f === 'options' || f === 'user_ids') { body[f] = el.value.split('\n').map(s => s.trim()).filter(Boolean); return; }
          if (f === 'memories' || f === 'plot_state') {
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

          const json = JSON.stringify(data, null, 2);
          resultEl.innerHTML = '<pre class="text-xs" style="max-height:260px;overflow:auto;background:var(--bg-2,#f6f7f9);padding:10px;border-radius:8px;margin:0;white-space:pre-wrap;word-break:break-all;">' + escapeHtml(json) + '</pre>';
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

  // 从路径反查标签（用于 Toast 文案）
  function label_of(p) {
    for (const panel of PANELS) {
      for (const row of panel[1]) if (row[1] === p) return row[3];
    }
    return p;
  }

  // Tab 切换
  tabsEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    activeTab = Number(btn.dataset.tab);
    tabsEl.querySelectorAll('button').forEach(b => b.classList.remove('btn-primary'));
    btn.classList.add('btn-primary');
    renderPanel();
  });

  // 过滤
  filterEl.addEventListener('input', () => {
    const q = filterEl.value.trim().toLowerCase();
    bodyEl.querySelectorAll('.card').forEach(card => {
      const text = card.textContent.toLowerCase();
      card.style.display = (!q || text.includes(q)) ? '' : 'none';
    });
  });

  // 应用会话 ID
  document.querySelector('#chatops-load')?.addEventListener('click', () => {
    const v = cidEl.value.trim();
    if (v) localStorage.setItem('yhc_active_conv', v);
    showToast(v ? '会话 ID 已应用' : '会话 ID 已清空', 'success');
    renderPanel();
  });

  renderPanel();
}
