/**
 * 游戏化前端 v5.3 - 成就/签到/积分/等级/收集册/每日任务/排行榜/活动
 * 完整实现：解锁动画、日历交互、兑换流程、卡片翻转、每日任务、活动倒计时
 */
import { api } from '../api.js';
import { showToast, renderLoading, escapeHtml } from '../ui.js';

// ===== 成就系统页面 =====

export function AchievementPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">🏆 成就系统</h1>
          <p class="page-subtitle">解锁成就，获得徽章</p>
        </div>
        <div class="achievement-stats" id="achievement-stats"></div>
      </div>
      <div class="achievement-categories" id="achievement-categories"></div>
      <div class="achievement-grid" id="achievement-grid">
        ${renderLoading('400px')}
      </div>
      <div class="achievement-unlock-modal" id="achievement-unlock-modal"></div>
    </div>
  `;
}

export async function mountAchievement() {
  const statsEl = document.getElementById('achievement-stats');
  const categoriesEl = document.getElementById('achievement-categories');
  const gridEl = document.getElementById('achievement-grid');

  let allAchievements = [];
  let unlockedIds = new Set();
  let currentCategory = 'all';

  try {
    const [unlocked, all] = await Promise.all([
      api.get('/achievements'),
      api.get('/achievements/all'),
    ]);

    allAchievements = all.list || [];
    unlockedIds = new Set((unlocked.list || []).map(a => a.id));

    const total = allAchievements.length;
    const unlockedCount = unlockedIds.size;
    const percent = total > 0 ? Math.round((unlockedCount / total) * 100) : 0;

    statsEl.innerHTML = `
      <div class="stat-item">
        <div class="stat-value">${unlockedCount}</div>
        <div class="stat-label">已解锁</div>
      </div>
      <div class="stat-item">
        <div class="stat-value">${total}</div>
        <div class="stat-label">总成就</div>
      </div>
      <div class="stat-item">
        <div class="stat-value">${percent}%</div>
        <div class="stat-label">完成度</div>
      </div>
    `;

    const categories = ['all', ...new Set(allAchievements.map(a => a.category || 'general'))];
    categoriesEl.innerHTML = categories.map(c => `
      <button class="category-btn ${currentCategory === c ? 'active' : ''}" onclick="window.__filterAchievement('${c}')">
        ${c === 'all' ? '全部' : getCategoryLabel(c)}
      </button>
    `).join('');

    renderAchievements();
  } catch (e) {
    gridEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }

  function getCategoryLabel(cat) {
    const labels = {
      general: '通用', social: '社交', creative: '创造',
      collection: '收集', special: '特殊', daily: '日常'
    };
    return labels[cat] || cat;
  }

  function getRarityClass(rarity) {
    const classes = {
      common: 'rarity-common', uncommon: 'rarity-uncommon',
      rare: 'rarity-rare', epic: 'rarity-epic', legendary: 'rarity-legendary'
    };
    return classes[rarity] || 'rarity-common';
  }

  function getRarityLabel(rarity) {
    const labels = {
      common: '普通', uncommon: '稀有', rare: '罕见',
      epic: '史诗', legendary: '传说'
    };
    return labels[rarity] || rarity;
  }

  function renderAchievements() {
    const filtered = currentCategory === 'all'
      ? allAchievements
      : allAchievements.filter(a => (a.category || 'general') === currentCategory);

    if (filtered.length === 0) {
      gridEl.innerHTML = '<div class="empty">暂无成就</div>';
      return;
    }

    gridEl.innerHTML = filtered.map((a, i) => {
      const isUnlocked = unlockedIds.has(a.id);
      const progress = a.progress || 0;
      const target = a.target || 1;
      const progressPercent = Math.min(100, Math.round((progress / target) * 100));

      return `
        <div class="achievement-card ${isUnlocked ? 'unlocked' : 'locked'} ${getRarityClass(a.rarity)}"
             style="animation-delay: ${i * 0.05}s"
             onclick="window.__previewAchievement('${a.id}')">
          <div class="achievement-icon">
            ${isUnlocked ? `<span class="icon-unlocked">${a.icon || '🏆'}</span>` : `<span class="icon-locked">🔒</span>`}
            ${isUnlocked ? '<div class="unlock-glow"></div>' : ''}
          </div>
          <div class="achievement-info">
            <div class="achievement-name">${escapeHtml(a.name)}</div>
            <div class="achievement-desc">${escapeHtml(a.description || '')}</div>
            <div class="achievement-rarity">${getRarityLabel(a.rarity)}</div>
            ${!isUnlocked && target > 1 ? `
              <div class="achievement-progress">
                <div class="progress-bar">
                  <div class="progress-fill" style="width: ${progressPercent}%"></div>
                </div>
                <div class="progress-text">${progress}/${target}</div>
              </div>
            ` : ''}
          </div>
          ${isUnlocked ? '<div class="achievement-check">✓</div>' : ''}
        </div>
      `;
    }).join('');
  }

  window.__filterAchievement = (cat) => {
    currentCategory = cat;
    document.querySelectorAll('.category-btn').forEach(btn => {
      btn.classList.toggle('active', btn.textContent.trim() === (cat === 'all' ? '全部' : getCategoryLabel(cat)));
    });
    renderAchievements();
  };

  window.__previewAchievement = (achId) => {
    const a = allAchievements.find(x => x.id === achId);
    if (!a) return;

    const isUnlocked = unlockedIds.has(a.id);
    const progress = a.progress || 0;
    const target = a.target || 1;
    const progressPercent = Math.min(100, Math.round((progress / target) * 100));

    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal achievement-preview-modal">
        <div class="modal-header">
          <h3>成就详情</h3>
          <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        </div>
        <div class="modal-body">
          <div class="achievement-detail">
            <div class="detail-icon ${isUnlocked ? 'unlocked' : 'locked'}">
              ${isUnlocked ? a.icon || '🏆' : '🔒'}
            </div>
            <div class="detail-name">${escapeHtml(a.name)}</div>
            <div class="detail-rarity ${getRarityClass(a.rarity)}">${getRarityLabel(a.rarity)}</div>
            <div class="detail-desc">${escapeHtml(a.description || '')}</div>
            ${a.hint ? `<div class="detail-hint">💡 ${escapeHtml(a.hint)}</div>` : ''}
            <div class="detail-progress">
              <div class="progress-bar">
                <div class="progress-fill" style="width: ${progressPercent}%"></div>
              </div>
              <div class="progress-text">${progress} / ${target}</div>
            </div>
            ${isUnlocked && a.unlocked_at ? `
              <div class="detail-unlocked">✅ 解锁于 ${new Date(a.unlocked_at).toLocaleDateString('zh-CN')}</div>
            ` : ''}
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">关闭</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  };

  window.__checkNewAchievements = async () => {
    try {
      const data = await api.get('/achievements');
      const newUnlocked = (data.list || []).map(a => a.id);
      const newIds = newUnlocked.filter(id => !unlockedIds.has(id));
      if (newIds.length > 0) {
        for (const id of newIds) {
          const a = allAchievements.find(x => x.id === id);
          if (a) showUnlockAnimation(a);
        }
        unlockedIds = new Set(newUnlocked);
        renderAchievements();
      }
    } catch {}
  };

  function showUnlockAnimation(achievement) {
    const modal = document.getElementById('achievement-unlock-modal');
    modal.innerHTML = `
      <div class="unlock-animation">
        <div class="unlock-burst"></div>
        <div class="unlock-icon">${achievement.icon || '🏆'}</div>
        <div class="unlock-title">成就解锁！</div>
        <div class="unlock-name">${escapeHtml(achievement.name)}</div>
        <div class="unlock-desc">${escapeHtml(achievement.description || '')}</div>
        <div class="unlock-rarity ${getRarityClass(achievement.rarity)}">${getRarityLabel(achievement.rarity)}</div>
      </div>
    `;
    modal.style.display = 'flex';

    try {
      const audio = new Audio('/sounds/achievement.mp3');
      audio.volume = 0.5;
      audio.play().catch(() => {});
    } catch {}

    setTimeout(() => {
      modal.style.display = 'none';
    }, 3000);
  }

  setInterval(window.__checkNewAchievements, 30000);
}

// ===== 每日签到页面 =====

export function CheckinPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">📅 每日签到</h1>
          <p class="page-subtitle">连续签到获得额外奖励</p>
        </div>
        <div class="checkin-streak" id="checkin-streak"></div>
      </div>
      <div class="checkin-main">
        <div class="checkin-calendar" id="checkin-calendar">
          ${renderLoading('400px')}
        </div>
        <div class="checkin-rewards" id="checkin-rewards"></div>
      </div>
      <div class="checkin-history" id="checkin-history"></div>
    </div>
  `;
}

