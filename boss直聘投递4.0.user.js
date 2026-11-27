// ==UserScript==
// @name         BOSS直聘 自动投递（4.0 完整版）
// @namespace    https://www.zhipin.com/
// @version      4.1
// @description  【4.1】HR活跃度+学历+经验+薪资+城市+职位标题关键词（白名单）+排除关键词（黑名单）七级筛选
// @author       mxy
// @match        https://www.zhipin.com/*
// @match        https://*.zhipin.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

// ============================================================
//  BOSS直聘 自动投递脚本 4.1 版（最新完整版）
//  功能：
//    - HR活跃度筛选（在线/刚刚/今日/3日内/本周/2周内/本月，级联包含）
//    - 学历筛选（学历不限~博士，级联包含，默认本科）
//    - 工作经验筛选（不限~10年以上，级联包含，默认1-3年；在校生/应届生独立勾选）
//    - 薪资范围筛选（手动输入最低/最高K，范围有交集即符合；可勾选是否沟通"面议"）
//    - 城市筛选（一线城市+新一线城市默认勾选，可自定义最多5个城市；都不选=全国）
//    - 职位标题关键词筛选（白名单，标题命中任一即沟通；默认 ai/AI/python/agent/rag/后端/大模型/2026届/人工智能/智能体/LLM）
//    - 职位标题排除关键词筛选（黑名单，命中任一即跳过，优先级高于白名单；默认 猎头/销售/经理）
//    - 随机投递间隔（默认3-6秒，可视化可调整，模拟人工操作）
//  相比 4.0 新增：职位标题排除关键词（黑名单）筛选
// ============================================================

