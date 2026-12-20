/**
 * AI 工具箱 - Token 估算 / Prompt 预览 / 对话搜索 / 主题 / 健康检查 / 热力图
 * 覆盖 11 个未覆盖接口
 */
import { api } from '../api.js';
import { showToast, escapeHtml } from '../ui.js';

export function AiToolsPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">🤖 AI 工具箱</h1>
          <p class="page-subtitle">Token 估算 · Prompt 预览 · 全局搜索 · 主题管理 · 健康检查</p>
        </div>
      </div>
      <div class="grid grid-2">
        <div class="card"><div class="card-header"><div class="card-title">🔢 Token 估算</div></div><div class="card-body">
          <textarea id="ai-est-text" class="input" rows="5" placeholder="粘贴文本估算 Token 数"></textarea>
          <div class="form-actions"><button class="btn btn-primary" id="ai-est-btn">估算</button></div>
          <div id="ai-est-out" class="mt-3"></div>
        </div></div>
        <div class="card"><div class="card-header"><div class="card-title">👁 Prompt 预览</div></div><div class="card-body">
          <input id="ai-pv-cid" class="input" placeholder="角色 ID" />
          <input id="ai-pv-conid" class="input mt-2" placeholder="对话 ID（可选）" />
          <div class="form-actions"><button class="btn btn-primary" id="ai-pv-btn">生成预览</button></div>
          <pre id="ai-pv-out" class="mt-3" style="max-height:260px;overflow:auto;background:var(--bg-2);padding:10px;border-radius:8px;font-size:12px;"></pre>
        </div></div>
        <div class="card"><div class="card-header"><div class="card-title">🔍 全局高级搜索</div></div><div class="card-body">
          <div class="flex gap-2">
            <input id="ai-search-q" class="input flex-1" placeholder="关键词" />
            <select id="ai-search-type" class="input"><option value="">全部类型</option><option value="character">角色</option><option value="conversation">对话</option><option value="message">消息</option><option value="worldbook">世界书</option></select>
            <button class="btn btn-primary" id="ai-search-btn">搜索</button>
          </div>
          <div id="ai-search-out" class="mt-3"></div>
        </div></div>
        <div class="card"><div class="card-header"><div class="card-title">🎨 主题管理</div></div><div class="card-body">
          <div class="flex gap-2">
            <input id="ai-theme-name" class="input flex-1" placeholder="主题名称" />
            <button class="btn btn-primary" id="ai-theme-add">保存主题</button>
          </div>
          <div id="ai-theme-out" class="mt-3"></div>
        </div></div>
        <div class="card"><div class="card-header"><div class="card-title">💬 对话内搜索</div></div><div class="card-body">
          <div class="flex gap-2">
            <input id="ai-cs-cid" class="input" placeholder="对话 ID" />
            <input id="ai-cs-q" class="input flex-1" placeholder="搜索词" />
            <button class="btn btn-primary" id="ai-cs-btn">搜索</button>
          </div>
          <div id="ai-cs-out" class="mt-3"></div>
        </div></div>
        <div class="card"><div class="card-header"><div class="card-title">👤 用户搜索</div></div><div class="card-body">
          <div class="flex gap-2">
            <input id="ai-us-q" class="input flex-1" placeholder="用户名/昵称" />
            <button class="btn btn-primary" id="ai-us-btn">搜索</button>
          </div>
          <div id="ai-us-out" class="mt-3"></div>
        </div></div>
        <div class="card"><div class="card-header"><div class="card-title">📊 使用热力图</div></div><div class="card-body">
          <button class="btn btn-primary" id="ai-hm-btn">加载热力图</button>
          <div id="ai-hm-out" class="mt-3"></div>
        </div></div>
        <div class="card"><div class="card-header"><div class="card-title">🩺 健康检查</div></div><div class="card-body">
          <button class="btn btn-primary" id="ai-hp-btn">运行检查</button>
          <div id="ai-hp-out" class="mt-3"></div>
        </div></div>
      </div>
    </div>
  `;
}

export async function mountAiTools() {
  const $ = id => document.getElementById(id);
  const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };

  // 1. Token 估算
  $('ai-est-btn')?.addEventListener('click', async () => {
    const text = $('ai-est-text').value.trim();
    if (!text) return showToast('请输入文本', 'warning');
    try {
      const d = await api.post('/ai/estimate-tokens', { text });
      set('ai-est-out', '<div class="card" style="background:var(--bg-2)"><div class="card-body"><div class="text-bold">Token 估算结果</div><div class="mt-2">' + escapeHtml(JSON.stringify(d)) + '</div></div></div>');
      showToast('估算完成', 'success');
    } catch (e) { showToast(e.message || '估算失败', 'error'); }
  });

  // 2. Prompt 预览
  $('ai-pv-btn')?.addEventListener('click', async () => {
    const cid = $('ai-pv-cid').value.trim();
    if (!cid) return showToast('请输入角色 ID', 'warning');
    try {
      const body = { character_id: cid };
      const conid = $('ai-pv-conid').value.trim();
      if (conid) body.conversation_id = conid;
      const d = await api.post('/ai/preview', body);
      set('ai-pv-out', typeof d === 'string' ? d : JSON.stringify(d, null, 2));
      showToast('预览已生成', 'success');
    } catch (e) { showToast(e.message || '预览失败', 'error'); }
  });

  // 3. 全局高级搜索
  $('ai-search-btn')?.addEventListener('click', async () => {
    const q = $('ai-search-q').value.trim();
    const type = $('ai-search-type').value;
    if (!q) return showToast('请输入关键词', 'warning');
    try {
      let path = '/search/advanced?q=' + encodeURIComponent(q);
      if (type) path += '&type=' + encodeURIComponent(type);
      const d = await api.get(path);
      const items = d.items || d.list || (Array.isArray(d) ? d : []);
      set('ai-search-out', items.length ? items.map((it, i) => '<div class="list-item" style="animation:listStagger 0.3s ' + (i*0.03) + 's both"><div class="text-bold">' + escapeHtml(it.title || it.name || it.id || '') + '</div><div class="text-sm text-muted">' + escapeHtml(it.type || it.description || '') + '</div></div>').join('') : '<div class="text-muted">无结果</div>');
      showToast('找到 ' + items.length + ' 条', 'success');
    } catch (e) { showToast(e.message || '搜索失败', 'error'); }
  });

  // 4. 主题保存
  $('ai-theme-add')?.addEventListener('click', async () => {
    const name = $('ai-theme-name').value.trim();
    if (!name) return showToast('请输入主题名称', 'warning');
    try {
      const d = await api.post('/themes', { name });
      showToast('主题已保存', 'success');
      $('ai-theme-name').value = '';
      loadThemes();
    } catch (e) { showToast(e.message || '保存失败', 'error'); }
  });

  async function loadThemes() {
    try {
      const d = await api.get('/themes');
      const items = d.themes || (Array.isArray(d) ? d : []);
      set('ai-theme-out', items.length ? items.map((t, i) => '<div class="list-item" style="animation:listStagger 0.3s ' + (i*0.03) + 's both"><div class="flex items-center justify-between"><div class="text-bold">' + escapeHtml(t.name || t.id || '') + '</div><button class="btn btn-sm btn-danger" data-del="' + escapeHtml(t.id || '') + '">删除</button></div></div>').join('') : '<div class="text-muted">暂无主题</div>');
      document.querySelectorAll('#ai-theme-out [data-del]').forEach(b => b.addEventListener('click', async () => {
        try { await api.del('/themes/' + b.dataset.del); showToast('已删除', 'success'); loadThemes(); }
        catch (e) { showToast(e.message || '删除失败', 'error'); }
      }));
    } catch { set('ai-theme-out', '<div class="text-muted">加载失败</div>'); }
  }

  // 5. 对话内搜索
  $('ai-cs-btn')?.addEventListener('click', async () => {
    const cid = $('ai-cs-cid').value.trim();
    const q = $('ai-cs-q').value.trim();
    if (!cid || !q) return showToast('请填写对话 ID 和搜索词', 'warning');
    try {
      const d = await api.get('/conversations/' + encodeURIComponent(cid) + '/search?q=' + encodeURIComponent(q));
      const items = d.items || d.list || (Array.isArray(d) ? d : []);
      set('ai-cs-out', items.length ? items.map((m, i) => '<div class="list-item" style="animation:listStagger 0.3s ' + (i*0.03) + 's both"><div class="text-sm">' + escapeHtml(m.content || '') + '</div></div>').join('') : '<div class="text-muted">无结果</div>');
      showToast('找到 ' + items.length + ' 条', 'success');
    } catch (e) { showToast(e.message || '搜索失败', 'error'); }
  });

  // 6. 用户搜索
  $('ai-us-btn')?.addEventListener('click', async () => {
    const q = $('ai-us-q').value.trim();
    if (!q) return showToast('请输入关键词', 'warning');
    try {
      const d = await api.get('/users/search?q=' + encodeURIComponent(q));
      const items = d.items || d.list || (Array.isArray(d) ? d : []);
      set('ai-us-out', items.length ? items.map((u, i) => '<div class="list-item" style="animation:listStagger 0.3s ' + (i*0.03) + 's both"><div class="flex items-center justify-between"><div class="text-bold">' + escapeHtml(u.nickname || u.username || u.id || '') + '</div></div></div>').join('') : '<div class="text-muted">无结果</div>');
      showToast('找到 ' + items.length + ' 人', 'success');
    } catch (e) { showToast(e.message || '搜索失败', 'error'); }
  });

  // 7. 热力图
  $('ai-hm-btn')?.addEventListener('click', async () => {
    try {
      const d = await api.get('/dashboard/heatmap');
      set('ai-hm-out', '<pre style="background:var(--bg-2);padding:10px;border-radius:8px;font-size:12px;overflow:auto">' + escapeHtml(JSON.stringify(d, null, 2)) + '</pre>');
      showToast('热力图数据已加载', 'success');
    } catch (e) { showToast(e.message || '加载失败', 'error'); }
  });

  // 8. 健康检查
  $('ai-hp-btn')?.addEventListener('click', async () => {
    try {
      const d = await api.get('/health');
      const ok = d.ok !== false;
      set('ai-hp-out', '<div class="card" style="background:' + (ok ? 'var(--success-bg)' : 'var(--danger-bg)') + '"><div class="card-body"><div class="text-bold">' + (ok ? '✅ 服务正常' : '❌ 服务异常') + '</div><div class="mt-2" style="font-size:12px">' + escapeHtml(JSON.stringify(d)) + '</div></div></div>');
      showToast(ok ? '健康检查通过' : '健康检查异常', ok ? 'success' : 'error');
    } catch (e) { showToast(e.message || '检查失败', 'error'); }
  });

  // 初始加载
  loadThemes();
}