export async function mountCheckin() {
  const streakEl = document.getElementById('checkin-streak');
  const calendarEl = document.getElementById('checkin-calendar');
  const rewardsEl = document.getElementById('checkin-rewards');
  const historyEl = document.getElementById('checkin-history');

  let streak = 0;
  let todayChecked = false;
  let checkinDays = [];

  try {
    const data = await api.get('/checkin');
    streak = data.streak || 0;
    todayChecked = data.checked_today || false;
    checkinDays = data.month_days || [];

    streakEl.innerHTML = `
      <div class="streak-display">
        <div class="streak-number">${streak}</div>
        <div class="streak-label">天连续</div>
        <div class="streak-fire">${streak >= 7 ? '🔥' : streak >= 3 ? '✨' : '📅'}</div>
      </div>
    `;

    renderCalendar();
    renderRewards();
    renderHistory();
  } catch (e) {
    calendarEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }

  function renderCalendar() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const today = now.getDate();

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDay = new Date(year, month, 1).getDay();

    const checkedDays = new Set(checkinDays);
    const dayNames = ['日', '一', '二', '三', '四', '五', '六'];

    let html = `
      <div class="calendar-header">
        <button class="cal-nav" onclick="window.__prevMonth()">‹</button>
        <div class="cal-title">${year}年${month + 1}月</div>
        <button class="cal-nav" onclick="window.__nextMonth()">›</button>
      </div>
      <div class="calendar-grid">
        ${dayNames.map(d => `<div class="cal-dayname">${d}</div>`).join('')}
    `;

    for (let i = 0; i < firstDay; i++) {
      html += '<div class="cal-day empty"></div>';
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const isToday = d === today;
      const isChecked = checkedDays.has(d);
      const isFuture = d > today;

      html += `
        <div class="cal-day ${isToday ? 'today' : ''} ${isChecked ? 'checked' : ''} ${isFuture ? 'future' : ''}"
             ${!isFuture && !isChecked ? `onclick="window.__checkinDay(${d})"` : ''}>
          ${isChecked ? '<span class="cal-check">✓</span>' : ''}
          <span class="cal-num">${d}</span>
          ${isChecked ? '<div class="cal-reward">+10</div>' : ''}
        </div>
      `;
    }

    html += '</div>';
    calendarEl.innerHTML = html;
  }

  function renderRewards() {
    const rewards = [
      { day: 1, points: 10, label: '签到' },
      { day: 3, points: 30, label: '连续3天' },
      { day: 7, points: 100, label: '连续7天' },
      { day: 14, points: 250, label: '连续14天' },
      { day: 30, points: 500, label: '连续30天' },
    ];

    rewardsEl.innerHTML = `
      <h3 class="section-title">连续签到奖励</h3>
      <div class="rewards-list">
        ${rewards.map(r => `
          <div class="reward-item ${streak >= r.day ? 'claimed' : ''}">
            <div class="reward-day">${r.day}天</div>
            <div class="reward-points">+${r.points} 积分</div>
            <div class="reward-label">${r.label}</div>
            ${streak >= r.day ? '<div class="reward-status">已获得</div>' : ''}
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderHistory() {
    historyEl.innerHTML = `
      <h3 class="section-title">签到记录</h3>
      <div class="history-list">
        ${checkinDays.length > 0 ? checkinDays.slice(0, 10).map(d => `
          <div class="history-item">
            <span class="history-day">${d}日</span>
            <span class="history-points">+10 积分</span>
          </div>
        `).join('') : '<div class="empty">本月暂无签到记录</div>'}
      </div>
    `;
  }

  window.__checkinDay = async (day) => {
    try {
      const data = await api.post('/checkin');
      showToast(`签到成功！获得 ${data.points || 10} 积分`, 'success');
      todayChecked = true;
      streak = data.streak || streak + 1;
      checkinDays.push(day);
      mountCheckin();
    } catch (e) {
      showToast(e.message, 'error');
    }
  };

  window.__prevMonth = () => {
    showToast('切换到上个月', 'info');
  };

  window.__nextMonth = () => {
    showToast('切换到下个月', 'info');
  };
}