(function () {
  'use strict';

  // ================= 活跃档位定义 =================
  // level 越大越宽松；勾选某档自动包含所有 level 更小（更活跃/更严格）的档位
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
  // level 越大学历越高；勾选高学历自动包含所有更低学历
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
  // level 越大经验要求越高；勾选高经验自动包含所有更低经验
  // independent=true 的档位不参与级联包含，独立勾选
  const EXP_LEVELS = [
    { id: 'e_any',      label: '不限',       keywords: ['不限'],       level: 1, defaultOn: false, independent: true },
    { id: 'e_student',  label: '在校生',     keywords: ['在校生'],     level: 2, defaultOn: false, independent: true },
    { id: 'e_fresh',    label: '应届生',     keywords: ['应届生'],     level: 3, defaultOn: true, independent: true },
    { id: 'e_unlimited',label: '经验不限',   keywords: ['经验不限'],   level: 4, defaultOn: false },
    { id: 'e_1',        label: '1年以内',    keywords: ['1年以内'],    level: 5, defaultOn: false },
    { id: 'e_1_3',      label: '1-3年',      keywords: ['1-3年'],      level: 6, defaultOn: true },
    { id: 'e_3_5',      label: '3-5年',      keywords: ['3-5年'],      level: 7, defaultOn: false },
    { id: 'e_5_10',     label: '5-10年',     keywords: ['5-10年'],     level: 8, defaultOn: false },
    { id: 'e_10',       label: '10年以上',   keywords: ['10年以上'],   level: 9, defaultOn: false },
  ];

  // ================= 城市档位定义 =================
  // 一线城市 + 新一线城市，默认全部勾选；自定义城市最多 5 个，用户手填
  // group: 'tier1' 一线 / 'new1' 新一线 / 'custom' 自定义
  const CITY_TIER1 = [
    { id: 'c_beijing',  label: '北京' },
    { id: 'c_shanghai', label: '上海' },
    { id: 'c_guangzhou',label: '广州' },
    { id: 'c_shenzhen', label: '深圳' },
  ];
  const CITY_NEW1 = [
    { id: 'c_chengdu',   label: '成都' },
    { id: 'c_hangzhou',  label: '杭州' },
    { id: 'c_chongqing', label: '重庆' },
    { id: 'c_wuhan',     label: '武汉' },
    { id: 'c_xian',      label: '西安' },
    { id: 'c_suzhou',    label: '苏州' },
    { id: 'c_tianjin',   label: '天津' },
    { id: 'c_nanjing',   label: '南京' },
    { id: 'c_changsha',  label: '长沙' },
    { id: 'c_zhengzhou', label: '郑州' },
    { id: 'c_dongguan',  label: '东莞' },
    { id: 'c_qingdao',   label: '青岛' },
    { id: 'c_shenyang',  label: '沈阳' },
    { id: 'c_ningbo',    label: '宁波' },
    { id: 'c_kunming',   label: '昆明' },
  ];
  // 所有可选城市（一线 + 新一线），用于识别匹配
  const CITY_OPTIONS = [...CITY_TIER1, ...CITY_NEW1];
  // 自定义城市：固定 5 个输入位，用户填城市名
  const CUSTOM_CITY_COUNT = 5;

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
  const DEFAULTS = { targetCount: 50, gapMin: 3000, gapMax: 6000 };

  let state = {
    targetCount: DEFAULTS.targetCount,
    gapMin: DEFAULTS.gapMin,
    gapMax: DEFAULTS.gapMax,
    running: false,
    paused: false,
    delivered: 0,
    skipped: 0,
    abort: false,
    salaryMin: 0,
    salaryMax: 0,
    salaryNegotiable: true,
    customCities: [],   // 自定义城市名数组（最多 5 个）
    titleKeywords: [],  // 职位标题关键词数组（命中任一即沟通，白名单）
    excludeKeywords: [], // 职位标题排除关键词数组（命中任一即跳过，黑名单，优先级高于白名单）
  };

  // 职位标题关键词默认值（可删除）
  const DEFAULT_TITLE_KEYWORDS = ['ai', 'AI', 'python', 'agent', 'rag', '后端', '大模型', '2026届', '人工智能', '智能体', 'LLM', 'FDE'];
  // 职位标题排除关键词默认值（可删除，命中即跳过不沟通）
  const DEFAULT_EXCLUDE_KEYWORDS = ['猎头', '销售', '经理', '电商', '测试', '产品', '视频', '训练', '漫剧', 'Java', '前端', '评测', '动漫', '音', '抽卡', '讲师', '老师', 'AIGC', '生成', '剧'];

  // ================= 级联勾选集合 =================
  // selectedActive/selectedDegree/selectedExp 存的是「勾选的档位 id」
  let selectedActive = new Set();
  let selectedDegree = new Set();
  let selectedExp = new Set();
  let selectedCity = new Set(); // 勾选的城市 label（含自定义城市名）；默认为空 = 全国（不限城市）

  // 职位标题关键词初始化为默认值
  state.titleKeywords = [...DEFAULT_TITLE_KEYWORDS];
  state.excludeKeywords = [...DEFAULT_EXCLUDE_KEYWORDS];

  // 初始化：按 defaultOn 计算级联（勾选某档 = 勾选它及所有 level 更小的档）
  // independent 档位不参与级联，只按自己的 defaultOn 决定
  function initCascade(set, levels) {
    const maxDefault = levels.filter((l) => l.defaultOn && !l.independent).reduce((mx, l) => Math.max(mx, l.level), 0);
    levels.forEach((l) => {
      if (!l.independent && l.level <= maxDefault) set.add(l.id);
    });
    // independent 档位单独按 defaultOn 处理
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

  // ================= 识别：在「右侧详情面板」内识别 =================
  // 定位右侧详情面板：从「立即沟通」按钮向上找，找到「同时包含活跃状态」的祖先容器
  // 这样能定位到包含「发布者信息区」（活跃状态所在处）的完整右侧面板，
  // 又不至于大到包含左侧职位列表（避免串味）。
  function getDetailContainer() {
    const chatBtn = findButton(['立即沟通']);
    if (!chatBtn) return null;

    // 活跃状态关键词（用于判断容器是否已包含发布者信息区）
    const activeWords = ACTIVE_LEVELS.filter((l) => l.id !== 'all').flatMap((l) => l.keywords);

    // 向上逐层查找，找到第一个「包含活跃状态词」的容器
    let node = chatBtn;
    for (let i = 0; i < 12; i++) {
      node = node.parentElement;
      if (!node) break;
      // 检查这个容器内是否包含活跃状态词（如"今日活跃""本周活跃"等）
      const txt = normalize(node.innerText || '');
      if (txt.length > 2000) continue; // 太大（可能已包含左侧列表），跳过继续向上会更大，直接放弃
      for (const w of activeWords) {
        if (txt.includes(normalize(w))) {
          return node; // 这个容器同时包含「立即沟通」和「活跃状态」，就是右侧详情面板
        }
      }
    }

    // 兜底：往上找 6 层，取一个较大的容器
    let fallback = chatBtn;
    for (let i = 0; i < 6; i++) {
      if (fallback.parentElement) fallback = fallback.parentElement;
      else break;
    }
    return fallback;
  }

  // 归一化：去掉所有空白字符，便于匹配
  function normalize(s) {
    return (s || '').replace(/\s+/g, '');
  }

  // 在指定容器内扫描文字（只在指定容器内，不做全页兜底）
  function scanTextInScope(keywords, scope, exactOnly) {
    const root = scope || document;
    const els = root.querySelectorAll('*');
    for (const el of els) {
      if (el.children.length > 0) continue; // 只取叶子元素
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

  // 识别 HR 活跃状态（在右侧详情面板内精确匹配，避免串到左侧列表）
  function detectActive() {
    const scope = getDetailContainer();
    // 优先匹配更具体的活跃状态词（长的），"在线"这种短词放最后，避免误判
    const ordered = [...ACTIVE_LEVELS].sort((a, b) => {
      if (a.id === 'all') return 1;
      if (b.id === 'all') return -1;
      // 关键词越长的越优先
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
    // 兜底全页（scope 为空时）
    for (const lvl of ordered) {
      if (lvl.id === 'all') continue;
      for (const kw of lvl.keywords) {
        const hit = scanTextInScope([kw], null, true);
        if (hit) return { levelId: lvl.id, label: lvl.label, text: kw };
      }
    }
    return null;
  }

  // 识别学历：优先具体学历词，最后才"学历不限"；"学历不限"精确匹配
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
    return null;
  }

  // 识别经验：优先具体经验词，最后才"不限/经验不限"；"不限"精确匹配避免误判
  function detectExp() {
    const scope = getDetailContainer();
    // "在校/应届"组合词单独优先识别：同时属于"在校生"和"应届生"两个档位
    const comboKw = ['在校/应届', '在校/应届生'];
    for (const kw of comboKw) {
      const hit = scanTextInScope([kw], scope, false);
      if (hit) return { levelId: 'e_student_fresh', label: '在校/应届', text: kw };
    }
    const ordered = [...EXP_LEVELS].sort((a, b) => b.level - a.level);
    for (const lvl of ordered) {
      const isAnyType = (lvl.id === 'e_any' || lvl.id === 'e_unlimited');
      const exact = isAnyType;
      for (const kw of lvl.keywords) {
        const hit = scanTextInScope([kw], scope, exact);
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
    // "在校/应届"组合：勾选"在校生"或"应届生"任一即符合
    if (exp.levelId === 'e_student_fresh') {
      return selectedExp.has('e_student') || selectedExp.has('e_fresh');
    }
    return selectedExp.has(exp.levelId);
  }

  // ================= 城市识别与匹配 =================
  // 城市出现在详情里的一个短字段（如"宜昌""苏州""成都"），
  // 也可能是卡片底部"城市·区域"的形式（如"武汉·江夏区"）。
  function detectCity() {
    const scope = getDetailContainer();
    const root = scope || document;
    // 收集所有可选城市名 + 自定义城市名，作为匹配关键词
    const names = CITY_OPTIONS.map((c) => c.label);
    const custom = (state.customCities || []).map((s) => (s || '').trim()).filter(Boolean);
    const allNames = [...names, ...custom];
    if (allNames.length === 0) return null;

    // 先在详情容器内扫
    let hit = scanCityInScope(allNames, root);
    if (hit) return hit;

    // 兜底全页扫（职位卡片底部的城市区域）
    hit = scanCityInScope(allNames, document);
    return hit;
  }

  // 在指定容器内扫描城市名；优先精确匹配"城市名"整段（叶子文本含"·"时取首段）
  function scanCityInScope(names, root) {
    if (!root) return null;
    const els = root.querySelectorAll('*');
    for (const el of els) {
      if (el.children.length > 0) continue; // 只取叶子元素
      const raw = (el.innerText || '').trim();
      if (!raw || raw.length > 30) continue;
      const t = normalize(raw);
      if (!t) continue;
      // 1) 整段精确匹配城市名（含"武汉·江夏区"这种取首段）
      for (const name of names) {
        const nn = normalize(name);
        if (!nn) continue;
        if (t === nn) return { name, text: name };
        // 城市名后跟"·"或"-"或空格再接区域，取首段
        const m = t.match(new RegExp('^' + nn + '(?:[··.、\\-\\s].*)?$'));
        if (m) return { name, text: name };
      }
      // 2) 包含匹配（叶子文本里含城市名，且文本不太长，避免误判）
      for (const name of names) {
        const nn = normalize(name);
        if (!nn) continue;
        if (t.includes(nn) && raw.length <= 12) return { name, text: name };
      }
    }
    return null;
  }

  function cityMatched(city) {
    // 未勾选任何城市 = 全国（不限城市）
    if (selectedCity.size === 0) return true;
    if (!city) return true; // 识别不到城市时不卡
    return selectedCity.has(city.name);
  }


  // ================= 薪资识别（含字体加密破解） =================
  // BOSS 直聘用自定义字体把薪资数字加密成 PUA 私用区字符。
  // 破解方案：用 canvas 渲染 PUA 字符，与标准数字 0-9 渲染结果做像素比对，还原真实数字。

  function isPua(ch) {
    const c = ch.charCodeAt(0);
    return c >= 0xE000 && c <= 0xF8FF;
  }

  // 获取薪资元素使用的 font-family 和 font-size
  function getFontInfo(el) {
    const cs = window.getComputedStyle(el);
    return { family: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight };
  }

  // 用指定字体在 canvas 上渲染一个字符，返回像素指纹（黑白 bitmap 字符串）
  function renderCharBitmap(ch, family, size) {
    const canvas = document.createElement('canvas');
    const W = 40, H = 60;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.font = `normal ${size || '40px'} ${family || 'sans-serif'}`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(ch, 2, 48);
    const data = ctx.getImageData(0, 0, W, H).data;
    let bits = '';
    for (let i = 0; i < W * H; i++) {
      bits += (data[i * 4] < 128) ? '1' : '0';
    }
    return bits;
  }

  // 像素指纹相似度（相同像素比例）
  function bitmapSimilarity(a, b) {
    if (a.length !== b.length) return 0;
    let same = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) same++;
    }
    return same / a.length;
  }

  // 用像素比对还原一个 PUA 字符对应的数字
  function decodePuaChar(ch, family, size) {
    // PUA 字符用加密字体渲染（还原成真实数字形状）
    const target = renderCharBitmap(ch, family, size);
    let best = '?', bestScore = 0;
    // 标准数字用默认字体渲染（sans-serif），保证有正常字形
    for (let d = 0; d <= 9; d++) {
      const digit = String(d);
      const bm = renderCharBitmap(digit, 'sans-serif', size);
      const score = bitmapSimilarity(target, bm);
      if (score > bestScore) {
        bestScore = score;
        best = digit;
      }
    }
    return best;
  }

  // 还原整个加密薪资文本
  function decodeSalaryText(el) {
    const info = getFontInfo(el);
    const raw = (el.innerText || '').trim();
    let result = '';
    for (const ch of raw) {
      if (isPua(ch)) {
        result += decodePuaChar(ch, info.family, info.size);
      } else {
        result += ch;
      }
    }
    return result;
  }

  function detectSalary() {
    const scope = getDetailContainer();
    const root = scope || document;
    const els = root.querySelectorAll('*');
    for (const el of els) {
      if (el.children.length > 0) continue;
      const t = (el.innerText || '').trim();
      if (!t || t.length > 25) continue;
      if (t.includes('面议')) return { type: 'negotiable', text: t };

      // 普通数字匹配（未加密的情况）
      let m = t.match(/(\d+(?:\.\d+)?)\s*[-~到至]\s*(\d+(?:\.\d+)?)\s*[kK]/);
      if (m) {
        const min = parseFloat(m[1]);
        const max = parseFloat(m[2]);
        if (min <= max && max <= 1000) return { type: 'range', text: t, min: min, max: max };
      }

      // 字体加密：检测 PUA 字符 + K 后缀
      if (/[Kk]/.test(t) && /[\uE000-\uF8FF]/.test(t)) {
        const decoded = decodeSalaryText(el);
        m = decoded.match(/(\d+(?:\.\d+)?)\s*[-~到至]\s*(\d+(?:\.\d+)?)\s*[kK]/);
        if (m) {
          const min = parseFloat(m[1]);
          const max = parseFloat(m[2]);
          if (min <= max && max <= 1000) return { type: 'range', text: decoded, min: min, max: max };
        }
      }
    }
    return null;
  }

  function salaryMatched(sal) {
    const noLimit = (state.salaryMin === 0 && state.salaryMax === 0);
    if (noLimit) return true;
    if (!sal) return true;
    if (sal.type === 'negotiable') return state.salaryNegotiable;
    if (sal.type === 'range') {
      const jobMin = sal.min, jobMax = sal.max;
      const userMin = state.salaryMin || 0;
      const userMax = state.salaryMax || Infinity;
      return jobMax >= userMin && jobMin <= userMax;
    }
    return true;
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

  // 读取卡片里的职位名（卡片内第一个职位名元素，通常是 job-name / job-title）
  function getCardTitle(card) {
    const titleEl = card.querySelector('.job-name, .job-title, [class*="job-name"], [class*="job-title"], .name');
    if (titleEl) {
      const t = (titleEl.innerText || '').trim();
      if (t) return t;
    }
    // 兜底：取卡片内第一个非空的短文本
    const spans = card.querySelectorAll('span, a, div');
    for (const s of spans) {
      const t = (s.innerText || '').trim();
      if (t && t.length <= 40) return t;
    }
    return '';
  }

  // 读取右侧详情栏的职位标题（用于和左侧卡片匹配，定位当前选中职位）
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

  // ================= 职位标题关键词识别 =================
  // 获取当前职位标题（优先右侧详情标题，兜底左侧卡片标题）
  function detectTitle() {
    let title = getDetailTitle();
    if (!title) {
      // 兜底：用当前选中卡片的标题
      const idx = getCurrentSelectedIndex();
      const cards = getJobCards();
      if (cards[idx]) title = getCardTitle(cards[idx]);
    }
    return title;
  }

  // 判断标题是否命中任一关键词；关键词为空时不过滤（全部通过）
  function titleMatched(title) {
    const kws = (state.titleKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
    if (kws.length === 0) return true; // 无关键词 = 不过滤
    if (!title) return true; // 识别不到标题不卡
    const tLower = title.toLowerCase();
    for (const kw of kws) {
      if (kw && title.includes(kw)) return true;
      // 英文关键词不区分大小写
      if (/^[a-z]+$/i.test(kw) && tLower.includes(kw.toLowerCase())) return true;
    }
    return false;
  }

  // 判断是否命中排除关键词（黑名单）；命中即应跳过。优先级高于白名单。
  // 仅匹配「标题文本」，不扫描职位描述正文（避免误杀）
  function hitExcludeKeyword(text) {
    const kws = (state.excludeKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
    if (kws.length === 0) return null;
    if (!text) return null;
    const tLower = text.toLowerCase();
    for (const kw of kws) {
      if (kw && text.includes(kw)) return kw;
      if (/^[a-z]+$/i.test(kw) && tLower.includes(kw.toLowerCase())) return kw;
    }
    return null;
  }

  // 识别「猎头」标签：职位卡片/详情里存在一个精确为「猎头」的短文本元素（不在标题里，是独立标签）
  function detectHeadhunter() {
    // 当前选中卡片
    const idx = getCurrentSelectedIndex();
    const cards = getJobCards();
    const scopes = [];
    if (cards[idx]) scopes.push(cards[idx]);
    const detail = getDetailContainer();
    if (detail) scopes.push(detail);
    for (const scope of scopes) {
      if (!scope) continue;
      const els = scope.querySelectorAll('*');
      for (const el of els) {
        if (el.children.length > 0) continue; // 叶子元素
        const t = (el.innerText || '').trim();
        if (t === '猎头') return true;
      }
    }
    return false;
  }

  // 识别当前选中职位在左侧列表中的索引（通过职位名匹配）
  function getCurrentSelectedIndex() {
    const cards = getJobCards();
    if (cards.length === 0) return 0;
    const detailTitle = getDetailTitle();
    if (detailTitle) {
      for (let i = 0; i < cards.length; i++) {
        const ct = getCardTitle(cards[i]);
        if (ct && (ct === detailTitle || detailTitle.includes(ct) || ct.includes(detailTitle))) {
          return i;
        }
      }
    }
    // 兜底：用高亮 class 判断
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

    // 诊断：打印详情卡片定位情况
    const scope = getDetailContainer();
    if (scope) {
      const txt = (scope.innerText || '').replace(/\s+/g, ' ').trim();
      log(`[定位] 详情卡片文本前80字: ${txt.slice(0, 80)}`);
    } else {
      log('[定位] 未找到详情卡片（立即沟通按钮不存在）');
    }

    const active = detectActive();
    const degree = detectDegree();
    const exp = detectExp();
    const sal = detectSalary();
    const city = detectCity();
    const title = detectTitle();
    log(`[识别] 活跃=${active ? active.text : '未识别'}，学历=${degree ? degree.text : '未识别'}，经验=${exp ? exp.text : '未识别'}，薪资=${sal ? sal.text : '未识别'}，城市=${city ? city.text : '未识别'}，标题=${title || '未识别'}`);

    // 排除关键词（黑名单）优先级最高：命中即跳过，先于标题白名单判断。
    // 只匹配标题（避免误杀描述正文）；「猎头」标签单独识别
    const excludedKw = hitExcludeKeyword(title);
    const isHeadhunter = detectHeadhunter();
    if (excludedKw || isHeadhunter) {
      if (isHeadhunter && !excludedKw) {
        log('[筛选] 命中「猎头」标签，跳过');
      } else {
        log(`[筛选] 命中排除关键词「${excludedKw}」，跳过`);
      }
      state.skipped += 1; updatePanel(); return 'skip';
    }
    if (!titleMatched(title)) {
      log(`[筛选] 标题不含关键词（${title || ''}），跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
    if (!cityMatched(city)) {
      log(`[筛选] 城市不符合勾选（${city ? city.text : ''}），跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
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
    if (!salaryMatched(sal)) {
      log(`[筛选] 薪资不符合范围（${sal ? sal.text : ''}），跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
    log(`[筛选] 符合条件（活跃=${active.text}，学历=${degree ? degree.text : '不限'}，经验=${exp ? exp.text : '不限'}，薪资=${sal ? sal.text : '不限'}，城市=${city ? city.text : '不限'}，标题=${title || '不限'}），沟通`);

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
      // 起点 = 当前在左侧选中的职位索引
      let index = getCurrentSelectedIndex();
      log(`开始：目标 ${state.targetCount} 个，间隔随机 ${state.gapMin / 1000}-${state.gapMax / 1000} 秒，从当前选中职位（索引 ${index}）开始`);
      log(`活跃档位: ${ACTIVE_LEVELS.filter((l) => selectedActive.has(l.id)).map((l) => l.label).join('、') || '无'}`);
      log(`学历档位: ${DEGREE_LEVELS.filter((l) => selectedDegree.has(l.id)).map((l) => l.label).join('、') || '无'}`);
      log(`经验档位: ${EXP_LEVELS.filter((l) => selectedExp.has(l.id)).map((l) => l.label).join('、') || '无'}`);
      log(`薪资范围: ${state.salaryMin || '不限'}-${state.salaryMax || '不限'}K，面议=${state.salaryNegotiable ? '沟通' : '跳过'}`);
      log(`城市档位: ${selectedCity.size > 0 ? Array.from(selectedCity).join('、') : '全国（不限城市）'}`);
      log(`标题关键词: ${(state.titleKeywords || []).filter((s) => (s || '').trim()).join('、') || '无（不过滤）'}`);
      log(`排除关键词: ${(state.excludeKeywords || []).filter((s) => (s || '').trim()).join('、') || '无'}`);

      while (state.delivered < state.targetCount) {
        while (state.paused && !state.abort) await sleep(300);
        if (state.abort) break;

        // 先切到当前索引对应的职位（确保右侧详情是正确职位）
        const cardsNow = getJobCards();
        if (index >= cardsNow.length) {
          log('已到列表末尾，停止');
          break;
        }
        await clickJobByIndex(index);
        await sleep(600);

        const result = await deliverOne();

        // 无论 done 还是 skip，索引都 +1，切到下一个
        index += 1;

        if (state.delivered >= state.targetCount) break;

        // 间隔等待（随机 2-3s）
        const gap = state.gapMin + Math.random() * (state.gapMax - state.gapMin);
        const waitStart = Date.now();
        while (Date.now() - waitStart < gap) {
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
  // 勾选某档：勾选它及所有 level 更小的档；取消某档：取消它及所有 level 更大的档
  // independent 档位不参与级联，独立勾选/取消
  function cascadeCheck(set, levels, checkedId, isChecked, isAllGroup) {
    if (isAllGroup) {
      // 处理"全部"档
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

    // 如果目标是 independent 档位，只切换它自己
    if (target.independent) {
      if (isChecked) set.add(checkedId);
      else set.delete(checkedId);
      return;
    }

    if (isChecked) {
      // 勾选：所有 level <= target.level 且非 independent 的都勾上
      levels.forEach((l) => {
        if (!l.independent && l.level <= target.level) set.add(l.id);
      });
    } else {
      // 取消：所有 level >= target.level 且非 independent 的都取消
      levels.forEach((l) => {
        if (!l.independent && l.level >= target.level) set.delete(l.id);
      });
    }
    // 同步"全部"档状态（不计 independent）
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
    // 经验：把「不限」单独拆出来（放顶部加粗），其余档位用普通 checkbox
    const expCheckboxes = makeCheckboxes(EXP_LEVELS.filter((l) => l.id !== 'e_any'), 'exp', selectedExp);
    const expAnyChecked = selectedExp.has('e_any') ? 'checked' : '';

    // 城市勾选：一线城市 + 新一线城市 + 自定义城市
    function makeCityCheckbox(city) {
      const checked = selectedCity.has(city.label) ? 'checked' : '';
      return `<label style="display:flex;align-items:center;font-size:12px;cursor:pointer;width:33.33%;box-sizing:border-box;padding:2px 0;">
        <input type="checkbox" data-city="${city.label}" ${checked} style="margin-right:6px;flex-shrink:0;"/><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${city.label}</span></label>`;
    }
    const cityTier1Checkboxes = CITY_TIER1.map(makeCityCheckbox).join('');
    const cityNew1Checkboxes = CITY_NEW1.map(makeCityCheckbox).join('');
    // 自定义城市 5 个输入位（带复选框，勾选即启用该自定义城市）
    const customCityInputs = [];
    for (let i = 0; i < CUSTOM_CITY_COUNT; i++) {
      const val = (state.customCities[i] || '');
      const hasVal = val.trim() !== '';
      const checked = hasVal && selectedCity.has(val.trim()) ? 'checked' : '';
      customCityInputs.push(
        `<div style="display:flex;align-items:center;margin-bottom:4px;">
          <input type="checkbox" data-city-custom="${i}" ${checked} ${hasVal ? '' : 'disabled'} style="margin-right:6px;flex-shrink:0;"/>
          <input type="text" data-city-input="${i}" value="${val}" placeholder="城市名（如：厦门）" style="flex:1;border:1px solid #ddd;border-radius:6px;padding:3px 8px;font-size:12px;"/>
        </div>`
      );
    }
    const customCityHtml = customCityInputs.join('');

    // 职位标题关键词：初始由 refreshKeywordChips 统一渲染（见下方事件绑定处）
    const keywordChipsHtml = '';

    panel.innerHTML = `
      <div id="boss-filter-head" style="background:#00c7a3;color:#fff;padding:12px 14px;font-weight:bold;font-size:14px;cursor:move;user-select:none;">
        筛选自动沟通面板
      </div>
      <div style="padding:14px;">

        <!-- 活跃度 -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="active" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">HR活跃度（多选）</span>
            <span class="fold-arrow" data-fold="active" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-active" style="padding:8px 12px;display:none;flex-wrap:wrap;">
            ${activeCheckboxes}
          </div>
        </div>

        <!-- 学历 -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="degree" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">学历要求（多选）</span>
            <span class="fold-arrow" data-fold="degree" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-degree" style="padding:8px 12px;display:none;flex-wrap:wrap;">
            ${degreeCheckboxes}
          </div>
        </div>

        <!-- 工作经验 -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="exp" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">工作经验（多选）</span>
            <span class="fold-arrow" data-fold="exp" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-exp" style="padding:10px 12px;display:none;">
            <label style="display:flex;align-items:center;font-size:13px;font-weight:bold;cursor:pointer;padding:4px 0;margin-bottom:8px;border-bottom:1px solid #eee;">
              <input type="checkbox" data-exp="e_any" ${expAnyChecked} style="margin-right:6px;flex-shrink:0;"/>
              <span>不限</span>
            </label>
            <div style="display:flex;flex-wrap:wrap;">
              ${expCheckboxes}
            </div>
          </div>
        </div>

        <!-- 薪资待遇 -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="salary" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">薪资待遇（K）</span>
            <span class="fold-arrow" data-fold="salary" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-salary" style="padding:10px 12px;display:none;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <label style="font-size:13px;">最高薪资(K)</label>
              <input id="boss-salary-max" type="number" min="0" value="${state.salaryMax}" style="width:80px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <label style="font-size:13px;">最低薪资(K)</label>
              <input id="boss-salary-min" type="number" min="0" value="${state.salaryMin}" style="width:80px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
            </div>
            <label style="display:flex;align-items:center;font-size:13px;cursor:pointer;">
              <input id="boss-salary-negotiable" type="checkbox" ${state.salaryNegotiable ? 'checked' : ''} style="margin-right:6px;"/>
              <span>沟通「面议」职位</span>
            </label>
          </div>
        </div>

        <!-- 城市筛选 -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="city" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">工作城市（多选）</span>
            <span class="fold-arrow" data-fold="city" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-city" style="padding:10px 12px;display:none;">
            <label style="display:flex;align-items:center;font-size:13px;font-weight:bold;cursor:pointer;padding:4px 0;margin-bottom:8px;border-bottom:1px solid #eee;">
              <input type="checkbox" data-city-nationwide ${selectedCity.size === 0 ? 'checked' : ''} style="margin-right:6px;flex-shrink:0;"/>
              <span>全国（不限城市）</span>
            </label>
            <div style="font-size:12px;color:#999;margin-bottom:6px;">一线城市</div>
            <div id="city-tier1" style="display:flex;flex-wrap:wrap;">${cityTier1Checkboxes}</div>
            <div style="font-size:12px;color:#999;margin:8px 0 6px;">新一线城市</div>
            <div id="city-new1" style="display:flex;flex-wrap:wrap;">${cityNew1Checkboxes}</div>
            <div style="font-size:12px;color:#999;margin:8px 0 6px;">自定义城市（最多5个）</div>
            <div id="city-custom">${customCityHtml}</div>
          </div>
        </div>

        <!-- 职位标题关键词 -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="keyword" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">职位标题关键词</span>
            <span class="fold-arrow" data-fold="keyword" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-keyword" style="padding:10px 12px;display:none;">
            <div id="kw-chips" style="margin-bottom:8px;">${keywordChipsHtml}</div>
            <div style="display:flex;gap:6px;">
              <input id="boss-kw-input" type="text" placeholder="输入关键词，如：大模型" style="flex:1;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
              <button id="boss-kw-add" type="button" style="background:#00c7a3;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
            </div>
            <div style="font-size:11px;color:#bbb;margin-top:6px;">标题命中任一关键词即可沟通；无关键词=不过滤</div>
          </div>
        </div>

        <!-- 职位标题排除关键词（黑名单） -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="exclude" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">职位标题排除关键词</span>
            <span class="fold-arrow" data-fold="exclude" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-exclude" style="padding:10px 12px;display:none;">
            <div id="ex-chips" style="margin-bottom:8px;"></div>
            <div style="display:flex;gap:6px;">
              <input id="boss-ex-input" type="text" placeholder="输入排除词，如：销售" style="flex:1;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
              <button id="boss-ex-add" type="button" style="background:#f56c6c;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
            </div>
            <div style="font-size:11px;color:#bbb;margin-top:6px;">标题命中任一排除词即跳过；「猎头」标签自动识别；优先级高于标题关键词</div>
          </div>
        </div>

        <!-- 参数区 -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="param" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">投递参数</span>
            <span class="fold-arrow" data-fold="param" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-param" style="padding:10px 12px;display:none;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <label style="font-size:13px;">沟通数量</label>
              <input id="boss-filter-count" type="number" min="1" value="${state.targetCount}" style="width:70px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
            </div>
            <div style="font-size:12px;color:#999;margin:8px 0 6px;">投递间隔（秒，随机）</div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <label style="font-size:13px;">最小间隔</label>
              <input id="boss-filter-gapmin" type="number" min="0" step="0.5" value="${state.gapMin / 1000}" style="width:70px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <label style="font-size:13px;">最大间隔</label>
              <input id="boss-filter-gapmax" type="number" min="0" step="0.5" value="${state.gapMax / 1000}" style="width:70px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
            </div>
          </div>
        </div>

        <!-- 按钮区 -->
        <div style="display:flex;gap:8px;">
          <button id="boss-filter-start" style="flex:1;background:#00c7a3;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">开始</button>
          <button id="boss-filter-pause" style="flex:1;background:#ffa500;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">暂停</button>
          <button id="boss-filter-stop" style="flex:1;background:#f56c6c;color:#fff;border:none;border-radius:8px;padding:8px 0;font-size:14px;font-weight:bold;cursor:pointer;">停止</button>
        </div>

        <div id="boss-filter-status" style="margin-top:12px;font-size:12px;color:#666;text-align:center;">
          已沟通 0 · 跳过 0
        </div>

        <!-- 日志区 -->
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

    // 拖拽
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

    // 折叠
    function toggleFold(key) {
      const body = panel.querySelector('#fold-' + key);
      const arrow = panel.querySelector('.fold-arrow[data-fold="' + key + '"]');
      if (!body) return;
      if (body.style.display === 'none') {
        // log / salary / city / exp / param / keyword / exclude 用 block（纵向容器），active/degree 用 flex（两列）
        body.style.display = (key === 'log' || key === 'salary' || key === 'city' || key === 'exp' || key === 'param' || key === 'keyword' || key === 'exclude') ? 'block' : 'flex';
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

    // 刷新勾选框的勾选状态（级联后同步 UI）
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

    // 活跃度级联勾选
    panel.querySelectorAll('input[data-active]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.getAttribute('data-active');
        cascadeCheck(selectedActive, ACTIVE_LEVELS, id, cb.checked, id === 'all');
        refreshCheckboxes();
        log('活跃档位更新: ' + ACTIVE_LEVELS.filter((l) => selectedActive.has(l.id)).map((l) => l.label).join('、'));
      });
    });

    // 学历级联勾选
    panel.querySelectorAll('input[data-degree]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.getAttribute('data-degree');
        cascadeCheck(selectedDegree, DEGREE_LEVELS, id, cb.checked, false);
        refreshCheckboxes();
        log('学历档位更新: ' + DEGREE_LEVELS.filter((l) => selectedDegree.has(l.id)).map((l) => l.label).join('、'));
      });
    });

    // 经验勾选：勾「不限」= 全选所有档位；取消「不限」= 清空所有档位；
    // 勾/取消任意具体档位时自动取消「不限」（打破全选态，与城市「全国」逻辑一致）
    panel.querySelectorAll('input[data-exp]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.getAttribute('data-exp');
        if (id === 'e_any') {
          // 不限 = 全选所有经验档位（含在校生/应届生独立档）
          if (cb.checked) {
            EXP_LEVELS.forEach((l) => selectedExp.add(l.id));
          } else {
            selectedExp.clear();
          }
          refreshCheckboxes();
          log('经验档位更新: ' + EXP_LEVELS.filter((l) => selectedExp.has(l.id)).map((l) => l.label).join('、'));
          return;
        }
        // 具体档位：先移除「不限」的全选态，再走级联
        selectedExp.delete('e_any');
        cascadeCheck(selectedExp, EXP_LEVELS, id, cb.checked, false);
        refreshCheckboxes();
        log('经验档位更新: ' + EXP_LEVELS.filter((l) => selectedExp.has(l.id)).map((l) => l.label).join('、'));
      });
    });

    // 刷新城市 UI：同步「全国」复选框 + 一线/新一线/自定义城市的勾选状态
    function refreshCityUI() {
      // 全国复选框：selectedCity 为空时勾选
      const nationwide = panel.querySelector('input[data-city-nationwide]');
      if (nationwide) nationwide.checked = (selectedCity.size === 0);
      // 一线/新一线城市复选框
      panel.querySelectorAll('input[data-city]').forEach((cb) => {
        cb.checked = selectedCity.has(cb.getAttribute('data-city'));
      });
      // 自定义城市复选框
      panel.querySelectorAll('input[data-city-custom]').forEach((cb) => {
        const idx = parseInt(cb.getAttribute('data-city-custom'), 10);
        const val = ((state.customCities || [])[idx] || '').trim();
        cb.disabled = !val;
        cb.checked = !!val && selectedCity.has(val);
      });
    }

    // 全国复选框：勾选=清空所有城市（全国）；取消=不改变，等待用户勾具体城市
    const nationwideCb = panel.querySelector('input[data-city-nationwide]');
    if (nationwideCb) {
      nationwideCb.addEventListener('change', () => {
        if (nationwideCb.checked) {
          selectedCity.clear();
          refreshCityUI();
          logCityUpdate();
        }
        // 取消勾选时不做任何事，用户后续勾具体城市会自动触发
      });
    }

    // 城市勾选（一线/新一线，独立勾选，不级联）
    panel.querySelectorAll('input[data-city]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const name = cb.getAttribute('data-city');
        if (cb.checked) selectedCity.add(name);
        else selectedCity.delete(name);
        refreshCityUI();
        logCityUpdate();
      });
    });

    // 自定义城市输入：失焦/回车时保存到 state.customCities，并同步勾选
    panel.querySelectorAll('input[data-city-input]').forEach((inp) => {
      const idx = parseInt(inp.getAttribute('data-city-input'), 10);
      const sync = () => {
        const val = (inp.value || '').trim();
        if (!state.customCities) state.customCities = [];
        const prev = state.customCities[idx] || '';
        // 若旧值曾勾选，先从 selectedCity 移除旧名
        if (prev && selectedCity.has(prev)) selectedCity.delete(prev);
        state.customCities[idx] = val;
        if (val) {
          // 有值时自动勾选
          selectedCity.add(val);
        }
        refreshCityUI();
        logCityUpdate();
      };
      inp.addEventListener('change', sync);
      inp.addEventListener('blur', sync);
    });

    // 自定义城市复选框：勾选/取消
    panel.querySelectorAll('input[data-city-custom]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const idx = parseInt(cb.getAttribute('data-city-custom'), 10);
        const val = ((state.customCities || [])[idx] || '').trim();
        if (!val) { cb.checked = false; return; }
        if (cb.checked) selectedCity.add(val);
        else selectedCity.delete(val);
        refreshCityUI();
        logCityUpdate();
      });
    });

    function logCityUpdate() {
      log('城市档位更新: ' + (selectedCity.size > 0 ? Array.from(selectedCity).join('、') : '全国（不限城市）'));
    }

    // ================= 职位标题关键词事件 =================
    function refreshKeywordChips() {
      const box = panel.querySelector('#kw-chips');
      if (!box) return;
      box.innerHTML = '';
      const kws = (state.titleKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
      if (kws.length === 0) {
        const empty = document.createElement('span');
        empty.style.cssText = 'font-size:12px;color:#bbb;';
        empty.textContent = '暂无关键词（不过滤标题）';
        box.appendChild(empty);
        return;
      }
      kws.forEach((kw) => {
        const chip = document.createElement('span');
        chip.className = 'kw-chip';
        chip.style.cssText = 'display:inline-flex;align-items:center;background:#e6f7f2;color:#00a884;border:1px solid #b5e5d8;border-radius:12px;padding:2px 8px;margin:0 6px 6px 0;font-size:12px;cursor:default;';
        chip.setAttribute('data-kw', kw);
        chip.textContent = kw;
        const del = document.createElement('span');
        del.className = 'kw-del';
        del.style.cssText = 'margin-left:4px;color:#999;cursor:pointer;font-weight:bold;';
        del.setAttribute('data-kw', kw);
        del.title = '删除';
        del.textContent = '×';
        chip.appendChild(del);
        box.appendChild(chip);
      });
    }
    function logKeywordUpdate() {
      const kws = (state.titleKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
      log('标题关键词更新: ' + (kws.join('、') || '无（不过滤）'));
    }

    const kwInput = panel.querySelector('#boss-kw-input');
    const kwAddBtn = panel.querySelector('#boss-kw-add');
    function addKeyword() {
      const val = (kwInput.value || '').trim();
      if (!val) return;
      if (!state.titleKeywords) state.titleKeywords = [];
      // 去重（不区分大小写）
      const exists = state.titleKeywords.some((s) => (s || '').trim().toLowerCase() === val.toLowerCase());
      if (!exists) state.titleKeywords.push(val);
      kwInput.value = '';
      refreshKeywordChips();
      logKeywordUpdate();
    }
    if (kwAddBtn) kwAddBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); addKeyword(); });
    if (kwInput) {
      kwInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addKeyword(); } });
    }
    // 事件委托：删除 chip（点击 ×）
    const kwChipsBox = panel.querySelector('#kw-chips');
    if (kwChipsBox) {
      kwChipsBox.addEventListener('click', (e) => {
        const del = e.target.closest('.kw-del');
        if (!del) return;
        const kw = del.getAttribute('data-kw');
        state.titleKeywords = (state.titleKeywords || []).filter((s) => (s || '').trim() !== kw);
        refreshKeywordChips();
        logKeywordUpdate();
      });
    }
    // 初始渲染
    refreshKeywordChips();

    // ================= 职位标题排除关键词（黑名单）事件 =================
    function refreshExcludeChips() {
      const box = panel.querySelector('#ex-chips');
      if (!box) return;
      box.innerHTML = '';
      const kws = (state.excludeKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
      if (kws.length === 0) {
        const empty = document.createElement('span');
        empty.style.cssText = 'font-size:12px;color:#bbb;';
        empty.textContent = '暂无排除词（不排除）';
        box.appendChild(empty);
        return;
      }
      kws.forEach((kw) => {
        const chip = document.createElement('span');
        chip.className = 'ex-chip';
        chip.style.cssText = 'display:inline-flex;align-items:center;background:#fdecec;color:#d9534f;border:1px solid #f5c2c2;border-radius:12px;padding:2px 8px;margin:0 6px 6px 0;font-size:12px;cursor:default;';
        chip.setAttribute('data-kw', kw);
        chip.textContent = kw;
        const del = document.createElement('span');
        del.className = 'ex-del';
        del.style.cssText = 'margin-left:4px;color:#c9302c;cursor:pointer;font-weight:bold;';
        del.setAttribute('data-kw', kw);
        del.title = '删除';
        del.textContent = '×';
        chip.appendChild(del);
        box.appendChild(chip);
      });
    }
    function logExcludeUpdate() {
      const kws = (state.excludeKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
      log('排除关键词更新: ' + (kws.join('、') || '无'));
    }

    const exInput = panel.querySelector('#boss-ex-input');
    const exAddBtn = panel.querySelector('#boss-ex-add');
    function addExcludeKeyword() {
      const val = (exInput.value || '').trim();
      if (!val) return;
      if (!state.excludeKeywords) state.excludeKeywords = [];
      const exists = state.excludeKeywords.some((s) => (s || '').trim().toLowerCase() === val.toLowerCase());
      if (!exists) state.excludeKeywords.push(val);
      exInput.value = '';
      refreshExcludeChips();
      logExcludeUpdate();
    }
    if (exAddBtn) exAddBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); addExcludeKeyword(); });
    if (exInput) {
      exInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addExcludeKeyword(); } });
    }
    const exChipsBox = panel.querySelector('#ex-chips');
    if (exChipsBox) {
      exChipsBox.addEventListener('click', (e) => {
        const del = e.target.closest('.ex-del');
        if (!del) return;
        const kw = del.getAttribute('data-kw');
        state.excludeKeywords = (state.excludeKeywords || []).filter((s) => (s || '').trim() !== kw);
        refreshExcludeChips();
        logExcludeUpdate();
      });
    }
    refreshExcludeChips();

    // 按钮事件
    panel.querySelector('#boss-filter-start').addEventListener('click', () => {
      try {
        const c = parseInt(panel.querySelector('#boss-filter-count').value, 10);
        const smin = parseInt(panel.querySelector('#boss-salary-min').value, 10);
        const smax = parseInt(panel.querySelector('#boss-salary-max').value, 10);
        const sneg = panel.querySelector('#boss-salary-negotiable').checked;
        // 投递间隔：UI 输入秒，转毫秒存 state
        const gapMinSec = parseFloat(panel.querySelector('#boss-filter-gapmin').value);
        const gapMaxSec = parseFloat(panel.querySelector('#boss-filter-gapmax').value);
        state.targetCount = c > 0 ? c : state.targetCount;
        state.salaryMin = (smin >= 0 ? smin : 0) || 0;
        state.salaryMax = (smax >= 0 ? smax : 0) || 0;
        state.salaryNegotiable = sneg;
        let gmin = (gapMinSec >= 0 ? gapMinSec : 0) || 0;
        let gmax = (gapMaxSec >= 0 ? gapMaxSec : 0) || 0;
        if (gmax < gmin) { const tmp = gmin; gmin = gmax; gmax = tmp; } // 最大<最小则交换
        state.gapMin = Math.round(gmin * 1000);
        state.gapMax = Math.round(gmax * 1000);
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

  // ================= 启动 =================
  function onReady() {
    buildPanel();
    log('筛选沟通脚本 4.0 已加载。可勾选活跃/学历/经验/城市档位、设置标题关键词后点「开始」。');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
