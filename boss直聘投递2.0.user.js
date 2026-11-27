// ==UserScript==
// @name         BOSS直聘 自动投递（2.0 筛选版）
// @namespace    https://www.zhipin.com/
// @version      2.0
// @description  【2.0】识别HR活跃度、学历、工作经验三级筛选，级联多选后自动沟通
// @author       mxy
// @match        https://www.zhipin.com/*
// @match        https://*.zhipin.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

// ============================================================
//  BOSS直聘 自动投递脚本 2.0 版
//  功能：
//    - HR活跃度筛选（在线/刚刚/今日/3日内/本周/2周内/本月，级联包含）
//    - 学历筛选（学历不限~博士，级联包含，默认本科）
//    - 工作经验筛选（不限~10年以上，级联包含，默认1-3年；在校生/应届生独立勾选）
//  无薪资筛选，固定投递间隔
//  升级说明：
//    - 1.0 无筛选，仅依次投递
//    - 3.0 新增 薪资范围筛选 + 随机投递间隔
// ============================================================

(function () {
  'use strict';

  // ================= 活跃档位定义 =================
  const ACTIVE_LEVELS = [
    { id: 'online',  label: '在线',       keywords: ['在线'],       level: 1, defaultOn: false },
    { id: 'just',    label: '刚刚活跃',   keywords: ['刚刚活跃'],   level: 2, defaultOn: false },
    { id: 'today',   label: '今日活跃',   keywords: ['今日活跃'],   level: 3, defaultOn: true },
    { id: '3days',   label: '3日内活跃',  keywords: ['3日内活跃', '3天内活跃'], level: 4, defaultOn: false },
    { id: 'week',    label: '本周活跃',   keywords: ['本周活跃'],   level: 5, defaultOn: false },
    { id: '2weeks',  label: '2周内活跃',  keywords: ['2周内活跃', '两周内活跃'], level: 6, defaultOn: false },
    { id: 'month',   label: '本月活跃',   keywords: ['本月活跃'],   level: 7, defaultOn: false },
    { id: 'all',     label: '全部',       keywords: ['__ALL__'],    level: 99, defaultOn: false },
  ];

  // ================= 学历档位定义 =================
  const DEGREE_LEVELS = [
    { id: 'd_unlimited', label: '学历不限',     keywords: ['学历不限'],             level: 1, defaultOn: false },
    { id: 'd_junior',    label: '初中及以下',   keywords: ['初中及以下'],           level: 2, defaultOn: false },
    { id: 'd_secondary', label: '中专/中技',    keywords: ['中专', '中技'],         level: 3, defaultOn: false },
    { id: 'd_high',      label: '高中',         keywords: ['高中'],                 level: 4, defaultOn: false },
    { id: 'd_college',   label: '大专',         keywords: ['大专'],                 level: 5, defaultOn: false },
    { id: 'd_bachelor',  label: '本科',         keywords: ['本科'],                 level: 6, defaultOn: true },
    { id: 'd_master',    label: '硕士',         keywords: ['硕士'],                 level: 7, defaultOn: false },
    { id: 'd_doctor',    label: '博士',         keywords: ['博士'],                 level: 8, defaultOn: false },
  ];

  // ================= 工作经验档位定义 =================
  const EXP_LEVELS = [
    { id: 'e_any',      label: '不限',       keywords: ['不限'],       level: 1, defaultOn: false },
    { id: 'e_student',  label: '在校生',     keywords: ['在校生'],     level: 2, defaultOn: false, independent: true },
    { id: 'e_fresh',    label: '应届生',     keywords: ['应届生'],     level: 3, defaultOn: false, independent: true },
    { id: 'e_unlimited',label: '经验不限',   keywords: ['经验不限'],   level: 4, defaultOn: false },
    { id: 'e_1',        label: '1年以内',    keywords: ['1年以内'],    level: 5, defaultOn: false },
    { id: 'e_1_3',      label: '1-3年',      keywords: ['1-3年'],      level: 6, defaultOn: true },
    { id: 'e_3_5',      label: '3-5年',      keywords: ['3-5年'],      level: 7, defaultOn: false },
    { id: 'e_5_10',     label: '5-10年',     keywords: ['5-10年'],     level: 8, defaultOn: false },
    { id: 'e_10',       label: '10年以上',   keywords: ['10年以上'],   level: 9, defaultOn: false },
  ];

  const CHAT_KEYWORDS = ['立即沟通'];
  const STAY_KEYWORDS = ['留在此页', '留在当前页', '继续浏览', '留在本页'];

  const log = (...args) => {
    try { console.log('[BOSS筛选沟通]', ...args); } catch (e) {}
    const msg = args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    addLogLine(msg);
  };

  function addLogLine(msg) {
    const box = document.querySelector('#boss-filter-log');
    if (!box) return;
    const line = document.createElement('div');
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    line.textContent = `[${time}] ${msg}`;
    line.style.cssText = 'padding:1px 0;font-size:11px;color:#555;word-break:break-all;';
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
    while (box.children.length > 500) box.removeChild(box.firstChild);
  }

  // ================= 状态 =================
  const DEFAULTS = { targetCount: 50, gapMs: 3000 };

  let state = {
    targetCount: DEFAULTS.targetCount,
    gapMs: DEFAULTS.gapMs,
    running: false,
    paused: false,
    delivered: 0,
    skipped: 0,
    abort: false,
  };

  let selectedActive = new Set();
  let selectedDegree = new Set();
  let selectedExp = new Set();

  function initCascade(set, levels) {
    const maxDefault = levels.filter((l) => l.defaultOn && !l.independent).reduce((mx, l) => Math.max(mx, l.level), 0);
    levels.forEach((l) => {
      if (!l.independent && l.level <= maxDefault) set.add(l.id);
    });
    levels.forEach((l) => {
      if (l.independent && l.defaultOn) set.add(l.id);
    });
  }
  initCascade(selectedActive, ACTIVE_LEVELS.filter((l) => l.id !== 'all'));
  initCascade(selectedDegree, DEGREE_LEVELS);
  initCascade(selectedExp, EXP_LEVELS);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ================= 按钮查找 =================
  function findButton(keywords) {
    let candidates = Array.from(document.querySelectorAll('a, button'));
    for (const kw of keywords) {
      for (const el of candidates) {
        const t = (el.innerText || '').trim();
        if (el.offsetParent === null) continue;
        if (t === kw) return el;
      }
    }
    for (const kw of keywords) {
      for (const el of candidates) {
        const t = (el.innerText || '').trim();
        if (el.offsetParent === null) continue;
        if (t.includes(kw) && t.length <= kw.length + 6) return el;
      }
    }
    const all = document.querySelectorAll('a, button, span, div');
    for (const kw of keywords) {
      for (const el of all) {
        const t = (el.innerText || '').trim();
        if (el.offsetParent === null) continue;
        if (t === kw) { const btn = el.closest('a, button'); return btn || el; }
      }
    }
    return null;
  }

  async function waitForButton(keywords, timeout) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (state.abort) return null;
      const el = findButton(keywords);
      if (el) return el;
      await sleep(200);
    }
    return null;
  }

  function clickEl(el, name) {
    try {
      el.scrollIntoView({ block: 'center' });
      el.click();
      log('点击:', name);
      return true;
    } catch (e) {
      log('点击失败:', name, e);
      return false;
    }
  }

  // ================= 识别：定位右侧详情面板 =================
  function normalize(s) {
    return (s || '').replace(/\s+/g, '');
  }

  function getDetailContainer() {
    const chatBtn = findButton(['立即沟通']);
    if (!chatBtn) return null;
    const activeWords = ACTIVE_LEVELS.filter((l) => l.id !== 'all').flatMap((l) => l.keywords);
    let node = chatBtn;
    for (let i = 0; i < 12; i++) {
      node = node.parentElement;
      if (!node) break;
      const txt = normalize(node.innerText || '');
      if (txt.length > 2000) continue;
      for (const w of activeWords) {
        if (txt.includes(normalize(w))) return node;
      }
    }
    let fallback = chatBtn;
    for (let i = 0; i < 6; i++) {
      if (fallback.parentElement) fallback = fallback.parentElement;
      else break;
    }
    return fallback;
  }

  function scanTextInScope(keywords, scope, exactOnly) {
    const root = scope || document;
    const els = root.querySelectorAll('*');
    for (const el of els) {
      if (el.children.length > 0) continue;
      const t = normalize(el.innerText);
      if (!t) continue;
      if (t.length > 20) continue;
      for (const kw of keywords) {
        const nkw = normalize(kw);
        if (exactOnly) {
          if (t === nkw) return { text: kw, el: el };
        } else {
          if (t.includes(nkw)) return { text: kw, el: el, full: t };
        }
      }
    }
    return null;
  }

  function detectActive() {
    const scope = getDetailContainer();
    const ordered = [...ACTIVE_LEVELS].sort((a, b) => {
      if (a.id === 'all') return 1;
      if (b.id === 'all') return -1;
      const al = Math.max(...a.keywords.map((k) => k.length));
      const bl = Math.max(...b.keywords.map((k) => k.length));
      return bl - al;
    });
    for (const lvl of ordered) {
      if (lvl.id === 'all') continue;
      for (const kw of lvl.keywords) {
        const hit = scanTextInScope([kw], scope, true);
        if (hit) return { levelId: lvl.id, label: lvl.label, text: kw };
      }
    }
    for (const lvl of ordered) {
      if (lvl.id === 'all') continue;
      for (const kw of lvl.keywords) {
        const hit = scanTextInScope([kw], null, true);
        if (hit) return { levelId: lvl.id, label: lvl.label, text: kw };
      }
    }
    return null;
  }

  function detectDegree() {
    const scope = getDetailContainer();
    const ordered = [...DEGREE_LEVELS].sort((a, b) => b.level - a.level);
    for (const lvl of ordered) {
      const exact = (lvl.id === 'd_unlimited');
      for (const kw of lvl.keywords) {
        const hit = scanTextInScope([kw], scope, exact);
        if (hit) return { levelId: lvl.id, label: lvl.label, text: kw };
      }
    }
    for (const lvl of ordered) {
      const exact = (lvl.id === 'd_unlimited');
      for (const kw of lvl.keywords) {
        const hit = scanTextInScope([kw], null, exact);
        if (hit) return { levelId: lvl.id, label: lvl.label, text: kw };
      }
    }
    return null;
  }

  function detectExp() {
    const scope = getDetailContainer();
    const ordered = [...EXP_LEVELS].sort((a, b) => b.level - a.level);
    for (const lvl of ordered) {
      const isAnyType = (lvl.id === 'e_any' || lvl.id === 'e_unlimited');
      const exact = isAnyType;
      for (const kw of lvl.keywords) {
        const hit = scanTextInScope([kw], scope, exact);
        if (hit) return { levelId: lvl.id, label: lvl.label, text: kw };
      }
    }
    for (const lvl of ordered) {
      const isAnyType = (lvl.id === 'e_any' || lvl.id === 'e_unlimited');
      const exact = isAnyType;
      for (const kw of lvl.keywords) {
        const hit = scanTextInScope([kw], null, exact);
        if (hit) return { levelId: lvl.id, label: lvl.label, text: kw };
      }
    }
    return null;
  }

  function activeMatched(active) {
    if (!active) return false;
    return selectedActive.has(active.levelId);
  }
  function degreeMatched(degree) {
    if (!degree) return true;
    return selectedDegree.has(degree.levelId);
  }
  function expMatched(exp) {
    if (!exp) return true;
    return selectedExp.has(exp.levelId);
  }

  // ================= 职位卡片定位 =================
  const JOB_CARD_SELECTORS = [
    'li.job-card-wrapper', '.job-card-wrapper', 'li.job-primary',
    '.job-primary', 'li[class*="job-card"]', 'div[class*="job-card"]',
  ];

  function getJobCards() {
    for (const sel of JOB_CARD_SELECTORS) {
      const els = document.querySelectorAll(sel);
      if (els.length > 0) return Array.from(els);
    }
    return [];
  }

  function getCardTitle(card) {
    const titleEl = card.querySelector('.job-name, .job-title, [class*="job-name"], [class*="job-title"], .name');
    if (titleEl) {
      const t = (titleEl.innerText || '').trim();
      if (t) return t;
    }
    const spans = card.querySelectorAll('span, a, div');
    for (const s of spans) {
      const t = (s.innerText || '').trim();
      if (t && t.length <= 40) return t;
    }
    return '';
  }

  function getDetailTitle() {
    const scope = getDetailContainer();
    if (!scope) return '';
    const titleEl = scope.querySelector('.name, .job-name, .job-title, [class*="name"], h1, h2, h3');
    if (titleEl) {
      const t = (titleEl.innerText || '').trim();
      if (t && t.length <= 60) return t;
    }
    return '';
  }

  function getCurrentSelectedIndex() {
    const cards = getJobCards();
    if (cards.length === 0) return 0;
    const detailTitle = getDetailTitle();
    if (detailTitle) {
      for (let i = 0; i < cards.length; i++) {
        const ct = getCardTitle(cards[i]);
        if (ct && (ct === detailTitle || detailTitle.includes(ct) || ct.includes(detailTitle))) return i;
      }
    }
    for (let i = 0; i < cards.length; i++) {
      const cls = cards[i].className || '';
      if (typeof cls === 'string' && /active|selected|current|checked|focus/.test(cls)) return i;
    }
    return 0;
  }

  async function clickJobByIndex(index) {
    const cards = getJobCards();
    log(`[切职位] 找到职位卡片 ${cards.length} 个，目标索引=${index}`);
    if (cards.length === 0) { log('[切职位] 未找到职位卡片列表'); return false; }
    if (index < 0 || index >= cards.length) { log(`[切职位] 索引 ${index} 超出范围，已到末尾`); return false; }
    const card = cards[index];
    try {
      card.scrollIntoView({ block: 'center' });
      card.click();
      log(`[切职位] 已切换到第 ${index + 1} 个职位`);
      return true;
    } catch (e) { log('[切职位] 切换职位失败:', e); return false; }
  }

  // ================= 单次投递 =================
  async function deliverOne() {
    log(`[投递] 处理第 ${state.delivered + state.skipped + 1} 个职位`);

    const active = detectActive();
    const degree = detectDegree();
    const exp = detectExp();
    log(`[识别] 活跃=${active ? active.text : '未识别'}，学历=${degree ? degree.text : '未识别'}，经验=${exp ? exp.text : '未识别'}`);

    if (!activeMatched(active)) {
      log(`[筛选] 活跃不符合勾选档位，跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
    if (!degreeMatched(degree)) {
      log(`[筛选] 学历不符合勾选档位（${degree ? degree.text : ''}），跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
    if (!expMatched(exp)) {
      log(`[筛选] 经验不符合勾选档位（${exp ? exp.text : ''}），跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
    log(`[筛选] 符合条件（活跃=${active.text}，学历=${degree ? degree.text : '不限'}，经验=${exp ? exp.text : '不限'}），沟通`);

    const chatBtn = await waitForButton(CHAT_KEYWORDS, 10000);
    if (!chatBtn) {
      log('[投递] 未找到「立即沟通」按钮（可能已沟通过），跳过');
      return 'skip';
    }
    if (!clickEl(chatBtn, '立即沟通')) return 'skip';

    const stayBtn = await waitForButton(STAY_KEYWORDS, 10000);
    if (!stayBtn) {
      log('[投递] 未找到「留在此页」按钮，跳过');
      return 'skip';
    }
    await sleep(500);
    if (!clickEl(stayBtn, '留在此页')) return 'skip';

    state.delivered += 1;
    updatePanel();
    log(`[投递] 成功，已沟通 ${state.delivered} 个，跳过 ${state.skipped} 个`);
    return 'done';
  }

  // ================= 主循环 =================
  async function run() {
    if (state.running) return;
    state.running = true;
    state.paused = false;
    state.abort = false;
    try {
      updatePanel();
      let index = getCurrentSelectedIndex();
      log(`开始：目标 ${state.targetCount} 个，间隔 ${state.gapMs}ms，从当前选中职位（索引 ${index}）开始`);
      log(`活跃档位: ${ACTIVE_LEVELS.filter((l) => selectedActive.has(l.id)).map((l) => l.label).join('、') || '无'}`);
      log(`学历档位: ${DEGREE_LEVELS.filter((l) => selectedDegree.has(l.id)).map((l) => l.label).join('、') || '无'}`);
      log(`经验档位: ${EXP_LEVELS.filter((l) => selectedExp.has(l.id)).map((l) => l.label).join('、') || '无'}`);

      while (state.delivered < state.targetCount) {
        while (state.paused && !state.abort) await sleep(300);
        if (state.abort) break;

        const cardsNow = getJobCards();
        if (index >= cardsNow.length) {
          log('已到列表末尾，停止');
          break;
        }
        await clickJobByIndex(index);
        await sleep(600);

        const result = await deliverOne();
        index += 1;

        if (state.delivered >= state.targetCount) break;

        const waitStart = Date.now();
        while (Date.now() - waitStart < state.gapMs) {
          if (state.abort) break;
          while (state.paused && !state.abort) await sleep(300);
          if (state.abort) break;
          await sleep(200);
        }
        if (state.abort) break;
      }

      log(`结束：共沟通 ${state.delivered} 个，跳过 ${state.skipped} 个`);
    } catch (err) {
      log('【异常】', err && err.message ? err.message : String(err));
    } finally {
      state.running = false;
      state.paused = false;
      updatePanel();
    }
  }

  // ================= 级联勾选逻辑 =================
  function cascadeCheck(set, levels, checkedId, isChecked, isAllGroup) {
    if (isAllGroup) {
      if (isChecked) {
        levels.forEach((l) => set.add(l.id));
      } else {
        levels.forEach((l) => { if (l.id !== 'all') set.delete(l.id); });
        set.delete('all');
      }
      return;
    }
    const target = levels.find((l) => l.id === checkedId);
    if (!target) return;
    if (target.independent) {
      if (isChecked) set.add(checkedId);
      else set.delete(checkedId);
      return;
    }
    if (isChecked) {
      levels.forEach((l) => { if (!l.independent && l.level <= target.level) set.add(l.id); });
    } else {
      levels.forEach((l) => { if (!l.independent && l.level >= target.level) set.delete(l.id); });
    }
    const allItem = levels.find((l) => l.id === 'all');
    if (allItem) {
      const allOthersChecked = levels.every((l) => l.id === 'all' || l.independent || set.has(l.id));
      if (allOthersChecked) set.add('all'); else set.delete('all');
    }
  }

  // ================= 控制面板 UI =================
  function buildPanel() {
    const panel = document.createElement('div');
    panel.id = 'boss-filter-panel';
    panel.style.cssText = [
      'position:fixed', 'left:auto', 'top:120px', 'right:20px', 'z-index:2147483000',
      'width:340px', 'background:#ffffff', 'border:1px solid #e5e5e5',
      'border-radius:12px', 'box-shadow:0 8px 24px rgba(0,0,0,0.15)',
      'font-family:-apple-system,"Microsoft YaHei",sans-serif', 'color:#333',
      'padding:0', 'overflow:hidden', 'max-height:80vh', 'overflow-y:auto',
    ].join(';');

    function makeCheckboxes(levels, dataAttr, selectedSet) {
      return levels.map((l) => {
        const checked = selectedSet.has(l.id) ? 'checked' : '';
        return `<label style="display:flex;align-items:center;font-size:12px;cursor:pointer;width:50%;box-sizing:border-box;padding:2px 0;">
          <input type="checkbox" data-${dataAttr}="${l.id}" ${checked} style="margin-right:6px;flex-shrink:0;"/><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${l.label}</span></label>`;
      }).join('');
    }

    const activeCheckboxes = makeCheckboxes(ACTIVE_LEVELS, 'active', selectedActive);
    const degreeCheckboxes = makeCheckboxes(DEGREE_LEVELS, 'degree', selectedDegree);
    const expCheckboxes = makeCheckboxes(EXP_LEVELS, 'exp', selectedExp);

    panel.innerHTML = `
      <div id="boss-filter-head" style="background:#00c7a3;color:#fff;padding:12px 14px;font-weight:bold;font-size:14px;cursor:move;user-select:none;">
        筛选自动沟通面板
      </div>
      <div style="padding:14px;">

        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="active" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">HR活跃度（多选）</span>
            <span class="fold-arrow" data-fold="active" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-active" style="padding:8px 12px;display:none;flex-wrap:wrap;">
            ${activeCheckboxes}
          </div>
        </div>

        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="degree" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">学历要求（多选）</span>
            <span class="fold-arrow" data-fold="degree" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-degree" style="padding:8px 12px;display:none;flex-wrap:wrap;">
            ${degreeCheckboxes}
          </div>
        </div>

        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="exp" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">工作经验（多选）</span>
            <span class="fold-arrow" data-fold="exp" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-exp" style="padding:8px 12px;display:none;flex-wrap:wrap;">
            ${expCheckboxes}
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <label style="font-size:13px;">沟通数量</label>
          <input id="boss-filter-count" type="number" min="1" value="${state.targetCount}" style="width:70px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <label style="font-size:13px;">间隔(秒)</label>
          <input id="boss-filter-gap" type="number" min="2" value="${state.gapMs/1000}" style="width:70px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
        </div>

        <div style="display:flex;gap:8px;">
          <button id="boss-filter-start" style="flex:1;background:#00c7a3;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">开始</button>
          <button id="boss-filter-pause" style="flex:1;background:#ffa500;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">暂停</button>
          <button id="boss-filter-stop" style="flex:1;background:#f56c6c;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">停止</button>
        </div>

        <div id="boss-filter-status" style="margin-top:12px;font-size:12px;color:#666;text-align:center;">
          已沟通 0 · 跳过 0
        </div>

        <div style="margin-top:10px;border:1px solid #eee;border-radius:8px;overflow:hidden;">
          <div data-fold="log" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:12px;font-weight:bold;color:#666;">运行日志</span>
            <span style="display:flex;align-items:center;">
              <span id="boss-filter-copy" style="font-size:12px;color:#00c7a3;cursor:pointer;margin-right:10px;">复制</span>
              <span id="boss-filter-clear" style="font-size:12px;color:#00c7a3;cursor:pointer;margin-right:10px;">清空</span>
              <span class="fold-arrow" data-fold="log" style="color:#999;pointer-events:none;">▼</span>
            </span>
          </div>
          <div id="fold-log" style="display:none;">
            <div id="boss-filter-log" style="height:140px;overflow-y:auto;background:#f7f7f7;border-top:1px solid #eee;padding:6px 8px;font-family:Consolas,monospace;white-space:pre-wrap;"></div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(panel);

    const head = panel.querySelector('#boss-filter-head');
    let drag = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;
    head.addEventListener('mousedown', (e) => {
      drag = true;
      const rect = panel.getBoundingClientRect();
      startX = e.clientX; startY = e.clientY;
      startLeft = rect.left; startTop = rect.top;
      panel.style.left = startLeft + 'px';
      panel.style.top = startTop + 'px';
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
      e.preventDefault(); e.stopPropagation();
    });
    document.addEventListener('mousemove', (e) => {
      if (!drag) return;
      panel.style.left = (startLeft + e.clientX - startX) + 'px';
      panel.style.top = (startTop + e.clientY - startY) + 'px';
    });
    document.addEventListener('mouseup', () => { drag = false; });

    function toggleFold(key) {
      const body = panel.querySelector('#fold-' + key);
      const arrow = panel.querySelector('.fold-arrow[data-fold="' + key + '"]');
      if (!body) return;
      if (body.style.display === 'none') {
        body.style.display = (key === 'log') ? 'block' : 'flex';
        if (arrow) arrow.textContent = '▲';
      } else {
        body.style.display = 'none';
        if (arrow) arrow.textContent = '▼';
      }
    }
    panel.querySelectorAll('div[data-fold]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFold(el.getAttribute('data-fold'));
      });
    });

    const copyBtn = panel.querySelector('#boss-filter-copy');
    const clearBtn = panel.querySelector('#boss-filter-clear');
    if (copyBtn) copyBtn.addEventListener('click', (e) => e.stopPropagation());
    if (clearBtn) clearBtn.addEventListener('click', (e) => e.stopPropagation());

    function refreshCheckboxes() {
      panel.querySelectorAll('input[data-active]').forEach((cb) => {
        cb.checked = selectedActive.has(cb.getAttribute('data-active'));
      });
      panel.querySelectorAll('input[data-degree]').forEach((cb) => {
        cb.checked = selectedDegree.has(cb.getAttribute('data-degree'));
      });
      panel.querySelectorAll('input[data-exp]').forEach((cb) => {
        cb.checked = selectedExp.has(cb.getAttribute('data-exp'));
      });
    }

    panel.querySelectorAll('input[data-active]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.getAttribute('data-active');
        cascadeCheck(selectedActive, ACTIVE_LEVELS, id, cb.checked, id === 'all');
        refreshCheckboxes();
        log('活跃档位更新: ' + ACTIVE_LEVELS.filter((l) => selectedActive.has(l.id)).map((l) => l.label).join('、'));
      });
    });

    panel.querySelectorAll('input[data-degree]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.getAttribute('data-degree');
        cascadeCheck(selectedDegree, DEGREE_LEVELS, id, cb.checked, false);
        refreshCheckboxes();
        log('学历档位更新: ' + DEGREE_LEVELS.filter((l) => selectedDegree.has(l.id)).map((l) => l.label).join('、'));
      });
    });

    panel.querySelectorAll('input[data-exp]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.getAttribute('data-exp');
        cascadeCheck(selectedExp, EXP_LEVELS, id, cb.checked, false);
        refreshCheckboxes();
        log('经验档位更新: ' + EXP_LEVELS.filter((l) => selectedExp.has(l.id)).map((l) => l.label).join('、'));
      });
    });

    panel.querySelector('#boss-filter-start').addEventListener('click', () => {
      try {
        const c = parseInt(panel.querySelector('#boss-filter-count').value, 10);
        const g = parseInt(panel.querySelector('#boss-filter-gap').value, 10);
        state.targetCount = c > 0 ? c : state.targetCount;
        state.gapMs = (g >= 2 ? g : 2) * 1000;
        state.delivered = 0;
        state.skipped = 0;
        state.paused = false;
        updatePanel();
        log('点击了「开始」按钮，将从当前选中的职位开始投递');
        if (!state.running) run();
      } catch (err) {
        log('【开始按钮异常】', err && err.message ? err.message : String(err));
      }
    });

    panel.querySelector('#boss-filter-pause').addEventListener('click', () => {
      if (!state.running) return;
      state.paused = !state.paused;
      log(state.paused ? '已暂停' : '继续');
      updatePanel();
    });

    panel.querySelector('#boss-filter-stop').addEventListener('click', () => {
      state.abort = true; state.paused = false; state.running = false;
      log('已停止');
      updatePanel();
    });

    panel.querySelector('#boss-filter-clear').addEventListener('click', (e) => {
      e.stopPropagation();
      panel.querySelector('#boss-filter-log').innerHTML = '';
    });

    panel.querySelector('#boss-filter-copy').addEventListener('click', (e) => {
      e.stopPropagation();
      const box = panel.querySelector('#boss-filter-log');
      const text = Array.from(box.children).map((c) => c.textContent).join('\n');
      try { navigator.clipboard.writeText(text).then(() => log('日志已复制')); }
      catch (err) {
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta);
        ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
        log('日志已复制');
      }
    });
  }

  function updatePanel() {
    const status = document.querySelector('#boss-filter-status');
    if (status) {
      const txt = state.running
        ? (state.paused ? '已暂停' : '沟通中') + ` · 沟通${state.delivered}/跳过${state.skipped}`
        : `已沟通 ${state.delivered} · 跳过 ${state.skipped}`;
      status.textContent = txt;
    }
    const pauseBtn = document.querySelector('#boss-filter-pause');
    if (pauseBtn) pauseBtn.textContent = state.paused ? '继续' : '暂停';
  }

  function onReady() {
    buildPanel();
    log('筛选沟通脚本已加载。勾选活跃/学历/经验档位后点「开始」。');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
