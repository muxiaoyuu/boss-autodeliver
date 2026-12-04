// ==UserScript==
// @name         BOSS直聘 自动投递（5.4 面试识别增强版）
// @namespace    https://www.zhipin.com/
// @version      5.4
// @description  【5.4】面试方式识别增强（标题+描述双扫描）+ 默认企业黑名单 + 企业筛选 + 关键词折叠（无AI版）
// @author       mxy
// @match        https://www.zhipin.com/*
// @match        https://*.zhipin.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

// ============================================================
//  BOSS直聘 自动投递脚本 5.4 版（面试识别增强版，无 AI 功能）
//  这是 5.3 的面试识别增强版：完善「描述/标题中要求线上线下面试」的识别。
//  5.4 新增/改动：
//    - 面试方式识别改为「标题 + 描述正文」双扫描（5.3 只扫描述，漏掉大量写在职位名里的线索）
//    - 扩充面试关键词：线上加「远程面试/线上/视频面/居家办公/远程办公」等，线下加「到岗/线下/坐班」等
//    - 默认企业黑名单：外企德科、外企德科数字、华为（命中即跳过），默认启用
//    - 保留 5.3 企业识别能力（.boss-name 精确节点）
//  保留能力（同 5.3）：
//    - 企业名识别 + 企业关键词/排除企业关键词筛选
//    - 标题/排除词启用开关 + 薪资/间隔区间输入 + 关键词折叠 + 参数融合
//    - 硬编码 PUA 码点映射表解密薪资 + 详情/描述精准识别
//    - HR活跃度/学历/经验/薪资/城市筛选 + 挂后台 + 刷新保持记录 + 配置复制/粘贴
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
  // 一线城市 + 新一线城市（可勾选）；自定义城市不限制数量，chip 方式添加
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
  // 自定义城市改为 chip 方式添加（见面板），不再限制固定数量

  const CHAT_KEYWORDS = ['立即沟通', '继续沟通', '马上沟通', '立即联系'];
  const STAY_KEYWORDS = ['留在此页', '留在当前页', '继续浏览', '留在本页', '留在当前页面'];

  // ================= 面试方式识别关键词 =================
  // 从「职位标题 + 职位描述正文」里识别线上/线下面试线索；都没有字眼时默认按「线上」处理
  // 实测：BOSS 职位里「远程面试/线上面试」等大量写在职位名（标题）里，描述正文里反而是「适应远程办公」这类模糊表述
  const INTERVIEW_ONLINE_KEYWORDS = ['线上面试', '远程面试', '视频面试', '线上笔试', '远程办公', '居家办公', '线上面谈', '线上沟通', '线上', '远程', '视频面'];
  const INTERVIEW_OFFLINE_KEYWORDS = ['线下面试', '现场面试', '到面', '到场面试', '线下面谈', '现场笔试', '当面沟通', '需到岗', '驻场', '线下', '到岗', '坐班', '现场办公'];

  // ================= localStorage 持久化 key =================
  const STORAGE_KEY_CONFIG = 'bossFilter5_config';   // 筛选配置
  const STORAGE_KEY_RECORD = 'bossFilter5_record';   // 投递记录（去重 + 进度）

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
    customCities: [],   // 自定义城市名数组（chip 方式添加，不限制数量）
    titleKeywords: [],  // 职位标题关键词数组（命中任一即沟通，白名单）
    excludeKeywords: [], // 职位标题排除关键词数组（命中任一即跳过，黑名单，优先级高于白名单）
    titleFilterEnabled: true,  // 是否启用「标题关键词」筛选（默认开启）
    excludeFilterEnabled: true, // 是否启用「标题排除关键词」筛选（默认开启）
    // 5.0 新增
    descKeywords: [],       // 职位描述关键词数组（命中任一即沟通，白名单）
    descExcludeKeywords: [], // 职位描述排除关键词数组（命中任一即跳过，黑名单）
    descFilterEnabled: false,     // 是否启用「描述关键词」筛选（默认关闭）
    descExcludeEnabled: false,    // 是否启用「描述排除关键词」筛选（默认关闭）
    // 5.3 新增
    companyKeywords: [],      // 企业关键词数组（白名单，命中任一企业名即沟通）
    excludeCompanyKeywords: [], // 排除企业关键词数组（黑名单，命中任一企业名即跳过）
    companyFilterEnabled: false,    // 是否启用「企业关键词」筛选（默认关闭）
    excludeCompanyEnabled: true,   // 是否启用「排除企业关键词」筛选（默认开启）
    interviewOnline: true,   // 勾选「线上面试」（含未识别=默认线上）
    interviewOffline: true,  // 勾选「线下面试」
    interviewFilterEnabled: false, // 是否启用「面试方式」筛选（默认关闭）
    backgroundMode: false,   // 挂后台模式（切后台继续 + 静音保活）
    keepRecord: true,        // 刷新保持记录（持久化 + 投递去重）
    visitedJobs: [],         // 已处理过的职位标识（去重用）
  };

  // 职位标题关键词默认值（可删除）
  const DEFAULT_TITLE_KEYWORDS = ['ai', 'AI', 'python', 'agent', 'rag', '后端', '大模型', '2026届', '人工智能', '智能体', 'LLM', 'FDE'];
  // 职位标题排除关键词默认值（可删除，命中即跳过不沟通）
  const DEFAULT_EXCLUDE_KEYWORDS = ['猎头', '销售', '经理', '电商', '测试', '产品', '视频', '训练', '漫剧', 'Java', '前端', '评测', '动漫', '音', '抽卡', '讲师', '老师', 'AIGC', '生成', '剧'];
  // 职位描述关键词默认值（默认空，用户自行添加）
  const DEFAULT_DESC_KEYWORDS = [];
  // 职位描述排除关键词默认值（默认空）
  const DEFAULT_DESC_EXCLUDE_KEYWORDS = [];
  // 企业关键词默认值（默认空，用户自行添加）
  const DEFAULT_COMPANY_KEYWORDS = [];
  // 排除企业关键词默认值（命中即跳过，可删除）
  const DEFAULT_EXCLUDE_COMPANY_KEYWORDS = ['外企德科', '外企德科数字', '华为'];

  // ================= 级联勾选集合 =================
  // selectedActive/selectedDegree/selectedExp 存的是「勾选的档位 id」
  let selectedActive = new Set();
  let selectedDegree = new Set();
  let selectedExp = new Set();
  let selectedCity = new Set(); // 勾选的城市 label（含自定义城市名）；默认为空 = 全国（不限城市）

  // 关键词初始化为默认值
  state.titleKeywords = [...DEFAULT_TITLE_KEYWORDS];
  state.excludeKeywords = [...DEFAULT_EXCLUDE_KEYWORDS];
  state.descKeywords = [...DEFAULT_DESC_KEYWORDS];
  state.descExcludeKeywords = [...DEFAULT_DESC_EXCLUDE_KEYWORDS];
  state.companyKeywords = [...DEFAULT_COMPANY_KEYWORDS];
  state.excludeCompanyKeywords = [...DEFAULT_EXCLUDE_COMPANY_KEYWORDS];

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

  // ================= 持久化（刷新保持记录） =================
  // 用 localStorage 保存配置 + 投递记录 + 进度。@grant none 下 localStorage 完全可用。
  function safeSetItem(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); return true; }
    catch (e) { return false; }
  }
  function safeGetItem(key) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
    catch (e) { return null; }
  }

  // 保存筛选配置（每次改动勾选/关键词/参数时调用）
  function saveConfig() {
    safeSetItem(STORAGE_KEY_CONFIG, {
      targetCount: state.targetCount,
      gapMin: state.gapMin,
      gapMax: state.gapMax,
      salaryMin: state.salaryMin,
      salaryMax: state.salaryMax,
      salaryNegotiable: state.salaryNegotiable,
      selectedActive: Array.from(selectedActive),
      selectedDegree: Array.from(selectedDegree),
      selectedExp: Array.from(selectedExp),
      selectedCity: Array.from(selectedCity),
      customCities: state.customCities || [],
      titleKeywords: state.titleKeywords || [],
      excludeKeywords: state.excludeKeywords || [],
      titleFilterEnabled: state.titleFilterEnabled,
      excludeFilterEnabled: state.excludeFilterEnabled,
      descKeywords: state.descKeywords || [],
      descExcludeKeywords: state.descExcludeKeywords || [],
      descFilterEnabled: state.descFilterEnabled,
      descExcludeEnabled: state.descExcludeEnabled,
      companyKeywords: state.companyKeywords || [],
      excludeCompanyKeywords: state.excludeCompanyKeywords || [],
      companyFilterEnabled: state.companyFilterEnabled,
      excludeCompanyEnabled: state.excludeCompanyEnabled,
      interviewOnline: state.interviewOnline,
      interviewOffline: state.interviewOffline,
      interviewFilterEnabled: state.interviewFilterEnabled,
      backgroundMode: state.backgroundMode,
      keepRecord: state.keepRecord,
    });
  }

  // 把配置对象应用到运行状态（启动恢复 / 粘贴导入 共用）
  function applyConfigObject(cfg) {
    if (!cfg || typeof cfg !== 'object') return false;
    try {
      if (typeof cfg.targetCount === 'number') state.targetCount = cfg.targetCount;
      if (typeof cfg.gapMin === 'number') state.gapMin = cfg.gapMin;
      if (typeof cfg.gapMax === 'number') state.gapMax = cfg.gapMax;
      if (typeof cfg.salaryMin === 'number') state.salaryMin = cfg.salaryMin;
      if (typeof cfg.salaryMax === 'number') state.salaryMax = cfg.salaryMax;
      if (typeof cfg.salaryNegotiable === 'boolean') state.salaryNegotiable = cfg.salaryNegotiable;
      if (Array.isArray(cfg.selectedActive)) selectedActive = new Set(cfg.selectedActive);
      if (Array.isArray(cfg.selectedDegree)) selectedDegree = new Set(cfg.selectedDegree);
      if (Array.isArray(cfg.selectedExp)) selectedExp = new Set(cfg.selectedExp);
      if (Array.isArray(cfg.selectedCity)) selectedCity = new Set(cfg.selectedCity);
      if (Array.isArray(cfg.customCities)) state.customCities = cfg.customCities;
      if (Array.isArray(cfg.titleKeywords)) state.titleKeywords = cfg.titleKeywords;
      if (Array.isArray(cfg.excludeKeywords)) state.excludeKeywords = cfg.excludeKeywords;
      if (typeof cfg.titleFilterEnabled === 'boolean') state.titleFilterEnabled = cfg.titleFilterEnabled;
      if (typeof cfg.excludeFilterEnabled === 'boolean') state.excludeFilterEnabled = cfg.excludeFilterEnabled;
      if (Array.isArray(cfg.descKeywords)) state.descKeywords = cfg.descKeywords;
      if (Array.isArray(cfg.descExcludeKeywords)) state.descExcludeKeywords = cfg.descExcludeKeywords;
      if (typeof cfg.descFilterEnabled === 'boolean') state.descFilterEnabled = cfg.descFilterEnabled;
      if (typeof cfg.descExcludeEnabled === 'boolean') state.descExcludeEnabled = cfg.descExcludeEnabled;
      if (Array.isArray(cfg.companyKeywords)) state.companyKeywords = cfg.companyKeywords;
      if (Array.isArray(cfg.excludeCompanyKeywords)) state.excludeCompanyKeywords = cfg.excludeCompanyKeywords;
      if (typeof cfg.companyFilterEnabled === 'boolean') state.companyFilterEnabled = cfg.companyFilterEnabled;
      if (typeof cfg.excludeCompanyEnabled === 'boolean') state.excludeCompanyEnabled = cfg.excludeCompanyEnabled;
      if (typeof cfg.interviewOnline === 'boolean') state.interviewOnline = cfg.interviewOnline;
      if (typeof cfg.interviewOffline === 'boolean') state.interviewOffline = cfg.interviewOffline;
      if (typeof cfg.interviewFilterEnabled === 'boolean') state.interviewFilterEnabled = cfg.interviewFilterEnabled;
      if (typeof cfg.backgroundMode === 'boolean') state.backgroundMode = cfg.backgroundMode;
      if (typeof cfg.keepRecord === 'boolean') state.keepRecord = cfg.keepRecord;
      return true;
    } catch (e) { return false; }
  }

  // 读取配置并在启动时恢复
  function loadConfig() {
    return applyConfigObject(safeGetItem(STORAGE_KEY_CONFIG));
  }

  // ================= 配置代码：复制 / 粘贴 =================
  // 把当前全部勾选状态 + 关键词编码成一段可复制的文本（含中文安全 base64）
  function utf8ToBase64(str) {
    try {
      const bytes = new TextEncoder().encode(str);
      let bin = '';
      bytes.forEach((b) => { bin += String.fromCharCode(b); });
      return btoa(bin);
    } catch (e) {
      return btoa(unescape(encodeURIComponent(str))); // 兜底
    }
  }
  function base64ToUtf8(b64) {
    try {
      const bin = atob(b64);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    } catch (e) {
      return decodeURIComponent(escape(atob(b64))); // 兜底
    }
  }
  const CONFIG_CODE_PREFIX = 'BOSS5CFG:';

  // 生成配置代码（复制用）
  function exportConfigCode() {
    saveConfig(); // 先把当前 UI 状态落盘到 cfg 对象
    const cfg = safeGetItem(STORAGE_KEY_CONFIG) || {};
    return CONFIG_CODE_PREFIX + utf8ToBase64(JSON.stringify(cfg));
  }

  // 解析配置代码（粘贴用），返回配置对象或 null
  function parseConfigCode(code) {
    try {
      let s = (code || '').trim();
      if (!s) return null;
      if (s.indexOf(CONFIG_CODE_PREFIX) === 0) s = s.slice(CONFIG_CODE_PREFIX.length);
      // 兼容用户误带引号/换行
      s = s.replace(/^["']|["']$/g, '').trim();
      const obj = JSON.parse(base64ToUtf8(s));
      return (obj && typeof obj === 'object') ? obj : null;
    } catch (e) { return null; }
  }

  // 保存投递记录（已访问职位 + 计数），投递成功后/结束时调用
  function saveRecord() {
    if (!state.keepRecord) return;
    safeSetItem(STORAGE_KEY_RECORD, {
      visitedJobs: state.visitedJobs || [],
      delivered: state.delivered,
      skipped: state.skipped,
      savedAt: Date.now(),
    });
  }

  // 读取投递记录
  function loadRecord() {
    const rec = safeGetItem(STORAGE_KEY_RECORD);
    if (!rec || typeof rec !== 'object') return null;
    try {
      if (Array.isArray(rec.visitedJobs)) state.visitedJobs = rec.visitedJobs;
      if (typeof rec.delivered === 'number') state.delivered = rec.delivered;
      if (typeof rec.skipped === 'number') state.skipped = rec.skipped;
      return rec;
    } catch (e) { return null; }
  }

  function clearRecord() {
    state.visitedJobs = [];
    state.delivered = 0;
    state.skipped = 0;
    try { localStorage.removeItem(STORAGE_KEY_RECORD); } catch (e) {}
  }

  // 启动时恢复配置与记录
  const restoredConfig = loadConfig();
  const restoredRecord = loadRecord();

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ================= 挂后台：静音保活 =================
  // 浏览器会对后台标签页的定时器降频；播放一段静音音频可让页面被视为"正在播放"，
  // 从而避免 Chrome/Edge 的后台节流，保证投递间隔稳定。这是 GitHub 上常见做法。
  let keepAliveAudio = null;
  let keepAliveTimer = null;
  function startKeepAlive() {
    if (!state.backgroundMode) return;
    try {
      if (!keepAliveAudio) {
        // 一段极短的静音 WAV（base64），循环播放
        const silentWav = 'data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmEcBzCJ0/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmEcBzCJ0/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmEcBzCJ0/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmEcBzCJ0/LMeSwFJHfH8N2QQAoUXrTp66hVFA';
        keepAliveAudio = new Audio(silentWav);
        keepAliveAudio.loop = true;
        keepAliveAudio.volume = 0;
      }
      const p = keepAliveAudio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {}); // 自动播放被拦截时忽略
      // 定时"唤醒"：确保音频持续在播放状态
      if (!keepAliveTimer) {
        keepAliveTimer = setInterval(() => {
          if (state.backgroundMode && keepAliveAudio && keepAliveAudio.paused) {
            const pp = keepAliveAudio.play();
            if (pp && typeof pp.catch === 'function') pp.catch(() => {});
          }
        }, 10000);
      }
    } catch (e) { /* 保活失败不影响投递 */ }
  }
  function stopKeepAlive() {
    try { if (keepAliveAudio) keepAliveAudio.pause(); } catch (e) {}
    if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; }
  }

  // 页面切到后台时若开启挂后台，记录一条日志提示（脚本本身靠 async 循环继续运行）
  function onVisibilityChange() {
    if (!state.backgroundMode || !state.running) return;
    if (document.hidden) {
      log('[后台] 页面已切到后台，挂后台模式生效，继续投递中…');
      startKeepAlive();
    } else {
      log('[后台] 页面回到前台');
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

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

    // 兜底1：打分法选详情容器（借鉴 UP求职助手）——尺寸达标 + 含标记词 + className 匹配
    const marked = scoreDetailContainer();
    if (marked) return marked;

    // 兜底2：往上找 6 层，取一个较大的容器
    let fallback = chatBtn;
    for (let i = 0; i < 6; i++) {
      if (fallback.parentElement) fallback = fallback.parentElement;
      else break;
    }
    return fallback;
  }

  // 打分法定位详情容器：要求一定尺寸、含职位标记词、className 命中 job-detail
  function scoreDetailContainer() {
    const MARKERS = ['职位描述', '任职资格', '岗位职责', '工作地址', '职位亮点', '团队介绍', '任职要求'];
    let best = null, bestScore = 0;
    const all = document.querySelectorAll('main, section, article, div');
    for (const el of all) {
      const txt = (el.innerText || '');
      if (txt.length < 40 || txt.length > 12000) continue;
      let score = 0;
      for (const m of MARKERS) if (txt.includes(m)) score += 16;
      if (score === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 300 || rect.height < 180) continue;
      if (rect.left > window.innerWidth * 0.24) score += 8; // 偏右侧
      const cls = (typeof el.className === 'string' ? el.className : '') + ' ' + (el.id || '');
      if (/job-detail|detail-container|job-detail-container/i.test(cls)) score += 32;
      score += Math.min(16, txt.length / 160);
      if (score > bestScore) { bestScore = score; best = el; }
    }
    return best;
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
  // 6.0 破解方案：硬编码码点映射表优先（借鉴 UP求职助手）+ canvas 像素比对兜底。
  // 映射表：U+E010→9, U+E011→0, U+E012→1 ... U+E019→8
  const PUA_DIGIT_MAP = {
    57392: '9', 57393: '0', 57394: '1', 57395: '2', 57396: '3',
    57397: '4', 57398: '5', 57399: '6', 57400: '7', 57401: '8',
    57402: '9', // U+E03A，按 0-9 循环规律补全
  };
  function mappedDigit(ch) {
    const cp = ch.codePointAt(0) || 0;
    return PUA_DIGIT_MAP[cp] || null;
  }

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

  // 还原整个加密薪资文本：映射表优先，未命中再用 canvas 像素比对兜底
  function decodeSalaryText(el) {
    const info = getFontInfo(el);
    const raw = (el.innerText || '').trim();
    let result = '';
    let needFallback = false;
    // 第一遍：映射表快速解码
    const mapped = Array.from(raw).map((ch) => {
      if (isPua(ch)) {
        const d = mappedDigit(ch);
        if (d) return d;
        needFallback = true;
        return ch;
      }
      return ch;
    });
    if (!needFallback) return mapped.join('');
    // 第二遍：对未命中的 PUA 字符用 canvas 比对
    return mapped.map((ch) => (isPua(ch) ? decodePuaChar(ch, info.family, info.size) : ch)).join('');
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

  // 解析当前职位的 jobId / securityId（借鉴 UP求职助手，用于精确去重）
  function detectJobRef() {
    const scope = getDetailContainer();
    let href = location.href;
    // 优先从当前卡片的职位详情链接取
    const link = scope ? scope.querySelector('a[href*="/job_detail/"]') : document.querySelector('a[href*="/job_detail/"]');
    if (link) href = link.href || href;
    const m = href.match(/\/job_detail\/([^/?#]+?)\.html/);
    const jobId = m ? m[1] : '';
    let securityId = '';
    try {
      const u = new URL(href, location.href);
      securityId = u.searchParams.get('securityId') || u.searchParams.get('securityid') || '';
    } catch (e) {}
    return { jobId, securityId };
  }

  // 识别公司名（增强版：左侧卡片底部企业名 + 右侧详情企业名，双重兜底）
  // BOSS 列表页左侧职位卡片底部左侧会显示企业名（如「外企德科」「华为」「外企德科数字」），
  // 右侧详情栏顶部也会显示企业名（如「外企德科 · 招聘者」）。这里优先取当前选中卡片的企业名，再兜底详情栏。
  function detectCompany() {
    // 1) 从当前选中卡片识别企业名（.boss-name 是 BOSS 新版精确节点）
    const idx = getCurrentSelectedIndex();
    const cards = getJobCards();
    const cardCompany = cards[idx] ? getCardCompany(cards[idx]) : '';
    if (cardCompany) return cleanCompanyName(cardCompany);

    // 2) 从右侧详情容器识别企业名
    const scope = getDetailContainer();
    if (scope) {
      const sels = ['.boss-name', '[class*="boss-info"]', '[class*="company-name"]', '[class*="companyName"]',
                    '[class*="company-text"]', '[class*="company"] .name', '[class*="company"]',
                    '[class*="enterprise"]', '[class*="brand"]'];
      for (const sel of sels) {
        const el = scope.querySelector(sel);
        if (!el) continue;
        const t = (el.innerText || '').trim().split('\n')[0].trim();
        if (t && t.length <= 40 && !/在线|活跃|沟通|招聘|HR|职位|薪资/.test(t)) return cleanCompanyName(t);
      }
    }
    return '';
  }

  // 清理企业名后缀（如「外企德科 · 招聘者」→「外企德科」）
  function cleanCompanyName(name) {
    if (!name) return '';
    return name.replace(/[\s·•|｜]+(招聘者|招聘|HR|人事|猎头|经理|BOSS|直聘)$/i, '').trim();
  }

  // 从职位卡片中识别企业名（卡片底部左侧的短文本，通常带公司 logo 图标）
  function getCardCompany(card) {
    if (!card) return '';
    // 优先按 BOSS 新版 DOM 精确类名匹配（.boss-name 是标准企业名节点）
    const sels = [
      '.boss-name', '.company-name', '[class*="company-name"]', '[class*="companyName"]',
      '.boss-info .name', '[class*="company-text"]', '[class*="company"] .name',
      '[class*="boss-name"]', '[class*="brand-name"]', '[class*="enterprise-name"]',
    ];
    for (const sel of sels) {
      const el = card.querySelector(sel);
      if (!el) continue;
      const t = (el.innerText || '').trim().split('\n')[0].trim();
      if (t && t.length <= 30 && !/在线|活跃|沟通|招聘|·|K$|薪/.test(t)) return t;
    }
    // 兜底：卡片底部区域通常是「企业名 + 地点」，取底部最后一个短文本行
    // 遍历卡片内叶子元素，找位于卡片下半部分、短且不含薪资/地点的文本
    const rect = card.getBoundingClientRect();
    let best = '';
    const leaves = Array.from(card.querySelectorAll('span, a, em, div'));
    for (const el of leaves) {
      if (el.children.length > 0) continue; // 只取叶子元素
      const t = (el.innerText || '').trim();
      if (!t || t.length > 30 || t.length < 2) continue;
      // 排除明显非企业名的内容
      if (/^[\d,.~\-–—]+$/.test(t)) continue; // 纯数字/符号（薪资）
      if (/在线|活跃|沟通|招聘|猎头|刚刚|今日|本周|本月|·|K$|薪$|经验|学历|本科|大专|硕士|博士/.test(t)) continue;
      if (/[\u4e00-\u9fa5]{2,}(区|市|省|路|街|道|园|镇|县)$/.test(t)) continue; // 地点（以区/市等结尾）
      // 取卡片内位置最靠下的候选（企业名通常在卡片底部）
      const elRect = el.getBoundingClientRect();
      if (!elRect.width || !elRect.height) continue;
      // 企业名通常偏左（x 靠近卡片左侧）
      if (elRect.left - rect.left < rect.width * 0.5 && elRect.top > rect.top + rect.height * 0.4) {
        if (!best || elRect.top > best.top) { best = { text: t, top: elRect.top }; }
      }
    }
    return best ? best.text : '';
  }

  // ================= 职位卡片定位 =================
  // 注意：不要用 ".job-card-wrapper.active" 这类「当前选中态」选择器，
  // 它们只命中 1 个卡片，会导致「找到职位卡片 1 个」后立刻停止。
  const JOB_CARD_SELECTORS = [
    'li.job-card-wrapper', '.job-card-wrapper', '.job-card-box', '.job-list-card',
    'li.job-primary', '.job-primary', 'li[class*="job-card"]', 'div[class*="job-card"]',
    // 兼容 /web/geek/jobs 等页面的卡片结构
    'li[class*="job-card-box"]', 'div[class*="job-card-box"]',
    '[class*="card-item"]', 'li.card-item', 'div.card-item',
    'ul[class*="job-list"] > li', 'div[class*="job-list"] > div',
  ];

  // 取「匹配数量最多」的一组卡片（而非第一个非空），避免只拿到当前选中的 1 个
  function getJobCards() {
    let best = [];
    for (const sel of JOB_CARD_SELECTORS) {
      try {
        const els = Array.from(document.querySelectorAll(sel));
        // 过滤掉隐藏的容器，避免把整个页面当卡片
        const visible = els.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 100 && r.height > 40;
        });
        if (visible.length > best.length) best = visible;
      } catch (e) {}
    }
    return best;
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
    if (!state.titleFilterEnabled) return true; // 启用开关关闭 = 不过滤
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
    if (!state.excludeFilterEnabled) return null; // 启用开关关闭 = 不排除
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

  // ================= 职位描述正文识别 =================
  // 从右侧详情面板里定位「职位描述」区块，抓取技能标签 + 岗位职责/任职要求正文。
  // 识别职位描述正文（借鉴 UP求职助手）：
  // 用标记词定位「职位描述」行，向后截取到 App 引导文案为止，上限 3000 字；兜底取长行。
  const DESC_MARKERS = ['职位描述', '岗位职责', '职位介绍', '岗位描述'];
  const DESC_STOP_RE = /工作地址|查看更多信息|求职工具|去App|前往App|与BOSS随时沟通|BOSS随时沟通|举报/;
  const DESC_LIMIT = 3000;
  function detectDescription() {
    const scope = getDetailContainer();
    if (!scope) return '';
    const raw = (scope.innerText || '').replace(/\r/g, '');
    const lines = raw.split('\n').map((s) => s.trim()).filter(Boolean);
    // 1) 找标记词所在行，从下一行开始截取，遇到停止标记截断
    for (let i = 0; i < lines.length; i++) {
      if (DESC_MARKERS.some((m) => lines[i] === m || lines[i].startsWith(m))) {
        const body = [];
        for (let j = i + 1; j < lines.length; j++) {
          if (DESC_STOP_RE.test(lines[j])) break;
          body.push(lines[j]);
          if (body.join('\n').length > DESC_LIMIT) break;
        }
        const text = body.join('\n').trim().slice(0, DESC_LIMIT);
        if (text.length > 20) return text;
      }
    }
    // 2) 兜底：找「职位描述」标题元素的父容器文本
    const els = Array.from(scope.querySelectorAll('*'));
    for (const el of els) {
      const t = (el.innerText || '').trim();
      if (DESC_MARKERS.some((m) => t === m)) {
        const parentText = (el.parentElement?.innerText || '').trim().slice(0, DESC_LIMIT);
        if (parentText.length > 20) return parentText;
      }
    }
    // 3) 兜底：取较长的正文行（过滤头部短字段）
    const longLines = lines.filter((l) => l.length > 24 && !DESC_STOP_RE.test(l)).slice(0, 12).join('\n');
    return longLines.slice(0, DESC_LIMIT) || raw.slice(0, DESC_LIMIT);
  }

  // 描述白名单：命中任一关键词即通过；启用开关关闭或未识别时不卡
  function descKeywordMatched(descText) {
    if (!state.descFilterEnabled) return true;
    const kws = (state.descKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
    if (kws.length === 0) return true; // 无关键词 = 不过滤
    if (!descText) return true; // 识别不到描述不卡（避免误杀）
    return textHitAnyKeyword(descText, kws) !== null;
  }

  // 描述黑名单：命中任一排除词即跳过
  function hitDescExcludeKeyword(descText) {
    if (!state.descExcludeEnabled) return null;
    const kws = (state.descExcludeKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
    if (kws.length === 0) return null;
    if (!descText) return null;
    return textHitAnyKeyword(descText, kws);
  }

  // ================= 企业关键词筛选（5.3 新增） =================
  // 企业白名单：命中任一企业关键词即通过；启用开关关闭或未识别时不卡
  function companyMatched(companyName) {
    if (!state.companyFilterEnabled) return true;
    const kws = (state.companyKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
    if (kws.length === 0) return true; // 无关键词 = 不过滤
    if (!companyName) return true; // 识别不到企业名不卡（避免误杀）
    return textHitAnyKeyword(companyName, kws) !== null;
  }

  // 企业黑名单：命中任一排除企业关键词即跳过
  function hitExcludeCompanyKeyword(companyName) {
    if (!state.excludeCompanyEnabled) return null;
    const kws = (state.excludeCompanyKeywords || []).map((s) => (s || '').trim()).filter(Boolean);
    if (kws.length === 0) return null;
    if (!companyName) return null;
    return textHitAnyKeyword(companyName, kws);
  }

  // 通用：判断文本是否命中任一关键词（英文不区分大小写），返回命中的词或 null
  function textHitAnyKeyword(text, kws) {
    const tLower = (text || '').toLowerCase();
    for (const kw of kws) {
      if (!kw) continue;
      if (text.includes(kw)) return kw;
      if (/^[a-z]+$/i.test(kw) && tLower.includes(kw.toLowerCase())) return kw;
    }
    return null;
  }

  // 识别面试方式：从「职位标题 + 描述正文」里找线上/线下关键词（双扫描，5.4 增强）。
  // 返回 { mode: 'online' | 'offline', text: 命中的词 }；都没有字眼时 mode='online'（默认线上）。
  // 优先级：标题 > 描述正文；同层内线下词 > 线上词。
  // 因为「远程面试/线上面试」通常直接写在职位名括号里（最权威），描述里的「到岗」等是次要线索。
  function detectInterview(title, descText) {
    const t = (title || '').trim();
    const d = (descText || '').trim();
    // 1) 先扫标题（最权威）
    if (t) {
      for (const kw of INTERVIEW_OFFLINE_KEYWORDS) {
        if (t.includes(kw)) return { mode: 'offline', text: kw };
      }
      for (const kw of INTERVIEW_ONLINE_KEYWORDS) {
        if (t.includes(kw)) return { mode: 'online', text: kw };
      }
    }
    // 2) 再扫描述正文（次要线索）
    if (d) {
      for (const kw of INTERVIEW_OFFLINE_KEYWORDS) {
        if (d.includes(kw)) return { mode: 'offline', text: kw };
      }
      for (const kw of INTERVIEW_ONLINE_KEYWORDS) {
        if (d.includes(kw)) return { mode: 'online', text: kw };
      }
    }
    // 3) 都没有字眼，默认线上
    return { mode: 'online', text: '默认线上' };
  }

  // 面试方式是否匹配勾选：线上（含默认）看 interviewOnline，线下看 interviewOffline
  function interviewMatched(itv) {
    if (!state.interviewFilterEnabled) return true;
    if (!itv) return true;
    if (itv.mode === 'offline') return state.interviewOffline;
    return state.interviewOnline;
  }

  // 职位去重标识：标题 + 城市 + 薪资，尽量唯一
  function jobKey(title, city, sal) {
    const t = (title || '').trim().replace(/\s+/g, '');
    const c = city ? (city.name || '') : '';
    const s = sal ? (sal.text || '') : '';
    return `${t}|${c}|${s}`;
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
    const desc = detectDescription();
    const itv = detectInterview(title, desc);
    const company = detectCompany();
    log(`[识别] 活跃=${active ? active.text : '未识别'}，学历=${degree ? degree.text : '未识别'}，经验=${exp ? exp.text : '未识别'}，薪资=${sal ? sal.text : '未识别'}，城市=${city ? city.text : '未识别'}，标题=${title || '未识别'}，企业=${company || '未识别'}，面试=${itv.text}`);

    // 投递去重：刷新保持记录开启时，处理过的职位直接跳过
    if (state.keepRecord) {
      const key = jobKey(title, city, sal);
      if (key && (state.visitedJobs || []).includes(key)) {
        log(`[筛选] 该职位已投递过（记录去重），跳过：${title || ''}`);
        state.skipped += 1; updatePanel(); return 'skip';
      }
    }

    // 排除关键词（黑名单）优先级最高：命中即跳过，先于标题白名单判断。
    // 只匹配标题（避免误杀描述正文）；「猎头」标签单独识别
    const excludedKw = hitExcludeKeyword(title);
    const isHeadhunter = detectHeadhunter();
    // 排除企业关键词（黑名单）优先级同样很高
    const excludedCompany = hitExcludeCompanyKeyword(company);
    if (excludedCompany) {
      log(`[筛选] 企业命中排除词「${excludedCompany}」，跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
    // 职位描述排除关键词（黑名单）优先级同样很高
    const descExcludedKw = hitDescExcludeKeyword(desc);
    if (descExcludedKw) {
      log(`[筛选] 职位描述命中排除词「${descExcludedKw}」，跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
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
    if (!companyMatched(company)) {
      log(`[筛选] 企业名不含关键词（${company || '未识别'}），跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
    if (!descKeywordMatched(desc)) {
      log(`[筛选] 职位描述不含关键词，跳过`);
      state.skipped += 1; updatePanel(); return 'skip';
    }
    if (!interviewMatched(itv)) {
      log(`[筛选] 面试方式=${itv.text}（${itv.mode === 'offline' ? '线下' : '线上'}）未勾选，跳过`);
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

    log(`[筛选] 符合条件（活跃=${active.text}，学历=${degree ? degree.text : '不限'}，经验=${exp ? exp.text : '不限'}，薪资=${sal ? sal.text : '不限'}，城市=${city ? city.text : '不限'}，标题=${title || '不限'}，企业=${company || '不限'}，面试=${itv.text}），沟通`);

    const chatBtn = await waitForButton(CHAT_KEYWORDS, 10000);
    if (!chatBtn) {
      log('[投递] 未找到「立即沟通」按钮（可能已沟通过），跳过');
      return 'skip';
    }
    const urlBefore = location.href;
    if (!clickEl(chatBtn, '立即沟通')) return 'skip';
    await sleep(600);

    // 兼容不同页面：点沟通后可能弹「留在此页」、可能直接跳聊天页、也可能静默沟通
    const stayBtn = await waitForButton(STAY_KEYWORDS, 3000);
    if (stayBtn) {
      await sleep(300);
      clickEl(stayBtn, '留在此页');
    } else {
      // 没弹窗：判断是否跳到了聊天页
      const jumped = location.href !== urlBefore || /\/web\/chat\/|\/chat\/index|chatdetail/i.test(location.href);
      if (jumped) {
        log('[投递] 已跳转到聊天页，沟通成功，自动返回列表页');
        await sleep(400);
        try { history.back(); } catch (e) {}
        await sleep(1200);
      } else {
        log('[投递] 无「留在此页」弹窗但仍在此页，按沟通成功处理');
        await sleep(300);
      }
    }

    state.delivered += 1;
    // 记录已投递职位（去重 + 刷新保持）
    if (state.keepRecord) {
      const key = jobKey(title, city, sal);
      if (key && !(state.visitedJobs || []).includes(key)) {
        state.visitedJobs = state.visitedJobs || [];
        state.visitedJobs.push(key);
      }
      saveRecord();
    }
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
    if (state.backgroundMode) startKeepAlive();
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
      log(`标题关键词: ${state.titleFilterEnabled ? ((state.titleKeywords || []).filter((s) => (s || '').trim()).join('、') || '无（不过滤）') : '未启用'}`);
      log(`排除关键词: ${state.excludeFilterEnabled ? ((state.excludeKeywords || []).filter((s) => (s || '').trim()).join('、') || '无') : '未启用'}`);
      log(`描述关键词: ${state.descFilterEnabled ? ((state.descKeywords || []).filter((s) => (s || '').trim()).join('、') || '无') : '未启用'}`);
      log(`描述排除关键词: ${state.descExcludeEnabled ? ((state.descExcludeKeywords || []).filter((s) => (s || '').trim()).join('、') || '无') : '未启用'}`);
      log(`企业关键词: ${state.companyFilterEnabled ? ((state.companyKeywords || []).filter((s) => (s || '').trim()).join('、') || '无') : '未启用'}`);
      log(`排除企业关键词: ${state.excludeCompanyEnabled ? ((state.excludeCompanyKeywords || []).filter((s) => (s || '').trim()).join('、') || '无') : '未启用'}`);
      log(`面试方式: ${state.interviewFilterEnabled ? `线上${state.interviewOnline ? '✓' : '✗'} / 线下${state.interviewOffline ? '✓' : '✗'}（无字眼默认线上）` : '未启用'}`);
      log(`挂后台: ${state.backgroundMode ? '开启' : '关闭'}；保持记录: ${state.keepRecord ? '开启' : '关闭'}`);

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
      saveRecord(); // 结束时保存一次进度
      stopKeepAlive(); // 关闭静音保活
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
  // 拖拽状态提到模块级，面板重建（粘贴配置后）后仍可拖拽，且 document 监听只绑定一次
  const panelDrag = { active: false, el: null, startX: 0, startY: 0, left: 0, top: 0 };
  let panelDragBound = false;
  let savedLogHtml = ''; // 面板重建时保留运行日志
  let isMinimized = false; // 面板是否最小化成图标

  // 创建悬浮小图标（独立于面板，重建面板时保留）
  function ensureMiniIcon() {
    let mini = document.querySelector('#boss-filter-mini');
    if (mini) return mini;
    mini = document.createElement('div');
    mini.id = 'boss-filter-mini';
    mini.title = '展开筛选面板';
    mini.style.cssText = 'position:fixed;right:20px;bottom:24px;z-index:2147483000;width:56px;height:56px;border-radius:50%;background:#00c7a3;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,0.25);display:flex;align-items:center;justify-content:center;flex-direction:column;cursor:pointer;user-select:none;font-family:-apple-system,"Microsoft YaHei",sans-serif;';
    mini.innerHTML = '<div style="font-size:20px;line-height:1;">简</div><div id="boss-filter-mini-status" style="font-size:9px;margin-top:2px;"></div>';
    mini.style.display = 'none';
    // 点击图标展开面板（只在创建时绑定一次）
    mini.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setPanelMinimized(false); });
    document.body.appendChild(mini);
    return mini;
  }

  // 切换最小化 / 展开
  function setPanelMinimized(min) {
    isMinimized = min;
    const panel = document.querySelector('#boss-filter-panel');
    const mini = ensureMiniIcon();
    if (panel) panel.style.display = min ? 'none' : '';
    mini.style.display = min ? 'flex' : 'none';
    if (!min) updatePanel();
  }

  // 更新悬浮图标上的状态（沟通数）
  function updateMiniStatus() {
    const st = document.querySelector('#boss-filter-mini-status');
    if (st) st.textContent = state.delivered > 0 ? ('投' + state.delivered) : '';
  }

  function buildPanel() {
    // 重建前：保留旧日志、移除旧面板
    const oldPanel = document.querySelector('#boss-filter-panel');
    if (oldPanel) {
      const oldLog = oldPanel.querySelector('#boss-filter-log');
      if (oldLog) savedLogHtml = oldLog.innerHTML;
      oldPanel.remove();
    }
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

    // 关键词标签：初始由下方 setupKeywordGroup 统一渲染
    const keywordChipsHtml = '';

    panel.innerHTML = `
      <div id="boss-filter-head" style="background:#00c7a3;color:#fff;padding:10px 14px;font-weight:bold;font-size:14px;cursor:move;user-select:none;display:flex;align-items:center;justify-content:space-between;">
        <span>筛选自动沟通面板</span>
        <span id="boss-filter-minbtn" title="最小化" style="cursor:pointer;font-size:18px;line-height:1;padding:0 4px;user-select:none;">－</span>
      </div>
      <div id="boss-filter-body" style="padding:14px;">

        <!-- 配置复制 / 粘贴（顶部固定，不可折叠） -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div style="display:flex;align-items:center;padding:8px 12px;background:#e6f7f2;">
            <span style="font-size:13px;font-weight:bold;color:#00a884;">复制 / 粘贴配置</span>
          </div>
          <div style="padding:10px 12px;">
            <div style="font-size:11px;color:#999;margin-bottom:8px;">复制：导出全部勾选状态与关键词到剪贴板；粘贴：把代码贴进下方框一键恢复</div>
            <div style="display:flex;gap:6px;margin-bottom:8px;">
              <button id="boss-share-copy" type="button" style="flex:1;background:#00c7a3;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">复制配置</button>
              <button id="boss-share-paste" type="button" style="flex:1;background:#409eff;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">粘贴配置</button>
            </div>
            <textarea id="boss-share-code" placeholder="把配置代码粘贴到这里，然后点「粘贴配置」" style="width:100%;height:48px;box-sizing:border-box;border:1px solid #ddd;border-radius:6px;padding:6px 8px;font-size:11px;font-family:Consolas,monospace;resize:vertical;"></textarea>
          </div>
        </div>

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
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
              <input id="boss-salary-min" type="number" min="0" value="${state.salaryMin}" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
              <span style="font-size:13px;color:#999;flex-shrink:0;">K</span>
              <span style="font-size:13px;color:#999;flex-shrink:0;">-</span>
              <input id="boss-salary-max" type="number" min="0" value="${state.salaryMax}" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
              <span style="font-size:13px;color:#999;flex-shrink:0;">K</span>
            </div>
            <div style="font-size:11px;color:#bbb;margin-bottom:8px;">薪资范围（数字K-数字K，留空=不限；区间有交集即符合）</div>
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
            <div style="font-size:12px;color:#999;margin:8px 0 6px;">自定义城市</div>
            <div id="city-custom-chips" style="margin-bottom:8px;"></div>
            <div style="display:flex;gap:6px;">
              <input id="boss-city-input" type="text" placeholder="如：厦门、宁波" style="flex:1;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
              <button id="boss-city-add" type="button" style="background:#409eff;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
            </div>
            <div style="font-size:11px;color:#bbb;margin-top:6px;">自定义城市自动勾选启用；支持「A、B」批量添加；点 × 删除</div>
          </div>
        </div>

        <!-- 关键词筛选（四个关键词组折叠在此之下） -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="keyword" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">关键词筛选</span>
            <span class="fold-arrow" data-fold="keyword" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-keyword" style="padding:10px 12px;display:none;">

            <!-- 标题关键词（白名单） -->
            <div style="border:1px solid #f0f0f0;border-radius:6px;margin-bottom:10px;overflow:hidden;">
              <div data-fold="kw-title" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#fafafa;cursor:pointer;user-select:none;">
                <span style="font-size:12px;font-weight:bold;">职位标题关键词<span id="title-enabled-tag" style="font-size:10px;color:#00a884;margin-left:6px;">${state.titleFilterEnabled ? '已启用' : '未启用'}</span></span>
                <span class="fold-arrow" data-fold="kw-title" style="color:#999;pointer-events:none;">▼</span>
              </div>
              <div id="fold-kw-title" style="padding:8px 10px;display:none;">
                <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
                  <input id="boss-title-enable" type="checkbox" ${state.titleFilterEnabled ? 'checked' : ''} style="margin-right:6px;"/>
                  <span>启用「标题关键词」筛选</span>
                </label>
                <div id="kw-chips" style="margin-bottom:8px;">${keywordChipsHtml}</div>
                <div style="display:flex;gap:6px;">
                  <input id="boss-kw-input" type="text" placeholder="输入关键词，如：大模型" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
                  <button id="boss-kw-add" type="button" style="background:#00c7a3;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
                </div>
                <div style="font-size:11px;color:#bbb;margin-top:6px;">标题命中任一关键词即可沟通；无关键词=不过滤；支持「A、B、C」批量添加</div>
              </div>
            </div>

            <!-- 标题排除关键词（黑名单） -->
            <div style="border:1px solid #f0f0f0;border-radius:6px;margin-bottom:10px;overflow:hidden;">
              <div data-fold="kw-exclude" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#fafafa;cursor:pointer;user-select:none;">
                <span style="font-size:12px;font-weight:bold;">职位标题排除关键词<span id="exclude-enabled-tag" style="font-size:10px;color:#d9534f;margin-left:6px;">${state.excludeFilterEnabled ? '已启用' : '未启用'}</span></span>
                <span class="fold-arrow" data-fold="kw-exclude" style="color:#999;pointer-events:none;">▼</span>
              </div>
              <div id="fold-kw-exclude" style="padding:8px 10px;display:none;">
                <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
                  <input id="boss-exclude-enable" type="checkbox" ${state.excludeFilterEnabled ? 'checked' : ''} style="margin-right:6px;"/>
                  <span>启用「标题排除关键词」筛选</span>
                </label>
                <div id="ex-chips" style="margin-bottom:8px;"></div>
                <div style="display:flex;gap:6px;">
                  <input id="boss-ex-input" type="text" placeholder="输入排除词，如：销售" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
                  <button id="boss-ex-add" type="button" style="background:#f56c6c;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
                </div>
                <div style="font-size:11px;color:#bbb;margin-top:6px;">标题命中任一排除词即跳过；「猎头」标签自动识别；优先级高于标题关键词</div>
              </div>
            </div>

            <!-- 描述关键词（白名单） -->
            <div style="border:1px solid #f0f0f0;border-radius:6px;margin-bottom:10px;overflow:hidden;">
              <div data-fold="kw-desc" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#fafafa;cursor:pointer;user-select:none;">
                <span style="font-size:12px;font-weight:bold;">职位描述关键词<span id="desc-enabled-tag" style="font-size:10px;color:#00a884;margin-left:6px;">${state.descFilterEnabled ? '已启用' : '未启用'}</span></span>
                <span class="fold-arrow" data-fold="kw-desc" style="color:#999;pointer-events:none;">▼</span>
              </div>
              <div id="fold-kw-desc" style="padding:8px 10px;display:none;">
                <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
                  <input id="boss-desc-enable" type="checkbox" ${state.descFilterEnabled ? 'checked' : ''} style="margin-right:6px;"/>
                  <span>启用「描述关键词」筛选</span>
                </label>
                <div id="desc-chips" style="margin-bottom:8px;"></div>
                <div style="display:flex;gap:6px;">
                  <input id="boss-desc-input" type="text" placeholder="如：Python、RAG、大模型" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
                  <button id="boss-desc-add" type="button" style="background:#409eff;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
                </div>
                <div style="font-size:11px;color:#bbb;margin-top:6px;">识别右侧「职位描述」正文+技能标签；命中任一关键词才沟通；支持「A、B、C」批量添加</div>
              </div>
            </div>

            <!-- 描述排除关键词（黑名单） -->
            <div style="border:1px solid #f0f0f0;border-radius:6px;margin-bottom:10px;overflow:hidden;">
              <div data-fold="kw-descex" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#fafafa;cursor:pointer;user-select:none;">
                <span style="font-size:12px;font-weight:bold;">职位描述排除关键词<span id="descex-enabled-tag" style="font-size:10px;color:#d9534f;margin-left:6px;">${state.descExcludeEnabled ? '已启用' : '未启用'}</span></span>
                <span class="fold-arrow" data-fold="kw-descex" style="color:#999;pointer-events:none;">▼</span>
              </div>
              <div id="fold-kw-descex" style="padding:8px 10px;display:none;">
                <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
                  <input id="boss-descex-enable" type="checkbox" ${state.descExcludeEnabled ? 'checked' : ''} style="margin-right:6px;"/>
                  <span>启用「描述排除关键词」筛选</span>
                </label>
                <div id="descex-chips" style="margin-bottom:8px;"></div>
                <div style="display:flex;gap:6px;">
                  <input id="boss-descex-input" type="text" placeholder="如：销售、出差、加班" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
                  <button id="boss-descex-add" type="button" style="background:#f56c6c;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
                </div>
                <div style="font-size:11px;color:#bbb;margin-top:6px;">描述命中任一排除词即跳过；优先级高于白名单；支持「A、B、C」批量添加</div>
              </div>
            </div>

            <!-- 企业关键词（白名单，5.3 新增） -->
            <div style="border:1px solid #f0f0f0;border-radius:6px;margin-bottom:10px;overflow:hidden;">
              <div data-fold="kw-company" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#fafafa;cursor:pointer;user-select:none;">
                <span style="font-size:12px;font-weight:bold;">企业关键词<span id="company-enabled-tag" style="font-size:10px;color:#00a884;margin-left:6px;">${state.companyFilterEnabled ? '已启用' : '未启用'}</span></span>
                <span class="fold-arrow" data-fold="kw-company" style="color:#999;pointer-events:none;">▼</span>
              </div>
              <div id="fold-kw-company" style="padding:8px 10px;display:none;">
                <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
                  <input id="boss-company-enable" type="checkbox" ${state.companyFilterEnabled ? 'checked' : ''} style="margin-right:6px;"/>
                  <span>启用「企业关键词」筛选</span>
                </label>
                <div id="company-chips" style="margin-bottom:8px;"></div>
                <div style="display:flex;gap:6px;">
                  <input id="boss-company-input" type="text" placeholder="如：外企德科、华为、腾讯" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
                  <button id="boss-company-add" type="button" style="background:#409eff;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
                </div>
                <div style="font-size:11px;color:#bbb;margin-top:6px;">识别左侧卡片/右侧详情的公司名；命中任一企业才沟通；支持「A、B、C」批量添加</div>
              </div>
            </div>

            <!-- 排除企业关键词（黑名单，5.3 新增） -->
            <div style="border:1px solid #f0f0f0;border-radius:6px;margin-bottom:0;overflow:hidden;">
              <div data-fold="kw-excompany" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;background:#fafafa;cursor:pointer;user-select:none;">
                <span style="font-size:12px;font-weight:bold;">排除企业关键词<span id="excompany-enabled-tag" style="font-size:10px;color:#d9534f;margin-left:6px;">${state.excludeCompanyEnabled ? '已启用' : '未启用'}</span></span>
                <span class="fold-arrow" data-fold="kw-excompany" style="color:#999;pointer-events:none;">▼</span>
              </div>
              <div id="fold-kw-excompany" style="padding:8px 10px;display:none;">
                <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
                  <input id="boss-excompany-enable" type="checkbox" ${state.excludeCompanyEnabled ? 'checked' : ''} style="margin-right:6px;"/>
                  <span>启用「排除企业关键词」筛选</span>
                </label>
                <div id="excompany-chips" style="margin-bottom:8px;"></div>
                <div style="display:flex;gap:6px;">
                  <input id="boss-excompany-input" type="text" placeholder="如：外包、派遣、培训" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:12px;"/>
                  <button id="boss-excompany-add" type="button" style="background:#f56c6c;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">添加</button>
                </div>
                <div style="font-size:11px;color:#bbb;margin-top:6px;">企业命中任一排除词即跳过；优先级高于企业关键词；支持「A、B、C」批量添加</div>
              </div>
            </div>

          </div>
        </div>

        <!-- 面试方式 -->
        <div style="border:1px solid #eee;border-radius:8px;margin-bottom:10px;overflow:hidden;">
          <div data-fold="interview" style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;background:#f7f7f7;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">面试方式<span id="itv-enabled-tag" style="font-size:10px;color:#909399;margin-left:6px;">${state.interviewFilterEnabled ? '已启用' : '未启用'}</span></span>
            <span class="fold-arrow" data-fold="interview" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-interview" style="padding:10px 12px;display:none;">
            <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
              <input id="boss-itv-enable" type="checkbox" ${state.interviewFilterEnabled ? 'checked' : ''} style="margin-right:6px;"/>
              <span>启用「面试方式」筛选</span>
            </label>
            <div style="display:flex;gap:16px;margin-bottom:6px;">
              <label style="display:flex;align-items:center;font-size:13px;cursor:pointer;">
                <input id="boss-itv-online" type="checkbox" ${state.interviewOnline ? 'checked' : ''} style="margin-right:6px;"/><span>线上</span>
              </label>
              <label style="display:flex;align-items:center;font-size:13px;cursor:pointer;">
                <input id="boss-itv-offline" type="checkbox" ${state.interviewOffline ? 'checked' : ''} style="margin-right:6px;"/><span>线下</span>
              </label>
            </div>
            <div style="font-size:11px;color:#bbb;margin-top:6px;">从标题+描述识别「线上面试/远程/现场面试/到岗」等；没写线上线下字眼默认按线上处理</div>
          </div>
        </div>

        <!-- 投递参数（融合后台与记录 + 参数） -->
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
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:12px;">
              <input id="boss-filter-gapmin" type="number" min="0" step="0.5" value="${state.gapMin / 1000}" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
              <span style="font-size:13px;color:#999;flex-shrink:0;">s</span>
              <span style="font-size:13px;color:#999;flex-shrink:0;">-</span>
              <input id="boss-filter-gapmax" type="number" min="0" step="0.5" value="${state.gapMax / 1000}" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
              <span style="font-size:13px;color:#999;flex-shrink:0;">s</span>
            </div>
            <div style="border-top:1px dashed #eee;margin:10px 0;padding-top:10px;">
              <div style="font-size:12px;color:#999;margin-bottom:8px;">后台与记录</div>
              <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
                <input id="boss-bgmode" type="checkbox" ${state.backgroundMode ? 'checked' : ''} style="margin-right:6px;"/>
                <span>挂后台运行（切后台继续 + 静音保活）</span>
              </label>
              <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;margin-bottom:8px;">
                <input id="boss-keeprecord" type="checkbox" ${state.keepRecord ? 'checked' : ''} style="margin-right:6px;"/>
                <span>刷新保持记录（保存配置 + 投递去重）</span>
              </label>
              <div style="font-size:11px;color:#999;margin:6px 0;">已记录投递 ${state.visitedJobs.length} 个${restoredRecord ? ` · 上次保存于 ${new Date(restoredRecord.savedAt).toLocaleString('zh-CN')}` : ''}</div>
              <button id="boss-clear-record" type="button" style="background:#e4e4e4;color:#666;border:none;border-radius:6px;padding:4px 10px;font-size:12px;cursor:pointer;">清空投递记录</button>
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
            <div id="boss-filter-log" style="height:140px;overflow-y:auto;background:#f7f7f7;border-top:1px solid #eee;padding:6px 8px;font-family:Consolas,monospace;white-space:pre-wrap;">${savedLogHtml}</div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(panel);

    // 拖拽（mousedown 指向当前面板；document 监听只绑定一次）
    const head = panel.querySelector('#boss-filter-head');
    head.addEventListener('mousedown', (e) => {
      panelDrag.active = true;
      panelDrag.el = panel;
      const rect = panel.getBoundingClientRect();
      panelDrag.startX = e.clientX; panelDrag.startY = e.clientY;
      panelDrag.left = rect.left; panelDrag.top = rect.top;
      panel.style.left = rect.left + 'px';
      panel.style.top = rect.top + 'px';
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
      e.preventDefault(); e.stopPropagation();
    });
    if (!panelDragBound) {
      panelDragBound = true;
      document.addEventListener('mousemove', (e) => {
        if (!panelDrag.active || !panelDrag.el) return;
        panelDrag.el.style.left = (panelDrag.left + e.clientX - panelDrag.startX) + 'px';
        panelDrag.el.style.top = (panelDrag.top + e.clientY - panelDrag.startY) + 'px';
      });
      document.addEventListener('mouseup', () => { panelDrag.active = false; });
    }

    // 最小化按钮：点击折叠成悬浮图标
    const minBtn = panel.querySelector('#boss-filter-minbtn');
    if (minBtn) {
      minBtn.addEventListener('mousedown', (e) => e.stopPropagation()); // 不触发拖拽
      minBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setPanelMinimized(true); });
    }
    // 悬浮图标点击已在 ensureMiniIcon 创建时绑定一次
    ensureMiniIcon();
    // 若当前是最小化状态（重建面板后），保持隐藏
    if (isMinimized) panel.style.display = 'none';
    updateMiniStatus();

    // 折叠
    function toggleFold(key) {
      const body = panel.querySelector('#fold-' + key);
      const arrow = panel.querySelector('.fold-arrow[data-fold="' + key + '"]');
      if (!body) return;
      if (body.style.display === 'none') {
        // 纵向容器用 block，active/degree 用 flex（两列）
        const blockKeys = ['log', 'salary', 'city', 'exp', 'param', 'keyword', 'kw-title', 'kw-exclude', 'kw-desc', 'kw-descex', 'kw-company', 'kw-excompany', 'interview'];
        body.style.display = blockKeys.indexOf(key) >= 0 ? 'block' : 'flex';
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
        saveConfig();
        log('活跃档位更新: ' + ACTIVE_LEVELS.filter((l) => selectedActive.has(l.id)).map((l) => l.label).join('、'));
      });
    });

    // 学历级联勾选
    panel.querySelectorAll('input[data-degree]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.getAttribute('data-degree');
        cascadeCheck(selectedDegree, DEGREE_LEVELS, id, cb.checked, false);
        refreshCheckboxes();
        saveConfig();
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
          saveConfig();
          log('经验档位更新: ' + EXP_LEVELS.filter((l) => selectedExp.has(l.id)).map((l) => l.label).join('、'));
          return;
        }
        // 具体档位：先移除「不限」的全选态，再走级联
        selectedExp.delete('e_any');
        cascadeCheck(selectedExp, EXP_LEVELS, id, cb.checked, false);
        refreshCheckboxes();
        saveConfig();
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
      // 自定义城市 chip（已添加的自定义城市），勾选态通过样式体现
      renderCustomCityChips();
    }

    // 渲染自定义城市 chip（蓝色系，点 × 删除）
    function renderCustomCityChips() {
      const box = panel.querySelector('#city-custom-chips');
      if (!box) return;
      box.innerHTML = '';
      const list = (state.customCities || []).map((s) => (s || '').trim()).filter(Boolean);
      if (list.length === 0) {
        const empty = document.createElement('span');
        empty.style.cssText = 'font-size:12px;color:#bbb;';
        empty.textContent = '暂无自定义城市';
        box.appendChild(empty);
        return;
      }
      list.forEach((city) => {
        const chip = document.createElement('span');
        chip.style.cssText = 'display:inline-flex;align-items:center;background:#e8f3ff;color:#409eff;border:1px solid #b8d9f7;border-radius:12px;padding:2px 8px;margin:0 6px 6px 0;font-size:12px;cursor:default;opacity:' + (selectedCity.has(city) ? '1' : '0.5') + ';';
        chip.textContent = city;
        const del = document.createElement('span');
        del.className = 'city-del';
        del.setAttribute('data-city-del', city);
        del.style.cssText = 'margin-left:4px;color:#6b9dc9;cursor:pointer;font-weight:bold;';
        del.title = '删除';
        del.textContent = '×';
        chip.appendChild(del);
        box.appendChild(chip);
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

    // 自定义城市：与关键词一致的添加方式（输入框 + 添加按钮 + chip 删除，支持批量）
    const cityInput = panel.querySelector('#boss-city-input');
    const cityAddBtn = panel.querySelector('#boss-city-add');
    function addCustomCities() {
      const parts = splitKeywords(cityInput ? cityInput.value : '');
      if (parts.length === 0) return;
      if (!Array.isArray(state.customCities)) state.customCities = [];
      let added = 0;
      parts.forEach((city) => {
        const exists = state.customCities.some((s) => (s || '').trim() === city);
        if (!exists) { state.customCities.push(city); added++; }
        // 添加即启用（加入勾选集合）
        selectedCity.add(city);
      });
      if (cityInput) cityInput.value = '';
      refreshCityUI();
      logCityUpdate();
      log(`自定义城市已添加 ${added} 个（批量）`);
    }
    if (cityAddBtn) cityAddBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); addCustomCities(); });
    if (cityInput) cityInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomCities(); } });
    // 事件委托：删除自定义城市 chip
    const cityChipsBox = panel.querySelector('#city-custom-chips');
    if (cityChipsBox) {
      cityChipsBox.addEventListener('click', (e) => {
        const del = e.target.closest('.city-del');
        if (!del) return;
        const city = del.getAttribute('data-city-del');
        state.customCities = (state.customCities || []).filter((s) => (s || '').trim() !== city);
        selectedCity.delete(city);
        refreshCityUI();
        logCityUpdate();
        log('自定义城市已删除: ' + city);
      });
    }
    // 初始渲染自定义城市 chip
    renderCustomCityChips();

    function logCityUpdate() {
      saveConfig();
      log('城市档位更新: ' + (selectedCity.size > 0 ? Array.from(selectedCity).join('、') : '全国（不限城市）'));
    }

    // ================= 关键词组通用管理器（标题白/黑、描述白/黑） =================
    // 支持「agent、llm、ai」顿号/逗号/分号/空格 批量拆分成多个关键词
    function splitKeywords(text) {
      return (text || '').split(/[、,，;；\s]+/).map((s) => s.trim()).filter(Boolean);
    }

    const CHIP_STYLES = {
      green: { chip: 'background:#e6f7f2;color:#00a884;border:1px solid #b5e5d8;', del: 'color:#999;' },
      red:   { chip: 'background:#fdecec;color:#d9534f;border:1px solid #f5c2c2;', del: 'color:#c9302c;' },
      blue:  { chip: 'background:#e8f3ff;color:#409eff;border:1px solid #b8d9f7;', del: 'color:#6b9dc9;' },
    };
    function renderChips(box, kws, styleKey, emptyText, delClass) {
      if (!box) return;
      box.innerHTML = '';
      const list = (kws || []).map((s) => (s || '').trim()).filter(Boolean);
      const st = CHIP_STYLES[styleKey] || CHIP_STYLES.green;
      if (list.length === 0) {
        const empty = document.createElement('span');
        empty.style.cssText = 'font-size:12px;color:#bbb;';
        empty.textContent = emptyText;
        box.appendChild(empty);
        return;
      }
      list.forEach((kw) => {
        const chip = document.createElement('span');
        chip.className = 'kw-chip';
        chip.style.cssText = 'display:inline-flex;align-items:center;' + st.chip + 'border-radius:12px;padding:2px 8px;margin:0 6px 6px 0;font-size:12px;cursor:default;';
        chip.setAttribute('data-kw', kw);
        chip.textContent = kw;
        const del = document.createElement('span');
        del.className = delClass;
        del.style.cssText = 'margin-left:4px;cursor:pointer;font-weight:bold;' + st.del;
        del.setAttribute('data-kw', kw);
        del.title = '删除';
        del.textContent = '×';
        chip.appendChild(del);
        box.appendChild(chip);
      });
    }

    // 统一管理一个关键词组：stateKey 为 state 上的数组字段名
    function setupKeywordGroup(opts) {
      const { stateKey, boxSel, inputSel, addSel, styleKey, emptyText, label, delClass } = opts;
      const box = panel.querySelector(boxSel);
      const input = panel.querySelector(inputSel);
      const addBtn = panel.querySelector(addSel);
      function refresh() {
        renderChips(box, state[stateKey] || [], styleKey, emptyText, delClass);
      }
      function add() {
        const parts = splitKeywords(input ? input.value : '');
        if (parts.length === 0) return;
        if (!Array.isArray(state[stateKey])) state[stateKey] = [];
        let added = 0;
        parts.forEach((val) => {
          const exists = (state[stateKey] || []).some((s) => (s || '').trim().toLowerCase() === val.toLowerCase());
          if (!exists) { state[stateKey].push(val); added++; }
        });
        if (input) input.value = '';
        refresh();
        saveConfig();
        const all = (state[stateKey] || []).map((s) => (s || '').trim()).filter(Boolean);
        log(label + '更新: ' + (all.join('、') || '无') + (parts.length > 1 ? `（批量添加 ${added} 个）` : ''));
      }
      if (addBtn) addBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); add(); });
      if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      if (box) {
        box.addEventListener('click', (e) => {
          const del = e.target.closest('.' + delClass);
          if (!del) return;
          const kw = del.getAttribute('data-kw');
          state[stateKey] = (state[stateKey] || []).filter((s) => (s || '').trim() !== kw);
          refresh();
          saveConfig();
          const all = (state[stateKey] || []).map((s) => (s || '').trim()).filter(Boolean);
          log(label + '更新: ' + (all.join('、') || '无'));
        });
      }
      refresh();
      return refresh;
    }

    // 标题关键词（白名单）
    setupKeywordGroup({ stateKey: 'titleKeywords', boxSel: '#kw-chips', inputSel: '#boss-kw-input', addSel: '#boss-kw-add', styleKey: 'green', emptyText: '暂无关键词（不过滤标题）', label: '标题关键词', delClass: 'kw-del' });
    // 标题排除词（黑名单）
    setupKeywordGroup({ stateKey: 'excludeKeywords', boxSel: '#ex-chips', inputSel: '#boss-ex-input', addSel: '#boss-ex-add', styleKey: 'red', emptyText: '暂无排除词（不排除）', label: '排除关键词', delClass: 'ex-del' });
    // 描述关键词（白名单）
    setupKeywordGroup({ stateKey: 'descKeywords', boxSel: '#desc-chips', inputSel: '#boss-desc-input', addSel: '#boss-desc-add', styleKey: 'blue', emptyText: '暂无描述关键词（不过滤）', label: '描述关键词', delClass: 'desc-del' });
    // 描述排除关键词（黑名单）
    setupKeywordGroup({ stateKey: 'descExcludeKeywords', boxSel: '#descex-chips', inputSel: '#boss-descex-input', addSel: '#boss-descex-add', styleKey: 'red', emptyText: '暂无描述排除关键词', label: '描述排除关键词', delClass: 'descex-del' });
    // 企业关键词（白名单，5.3 新增）
    setupKeywordGroup({ stateKey: 'companyKeywords', boxSel: '#company-chips', inputSel: '#boss-company-input', addSel: '#boss-company-add', styleKey: 'blue', emptyText: '暂无企业关键词（不过滤）', label: '企业关键词', delClass: 'company-del' });
    // 排除企业关键词（黑名单，5.3 新增）
    setupKeywordGroup({ stateKey: 'excludeCompanyKeywords', boxSel: '#excompany-chips', inputSel: '#boss-excompany-input', addSel: '#boss-excompany-add', styleKey: 'red', emptyText: '暂无排除企业关键词', label: '排除企业关键词', delClass: 'excompany-del' });

    // ================= 配置复制 / 粘贴 事件 =================
    const shareCode = panel.querySelector('#boss-share-code');
    const shareCopyBtn = panel.querySelector('#boss-share-copy');
    const sharePasteBtn = panel.querySelector('#boss-share-paste');
    if (shareCopyBtn) shareCopyBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const code = exportConfigCode();
      // 不在面板显示代码，直接写入剪贴板（用临时 textarea，不污染粘贴框）
      let copied = false;
      try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(code); copied = true; } } catch (err) {}
      if (!copied) {
        try {
          const ta = document.createElement('textarea');
          ta.value = code;
          ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
          document.body.appendChild(ta);
          ta.select(); document.execCommand('copy');
          document.body.removeChild(ta);
          copied = true;
        } catch (err) {}
      }
      if (shareCode) shareCode.value = ''; // 复制后清空粘贴框，不显示代码
      log(copied ? '配置代码已复制到剪贴板（含全部勾选状态与关键词）' : '复制失败：浏览器未授权剪贴板，请检查站点权限');
    });
    if (sharePasteBtn) sharePasteBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const raw = shareCode ? shareCode.value : '';
      const cfg = parseConfigCode(raw);
      if (!cfg) { log('粘贴失败：配置代码无效，请检查是否完整复制'); return; }
      const ok = applyConfigObject(cfg);
      if (!ok) { log('粘贴失败：配置解析异常'); return; }
      saveConfig();
      log('粘贴成功：已恢复勾选状态与全部关键词，正在刷新面板');
      // 重建面板，让所有控件按新 state 显示
      buildPanel();
    });

    // 启用开关：描述关键词 / 描述排除关键词 / 面试方式
    function bindEnable(id, stateKey, tagId, label) {
      const cb = panel.querySelector(id);
      if (!cb) return;
      cb.addEventListener('change', (e) => {
        e.stopPropagation();
        state[stateKey] = cb.checked;
        const tag = panel.querySelector(tagId);
        if (tag) tag.textContent = cb.checked ? '已启用' : '未启用';
        saveConfig();
        log(label + ': ' + (cb.checked ? '启用' : '关闭'));
      });
    }
    bindEnable('#boss-title-enable', 'titleFilterEnabled', '#title-enabled-tag', '标题关键词筛选');
    bindEnable('#boss-exclude-enable', 'excludeFilterEnabled', '#exclude-enabled-tag', '标题排除关键词筛选');
    bindEnable('#boss-desc-enable', 'descFilterEnabled', '#desc-enabled-tag', '描述关键词筛选');
    bindEnable('#boss-descex-enable', 'descExcludeEnabled', '#descex-enabled-tag', '描述排除关键词筛选');
    bindEnable('#boss-company-enable', 'companyFilterEnabled', '#company-enabled-tag', '企业关键词筛选');
    bindEnable('#boss-excompany-enable', 'excludeCompanyEnabled', '#excompany-enabled-tag', '排除企业关键词筛选');
    bindEnable('#boss-itv-enable', 'interviewFilterEnabled', '#itv-enabled-tag', '面试方式筛选');

    // 面试方式勾选：线上 / 线下
    const itvOnline = panel.querySelector('#boss-itv-online');
    if (itvOnline) itvOnline.addEventListener('change', (e) => { e.stopPropagation(); state.interviewOnline = e.target.checked; saveConfig(); log('面试方式 线上: ' + (e.target.checked ? '勾选' : '取消')); });
    const itvOffline = panel.querySelector('#boss-itv-offline');
    if (itvOffline) itvOffline.addEventListener('change', (e) => { e.stopPropagation(); state.interviewOffline = e.target.checked; saveConfig(); log('面试方式 线下: ' + (e.target.checked ? '勾选' : '取消')); });

    // 挂后台 / 保持记录 / 清空记录
    const bgMode = panel.querySelector('#boss-bgmode');
    if (bgMode) bgMode.addEventListener('change', (e) => {
      e.stopPropagation();
      state.backgroundMode = e.target.checked;
      if (state.backgroundMode && state.running) startKeepAlive();
      else if (!state.backgroundMode) stopKeepAlive();
      saveConfig();
      log('挂后台模式: ' + (e.target.checked ? '开启' : '关闭'));
    });
    const keepRec = panel.querySelector('#boss-keeprecord');
    if (keepRec) keepRec.addEventListener('change', (e) => { e.stopPropagation(); state.keepRecord = e.target.checked; saveConfig(); log('刷新保持记录: ' + (e.target.checked ? '开启' : '关闭')); });
    const clearRecBtn = panel.querySelector('#boss-clear-record');
    if (clearRecBtn) clearRecBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      clearRecord();
      updatePanel();
      log('已清空投递记录');
    });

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
        saveConfig();
        updatePanel();
        const recHint = state.keepRecord && state.visitedJobs.length > 0 ? `（已记录 ${state.visitedJobs.length} 个历史投递，将自动去重跳过）` : '';
        log('点击了「开始」按钮，将从当前选中的职位开始投递' + recHint);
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
      saveRecord();
      stopKeepAlive();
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
    updateMiniStatus(); // 同步悬浮图标上的投递数
  }

  // ================= 启动 =================
  function onReady() {
    buildPanel();
    log('筛选沟通脚本 5.4 面试识别增强版已加载。面试方式标题+描述双扫描 + 默认企业黑名单（无 AI 功能）。');
    if (restoredConfig) log('[记录] 已从本地恢复上次的筛选配置');
    if (restoredRecord) log(`[记录] 已恢复投递记录：历史投递 ${state.visitedJobs.length} 个`);
    if (state.backgroundMode) log('[记录] 挂后台模式已开启，切到后台仍会继续投递');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
