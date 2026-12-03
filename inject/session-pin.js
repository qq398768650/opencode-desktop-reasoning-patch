/*
 * 会话「置顶」（2.4.4 版）
 *
 * 背景：2.4.4 官方只给「收件箱 / Inbox」布局做了置顶（`sidebar.recent.pin` /
 * `sidebar.recent.pinned` 分组）。老板用的是「侧边标签页 / Side tabs」布局：
 *   - 侧栏的标签项 `[data-slot=titlebar-tab-item]`，右键菜单里只有重命名/导出/关闭/删除，没有置顶；
 *   - 首页正文的会话列表 `[data-session-id]`，也没有。
 * 所以这个补丁把置顶能力补回给这两处。
 *
 * 两个入口，同一份数据：
 *   1. 首页会话行 hover 时原生只有一个「删除」按钮（D3 把 archive 改成 delete 的那个），
 *      在它左边插一个图钉按钮；
 *   2. 侧边栏的标签项右上角插一个图钉按钮（absolute，避免挤压标题）。
 *
 * 排序：
 *   - 标签列表是单个 `flex column` 容器，给 wrapper 设 `style.order` 就行；
 *   - 首页列表按「今天 / 昨天 / 更早」拆成多个 `flex column` 容器，CSS order 出不了容器，
 *     所以把置顶行搬进第一个容器的顶部（Solid 的 <For> 按节点引用复用，搬走不会报错，
 *     实测 2.4.4 稳定；重排时再提回来即可）。
 *
 * 存储：localStorage['oc-pin-sessions'] = [{id,title}, …]（下标 = 置顶顺序，0 最前）
 * 开关：localStorage['oc-feat:session-pin'] = '0' | '1'（默认开）
 * 标记：__ocPinBoot$、__ocPinToggle$、<html data-oc-session-pin="1">
 */