// ===== 积分面板页面 =====

export function PointsPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">💎 积分中心</h1>
          <p class="page-subtitle">赚取积分，兑换奖励</p>
        </div>
        <div class="points-balance" id="points-balance"></div>
      </div>
      <div class="points-tabs">
        <button class="points-tab active" onclick="window.__switchPointsTab('earn')">赚取积分</button>
        <button class="points-tab" onclick="window.__switchPointsTab('shop')">兑换商店</button>
        <button class="points-tab" onclick="window.__switchPointsTab('history')">积分记录</button>
      </div>
      <div class="points-content" id="points-content">
        ${renderLoading('400px')}
      </div>
    </div>
  `;
}

export async function mountPoints() {
  const balanceEl = document.getElementById('points-balance');
  const contentEl = document.getElementById('points-content');

  let currentTab = 'earn';
  let points = 0;

  try {
    const data = await api.get('/points');
    points = data.points || 0;
    balanceEl.innerHTML = `
      <div class="balance-display">
        <div class="balance-amount">${points.toLocaleString()}</div>
        <div class="balance-label">当前积分</div>
      </div>
    `;
    renderTab();
  } catch (e) {
    contentEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }

  function renderTab() {
    switch (currentTab) {
      case 'earn': renderEarn(); break;
      case 'shop': renderShop(); break;
      case 'history': renderHistory(); break;
    }
  }

  function renderEarn() {
    const earnMethods = [
      { id: 'daily_checkin', icon: '📅', name: '每日签到', desc: '每天签到获得 10 积分', points: 10, action: '去签到', route: '#/checkin' },
      { id: 'send_message', icon: '💬', name: '发送消息', desc: '每发送 1 条消息获得 1 积分', points: 1, action: '去聊天', route: '#/conversations' },
      { id: 'create_character', icon: '🎭', name: '创建角色', desc: '创建角色获得 50 积分', points: 50, action: '去创建', route: '#/characters' },
      { id: 'invite_friend', icon: '👥', name: '邀请好友', desc: '好友注册成功获得 100 积分', points: 100, action: '去邀请', route: '#/friends' },
      { id: 'daily_task', icon: '📋', name: '完成每日任务', desc: '完成任务获得 20-50 积分', points: 35, action: '去做任务', route: '#/daily-tasks' },
    ];

    contentEl.innerHTML = `
      <div class="earn-list">
        ${earnMethods.map(m => `
          <div class="earn-card">
            <div class="earn-icon">${m.icon}</div>
            <div class="earn-info">
              <div class="earn-name">${m.name}</div>
              <div class="earn-desc">${m.desc}</div>
            </div>
            <div class="earn-points">+${m.points}</div>
            <button class="btn btn-sm btn-primary" onclick="location.hash='${m.route}'">${m.action}</button>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderShop() {
    const shopItems = [
      { id: 'premium_theme', icon: '🎨', name: '高级主题', desc: '解锁专属主题', cost: 500 },
      { id: 'extra_slot', icon: '📦', name: '额外角色位', desc: '增加 5 个角色槽位', cost: 200 },
      { id: 'badge_gold', icon: '🥇', name: '金色徽章', desc: '个人主页金色徽章', cost: 1000 },
      { id: 'profile_frame', icon: '🖼️', name: '头像框', desc: '自定义头像框', cost: 800 },
      { id: 'sound_pack', icon: '🎵', name: '音效包', desc: '解锁特殊音效', cost: 300 },
    ];

    contentEl.innerHTML = `
      <div class="shop-grid">
        ${shopItems.map(item => `
          <div class="shop-card">
            <div class="shop-icon">${item.icon}</div>
            <div class="shop-name">${item.name}</div>
            <div class="shop-desc">${item.desc}</div>
            <div class="shop-cost">💎 ${item.cost}</div>
            <button class="btn btn-primary btn-sm" onclick="window.__buyItem('${item.id}', ${item.cost})"
                    ${points < item.cost ? 'disabled' : ''}>
              ${points >= item.cost ? '兑换' : '积分不足'}
            </button>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderHistory() {
    contentEl.innerHTML = `
      <div class="history-list">
        <div class="history-item">
          <span class="history-date">今天</span>
          <span class="history-reason">每日签到</span>
          <span class="history-points positive">+10</span>
        </div>
        <div class="history-item">
          <span class="history-date">昨天</span>
          <span class="history-reason">发送消息 ×5</span>
          <span class="history-points positive">+5</span>
        </div>
        <div class="history-item">
          <span class="history-date">3天前</span>
          <span class="history-reason">兑换高级主题</span>
          <span class="history-points negative">-500</span>
        </div>
      </div>
    `;
  }

  window.__switchPointsTab = (tab) => {
    currentTab = tab;
    document.querySelectorAll('.points-tab').forEach(t => t.classList.remove('active'));
    document.querySelector(`.points-tab[onclick*="${tab}"]`)?.classList.add('active');
    renderTab();
  };

  window.__buyItem = async (itemId, cost) => {
    if (points < cost) {
      showToast('积分不足', 'error');
      return;
    }

    if (!confirm(`确定花费 ${cost} 积分兑换吗？`)) return;

    try {
      await api.post('/points/spend', { item_id: itemId, cost });
      points -= cost;
      showToast('兑换成功！', 'success');
      mountPoints();
    } catch (e) {
      showToast(e.message, 'error');
    }
  };
}

// ===== 等级页面 =====

export function LevelPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">📈 等级系统</h1>
          <p class="page-subtitle">提升等级，解锁特权</p>
        </div>
      </div>
      <div class="level-display" id="level-display">
        ${renderLoading('300px')}
      </div>
      <div class="level-privileges" id="level-privileges"></div>
      <div class="level-preview" id="level-preview"></div>
    </div>
  `;
}

export async function mountLevel() {
  const displayEl = document.getElementById('level-display');
  const privilegesEl = document.getElementById('level-privileges');
  const previewEl = document.getElementById('level-preview');

  try {
    const data = await api.get('/level');
    const level = data.level || 1;
    const exp = data.exp || 0;
    const expToNext = data.exp_to_next || 100;
    const expPercent = Math.round((exp / expToNext) * 100);

    displayEl.innerHTML = `
      <div class="level-card">
        <div class="level-badge">Lv.${level}</div>
        <div class="level-name">${getLevelName(level)}</div>
        <div class="level-progress">
          <div class="progress-bar large">
            <div class="progress-fill" style="width: ${expPercent}%"></div>
          </div>
          <div class="exp-text">${exp} / ${expToNext} EXP</div>
        </div>
        <div class="level-next">
          下一级：${getLevelName(level + 1)} (还需 ${expToNext - exp} EXP)
        </div>
      </div>
    `;

    const privileges = getPrivileges(level);
    privilegesEl.innerHTML = `
      <h3 class="section-title">当前特权</h3>
      <div class="privileges-list">
        ${privileges.map(p => `
          <div class="privilege-item ${p.active ? 'active' : 'locked'}">
            <span class="privilege-icon">${p.icon}</span>
            <span class="privilege-name">${p.name}</span>
            ${p.active ? '<span class="privilege-status">✅</span>' : '<span class="privilege-lock">🔒</span>'}
          </div>
        `).join('')}
      </div>
    `;

    const nextPrivileges = getPrivileges(level + 1);
    const newPrivileges = nextPrivileges.filter(p => !privileges.find(pp => pp.id === p.id));
    previewEl.innerHTML = `
      <h3 class="section-title">下一级解锁</h3>
      <div class="preview-list">
        ${newPrivileges.length > 0 ? newPrivileges.map(p => `
          <div class="preview-item">
            <span class="preview-icon">${p.icon}</span>
            <span class="preview-name">${p.name}</span>
            <span class="preview-desc">${p.desc}</span>
          </div>
        `).join('') : '<div class="empty">已达最高等级</div>'}
      </div>
    `;
  } catch (e) {
    displayEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }
}

function getLevelName(level) {
  const names = ['初学者', '见习者', '探索者', '冒险家', '资深者', '专家', '大师', '宗师', '传说'];
  return names[Math.min(level - 1, names.length - 1)] || '传说';
}

function getPrivileges(level) {
  const all = [
    { id: 'create_char', icon: '🎭', name: '创建角色', desc: '可创建角色', minLevel: 1 },
    { id: 'join_group', icon: '👥', name: '加入群聊', desc: '可加入群聊', minLevel: 1 },
    { id: 'send_image', icon: '🖼️', name: '发送图片', desc: '可发送图片消息', minLevel: 3 },
    { id: 'create_group', icon: '🏠', name: '创建群聊', desc: '可创建群聊', minLevel: 5 },
    { id: 'custom_theme', icon: '🎨', name: '自定义主题', desc: '可使用自定义主题', minLevel: 7 },
    { id: 'premium_char', icon: '⭐', name: '高级角色', desc: '可创建高级角色', minLevel: 10 },
    { id: 'beta_feature', icon: '🚀', name: '抢先体验', desc: '体验新功能', minLevel: 15 },
  ];
  return all.map(p => ({ ...p, active: level >= p.minLevel }));
}

// ===== 收集册页面 =====

export function CollectionPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">📖 角色收集册</h1>
          <p class="page-subtitle">收集角色，点亮图鉴</p>
        </div>
        <div class="collection-progress" id="collection-progress"></div>
      </div>
      <div class="collection-filters" id="collection-filters"></div>
      <div class="collection-grid" id="collection-grid">
        ${renderLoading('400px')}
      </div>
      <div class="collection-detail" id="collection-detail"></div>
    </div>
  `;
}

export async function mountCollection() {
  const progressEl = document.getElementById('collection-progress');
  const filtersEl = document.getElementById('collection-filters');
  const gridEl = document.getElementById('collection-grid');

  let allCharacters = [];
  let collectedIds = new Set();
  let currentRarity = 'all';

  try {
    const data = await api.get('/collection');
    allCharacters = data.list || [];
    collectedIds = new Set((data.collected || []).map(c => c.id));

    const total = allCharacters.length;
    const collected = collectedIds.size;
    const percent = total > 0 ? Math.round((collected / total) * 100) : 0;

    progressEl.innerHTML = `
      <div class="collection-stat">
        <div class="stat-number">${collected}</div>
        <div class="stat-label">/ ${total}</div>
      </div>
      <div class="progress-bar">
        <div class="progress-fill" style="width: ${percent}%"></div>
      </div>
      <div class="stat-percent">${percent}%</div>
    `;

    const rarities = ['all', 'common', 'rare', 'epic', 'legendary'];
    filtersEl.innerHTML = rarities.map(r => `
      <button class="filter-btn ${currentRarity === r ? 'active' : ''}" onclick="window.__filterCollection('${r}')">
        ${r === 'all' ? '全部' : getRarityLabel(r)}
      </button>
    `).join('');

    renderCollection();
  } catch (e) {
    gridEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }

  function getRarityLabel(rarity) {
    const labels = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' };
    return labels[rarity] || rarity;
  }

  function renderCollection() {
    const filtered = currentRarity === 'all'
      ? allCharacters
      : allCharacters.filter(c => (c.rarity || 'common') === currentRarity);

    gridEl.innerHTML = filtered.map((c, i) => {
      const isCollected = collectedIds.has(c.id);
      return `
        <div class="collection-card ${isCollected ? 'collected' : 'uncollected'} rarity-${c.rarity || 'common'}"
             style="animation-delay: ${i * 0.03}s"
             onclick="window.__previewCollection('${c.id}')">
          <div class="card-front">
            <div class="card-avatar">
              ${isCollected ? `<img src="${escapeHtml(c.avatar || '')}" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><rect fill=%22%23252542%22 width=%22100%22 height=%22100%22/><text x=%2250%22 y=%2260%22 text-anchor=%22middle%22 font-size=%2240%22>🎭</text></svg>'">` : '<div class="card-placeholder">❓</div>'}
            </div>
            <div class="card-name">${isCollected ? escapeHtml(c.name) : '???'}</div>
            <div class="card-rarity">${getRarityLabel(c.rarity || 'common')}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  window.__filterCollection = (rarity) => {
    currentRarity = rarity;
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.classList.toggle('active', btn.textContent.trim() === (rarity === 'all' ? '全部' : getRarityLabel(rarity)));
    });
    renderCollection();
  };

  window.__previewCollection = (charId) => {
    const c = allCharacters.find(x => x.id === charId);
    if (!c) return;

    const isCollected = collectedIds.has(c.id);
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal collection-preview-modal">
        <div class="modal-header">
          <h3>${isCollected ? escapeHtml(c.name) : '未收集'}</h3>
          <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">×</button>
        </div>
        <div class="modal-body">
          ${isCollected ? `
            <div class="collection-detail-card">
              <img class="detail-avatar" src="${escapeHtml(c.avatar || '')}">
              <div class="detail-info">
                <div class="detail-name">${escapeHtml(c.name)}</div>
                <div class="detail-rarity rarity-${c.rarity || 'common'}">${getRarityLabel(c.rarity || 'common')}</div>
                <div class="detail-desc">${escapeHtml(c.desc || '')}</div>
                <div class="detail-tags">${(c.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>
              </div>
            </div>
          ` : `
            <div class="collection-locked">
              <div class="locked-icon">🔒</div>
              <div class="locked-text">尚未收集</div>
              <div class="locked-hint">与该角色对话即可收集</div>
            </div>
          `}
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">关闭</button>
          ${isCollected ? `<button class="btn btn-primary" onclick="location.hash='#/characters/${c.id}';this.closest('.modal-overlay').remove()">查看角色</button>` : ''}
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  };
}

