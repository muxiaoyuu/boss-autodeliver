// ==UserScript==
// @name         BOSS直聘 依次自动投递（1.0 基础版）
// @namespace    https://www.zhipin.com/
// @version      1.0
// @description  【1.0】从上到下依次自动投递，无筛选功能，带控制面板：可设置投递数量、间隔，支持开始/暂停/停止
// @author       mxy
// @match        https://www.zhipin.com/*
// @match        https://*.zhipin.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

// ============================================================
//  BOSS直聘 自动投递脚本 1.0 版
//  功能：从上到下依次自动投递（立即沟通→留在此页→下一个）
//  无任何筛选条件，按列表顺序逐个投递
//  升级说明：
//    - 2.0 新增 HR活跃度/学历/经验 三级筛选
//    - 3.0 新增 薪资范围筛选 + 随机投递间隔
// ============================================================

(function () {
  'use strict';

  // ================= 聊天页拦截 =================
  // 关键：如果脚本在聊天页被激活（说明误跳转/重载到了 chat 页），
  //      立即跳回列表页，不在 chat 页做任何事。
  const CHAT_PAGE_REG = /\/web\/geek\/chat/;

  function currentIsChatPage() {
    return CHAT_PAGE_REG.test(location.href);
  }

  // 用 localStorage 持久化列表页 URL（跨页面跳转/重载仍能找回）
  const LIST_URL_KEY = 'boss_apply_list_url';

  // 判断当前是否为"岗位列表页"（严格：URL 含 /web/geek/jobs，且不是 chat）
  function isJobListPage() {
    return /\/web\/geek\/jobs/.test(location.href) && !currentIsChatPage();
  }

  function saveListUrl() {
    // 只在真正的列表页才保存 URL，避免把带 jobId 的详情 URL 存进去
    if (isJobListPage()) {
      try { localStorage.setItem(LIST_URL_KEY, location.href); } catch (e) {}
    }
  }

  function loadListUrl() {
    try { return localStorage.getItem(LIST_URL_KEY) || ''; } catch (e) { return ''; }
  }

  // 如果在聊天页，立即跳回列表页（整页跳转，确保离开 chat）
  if (currentIsChatPage()) {
    const target = loadListUrl() || 'https://www.zhipin.com/web/geek/jobs';
    // 记录本次跳转（调试用）
    try { console.log('[BOSS投递] 检测到聊天页，跳回列表:', target); } catch (e) {}
    location.replace(target);
    return; // 终止脚本，不在 chat 页继续
  }

  // 在列表页，保存 URL
  saveListUrl();

  // ================= 默认配置 =================
  const DEFAULTS = {
    targetCount: 10,   // 投递数量
    gapMs: 3000,       // 间隔时间(毫秒)
  };

  // 按钮识别关键词
  // 注意：「立即沟通」入口按钮只保留「立即沟通」，绝不含「继续沟通」，
  //      否则会误把「继续沟通」按钮当入口点，导致流程错乱
  const CHAT_KEYWORDS = ['立即沟通'];
  const STAY_KEYWORDS = ['留在此页', '留在当前页', '继续浏览', '留在本页'];
  const CONTINUE_KEYWORDS = ['继续沟通'];

  const log = (...args) => {
    try { console.log('[BOSS投递]', ...args); } catch (e) {}
    // 同时写入面板日志区（日志区优先，确保一定能看到）
    const msg = args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
    try { addLogLine(msg); } catch (e) {}
  };

  // 面板日志区（最多保留最近 500 条，确保早期日志不被冲掉）
  function addLogLine(msg) {
    const box = document.querySelector('#boss-log-box');
    if (!box) return;
    const line = document.createElement('div');
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    line.textContent = `[${time}] ${msg}`;
    line.style.cssText = 'padding:1px 0;font-size:11px;color:#555;word-break:break-all;';
    box.appendChild(line);
    // 自动滚动到底部
    box.scrollTop = box.scrollHeight;
    // 限制条数（放宽到 500）
    while (box.children.length > 500) {
      box.removeChild(box.firstChild);
    }
  }

  // ================= 状态 =================
  let state = {
    targetCount: DEFAULTS.targetCount,
    gapMs: DEFAULTS.gapMs,
    running: false,
    paused: false,
    delivered: 0,
    abort: false,
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ================= 按钮查找（改进版） =================
  // 优先用精确文本，其次用 includes 模糊匹配；返回“最像按钮”的元素
  function findButton(keywords) {
    // 1) 先找所有 a/button
    let candidates = Array.from(document.querySelectorAll('a, button'));
    for (const kw of keywords) {
      for (const el of candidates) {
        const t = (el.innerText || '').trim();
        if (el.offsetParent === null) continue; // 不可见跳过
        if (t === kw) return el;                // 精确命中优先
      }
    }
    // 2) 精确没中，再用 includes 模糊匹配 a/button
    for (const kw of keywords) {
      for (const el of candidates) {
        const t = (el.innerText || '').trim();
        if (el.offsetParent === null) continue;
        if (t.includes(kw) && t.length <= kw.length + 6) return el;
      }
    }
    // 3) 兜底：遍历所有元素，找文本命中且本身较小（叶子节点）
    const all = document.querySelectorAll('a, button, span, div');
    for (const kw of keywords) {
      for (const el of all) {
        const t = (el.innerText || '').trim();
        if (el.offsetParent === null) continue;
        if (t === kw) {
          const btn = el.closest('a, button');
          return btn || el;
        }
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

  // ================= 聊天页跳转兜底 =================
  // 记录列表页 URL（投递开始前/每次在列表页时更新）
  let listPageUrl = '';

  function rememberListUrl() {
    // 只在真正的列表页才更新，避免把详情页/聊天页 URL 记进去
    if (isJobListPage()) {
      listPageUrl = location.href;
      saveListUrl(); // 同时持久化到 localStorage
    }
  }

  // 判断当前是否跳转到了聊天页
  function isOnChatPage() {
    return /\/web\/geek\/chat/.test(location.href);
  }

  // 如果误跳到聊天页，强制跳回列表页
  async function goBackIfChat() {
    if (!isOnChatPage()) return false;
    log('[兜底] 检测到跳转到聊天页，强制返回列表');
    // 优先用本地记录的列表页 URL，其次 localStorage，最后默认列表页
    const target = listPageUrl || loadListUrl() || 'https://www.zhipin.com/web/geek/jobs';
    log('[兜底] 目标列表页=' + target);
    // 用 replace 整页跳回列表
    location.replace(target);
    return true;
  }

  // ================= 左侧职位卡片定位 =================
  // BOSS 列表页职位卡片的常见选择器（多兜底）
  const JOB_CARD_SELECTORS = [
    'li.job-card-wrapper',
    '.job-card-wrapper',
    'li.job-primary',
    '.job-primary',
    'li[class*="job-card"]',
    'div[class*="job-card"]',
  ];

  function getJobCards() {
    for (const sel of JOB_CARD_SELECTORS) {
      const els = document.querySelectorAll(sel);
      if (els.length > 0) return Array.from(els);
    }
    return [];
  }

  // 持久化的"当前要投的职位索引"，用 localStorage 跨跳转/重载保持
  const JOB_INDEX_KEY = 'boss_apply_job_index';

  function getJobIndex() {
    try { return parseInt(localStorage.getItem(JOB_INDEX_KEY) || '0', 10); } catch (e) { return 0; }
  }

  function setJobIndex(n) {
    try { localStorage.setItem(JOB_INDEX_KEY, String(n)); } catch (e) {}
  }

  // 点击第 index 个职位卡片，让右侧详情切换到该职位
  // 用持久化索引，确保每次投递后严格递增，绝不重复
  async function clickJobByIndex(index) {
    const cards = getJobCards();
    log(`[切职位] 找到职位卡片 ${cards.length} 个，目标索引=${index}`);
    if (cards.length === 0) {
      log('[切职位] 未找到职位卡片列表');
      return false;
    }
    if (index < 0 || index >= cards.length) {
      log(`[切职位] 索引 ${index} 超出范围（共 ${cards.length} 个），已到末尾`);
      return false;
    }
    const card = cards[index];
    try {
      card.scrollIntoView({ block: 'center' });
      card.click();
      log(`[切职位] 已切换到第 ${index + 1} 个职位`);
      return true;
    } catch (e) {
      log('[切职位] 切换职位失败:', e);
      return false;
    }
  }

  // ================= 单次投递 =================
  // 核心：点「立即沟通」后，只精准点击「留在此页」，绝不点「继续沟通」
  async function deliverOne() {
    log(`[投递] 开始投递第 ${state.delivered + 1} 个，当前URL=${location.href}`);
    // 1. 点「立即沟通」
    const chatBtn = await waitForButton(CHAT_KEYWORDS, 10000);
    if (!chatBtn) {
      log('[投递] 未找到「立即沟通」按钮，可能该职位已沟通过');
      return false;
    }
    log('[投递] 找到「立即沟通」按钮，准备点击');
    if (!clickEl(chatBtn, '立即沟通')) return false;

    // 点击后立刻检查是否误跳转到聊天页（说明点的是「继续沟通」）
    await sleep(600);
    if (isOnChatPage()) {
      log('[投递] 点击「立即沟通」后跳到了聊天页，该职位可能已沟通过，跳回并跳过');
      await goBackIfChat();
      return false;
    }

    // 2. 只等「留在此页」出现并点击，完全忽略「继续沟通」
    log('[投递] 等待「留在此页」按钮...');
    const stayBtn = await waitForButton(STAY_KEYWORDS, 10000);
    if (!stayBtn) {
      log('[投递] 未找到「留在此页」按钮');
      return false;
    }
    log('[投递] 找到「留在此页」按钮，准备点击');
    await sleep(500);
    if (!clickEl(stayBtn, '留在此页')) return false;

    // 兜底：如果点了「留在此页」仍误跳到聊天页，立即跳回
    await sleep(800);
    await goBackIfChat();

    state.delivered += 1;
    updatePanel();
    log(`[投递] 成功，已投递 ${state.delivered} / ${state.targetCount}`);
    return true;
  }

  // ================= 主循环 =================
  async function run() {
    if (state.running) return;
    state.running = true;
    state.paused = false;
    state.abort = false;
    try {
      updatePanel();
      rememberListUrl();
      log(`开始投递：目标 ${state.targetCount} 个，间隔 ${state.gapMs}ms，列表页=${listPageUrl}`);
      log(`当前职位索引起点=${getJobIndex()}`);

      while (state.delivered < state.targetCount) {
        // 暂停检查
        while (state.paused && !state.abort) {
          await sleep(300);
        }
        if (state.abort) break;

        // 兜底：如果当前误在聊天页，先退回来
        await goBackIfChat();

        // 每次在列表页时刷新记录（防止列表页 URL 变化）
        rememberListUrl();

        const ok = await deliverOne();
        if (!ok) {
          // 投递失败（可能该职位已沟通过、找不到按钮），跳过它，切下一个继续
          log('[主循环] 当前职位投递失败/已沟通过，跳过，切下一个');
          await sleep(600);
          const nextIdx = getJobIndex() + 1;
          setJobIndex(nextIdx);
          const moved = await clickJobByIndex(nextIdx);
          if (!moved) {
            log('无法切换到下一个职位（可能已到列表末尾），停止');
            break;
          }
          // 间隔等待后继续
          await sleep(state.gapMs);
          continue;
        }

        // 投完一个后，把索引 +1，切到下一个职位（严格递增，绝不重复）
        await sleep(600);
        const nextIdx = getJobIndex() + 1;
        setJobIndex(nextIdx);
        const moved = await clickJobByIndex(nextIdx);
        if (!moved) {
          log('无法切换到下一个职位（可能已到列表末尾），停止');
          break;
        }

        // 投满就停
        if (state.delivered >= state.targetCount) break;

        // 间隔等待（可被暂停/停止打断）
        const waitStart = Date.now();
        while (Date.now() - waitStart < state.gapMs) {
          if (state.abort) break;
          while (state.paused && !state.abort) {
            await sleep(300);
          }
          if (state.abort) break;
          await sleep(200);
        }
        if (state.abort) break;
      }

      log('本轮结束，共投递', state.delivered, '个');
    } catch (err) {
      log('【脚本异常】', err && err.message ? err.message : String(err));
      log('【异常堆栈】', err && err.stack ? err.stack : '');
    } finally {
      state.running = false;
      state.paused = false;
      updatePanel();
    }
  }

  // ================= 控制面板 UI =================
  function buildPanel() {
    const panel = document.createElement('div');
    panel.id = 'boss-apply-panel';
    panel.style.cssText = [
      'position:fixed',
      'right:20px',
      'bottom:20px',
      'z-index:2147483000',
      'width:260px',
      'background:#ffffff',
      'border:1px solid #e5e5e5',
      'border-radius:12px',
      'box-shadow:0 8px 24px rgba(0,0,0,0.15)',
      'font-family:-apple-system,"Microsoft YaHei",sans-serif',
      'color:#333',
      'padding:0',
      'overflow:hidden',
    ].join(';');

    panel.innerHTML = `
      <div id="boss-panel-head" style="background:#00c7a3;color:#fff;padding:12px 14px;font-weight:bold;font-size:14px;cursor:move;user-select:none;">
        自动投递控制面板
      </div>
      <div style="padding:14px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <label style="font-size:13px;">投递数量</label>
          <input id="boss-count" type="number" min="1" value="${state.targetCount}" style="width:80px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <label style="font-size:13px;">间隔(秒)</label>
          <input id="boss-gap" type="number" min="2" value="${state.gapMs/1000}" style="width:80px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
        </div>
        <div style="display:flex;gap:8px;">
          <button id="boss-start" style="flex:1;background:#00c7a3;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">开始</button>
          <button id="boss-pause" style="flex:1;background:#ffa500;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">暂停</button>
          <button id="boss-stop" style="flex:1;background:#f56c6c;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">停止</button>
        </div>
        <div id="boss-status" style="margin-top:12px;font-size:12px;color:#666;text-align:center;">
          已投递 0 / ${state.targetCount}
        </div>
        <div style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;">
          <span style="font-size:12px;color:#999;">运行日志</span>
          <span>
            <span id="boss-log-copy" style="font-size:12px;color:#00c7a3;cursor:pointer;margin-right:10px;">复制</span>
            <span id="boss-log-clear" style="font-size:12px;color:#00c7a3;cursor:pointer;">清空</span>
          </span>
        </div>
        <div id="boss-log-box" style="margin-top:4px;height:180px;overflow-y:auto;background:#f7f7f7;border:1px solid #eee;border-radius:6px;padding:6px 8px;font-family:Consolas,monospace;white-space:pre-wrap;"></div>
      </div>
    `;
    document.body.appendChild(panel);

    // 拖拽
    const head = panel.querySelector('#boss-panel-head');
    let drag = false, ox = 0, oy = 0;
    head.addEventListener('mousedown', (e) => {
      drag = true;
      ox = e.clientX - panel.offsetLeft;
      oy = e.clientY - panel.offsetTop;
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!drag) return;
      panel.style.left = (e.clientX - ox) + 'px';
      panel.style.top = (e.clientY - oy) + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });
    document.addEventListener('mouseup', () => { drag = false; });

    // 事件绑定
    panel.querySelector('#boss-start').addEventListener('click', () => {
      try {
        const c = parseInt(panel.querySelector('#boss-count').value, 10);
        const g = parseInt(panel.querySelector('#boss-gap').value, 10);
        state.targetCount = c > 0 ? c : state.targetCount;
        state.gapMs = (g >= 2 ? g : 2) * 1000;
        state.delivered = 0;
        state.paused = false;
        setJobIndex(0); // 重置职位索引，从第 1 个开始
        updatePanel();
        log('点击了「开始」按钮');
        if (!state.running) run();
      } catch (err) {
        log('【开始按钮异常】', err && err.message ? err.message : String(err));
      }
    });

    panel.querySelector('#boss-pause').addEventListener('click', () => {
      if (!state.running) return;
      state.paused = !state.paused;
      log(state.paused ? '已暂停' : '继续');
      updatePanel();
    });

    panel.querySelector('#boss-stop').addEventListener('click', () => {
      state.abort = true;
      state.paused = false;
      state.running = false;
      log('已停止');
      updatePanel();
    });

    panel.querySelector('#boss-log-clear').addEventListener('click', () => {
      const box = panel.querySelector('#boss-log-box');
      box.innerHTML = '';
    });

    panel.querySelector('#boss-log-copy').addEventListener('click', () => {
      const box = panel.querySelector('#boss-log-box');
      const text = Array.from(box.children).map((c) => c.textContent).join('\n');
      try {
        navigator.clipboard.writeText(text).then(() => log('日志已复制到剪贴板'));
      } catch (e) {
        // 兜底：用 textarea 复制
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        log('日志已复制到剪贴板');
      }
    });
  }

  function updatePanel() {
    const status = document.querySelector('#boss-status');
    if (status) {
      const txt = state.running
        ? (state.paused ? '已暂停' : '投递中') + ` · ${state.delivered}/${state.targetCount}`
        : `已投递 ${state.delivered} / ${state.targetCount}`;
      status.textContent = txt;
    }
    const pauseBtn = document.querySelector('#boss-pause');
    if (pauseBtn) pauseBtn.textContent = state.paused ? '继续' : '暂停';
  }

  // ================= 启动 =================
  function onReady() {
    buildPanel();
    log('控制面板已注入。请在面板里设置数量/间隔，点击「开始」。');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
