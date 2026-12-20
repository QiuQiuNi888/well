/**
 * 路由系统 - Hash-based SPA router
 */

const routes = [];
let currentRoute = null;
let rootContainer = null;

export function defineRoutes(routeDefs) {
  for (const def of routeDefs) routes.push(def);
}

export function navigate(path, replace = false) {
  const hash = '#' + path;
  if (replace) {
    history.replaceState(null, '', hash);
    handleRoute();
  } else if (location.hash !== hash) {
    location.hash = hash;
  }
}

export function getCurrentRoute() {
  return currentRoute;
}

function matchRoute(hashPath) {
  for (const route of routes) {
    const pattern = route.path;
    const regex = new RegExp(
      '^' + pattern.replace(/:([^/]+)/g, '([^/]+)').replace(/\*/g, '.*') + '$'
    );
    const match = hashPath.match(regex);
    if (match) {
      const params = {};
      const paramNames = (pattern.match(/:([^/]+)/g) || []).map(p => p.slice(1));
      paramNames.forEach((name, i) => { params[name] = decodeURIComponent(match[i + 1]); });
      return { route, params };
    }
  }
  return null;
}

async function handleRoute() {
  const hashPath = location.hash.slice(1) || '/';
  const matched = matchRoute(hashPath);

  if (!matched) {
    // 404
    renderPage({ path: '/404', component: () => `<div class="empty-state"><div class="empty-state-icon">🌙</div><div class="empty-state-title">页面不存在</div><div class="empty-state-desc">请检查链接是否正确</div></div>` }, {});
    return;
  }

  const { route, params } = matched;
  currentRoute = { path: hashPath, params, meta: route.meta || {} };

  // 触发路由守卫
  if (route.beforeEnter) {
    const result = await route.beforeEnter(currentRoute);
    if (result === false) return;
    if (typeof result === 'string') { navigate(result); return; }
  }

  renderPage(route, params);
}

function renderPage(route, params) {
  if (!rootContainer) return;

  // 滚动到顶部
  window.scrollTo(0, 0);

  const container = rootContainer;
  container.innerHTML = '';

  if (route.loading) {
    container.innerHTML = '<div class="flex items-center justify-center" style="min-height:60vh"><div class="spinner spinner-lg"></div></div>';
  }

  try {
    const el = route.component(params);
    if (typeof el === 'string') {
      container.innerHTML = el;
    } else if (el instanceof HTMLElement) {
      container.appendChild(el);
    }
    // 更新页面标题
    if (route.meta?.title) {
      document.title = `${route.meta.title} · 夜航船`;
    }
    // 调用页面挂载回调
    if (route.onMount) route.onMount(container, params);
  } catch (e) {
    console.error('路由渲染错误:', e);
    container.innerHTML = `<div class="empty-state"><div class="empty-state-icon">⚠️</div><div class="empty-state-title">页面加载失败</div><div class="empty-state-desc">${e.message}</div></div>`;
  }
}

export function initRouter(container, routeDefs) {
  rootContainer = container;
  defineRoutes(routeDefs);
  window.addEventListener('hashchange', handleRoute);
  // 初始路由
  handleRoute();
}