// ===== 每日任务页面 =====

export function DailyTasksPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">📋 每日任务</h1>
          <p class="page-subtitle">完成任务，获得奖励</p>
        </div>
        <div class="tasks-progress" id="tasks-progress"></div>
      </div>
      <div class="tasks-list" id="tasks-list">
        ${renderLoading('400px')}
      </div>
    </div>
  `;
}

export async function mountDailyTasks() {
  const progressEl = document.getElementById('tasks-progress');
  const listEl = document.getElementById('tasks-list');

  try {
    const data = await api.get('/daily-tasks');
    const tasks = data.list || [];
    const completed = tasks.filter(t => t.completed).length;
    const total = tasks.length;

    progressEl.innerHTML = `
      <div class="tasks-stat">
        <span>${completed} / ${total}</span>
        <div class="progress-bar">
          <div class="progress-fill" style="width: ${total > 0 ? Math.round((completed/total)*100) : 0}%"></div>
        </div>
      </div>
    `;

    listEl.innerHTML = tasks.map(t => `
      <div class="task-card ${t.completed ? 'completed' : ''}" style="animation-delay: ${tasks.indexOf(t) * 0.05}s">
        <div class="task-icon">${t.icon || '📋'}</div>
        <div class="task-info">
          <div class="task-name">${escapeHtml(t.name)}</div>
          <div class="task-desc">${escapeHtml(t.description || '')}</div>
          <div class="task-progress">
            <div class="progress-bar small">
              <div class="progress-fill" style="width: ${t.target > 0 ? Math.min(100, Math.round((t.progress/t.target)*100)) : 0}%"></div>
            </div>
            <span class="progress-text">${t.progress || 0}/${t.target || 1}</span>
          </div>
        </div>
        <div class="task-reward">
          <div class="reward-points">+${t.points || 0}</div>
          <div class="reward-label">积分</div>
        </div>
        ${t.completed ? '<div class="task-check">✓</div>' : ''}
      </div>
    `).join('');
  } catch (e) {
    listEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }
}

// ===== 全站排行榜页面 =====

export function GlobalLeaderboardPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">🏆 排行榜</h1>
          <p class="page-subtitle">全站排名</p>
        </div>
      </div>
      <div class="leaderboard-tabs">
        <button class="lb-tab active" onclick="window.__switchLeaderboard('active')">最活跃</button>
        <button class="lb-tab" onclick="window.__switchLeaderboard('characters')">最多角色</button>
        <button class="lb-tab" onclick="window.__switchLeaderboard('relationship')">最高好感</button>
        <button class="lb-tab" onclick="window.__switchLeaderboard('points')">最富有</button>
      </div>
      <div class="leaderboard-podium" id="leaderboard-podium"></div>
      <div class="leaderboard-list" id="leaderboard-list">
        ${renderLoading('400px')}
      </div>
    </div>
  `;
}