(function () {
  if (globalThis.__ocPinBoot$) return;
  if (globalThis.__ocFeatOn$ && !globalThis.__ocFeatOn$('session-pin')) return;
  globalThis.__ocPinBoot$ = 1;

  var KEY = 'oc-pin-sessions';
  var SEL = '[data-session-id],[data-slot="titlebar-tab-item"]';
  var ORDER_BASE = -1000;
  var SVG = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M9.9 1.1a1 1 0 0 1 1.4 0l3.6 3.6a1 1 0 0 1 0 1.4l-1.2 1.2a1 1 0 0 1-1 .26L10 10.3l.4 2.1a1 1 0 0 1-1.7.9L6.2 10.8 3 14a.85.85 0 0 1-1.2-1.2l3.2-3.2-2.5-2.5a1 1 0 0 1 .9-1.7l2.1.4 2.8-2.8a1 1 0 0 1 .26-1Z"/></svg>';

  function load() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(v)) return [];
      return v.filter(function (x) { return x && (typeof x.id === 'string' || typeof x.title === 'string'); });
    } catch (e) { return []; }
  }
  var pins = load();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(pins)); } catch (e) {}
  }

  function rows() {
    try { return document.querySelectorAll(SEL); } catch (e) { return []; }
  }
  function isTab(it) {
    return !!(it && it.getAttribute && it.getAttribute('data-slot') === 'titlebar-tab-item');
  }
  function idOf(it) {
    if (!it) return '';
    if (isTab(it)) {
      var a = it.querySelector('a[href*="/session/"]');
      if (a) {
        var m = /\/session\/([^/?#]+)/.exec(a.getAttribute('href') || '');
        if (m) return m[1];
      }
      return '';
    }
    var id = it.getAttribute && it.getAttribute('data-session-id');
    if (id) return id;
    var inner = it.querySelector && it.querySelector('[data-session-id]');
    return inner ? (inner.getAttribute('data-session-id') || '') : '';
  }
  function titleOf(it) {
    if (!it) return '';
    if (isTab(it)) {
      var a = it.querySelector('[data-slot="tab-link"]');
      return a ? (a.textContent || '').trim() : (it.textContent || '').trim();
    }
    var t = it.querySelector('[data-slot="tab-title"]');
    if (t) return (t.textContent || '').trim();
    var s = it.querySelector('[data-component="home-session-row"] [dir="auto"]') ||
            it.querySelector('span[dir="auto"]');
    if (s) return (s.textContent || '').trim();
    var all = it.querySelectorAll('span');
    return all.length ? (all[all.length - 1].textContent || '').trim() : '';
  }
  function indexOf(it) {
    var id = idOf(it), title = titleOf(it);
    for (var i = 0; i < pins.length; i++) {
      if (id && pins[i].id === id) return i;
    }
    // 旧记录只有标题（id 形如 't:标题'），退回标题匹配
    for (var j = 0; j < pins.length; j++) {
      var p = pins[j];
      var titleOnly = !p.id || String(p.id).indexOf('t:') === 0;
      if (titleOnly && title && p.title === title) return j;
    }
    return -1;
  }
  // 参与纵向排列的元素：往上找到第一个 flex column 容器的直接子元素
  function orderBox(it) {
    var el = it;
    for (var i = 0; i < 6 && el && el.parentElement; i++) {
      var p = el.parentElement, cs = null;
      try { cs = getComputedStyle(p); } catch (e) {}
      if (cs && cs.display.indexOf('flex') >= 0 && cs.flexDirection === 'column') return el;
      el = p;
    }
    return it;
  }

  function styleTag() {
    if (document.getElementById('oc-pin-css')) return;
    var s = document.createElement('style');
    s.id = 'oc-pin-css';
    s.textContent = [
      '[data-oc-pinned="1"]{box-shadow:inset 2px 0 0 #6366f1}',
      '[data-slot="titlebar-tab-item"]>[data-action="home-session-pin"]{position:absolute;right:22px;top:50%;transform:translateY(-50%);width:20px;height:20px;display:flex;align-items:center;justify-content:center;border-radius:4px;opacity:0;transition:opacity .12s;z-index:5;color:inherit}',
      '[data-slot="titlebar-tab-item"]:hover>[data-action="home-session-pin"]{opacity:.8}',
      '[data-slot="titlebar-tab-item"]>[data-action="home-session-pin"][aria-pressed="true"]{opacity:1;color:#6366f1}',
      '[data-action="home-session-pin"]{opacity:.75}',
      '[data-action="home-session-pin"][aria-pressed="true"]{color:#6366f1;opacity:1}'
    ].join('');
    // order 用属性 + 预生成规则，避免 Solid 重渲染清掉 inline style
    var rules = [];
    for (var i = 0; i < 30; i++) rules.push('[data-oc-pin-order="' + i + '"]{order:' + (ORDER_BASE + i) + '}');
    s.textContent += rules.join('');
    (document.head || document.documentElement).appendChild(s);
  }

  function ensureBtn(it) {
    var btn = it.querySelector('[data-action="home-session-pin"]');
    if (isTab(it)) {
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-action', 'home-session-pin');
        btn.setAttribute('data-oc-own', '1');
        btn.setAttribute('data-component', 'icon-button-v2');
        btn.setAttribute('data-size', 'large');
        btn.setAttribute('data-variant', 'ghost-muted');
        btn.setAttribute('aria-label', '置顶');
        btn.setAttribute('aria-pressed', 'false');
        btn.innerHTML = SVG;
        it.appendChild(btn);
      }
      return btn;
    }
    var bar = it.querySelector('.hover-reveal > div') ||
              it.querySelector('[data-component="home-session-row"] .hover-reveal > div');
    if (!bar) return null;
    if (!btn) {
      var wrap = document.createElement('div');
      wrap.setAttribute('data-component', 'tooltip-v2-trigger');
      wrap.className = 'flex shrink-0 items-center';
      wrap.innerHTML = '<button type="button" data-oc-own="1" data-action="home-session-pin" aria-label="置顶" aria-pressed="false" data-component="icon-button-v2" data-size="large" data-variant="ghost-muted">' + SVG + '</button>';
      bar.insertBefore(wrap, bar.firstChild);
      btn = wrap.querySelector('button');
    }
    return btn;
  }

  var lastRun = 0, pendT = 0;
  function apply() {
    var now = Date.now();
    if (now - lastRun < 80) {
      if (!pendT) pendT = setTimeout(function () { pendT = 0; apply(); }, 80);
      return;
    }
    lastRun = now;
    run();
  }
  function run() {
    var list = rows();
    if (!list.length) return;

    // 标记 + 图钉按钮状态
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      var idx = indexOf(it);
      if (idx >= 0) {
        if (it.getAttribute('data-oc-pinned') !== '1') it.setAttribute('data-oc-pinned', '1');
      } else if (it.hasAttribute('data-oc-pinned')) {
        it.removeAttribute('data-oc-pinned');
      }
      var btn = ensureBtn(it);
      if (btn) {
        var on = idx >= 0 ? 'true' : 'false';
        if (btn.getAttribute('aria-pressed') !== on) btn.setAttribute('aria-pressed', on);
        var label = idx >= 0 ? '取消置顶' : '置顶';
        if (btn.getAttribute('aria-label') !== label) btn.setAttribute('aria-label', label);
      }
    }

    // 排序（order 只在本容器内有效，跨分组见下面的搬节点）
    for (var k = 0; k < list.length; k++) {
      var row = list[k], pi = indexOf(row), box = orderBox(row);
      if (!box) continue;
      if (pi >= 0) {
        var val = String(pi);
        if (box.getAttribute('data-oc-pin-order') !== val) box.setAttribute('data-oc-pin-order', val);
      } else if (box.hasAttribute('data-oc-pin-order')) {
        box.removeAttribute('data-oc-pin-order');
      }
    }

    // 首页列表按「今天 / 昨天 / 更早」拆成多个 flex column 容器，order 出不了容器，
    // 把置顶的会话行搬进最上面那个容器。标签项不搬（本来就在一个容器里）。
    // 注意：容器必须用数组去重，不能拿 DOM 元素当对象 key（会全变成 "[object HTMLDivElement]"）。
    var conts = [];
    for (var m = 0; m < list.length; m++) {
      var r = list[m];
      if (isTab(r)) continue;
      var p = r.parentElement;
      if (p && conts.indexOf(p) < 0) conts.push(p);
    }
    if (conts.length < 2) return;
    conts.sort(function (a, b) { return a.getBoundingClientRect().top - b.getBoundingClientRect().top; });
    var first = conts[0];
    var moved = [], guard = 0;
    for (var q = 0; q < pins.length && guard < 40; q++) {
      for (var w = 0; w < list.length; w++) {
        var cand = list[w];
        if (isTab(cand) || moved.indexOf(cand) >= 0) continue;
        if (indexOf(cand) === q) {
          moved.push(cand);
          var ref = first.children[q] || null;
          if (ref !== cand) { first.insertBefore(cand, ref); guard++; }
          break;
        }
      }
    }
  }

  // 观察器回调是 microtask，下一次 paint 前执行 —— 这里必须同步 apply
  function schedule() { apply(); }

  function toggle(it) {
    if (!it) return;
    var idx = indexOf(it);
    if (idx >= 0) pins.splice(idx, 1);
    else pins.unshift({ id: idOf(it), title: titleOf(it) });
    save();
    apply();
  }

  // capture 阶段拦掉，别让上游把这次点击当成「打开会话」
  document.addEventListener('pointerdown', function (ev) {
    var t = ev.target;
    var b = t && t.closest ? t.closest('[data-action="home-session-pin"]') : null;
    if (!b) return;
    ev.stopPropagation();
    ev.preventDefault();
    var hit = null, el = b;
    for (var i = 0; i < 6 && el; i++) {
      if (el.matches && el.matches(SEL)) { hit = el; break; }
      el = el.parentElement;
    }
    toggle(hit);
  }, true);

  globalThis.__ocPinList$ = function () { return pins; };
  globalThis.__ocPinToggle$ = function (id, title) {
    var idx = -1;
    for (var i = 0; i < pins.length; i++) if ((id && pins[i].id === id) || (!id && title && pins[i].title === title)) { idx = i; break; }
    if (idx >= 0) pins.splice(idx, 1);
    else pins.unshift({ id: id || '', title: title || '' });
    save(); apply();
    return pins.length;
  };
  globalThis.__ocPinApply$ = apply;

  var mo = new MutationObserver(function (muts) {
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i], t = m.target;
      try {
        if (t && t.nodeType === 1 && t.closest && t.closest(SEL)) return schedule();
      } catch (e) {}
      for (var j = 0; j < m.addedNodes.length; j++) {
        var nd = m.addedNodes[j];
        if (nd && nd.nodeType === 1 && nd.getAttribute && nd.getAttribute('data-oc-own') === '1') continue;
        if (nd && nd.nodeType === 1) {
          try {
            if (nd.matches(SEL) || (nd.querySelector && nd.querySelector(SEL))) return schedule();
          } catch (e) {}
        }
      }
    }
  });

  var boots = 0;
  function boot() {
    if (!document.body) { setTimeout(boot, 50); return; }
    styleTag();
    try { mo.observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    apply();
    document.documentElement.setAttribute('data-oc-session-pin', '1');
    if (boots < 8) { boots++; setTimeout(apply, 300 * boots); }
    // Solid 重建标签项会丢掉我们设的属性，低频补一次
    setInterval(apply, 1200);
  }
  boot();
})();