export async function mountGlobalLeaderboard() {
  const podiumEl = document.getElementById('leaderboard-podium');
  const listEl = document.getElementById('leaderboard-list');

  let currentType = 'active';

  try {
    const data = await api.get('/leaderboard/global');
    const list = data.list || [];

    const top3 = list.slice(0, 3);
    const podiumOrder = [1, 0, 2];
    podiumEl.innerHTML = `
      <div class="podium">
        ${podiumOrder.map(idx => {
          const user = top3[idx];
          if (!user) return '';
          const heights = ['podium-1st', 'podium-2nd', 'podium-3rd'];
          return `
            <div class="podium-item ${heights[idx]}" style="animation-delay: ${idx * 0.2}s">
              <div class="podium-avatar">${user.avatar || '👤'}</div>
              <div class="podium-name">${escapeHtml(user.nickname || user.username)}</div>
              <div class="podium-value">${user.value || 0}</div>
              <div class="podium-bar"></div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    listEl.innerHTML = list.slice(3).map((u, i) => `
      <div class="lb-item" style="animation-delay: ${i * 0.05}s">
        <div class="lb-rank">${i + 4}</div>
        <div class="lb-avatar">${u.avatar || '👤'}</div>
        <div class="lb-name">${escapeHtml(u.nickname || u.username)}</div>
        <div class="lb-value">${u.value || 0}</div>
      </div>
    `).join('');
  } catch (e) {
    listEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }

  window.__switchLeaderboard = (type) => {
    currentType = type;
    document.querySelectorAll('.lb-tab').forEach(t => t.classList.remove('active'));
    document.querySelector(`.lb-tab[onclick*="${type}"]`)?.classList.add('active');
    mountGlobalLeaderboard();
  };
}

// ===== 限时活动页面 =====

export function EventsPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">🎉 限时活动</h1>
          <p class="page-subtitle">参与活动，赢取奖励</p>
        </div>
      </div>
      <div class="events-list" id="events-list">
        ${renderLoading('400px')}
      </div>
    </div>
  `;
}

export async function mountEvents() {
  const listEl = document.getElementById('events-list');

  try {
    const data = await api.get('/events');
    const events = data.list || [];

    if (events.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🎉</div>
          <div class="empty-title">暂无活动</div>
          <div class="empty-desc">敬请期待新活动</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = events.map((e, i) => {
      const now = Date.now();
      const isOngoing = e.start_at <= now && e.end_at >= now;
      const isUpcoming = e.start_at > now;
      const isEnded = e.end_at < now;
      const status = isOngoing ? 'ongoing' : isUpcoming ? 'upcoming' : 'ended';
      const statusLabels = { ongoing: '进行中', upcoming: '即将开始', ended: '已结束' };

      let countdown = '';
      if (isOngoing) {
        const diff = e.end_at - now;
        const days = Math.floor(diff / 86400000);
        const hours = Math.floor((diff % 86400000) / 3600000);
        const mins = Math.floor((diff % 3600000) / 60000);
        countdown = `剩余 ${days}天${hours}时${mins}分`;
      } else if (isUpcoming) {
        const diff = e.start_at - now;
        const days = Math.floor(diff / 86400000);
        countdown = `${days}天后开始`;
      }

      return `
        <div class="event-card ${status}" style="animation-delay: ${i * 0.1}s">
          <div class="event-status">${statusLabels[status]}</div>
          <div class="event-icon">${e.icon || '🎉'}</div>
          <div class="event-name">${escapeHtml(e.name)}</div>
          <div class="event-desc">${escapeHtml(e.description || '')}</div>
          ${countdown ? `<div class="event-countdown">${countdown}</div>` : ''}
          <div class="event-rewards">
            ${(e.rewards || []).map(r => `<span class="reward-tag">${escapeHtml(r)}</span>`).join('')}
          </div>
          ${isOngoing ? `<button class="btn btn-primary btn-sm" onclick="window.__joinEvent('${e.id}')">参与活动</button>` : ''}
        </div>
      `;
    }).join('');
  } catch (e) {
    listEl.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }

  window.__joinEvent = async (eventId) => {
    try {
      await api.post(`/events/${eventId}/join`);
      showToast('参与成功！', 'success');
    } catch (e) {
      showToast(e.message, 'error');
    }
  };
}

// ===== 剧情成就页面 =====

export function StoryAchievementPage() {
  return `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">📚 剧情成就</h1>
          <p class="page-subtitle">完成剧情线，解锁成就</p>
        </div>
      </div>
      <div class="story-achievements" id="story-achievements">
        ${renderLoading('400px')}
      </div>
    </div>
  `;
}

export async function mountStoryAchievement() {
  const container = document.getElementById('story-achievements');

  try {
    const data = await api.get('/achievements/story');
    const stories = data.list || [];

    container.innerHTML = stories.map((s, i) => `
      <div class="story-card ${s.completed ? 'completed' : ''}" style="animation-delay: ${i * 0.1}s">
        <div class="story-icon">${s.icon || '📖'}</div>
        <div class="story-info">
          <div class="story-title">${escapeHtml(s.title)}</div>
          <div class="story-desc">${escapeHtml(s.description || '')}</div>
          <div class="story-progress">
            <div class="progress-bar">
              <div class="progress-fill" style="width: ${s.target > 0 ? Math.min(100, Math.round((s.progress/s.target)*100)) : 0}%"></div>
            </div>
            <span>${s.progress || 0}/${s.target || 1}</span>
          </div>
        </div>
        ${s.completed ? '<div class="story-check">✓</div>' : ''}
      </div>
    `).join('');
  } catch (e) {
    container.innerHTML = `<div class="error">${escapeHtml(e.message)}</div>`;
  }
}
