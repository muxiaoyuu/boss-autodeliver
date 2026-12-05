// ==UserScript==
// @name         BOSS直聘 自动投递（6.0 AI 版）
// @namespace    https://www.zhipin.com/
// @version      6.0
// @description  【6.0 AI】完整保留 5.4 筛选投递能力 + UP求职助手核心功能（职位诊断/打招呼语/回复协助/自动筛选/扫描结果）；移除登录，支持自选 API、模型、思考等级与可视化提示词编辑。仅供个人学习，使用风险自担。
// @author       mxy + WorkBuddy
// @match        https://www.zhipin.com/*
// @match        https://*.zhipin.com/*
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-idle
// ==/UserScript==

// ============================================================
//  BOSS直聘 自动投递脚本 6.0 AI 版
//  基于 5.4（面试识别增强版）完整保留：
//    - 面试方式「标题 + 描述正文」双扫描；线上/线下关键词扩充
//    - 默认企业黑名单 + 企业关键词/排除企业关键词筛选
//    - 标题/描述白黑名单、城市/薪资/活跃/学历/经验筛选
//    - PUA 字体加密薪资解码、详情容器打分定位、投递去重、配置复制/粘贴、挂后台保活
//  6.0 新增（复刻 UP 求职助手核心能力，去掉登录/主站依赖）：
//    - 自选 API / 模型 / 深度思考等级 / 温度，支持 OpenAI 兼容、DeepSeek、智谱、Kimi、通义、Anthropic、Gemini、自定义
//    - 可视化提示词编辑窗口（评分 / 打招呼语 / 回复 / 诊断 / 简历优化 / 面试真题），带变量占位符
//    - 当前职位 AI 匹配诊断、AI 打招呼语、聊天页回复草稿与一键填入、自动填草稿开关
//    - AI 自动筛选评分（可设最低分，硬规则封顶防幻觉）、本页扫描结果与批量招呼语
//    - 一键分析当前职位（匹配诊断卡片 + 招呼语 + 填入沟通框）、Token 用量可视化（顶部动态 K/M 徽标）
//    - 批量极速分析：一次请求评分 10 个岗位并自动在左侧卡片浮现匹配度徽标
//    - 本地 PDF 简历解析（pdf.js）、Word(.docx) 简历解析（mammoth.js），所有配置仅存 localStorage，无登录、无第三方上报
//  6.0.1 面板重构：复制粘贴配置 / AI 总开关 / 当前职位诊断 / 开始筛选合适职位（全部筛选）/ 投递参数 / 开始暂停停止 / 运行日志
//  借鉴 GitHub 开源项目：boss-auto-apply（两段筛选/去重/试运行）、JobPilot（AI 回复流程）、
//  ai-job-assistant（硬规则封顶评分/拟人策略/模型配置中心）。
//  免责声明：批量自动化操作可能违反平台协议并导致账号风险，请自行评估、控制频率、风险自担。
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
  const DEFAULTS = { targetCount: 50, scanCount: 10, gapMin: 3000, gapMax: 6000, aiDeliverScore: 80 };

  let state = {
    targetCount: DEFAULTS.targetCount,
    scanCount: DEFAULTS.scanCount,   // 本轮筛选岗位数量（只筛选，不投递）
    gapMin: DEFAULTS.gapMin,
    gapMax: DEFAULTS.gapMax,
    aiDeliverScore: DEFAULTS.aiDeliverScore, // AI 一键投递：分数>=此值才投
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

  // ================= 6.0 AI 配置（本地持久化，无登录） =================
  const STORAGE_KEY_AI = 'bossFilter6_aiConfig';
  const STORAGE_KEY_SCAN = 'bossFilter6_scanResults';
  const STORAGE_KEY_USAGE = 'bossFilter6_usage';

  const DEFAULT_PROMPTS = {
    score: `你是资深技术招聘顾问。请基于求职者简历与岗位信息，给出客观匹配评分。
要求：不要因为岗位描述写得好就打高分；只依据技能、经验、学历、城市、薪资等硬信息判断。
请以 60 分为中性基准：技能部分匹配给 60-75；完全不匹配给 35-50；除非岗位与简历完全无关，否则不要给低于 30 的分数。未写明的维度按中性处理，不要按 0 处理。
输出严格 JSON，不要 Markdown，不要解释：
{"score":0-100,"level":"高度匹配|良好匹配|部分匹配|勉强匹配|不推荐","categoryMatch":true|false,"coreHitRate":0-1,"matchedCoreSkills":["..."],"reason":"一句话理由","suggestion":"一句话建议"}
变量：
{{resume}} 求职者简历文本
{{title}} 职位标题
{{company}} 公司
{{city}} 城市
{{salary}} 薪资
{{degree}} 学历
{{experience}} 经验
{{description}} 职位描述`,
    greet: `你是求职者本人，请写一段给 BOSS 直聘招聘者的开场打招呼语。
要求：像真人、简短自然、2-4 句、不超过 160 字；必须结合岗位与简历的具体技能/项目，不要空话，不要营销号语气，不要提及 AI 或本脚本。
直接输出招呼语正文，不要引号、不要解释。
变量：{{title}} {{company}} {{description}} {{resume}} {{resumeSummary}}`,
    reply: `你是求职者本人，请根据招聘者消息生成一条自然、得体、可直接发送的回复。
要求：语气像真实求职者，简短（1-5 句），不卑不亢；能回答就回答，信息不足就礼貌追问；不要编造经历；不要提及 AI 或本脚本；只输出回复正文。
变量：{{history}} 历史对话；{{message}} 招聘者最新消息；{{title}} 职位；{{company}} 公司；{{resume}} 简历`,
    diagnose: `你是求职顾问。请对下面岗位做匹配诊断。
输出 JSON：{"match":0-100,"advantages":["..."],"weaknesses":["..."],"nextSteps":["..."],"risk":"..."}
变量：{{title}} {{company}} {{city}} {{salary}} {{degree}} {{experience}} {{description}} {{resume}}`,
    resume: `你是简历优化专家。请针对目标岗位，基于现有简历文本给出具体优化建议。
输出：1) 3-5 条可量化改写要点；2) 建议补充的关键词；3) 一段可直接粘贴到简历里的“项目经历”改写示例。不要编造不存在的事实。
变量：{{title}} {{description}} {{resume}}`,
    interview: `你是面试官。请针对目标岗位和求职者简历，生成 10 道高概率面试题。
每道题包含：题目、考查意图、回答要点（2-3 条）。不要编造求职者没有的经历。
变量：{{title}} {{company}} {{description}} {{resume}} {{resumeSummary}}`,
    autoTune: `你是求职配置助手。请阅读简历，输出严格 JSON（不要 Markdown、不要解释），用于自动设置职位筛选范围与画像。
字段：
{
  "degree": "本科|硕士|大专|高中|博士|学历不限 之一（简历最高学历）",
  "experience": "应届生|1年以内|1-3年|3-5年|5-10年|10年以上|经验不限 之一",
  "city": "简历所在或期望的城市名（如 北京）；不确定则留空字符串",
  "salaryMin": 数字(K，下限，可为0),
  "salaryMax": 数字(K，上限，可为0),
  "titleKeywords": ["与目标岗位匹配的标题关键词", "如 大模型应用开发", "RAG", "AI应用"],
  "excludeKeywords": ["明显不匹配的排除词，可为空"],
  "summary": "一段 120 字以内的候选人画像（技能/年限/方向/学历）",
  "promptHints": "一段 80 字以内的提示词补充，强调该候选人的核心优势与可迁移能力，用于强化招呼语与评分"
}
简历：
{{resume}}`,
  };

  const DEFAULT_AI_CONFIG = {
    enabled: false,
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    reasoning: 'medium',      // off | low | medium | high
    temperature: 0.3,
    minScore: 70,
    onFail: 'pass',           // pass | skip
    autoDraft: false,
    autoSend: false,
    resumeText: '',
    resumeSummary: '',
    resumeSource: '',       // text | pdf | image
    resumeName: '',
    customGreeting: '',     // 生成的专有打招呼用语（复用）
    greetOnDeliver: true,   // 投递前根据岗位+简历生成独有招呼语
    greetDialog: true,      // 单个投递弹窗显示并可修改招呼语
    prompts: JSON.parse(JSON.stringify(DEFAULT_PROMPTS)),
    promptVersion: 2,
  };

  let aiConfig = Object.assign({}, DEFAULT_AI_CONFIG, safeGetItem(STORAGE_KEY_AI) || {});
  aiConfig.prompts = Object.assign({}, DEFAULT_PROMPTS, aiConfig.prompts || {});
  // 6.0.2 迁移：旧版评分 Prompt 过于严格（大量 0/5 分），强制刷新为中性基准版本
  if ((Number(aiConfig.promptVersion) || 0) < 2) {
    aiConfig.prompts.score = DEFAULT_PROMPTS.score;
    aiConfig.promptVersion = 2;
  }
  let scanResults = Array.isArray(safeGetItem(STORAGE_KEY_SCAN)) ? safeGetItem(STORAGE_KEY_SCAN) : [];
  const STORAGE_KEY_SCAN_VER = 'bossFilter6_scanVersion';
  if ((Number(safeGetItem(STORAGE_KEY_SCAN_VER)) || 0) < 2) {
    scanResults = [];
    try { safeSetItem(STORAGE_KEY_SCAN, []); safeSetItem(STORAGE_KEY_SCAN_VER, 2); } catch (e) {}
  }
  let aiUsageHistory = Array.isArray(safeGetItem(STORAGE_KEY_USAGE)) ? safeGetItem(STORAGE_KEY_USAGE) : [];
  let lastAiUsage = null;

  function extractUsage(rawText) {
    try {
      const d = extractJson(String(rawText || ''));
      if (!d) return null;
      let u = d.usage || d.usage_metadata || d.usageMetadata || null;
      if (!u && d.candidates && d.candidates[0]) u = d.candidates[0].usageMetadata || null;
      if (!u) return null;
      const details = u.completion_tokens_details || u.output_tokens_details || {};
      const p = Number(u.prompt_tokens ?? u.input_tokens ?? u.promptTokenCount ?? 0) || 0;
      const c = Number(u.completion_tokens ?? u.output_tokens ?? u.candidatesTokenCount ?? 0) || 0;
      const r = Number(details.reasoning_tokens ?? u.reasoning_tokens ?? u.thoughtsTokenCount ?? 0) || 0;
      const t = Number(u.total_tokens ?? u.totalTokenCount ?? (p + c)) || (p + c);
      return { promptTokens: p, completionTokens: c, reasoningTokens: r, totalTokens: t };
    } catch (e) { return null; }
  }

  function recordUsage(rawText) {
    const u = extractUsage(rawText);
    if (!u) return;
    lastAiUsage = Object.assign({ model: aiConfig.model || '', provider: aiConfig.provider || '', ts: Date.now() }, u);
    aiUsageHistory.push(lastAiUsage);
    if (aiUsageHistory.length > 100) aiUsageHistory = aiUsageHistory.slice(-100);
    try { safeSetItem(STORAGE_KEY_USAGE, aiUsageHistory); } catch (e) {}
    updateTokenUsageUI();
  }

  function formatTokenCompact(n) {
    n = Number(n) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
    return String(n);
  }

  function updateTokenUsageUI() {
    const sumAll = aiUsageHistory.reduce((a, u) => a + (Number(u.totalTokens) || 0), 0);
    const badge = document.querySelector('#boss-header-token');
    if (badge) badge.textContent = formatTokenCompact(sumAll) + ' token';
  }

  function saveAIConfig() {
    try {
      const safe = Object.assign({}, aiConfig, { apiKey: aiConfig.apiKey || '' });
      safeSetItem(STORAGE_KEY_AI, safe);
    } catch (e) {}
  }
  function saveScanResults() {
    try { safeSetItem(STORAGE_KEY_SCAN, scanResults.slice(0, 300)); } catch (e) {}
  }

  // 保存筛选配置（每次改动勾选/关键词/参数时调用）
  function saveConfig() {
    safeSetItem(STORAGE_KEY_CONFIG, {
      targetCount: state.targetCount,
      scanCount: state.scanCount,
      gapMin: state.gapMin,
      gapMax: state.gapMax,
      aiDeliverScore: state.aiDeliverScore,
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
      if (typeof cfg.scanCount === 'number') state.scanCount = cfg.scanCount;
      if (typeof cfg.gapMin === 'number') state.gapMin = cfg.gapMin;
      if (typeof cfg.gapMax === 'number') state.gapMax = cfg.gapMax;
      if (typeof cfg.aiDeliverScore === 'number') state.aiDeliverScore = Math.max(0, Math.min(100, cfg.aiDeliverScore));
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
      // AI 配置（含 apiKey / 模型 / 提示词 / 简历等）随配置代码一起恢复
      if (cfg._aiConfig && typeof cfg._aiConfig === 'object') {
        aiConfig = Object.assign({}, DEFAULT_AI_CONFIG, cfg._aiConfig);
        aiConfig.prompts = Object.assign({}, DEFAULT_PROMPTS, aiConfig.prompts || {});
        saveAIConfig();
      }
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
    saveAIConfig(); // AI 配置（含 apiKey）也先落盘
    const cfg = safeGetItem(STORAGE_KEY_CONFIG) || {};
    // 复制全部配置：筛选配置 + AI 配置（含 apiKey / 模型 / 提示词 / 简历）
    // 注意：脚本文件本身不含 apiKey（便于分享）；key 只在用户主动“复制配置”时导出。
    cfg._aiConfig = Object.assign({}, aiConfig);
    cfg._v = 6;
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

  // ============================================================
  //  6.0 AI 引擎：自选 API / 模型 / 思考等级 / 可视化提示词
  //  所有请求只在用户点击或自动筛选开启时发出，密钥仅存本地。
  // ============================================================

  const AI_PROVIDERS = {
    openai:    { label: 'OpenAI 兼容', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    deepseek:  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    zhipu:     { label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
    kimi:      { label: 'Kimi / Moonshot', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
    qwen:      { label: '通义千问 / 百炼', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    anthropic: { label: 'Anthropic Claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-haiku-latest' },
    gemini:    { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.0-flash' },
    custom:    { label: '自定义 OpenAI 兼容', baseUrl: '', model: '' },
  };

  function maskKey(k) {
    k = String(k || '');
    if (!k) return '（未填写）';
    return k.length <= 8 ? '****' : k.slice(0, 4) + '****' + k.slice(-4);
  }

  function fillPrompt(tpl, vars) {
    return String(tpl || '').replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (m, key) => {
      const v = vars[key];
      return (v === undefined || v === null) ? '' : String(v);
    });
  }

  function extractJson(text) {
    const s = String(text || '').trim();
    try { return JSON.parse(s); } catch (e) {}
    const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      try { return JSON.parse(fenced[1].trim()); } catch (e) {}
    }
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(s.slice(start, end + 1)); } catch (e) {}
    }
    return null;
  }

  function thinkingPayload(provider, reasoning, maxTokens) {
    const r = String(reasoning || 'off');
    const levelMap = { low: 'low', medium: 'medium', high: 'high' };
    const out = {};
    if (provider === 'anthropic') {
      if (r !== 'off') {
        const budget = r === 'high' ? 6000 : r === 'medium' ? 3000 : 1200;
        out.thinking = { type: 'enabled', budget_tokens: Math.min(budget, Math.max(1024, (maxTokens || 4096) - 256)) };
      }
      out.max_tokens = maxTokens || 4096;
    } else if (provider === 'gemini') {
      out.generationConfig = { maxOutputTokens: maxTokens || 4096, temperature: aiConfig.temperature };
      if (r !== 'off') {
        out.generationConfig.thinkingConfig = { thinkingBudget: r === 'high' ? 6000 : r === 'medium' ? 3000 : 1200 };
      }
    } else {
      // OpenAI 兼容 / DeepSeek / 智谱 / Kimi / 通义 / 自定义
      out.max_tokens = maxTokens || 4096;
      out.temperature = aiConfig.temperature;
      if (r !== 'off' && levelMap[r]) {
        out.reasoning_effort = levelMap[r];
      }
      // DeepSeek 推理模型专用字段（兼容服务端会忽略未知字段）
      if (provider === 'deepseek' && r !== 'off') {
        out.deepseek_reasoning = { effort: levelMap[r] || 'medium' };
      }
    }
    return out;
  }

  function aiEndpoint() {
    let base = String(aiConfig.baseUrl || '').trim().replace(/\/+$/, '');
    if (/^(https?:\/\/[^/]+\/v1beta)$/.test(base) || /\/v1beta$/.test(base)) {
      return { type: 'gemini', url: `${base}/models/${encodeURIComponent(aiConfig.model)}:generateContent?key=${encodeURIComponent(aiConfig.apiKey)}` };
    }
    if (/anthropic\.com/.test(base) || aiConfig.provider === 'anthropic') {
      return { type: 'anthropic', url: /\/messages$/.test(base) ? base : `${base}/messages` };
    }
    if (/\/chat\/completions$/.test(base)) return { type: 'openai', url: base };
    return { type: 'openai', url: `${base}/chat/completions` };
  }

  function buildAiBody(ep, userText, opts) {
    opts = opts || {};
    const system = opts.system || '你是求职助手。请严格按用户要求输出，不要多余解释。';
    if (ep.type === 'anthropic') {
      return Object.assign({
        model: aiConfig.model,
        system,
        messages: [{ role: 'user', content: userText }],
      }, thinkingPayload('anthropic', opts.reasoning || aiConfig.reasoning, opts.maxTokens));
    }
    if (ep.type === 'gemini') {
      return Object.assign({
        contents: [{ role: 'user', parts: [{ text: `${system}\n\n${userText}` }] }],
      }, thinkingPayload('gemini', opts.reasoning || aiConfig.reasoning, opts.maxTokens));
    }
    return Object.assign({
      model: aiConfig.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userText },
      ],
      stream: false,
    }, thinkingPayload(aiConfig.provider, opts.reasoning || aiConfig.reasoning, opts.maxTokens));
  }

  function aiHeaders(ep) {
    if (ep.type === 'anthropic') {
      return {
        'Content-Type': 'application/json',
        'x-api-key': aiConfig.apiKey || '',
        'anthropic-version': '2023-06-01',
      };
    }
    if (ep.type === 'gemini') return { 'Content-Type': 'application/json' };
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${aiConfig.apiKey || ''}`,
    };
  }

  function parseAiResponse(ep, text) {
    const data = extractJson(text);
    if (ep.type === 'anthropic') {
      const blocks = data && data.content;
      if (Array.isArray(blocks)) {
        const t = blocks.map((b) => (b && typeof b.text === 'string' ? b.text : '')).join('\n').trim();
        if (t) return t;
      }
    }
    if (ep.type === 'gemini') {
      const cands = data && data.candidates;
      if (Array.isArray(cands) && cands[0]) {
        const parts = cands[0].content && cands[0].content.parts;
        if (Array.isArray(parts)) {
          const t = parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('\n').trim();
          if (t) return t;
        }
      }
    }
    if (data && Array.isArray(data.choices) && data.choices[0]) {
      const msg = data.choices[0].message || data.choices[0].delta || {};
      if (typeof msg.content === 'string') return msg.content.trim();
      if (Array.isArray(msg.content)) {
        return msg.content.map((c) => (c && typeof c.text === 'string' ? c.text : '')).join('\n').trim();
      }
      if (typeof data.choices[0].text === 'string') return data.choices[0].text.trim();
    }
    if (data && typeof data.response === 'string') return data.response.trim();
    if (data && typeof data.answer === 'string') return data.answer.trim();
    return String(text || '').trim();
  }

  // 统一调用：优先 GM_xmlhttpRequest（绕开 CORS），否则 fetch
  function aiEmptyError(raw) {
    try {
      const d = extractJson(String(raw || ''));
      const m = d && d.choices && d.choices[0] && d.choices[0].message;
      if (m && m.reasoning_content && !m.content) return new Error('模型思考耗尽 token，请增大 maxTokens 或降低思考等级');
    } catch (e) {}
    return new Error('模型返回为空');
  }

  async function callAI(userText, opts) {
    opts = opts || {};
    // AI 总开关关闭 → 所有 AI 功能不可用（仅配置调试动作可显式放行）
    if (!aiConfig.enabled && !opts.ignoreEnabled) {
      throw new Error('AI 功能已关闭，请先在「AI 功能总开关」中开启');
    }
    if (!aiConfig.apiKey && aiConfig.provider !== 'custom' && !/127\.0\.0\.1|localhost/.test(aiConfig.baseUrl || '')) {
      throw new Error('API Key 未填写');
    }
    const ep = aiEndpoint();
    const body = buildAiBody(ep, userText, opts);
    const headers = aiHeaders(ep);
    const payload = JSON.stringify(body);

    if (typeof GM_xmlhttpRequest === 'function') {
      return await new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'POST',
          url: ep.url,
          headers,
          data: payload,
          timeout: opts.timeout || 60000,
          onload: (res) => {
            try {
              if (res.status < 200 || res.status >= 300) {
                reject(new Error(`HTTP ${res.status}: ${String(res.responseText || '').slice(0, 300)}`));
                return;
              }
              recordUsage(res.responseText);
              const txt = parseAiResponse(ep, res.responseText);
              if (!txt) reject(aiEmptyError(res.responseText));
              else resolve(txt);
            } catch (e) { reject(e); }
          },
          onerror: () => reject(new Error('网络错误，请检查 API 地址 / 网络 / @connect 权限')),
          ontimeout: () => reject(new Error('请求超时')),
        });
      });
    }

    const res = await fetch(ep.url, { method: 'POST', headers, body: payload });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    recordUsage(text);
    const out = parseAiResponse(ep, text);
    if (!out) throw aiEmptyError(text);
    return out;
  }

  async function fetchModels() {
    let base = String(aiConfig.baseUrl || '').trim().replace(/\/+$/, '');
    if (!base) return [];
    let url = base;
    if (aiConfig.provider === 'gemini' || /\/v1beta$/.test(base)) {
      url = `${base}/models?key=${encodeURIComponent(aiConfig.apiKey)}`;
    } else if (/\/chat\/completions$/.test(base)) {
      url = base.replace(/\/chat\/completions$/, '/models');
    } else if (/\/models$/.test(base)) {
      url = base;
    } else {
      url = `${base}/models`;
    }
    const headers = { 'Authorization': `Bearer ${aiConfig.apiKey || ''}` };
    if (typeof GM_xmlhttpRequest === 'function') {
      return await new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET', url, headers, timeout: 20000,
          onload: (r) => {
            try {
              if (r.status < 200 || r.status >= 300) { reject(new Error(`HTTP ${r.status}`)); return; }
              const d = JSON.parse(r.responseText);
              resolve((d.data || d.models || []).map((m) => m.id || m.name || '').filter(Boolean));
            } catch (e) { reject(e); }
          },
          onerror: () => reject(new Error('网络错误')),
          ontimeout: () => reject(new Error('拉取模型超时')),
        });
      });
    }
    const r = await fetch(url, { headers });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    return (d.data || d.models || []).map((m) => m.id || m.name || '').filter(Boolean);
  }

  // 硬规则封顶：防止 AI 幻觉式高分（借鉴 ai-job-assistant）
  function applyScoreCaps(scoreObj, ctx) {
    let score = Math.max(0, Math.min(100, Number(scoreObj.score) || 0));
    const descLen = String(ctx.description || '').length;
    const hitRate = Number(scoreObj.coreHitRate);
    const matched = Array.isArray(scoreObj.matchedCoreSkills) ? scoreObj.matchedCoreSkills.filter(Boolean) : [];
    const categoryBad = scoreObj.categoryMatch === false || String(scoreObj.categoryMatch).toLowerCase() === 'false';
    if (categoryBad) score = Math.min(score, 45);
    else if (isFinite(hitRate) && hitRate < 0.15) score = Math.min(score, 50);
    else if (matched.length === 0) score = Math.min(score, 55);
    else if (isFinite(hitRate) && hitRate < 0.30) score = Math.min(score, 60);
    if (descLen < 80) score = Math.min(score, 60);
    score = Math.max(35, score);
    scoreObj.score = score;
    scoreObj.level = score >= 85 ? '高度匹配' : score >= 70 ? '良好匹配' : score >= 50 ? '部分匹配' : score >= 30 ? '勉强匹配' : '不推荐';
    return scoreObj;
  }

  function jobAiContext(extra) {
    return Object.assign({
      resume: aiConfig.resumeText || '（未填写简历文本）',
      resumeSummary: aiConfig.resumeSummary || '',
      title: detectTitle() || '',
      company: detectCompany() || '',
      city: (function () { const c = detectCity(); return c ? c.name : ''; })(),
      salary: (function () { const s = detectSalary(); return s ? s.text : ''; })(),
      degree: (function () { const d = detectDegree(); return d ? d.text : ''; })(),
      experience: (function () { const e = detectExp(); return e ? e.text : ''; })(),
      description: detectDescription() || '',
    }, extra || {});
  }

  async function aiScoreJob(ctx) {
    const prompt = fillPrompt(aiConfig.prompts.score, ctx);
    const txt = await callAI(prompt, { system: '你是严格客观的招聘顾问，只输出 JSON。', maxTokens: 3000 });
    const obj = extractJson(txt);
    if (!obj || typeof obj.score === 'undefined') throw new Error('AI 评分返回格式异常');
    const capped = applyScoreCaps(obj, ctx);
    capped.score = applyResumeSkillFloor(capped.score, ctx);
    capped.fitDetail = ctx._fitDetail || null;
    return capped;
  }

  async function aiGreeting(ctx) {
    const prompt = fillPrompt(aiConfig.prompts.greet, ctx);
    return (await callAI(prompt, { system: '你是一位正在求职的真实候选人。', maxTokens: 2000 })).trim();
  }

  async function aiDiagnose(ctx) {
    const prompt = fillPrompt(aiConfig.prompts.diagnose, ctx);
    const txt = await callAI(prompt, { system: '你是求职顾问，只输出 JSON。', maxTokens: 3000 });
    return extractJson(txt) || { raw: txt };
  }

  async function aiReply(history, latest, ctx) {
    const prompt = fillPrompt(aiConfig.prompts.reply, Object.assign({}, ctx, {
      history: history || '', message: latest || '',
    }));
    return (await callAI(prompt, { system: '你是求职者本人，生成可直接发送的聊天回复。', maxTokens: 4000 })).trim();
  }

  async function aiResumeAdvice(ctx) {
    const prompt = fillPrompt(aiConfig.prompts.resume, ctx);
    return (await callAI(prompt, { system: '你是资深简历优化顾问。', maxTokens: 4000 })).trim();
  }

  async function aiInterviewQuestions(ctx) {
    const prompt = fillPrompt(aiConfig.prompts.interview, ctx);
    return (await callAI(prompt, { system: '你是资深面试官。', maxTokens: 4000 })).trim();
  }

  // 解析简历文本 -> 摘要（一次性，按钮触发）
  async function parseResume() {
    if (!aiConfig.resumeText || !aiConfig.resumeText.trim()) throw new Error('请先粘贴简历文本');
    const txt = await callAI(
      `请从下面简历中提取结构化摘要，输出 5-10 个要点，每行一条，包含：核心技能、年限、领域、代表项目、教育背景。只输出摘要本身。\n\n简历：\n${aiConfig.resumeText.slice(0, 12000)}`,
      { system: '你是简历解析器。', maxTokens: 2000 }
    );
    aiConfig.resumeSummary = txt;
    saveAIConfig();
    return txt;
  }

  // ===== 根据简历自动设置筛选范围与提示词：分析 → 弹窗确认 → 应用 =====
  function describeTunePlan(j) {
    const out = [];
    if (j.summary) out.push('简历画像：' + String(j.summary).slice(0, 80));
    if (j.degree) {
      const d = DEGREE_LEVELS.find((l) => l.label === j.degree || l.keywords.indexOf(j.degree) >= 0);
      if (d) out.push('学历：≤' + d.label);
    }
    if (j.experience) {
      const e = EXP_LEVELS.find((l) => l.label === j.experience || l.keywords.indexOf(j.experience) >= 0);
      if (e) out.push('经验：' + (e.independent ? e.label : '≤' + e.label));
    }
    if (j.city) out.push('城市：' + String(j.city).trim());
    const smin = Number(j.salaryMin), smax = Number(j.salaryMax);
    if (smin >= 0 || smax >= 0) out.push('薪资：' + (smin >= 0 ? smin : 0) + '-' + (smax >= 0 ? smax : 0) + 'K');
    if (Array.isArray(j.titleKeywords) && j.titleKeywords.length) out.push('标题关键词：' + j.titleKeywords.join('/'));
    if (Array.isArray(j.excludeKeywords) && j.excludeKeywords.length) out.push('排除关键词：' + j.excludeKeywords.join('/'));
    if (j.promptHints) out.push('提示词补充（招呼语 / 评分 / 诊断）');
    return out;
  }

  async function analyzeResumeTunePlan() {
    readAiForm();
    if (!aiConfig.resumeText || !aiConfig.resumeText.trim()) throw new Error('请先在「本地简历」粘贴简历或上传简历文档');
    const raw = await callAI(fillPrompt(aiConfig.prompts.autoTune || DEFAULT_PROMPTS.autoTune, { resume: aiConfig.resumeText.slice(0, 12000) }), {
      system: '你是求职配置助手，只输出 JSON。', maxTokens: 2500,
    });
    const j = extractJson(raw);
    if (!j || typeof j !== 'object') throw new Error('自动调参结果解析失败，请重试或降低思考等级');
    return j;
  }

  function applyResumeTunePlan(j) {
    const applied = describeTunePlan(j);
    if (j.degree) {
      const d = DEGREE_LEVELS.find((l) => l.label === j.degree || l.keywords.indexOf(j.degree) >= 0);
      if (d) {
        selectedDegree = new Set();
        DEGREE_LEVELS.forEach((l) => { if (!l.independent && l.level <= d.level) selectedDegree.add(l.id); });
      }
    }
    if (j.experience) {
      const e = EXP_LEVELS.find((l) => l.label === j.experience || l.keywords.indexOf(j.experience) >= 0);
      if (e && !e.independent) {
        selectedExp = new Set();
        [e_any_safe()].concat(EXP_LEVELS.filter((l) => !l.independent && l.level <= e.level).map((l) => l.id)).forEach((id) => selectedExp.add(id));
      } else if (e && e.independent) {
        selectedExp = new Set([e.id]);
      }
    }
    if (j.city) {
      const city = String(j.city).trim();
      const c = CITY_OPTIONS.find((o) => o.label === city || city.indexOf(o.label) >= 0);
      if (c) selectedCity = new Set([c.label]);
      else {
        selectedCity = new Set([city]);
        state.customCities = state.customCities || [];
        if (state.customCities.indexOf(city) < 0) state.customCities.push(city);
      }
    }
    const smin = Number(j.salaryMin), smax = Number(j.salaryMax);
    if (smin >= 0 || smax >= 0) {
      state.salaryMin = smin >= 0 ? smin : 0;
      state.salaryMax = smax >= 0 ? smax : 0;
    }
    if (Array.isArray(j.titleKeywords) && j.titleKeywords.length) {
      state.titleKeywords = j.titleKeywords.map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
      state.titleFilterEnabled = true;
    }
    if (Array.isArray(j.excludeKeywords) && j.excludeKeywords.length) {
      state.excludeKeywords = j.excludeKeywords.map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
      state.excludeFilterEnabled = true;
    }
    if (j.promptHints) {
      const hint = String(j.promptHints).slice(0, 300);
      ['greet', 'score', 'diagnose'].forEach((k) => {
        const base = String(aiConfig.prompts[k] || DEFAULT_PROMPTS[k] || '');
        const cleaned = base.replace(/\n?【候选人画像补充】[\s\S]*?【\/候选人画像补充】/g, '');
        aiConfig.prompts[k] = cleaned + '\n【候选人画像补充】' + hint + '【/候选人画像补充】';
      });
    }
    if (j.summary) aiConfig.resumeSummary = String(j.summary).slice(0, 500);
    saveAIConfig(); saveConfig();
    return applied;
  }

  function showTuneConfirmModal(applied) {
    return new Promise((resolve) => {
      let m = document.querySelector('#ai-tune-confirm-modal');
      if (m) m.remove();
      m = document.createElement('div');
      m.id = 'ai-tune-confirm-modal';
      m.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;width:min(520px,92vw);max-height:80vh;overflow:auto;background:#fff;border-radius:12px;box-shadow:0 16px 48px rgba(0,0,0,.35);font-family:-apple-system,"Microsoft YaHei",sans-serif;color:#333;';
      const esc = (v) => String(v).replace(/</g, '&lt;').replace(/>/g, '&gt;');
      m.innerHTML = `
        <div style="background:linear-gradient(90deg,#0ea5e9,#8b5cf6);color:#fff;padding:11px 16px;font-size:14px;font-weight:bold;">根据简历自动设置 · 确认修改</div>
        <div style="padding:14px 16px;">
          <div style="font-size:12px;color:#666;margin-bottom:10px;">将依据简历修改以下配置（确认后生效）：</div>
          <div style="border:1px solid #eee;border-radius:8px;padding:10px 12px;font-size:12px;line-height:1.8;">${applied.length ? applied.map((x) => '• ' + esc(x)).join('<br/>') : '（未识别到可设置项）'}</div>
          <div style="display:flex;gap:8px;margin-top:14px;">
            <button id="ai-tune-cancel" type="button" style="flex:1;background:#e8e8e8;color:#555;border:none;border-radius:6px;padding:8px 0;font-size:12px;cursor:pointer;">取消</button>
            <button id="ai-tune-ok" type="button" style="flex:2;background:linear-gradient(90deg,#0ea5e9,#8b5cf6);color:#fff;border:none;border-radius:6px;padding:8px 0;font-size:12px;font-weight:bold;cursor:pointer;">确认应用</button>
          </div>
        </div>`;
      document.body.appendChild(m);
      const done = (v) => { if (m.parentNode) m.parentNode.removeChild(m); resolve(v); };
      m.querySelector('#ai-tune-cancel').onclick = () => done(false);
      m.querySelector('#ai-tune-ok').onclick = () => done(true);
    });
  }

  async function autoTuneFromResume() {
    const j = await analyzeResumeTunePlan();
    const applied = describeTunePlan(j);
    const ok = await showTuneConfirmModal(applied);
    if (!ok) return null;
    const done = applyResumeTunePlan(j);
    buildPanel();
    return done;
  }
  function e_any_safe() { return 'e_any'; }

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
  async function deliverOne(opts) {
    opts = opts || {};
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

    // 6.0：AI 评分筛选（硬规则封顶防幻觉）；失败策略由用户配置
    // AI 一键投递模式：opts.presetScore 为已扫描分数，直接复用，不重复调用 AI。
    if (aiConfig.enabled) {
      try {
        let scoreObj;
        if (typeof opts.presetScore === 'number') {
          scoreObj = { score: opts.presetScore, level: '', reason: 'AI一键投递（复用扫描分数）' };
        } else {
          const ctx = jobAiContext({ title, company, city: city ? city.name : '', salary: sal ? sal.text : '', degree: degree ? degree.text : '', experience: exp ? exp.text : '', description: desc });
          scoreObj = await aiScoreJob(ctx);
        }
        log(`[AI评分] ${scoreObj.score} 分 / ${scoreObj.level || ''} / ${scoreObj.reason || ''}`);
        if (typeof opts.presetScore !== 'number' && scoreObj.score < (Number(aiConfig.minScore) || 0)) {
          log(`[AI筛选] 分数低于阈值 ${aiConfig.minScore}，跳过`);
          state.skipped += 1; updatePanel(); return 'skip';
        }
      } catch (e) {
        log(`[AI评分失败] ${e && e.message ? e.message : String(e)}，按「${aiConfig.onFail === 'skip' ? '跳过' : '放行'}」策略处理`);
        if (aiConfig.onFail === 'skip') {
          state.skipped += 1; updatePanel(); return 'skip';
        }
      }
    }

    log(`[筛选] 符合条件（活跃=${active.text}，学历=${degree ? degree.text : '不限'}，经验=${exp ? exp.text : '不限'}，薪资=${sal ? sal.text : '不限'}，城市=${city ? city.text : '不限'}，标题=${title || '不限'}，企业=${company || '不限'}，面试=${itv.text}），沟通`);

    // 6.0.2：投递前根据「岗位 + 简历」生成独有招呼语
    if (aiConfig.enabled && aiConfig.greetOnDeliver !== false && aiConfig.resumeText) {
      let g = '';
      const gctx = jobAiContext({ title, company, city: city ? city.name : '', salary: sal ? sal.text : '', degree: degree ? degree.text : '', experience: exp ? exp.text : '', description: desc });
      try { g = String(await aiGreeting(gctx) || '').trim(); }
      catch (e) { log('[招呼语] 生成失败：' + (e && e.message ? e.message : String(e))); }
      if (!g) g = aiConfig.customGreeting || '';
      if (g) {
        const mode = opts.greetMode || 'single';
        if (mode === 'single' && aiConfig.greetDialog !== false) {
          const res = await showGreetDialog(g, gctx);
          if (res.action === 'cancel') {
            state.abort = true; log('[招呼语] 已取消全部投递');
            state.skipped += 1; updatePanel(); return 'skip';
          }
          if (res.action === 'skip') {
            log('[招呼语] 跳过此岗位'); state.skipped += 1; updatePanel(); return 'skip';
          }
          g = res.text || g;
        }
        try { localStorage.setItem(PENDING_GREETING_KEY, g); } catch (e) {}
        log(`[招呼语] 已为「${title || '当前岗位'}」生成独有招呼语（${g.length} 字）${mode === 'single' ? '，确认后沟通' : '（自动投递）'}`);
      }
    }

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
      log(`AI筛选: ${aiConfig.enabled ? `开启（阈值 ${aiConfig.minScore} 分，失败${aiConfig.onFail === 'skip' ? '跳过' : '放行'}）` : '关闭'}；API=${AI_PROVIDERS[aiConfig.provider] ? AI_PROVIDERS[aiConfig.provider].label : aiConfig.provider} / ${aiConfig.model || '未设置'} / 思考=${aiConfig.reasoning}`);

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

        const result = await deliverOne({ greetMode: 'single' });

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

  // ================= AI 一键投递（按扫描分数达标投递） =================
  async function runAiDeliver() {
    if (state.running) { log('[AI投递] 正在运行中，请先停止'); return; }
    if (!aiConfig.enabled) { log('[AI投递] 请先开启 AI 功能总开关'); return; }
    if (!scanResults.length || !scanResults.some((r) => r && r.aiScore != null)) {
      log('[AI投递] 暂无扫描分数，请先开启 AI 并等待岗位匹配度分析完成'); return;
    }
    const threshold = Number(state.aiDeliverScore) || 0;
    const targets = scanResults
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r && r.selected !== false && r.aiScore != null && r.aiScore >= threshold)
      .map(({ r, i }) => ({ i, score: r.aiScore, title: r.title || '' }));
    if (!targets.length) { log(`[AI投递] 没有分数>=${threshold} 的职位（可点选岗位或调低门槛）`); return; }

    state.running = true; state.paused = false; state.abort = false;
    if (state.backgroundMode) startKeepAlive();
    try {
      updatePanel();
      log(`AI一键投递开始：门槛 ${threshold} 分，达标 ${targets.length} 个，目标 ${state.targetCount} 个`);
      for (let k = 0; k < targets.length; k++) {
        while (state.paused && !state.abort) await sleep(300);
        if (state.abort) break;
        if (state.delivered >= state.targetCount) break;
        const t = targets[k];
        await clickJobByIndex(t.i);
        await sleep(600);
        log(`[AI投递] ${k + 1}/${targets.length} ${t.title}（${t.score} 分）`);
        await deliverOne({ presetScore: t.score, greetMode: 'batch' });
        if (state.delivered >= state.targetCount) break;
        const gap = state.gapMin + Math.random() * (state.gapMax - state.gapMin);
        const ws = Date.now();
        while (Date.now() - ws < gap) {
          if (state.abort) break;
          while (state.paused && !state.abort) await sleep(300);
          if (state.abort) break;
          await sleep(200);
        }
        if (state.abort) break;
      }
      log(`AI一键投递结束：共沟通 ${state.delivered} 个，跳过 ${state.skipped} 个`);
      saveRecord();
      stopKeepAlive();
    } catch (err) {
      log('【AI投递异常】', err && err.message ? err.message : String(err));
    } finally {
      state.running = false; state.paused = false; updatePanel();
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

  // 面板拉伸（左右拉宽 / 上下拉高 / 右下角同时拉）
  const STORAGE_KEY_PANEL_SIZE = 'bossFilter6_panelSize';
  const panelResize = { active: false, el: null, mode: 'both', startX: 0, startY: 0, w: 0, h: 0 };
  let panelResizeBound = false;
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
    makeDraggable(mini, 'bossFilter6_miniPos');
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

  // ============================================================
  //  6.0 UI 辅助：提示词编辑器 / 扫描结果 / 聊天回复面板
  // ============================================================

  function makeDraggable(el, storageKey, handle) {
    if (!el || el.dataset.dragBound === '1') return;
    el.dataset.dragBound = '1';
    const dragHandle = handle || el; // 指定手柄时只用手柄拖动，避免误触面板内按钮

    const saved = safeGetItem(storageKey);
    if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
      el.style.left = saved.left + 'px';
      el.style.top = saved.top + 'px';
      el.style.right = 'auto';
      el.style.bottom = 'auto';
    }
    let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0, moved = false, w = 0, h = 0;
    const pointer = (e) => (e.touches && e.touches[0]) || e;
    const start = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      dragging = true; moved = false;
      const p = pointer(e), r = el.getBoundingClientRect();
      sx = p.clientX; sy = p.clientY; ox = r.left; oy = r.top; w = r.width; h = r.height;
      el.style.left = ox + 'px'; el.style.top = oy + 'px';
      el.style.right = 'auto'; el.style.bottom = 'auto';
      e.preventDefault();
    };
    const move = (e) => {
      if (!dragging) return;
      const p = pointer(e);
      const dx = p.clientX - sx, dy = p.clientY - sy;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      const maxX = Math.max(0, window.innerWidth - w);
      const maxY = Math.max(0, window.innerHeight - h);
      el.style.left = Math.max(0, Math.min(maxX, ox + dx)) + 'px';
      el.style.top = Math.max(0, Math.min(maxY, oy + dy)) + 'px';
      e.preventDefault();
    };
    const end = () => {
      if (!dragging) return;
      dragging = false;
      if (moved) {
        el.dataset.justDragged = '1';
        const r = el.getBoundingClientRect();
        try { safeSetItem(storageKey, { left: r.left, top: r.top }); } catch (e) {}
      }
    };
    dragHandle.addEventListener('mousedown', start);
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', end);
    dragHandle.addEventListener('touchstart', start, { passive: false });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    dragHandle.style.cursor = dragHandle.style.cursor || 'move';
    el.addEventListener('click', (e) => {
      if (el.dataset.justDragged === '1') {
        e.stopPropagation(); e.preventDefault();
        el.dataset.justDragged = '';
      }
    }, true);
  }

  function copyText(text) {
    const s = String(text || '');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(s); return true; }
    } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = s; ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      return true;
    } catch (e) { return false; }
  }

  // 对话式输出：所有 AI 结果与追问都以气泡消息呈现（类似豆包）
  let aiChatMessages = [];
  function renderAiChatView() {
    const view = document.querySelector('#ai-chat-view');
    if (!view) return;
    view.innerHTML = '';
    if (!aiChatMessages.length) {
      const tip = document.createElement('div');
      tip.textContent = '暂无内容。点击上方工具按钮，或在下方输入问题，结果会以对话形式显示在这里。';
      tip.style.cssText = 'color:#999;font-size:12px;padding:18px 10px;text-align:center;line-height:1.6;';
      view.appendChild(tip);
    }
    for (const m of aiChatMessages) {
      const isUser = m.role === 'user';
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;margin-bottom:10px;' + (isUser ? 'justify-content:flex-end;' : 'justify-content:flex-start;');
      const avatar = document.createElement('div');
      avatar.textContent = isUser ? '我' : 'AI';
      avatar.style.cssText = 'width:24px;height:24px;flex:0 0 24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;color:#fff;' + (isUser ? 'background:#409eff;margin-left:6px;' : 'background:#00c7a3;margin-right:6px;');
      const bubble = document.createElement('div');
      bubble.textContent = String(m.content || (m.pending ? '思考中…' : ''));
      bubble.style.cssText = 'max-width:86%;padding:8px 10px;border-radius:10px;font-size:12px;line-height:1.65;white-space:pre-wrap;word-break:break-word;user-select:text;' + (isUser ? 'background:#409eff;color:#fff;border-bottom-right-radius:2px;' : 'background:#f2f4f7;color:#222;border-bottom-left-radius:2px;');
      if (isUser) { row.appendChild(bubble); row.appendChild(avatar); }
      else { row.appendChild(avatar); row.appendChild(bubble); }
      view.appendChild(row);
    }
    view.scrollTop = view.scrollHeight;
    const ta = document.querySelector('#ai-result');
    if (ta) ta.value = aiChatMessages.map((m) => (m.role === 'user' ? '我：' : 'AI：') + String(m.content || '')).join('\n\n');
  }

  function aiSetResult(text) {
    const s = String(text == null ? '' : text);
    if (!s) { aiChatMessages = []; renderAiChatView(); return; }
    const pending = /^正在/.test(s) || /…$/.test(s) || /思考中/.test(s);
    const last = aiChatMessages[aiChatMessages.length - 1];
    if (last && last.role === 'assistant' && last.pending) {
      last.content = s; last.pending = pending;
    } else {
      aiChatMessages.push({ role: 'assistant', content: s, pending });
    }
    if (aiChatMessages.length > 40) aiChatMessages = aiChatMessages.slice(-40);
    renderAiChatView();
  }

  // ============================================================
  //  一键分析卡片（仿 UP 求职助手诊断页）
  // ============================================================
  const PENDING_GREETING_KEY = 'bossFilter6_pendingGreeting';

  // 单个投递：弹出可修改的专属招呼语对话框，返回 Promise<{action:'confirm'|'skip'|'cancel', text}>
  function showGreetDialog(greeting, ctx) {
    return new Promise((resolve) => {
      let dlg = document.querySelector('#greet-confirm-dialog');
      if (dlg) dlg.remove();
      dlg = document.createElement('div');
      dlg.id = 'greet-confirm-dialog';
      dlg.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;width:min(560px,94vw);max-height:88vh;overflow:auto;background:#fff;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.4);font-family:-apple-system,"Microsoft YaHei",sans-serif;color:#333;';
      const safe = (v) => String(v == null ? '' : v).replace(/</g, '&lt;').replace(/>/g, '&gt;');
      dlg.innerHTML = `
        <div style="background:linear-gradient(90deg,#1d6fb8,#00c7a3);color:#fff;padding:11px 16px;font-size:14px;font-weight:bold;">专属打招呼语 · 可修改后沟通</div>
        <div style="padding:14px 16px;">
          <div style="font-size:12px;color:#666;margin-bottom:8px;">${safe(ctx && ctx.title)} · ${safe(ctx && ctx.company)} · ${safe(ctx && ctx.salary)}</div>
          <div style="font-size:11px;color:#999;margin-bottom:6px;">已根据简历与岗位生成专属招呼语，可直接修改：</div>
          <textarea id="greet-dlg-text" style="width:100%;height:150px;box-sizing:border-box;border:1px solid #d5e3f0;border-radius:8px;padding:9px;font-size:13px;line-height:1.6;resize:vertical;"></textarea>
          <div style="display:flex;gap:8px;margin-top:12px;">
            <button id="greet-dlg-confirm" type="button" style="flex:1.4;background:#00c7a3;color:#fff;border:none;border-radius:8px;padding:9px 0;font-size:13px;font-weight:bold;cursor:pointer;">确认沟通</button>
            <button id="greet-dlg-skip" type="button" style="flex:1;background:#e8e8e8;color:#555;border:none;border-radius:8px;padding:9px 0;font-size:13px;cursor:pointer;">跳过此岗位</button>
            <button id="greet-dlg-cancel" type="button" style="flex:1;background:#f56c6c;color:#fff;border:none;border-radius:8px;padding:9px 0;font-size:13px;cursor:pointer;">取消全部</button>
          </div>
        </div>`;
      const ta = dlg.querySelector('#greet-dlg-text');
      if (ta) ta.value = greeting || '';
      document.body.appendChild(dlg);
      const done = (action, text) => {
        const box = dlg.querySelector('#greet-dlg-text');
        const val = text != null ? text : (box ? box.value : greeting);
        if (dlg.parentNode) dlg.remove();
        resolve({ action: action, text: val || '' });
      };
      dlg.querySelector('#greet-dlg-confirm').onclick = () => done('confirm');
      dlg.querySelector('#greet-dlg-skip').onclick = () => done('skip');
      dlg.querySelector('#greet-dlg-cancel').onclick = () => done('cancel');
    });
  }

  let lastAnalysis = null;

  function renderAnalysisCard(data) {
    let card = document.querySelector('#boss-ai-analysis-card');
    if (card) card.remove();
    card = document.createElement('div');
    card.id = 'boss-ai-analysis-card';
    card.style.cssText = 'position:fixed;right:18px;top:120px;z-index:2147483641;width:360px;max-height:76vh;overflow:auto;background:#fff;border:1px solid #d8e6f5;border-radius:14px;box-shadow:0 14px 40px rgba(0,0,0,.22);font-family:-apple-system,"Microsoft YaHei",sans-serif;color:#333;';
    const d = data.diagnosis || {};
    const score = d.match != null ? d.match : (data.scoreObj && data.scoreObj.score) || 0;
    const arr = (v) => Array.isArray(v) ? v.filter(Boolean) : [];
    card.innerHTML = `
      <div style="background:#1d6fb8;color:#fff;padding:10px 14px;font-size:13px;font-weight:bold;display:flex;justify-content:space-between;align-items:center;">
        <span>一键分析 · 当前职位</span>
        <span id="boss-ai-analysis-close" style="cursor:pointer;font-size:18px;line-height:1;">×</span>
      </div>
      <div style="padding:12px 14px;">
        <div style="border:1px solid #e6eef8;border-radius:10px;padding:10px 12px;margin-bottom:10px;">
          <div style="font-size:14px;font-weight:bold;line-height:1.45;">${String(data.title || '未识别职位').slice(0, 60)}</div>
          <div style="font-size:11px;color:#888;margin-top:4px;">${String(data.company || '')} · ${String(data.city || '')} · ${String(data.salary || '')}</div>
        </div>
        <div style="display:flex;align-items:center;gap:12px;background:#f4f8ff;border-radius:10px;padding:10px 12px;margin-bottom:10px;">
          <div style="flex:1;font-size:12px;color:#666;line-height:1.5;">${String(d.summary || data.summary || '基于当前职位 + 当前简历生成').slice(0, 160)}</div>
          <div style="width:74px;height:74px;border-radius:12px;background:#e4edff;color:#1d6fb8;display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0;">
            <div style="font-size:26px;font-weight:800;line-height:1;">${score}</div>
            <div style="font-size:10px;margin-top:3px;">匹配度</div>
          </div>
        </div>
        ${arr(d.advantages).length ? `<div style="background:#f0fdf6;border:1px solid #ccebd8;border-radius:10px;padding:9px 11px;margin-bottom:9px;"><div style="font-size:12px;font-weight:bold;color:#16794a;margin-bottom:5px;">优势</div><ul style="margin:0;padding-left:18px;font-size:11px;line-height:1.6;">${arr(d.advantages).map((x) => `<li>${String(x).slice(0, 240)}</li>`).join('')}</ul></div>` : ''}
        ${arr(d.weaknesses).length ? `<div style="background:#fff5f5;border:1px solid #f6d5d5;border-radius:10px;padding:9px 11px;margin-bottom:9px;"><div style="font-size:12px;font-weight:bold;color:#b91c1c;margin-bottom:5px;">短板</div><ul style="margin:0;padding-left:18px;font-size:11px;line-height:1.6;">${arr(d.weaknesses).map((x) => `<li>${String(x).slice(0, 240)}</li>`).join('')}</ul></div>` : ''}
        ${arr(d.nextSteps).length ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:9px 11px;margin-bottom:9px;"><div style="font-size:12px;font-weight:bold;color:#a16207;margin-bottom:5px;">下一步建议</div><ul style="margin:0;padding-left:18px;font-size:11px;line-height:1.6;">${arr(d.nextSteps).map((x) => `<li>${String(x).slice(0, 240)}</li>`).join('')}</ul></div>` : ''}
        <div style="border:1px solid #e6eef8;border-radius:10px;padding:9px 11px;margin-bottom:9px;">
          <div style="font-size:12px;font-weight:bold;color:#1d6fb8;margin-bottom:5px;">AI 打招呼语</div>
          <div id="boss-ai-card-greeting" style="font-size:12px;line-height:1.6;white-space:pre-wrap;">${String(data.greeting || '未生成').slice(0, 600)}</div>
          <div style="display:flex;gap:6px;margin-top:8px;">
            <button id="boss-ai-card-copy" type="button" style="flex:1;background:#eaf4ff;color:#1d6fb8;border:1px solid #b8d9f7;border-radius:6px;padding:5px 0;font-size:11px;cursor:pointer;">复制招呼语</button>
            <button id="boss-ai-card-use" type="button" style="flex:1;background:#1d6fb8;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:11px;cursor:pointer;">使用这段打招呼语沟通</button>
          </div>
        </div>
        <div style="font-size:10px;color:#999;text-align:center;">草稿填入输入框，不会自动发送</div>
      </div>
    `;
    document.body.appendChild(card);
    card.querySelector('#boss-ai-analysis-close').onclick = () => card.remove();
    card.querySelector('#boss-ai-card-copy').onclick = () => log(copyText(data.greeting || '') ? '招呼语已复制' : '复制失败');
    card.querySelector('#boss-ai-card-use').onclick = () => {
      try { localStorage.setItem(PENDING_GREETING_KEY, data.greeting || ''); } catch (e) {}
      log('招呼语已保存，正在打开沟通…（填入后不会自动发送）');
      const btn = findButton(CHAT_KEYWORDS, null);
      if (btn) clickEl(btn, '立即沟通');
      else log('未找到「立即沟通」按钮，请手动点击；招呼语已保存');
    };
  }

  async function oneClickAnalyze() {
    readAiForm();
    if (!aiConfig.resumeText || !aiConfig.resumeText.trim()) {
      log('[一键分析] 尚未填写简历文本，将基于空简历诊断，建议先上传简历文档或粘贴简历');
    }
    aiSetResult('正在一键分析当前职位（诊断 + 招呼语）…');
    try {
      const ctx = jobAiContext();
      const [diagnosis, greeting] = await Promise.all([
        aiDiagnose(ctx).catch((e) => ({ error: e && e.message ? e.message : String(e) })),
        aiGreeting(ctx).catch((e) => `招呼语生成失败：${e && e.message ? e.message : String(e)}`),
      ]);
      lastAnalysis = { diagnosis, greeting, title: ctx.title, company: ctx.company, city: ctx.city, salary: ctx.salary };
      renderAnalysisCard(lastAnalysis);
      const d = diagnosis || {};
      const text = [
        `【一键分析】${ctx.title || ''} @ ${ctx.company || ''}`,
        `匹配度：${d.match != null ? d.match : '-'}`,
        `摘要：${d.summary || ''}`,
        `优势：${(d.advantages || []).join('；') || '无'}`,
        `短板：${(d.weaknesses || []).join('；') || '无'}`,
        `下一步：${(d.nextSteps || []).join('；') || '无'}`,
        `风险：${d.risk || '无'}`,
        '',
        `AI 打招呼语：\n${greeting}`,
      ].join('\n');
      aiSetResult(text);
      updateTokenUsageUI();
      log('一键分析完成');
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      aiSetResult('一键分析失败：' + msg);
      log('一键分析失败：' + msg);
    }
  }

  // ============================================================
  //  本地 PDF / Word 简历（不上传服务器）
  // ============================================================
  let pdfJsPromise = null;

  function fetchTextSmart(url) {
    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET', url, timeout: 30000,
          onload: (r) => (r.status >= 200 && r.status < 300) ? resolve(r.responseText) : reject(new Error(`HTTP ${r.status}`)),
          onerror: () => reject(new Error('网络错误')),
          ontimeout: () => reject(new Error('加载超时')),
        });
      });
    }
    return fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.text();
    });
  }

  async function loadPdfJs() {
    if (pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = (async () => {
      // 用 ESM 版 pdf.js，避免页面 CSP 拦截注入 script 标签。
      const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/';
      const [libText, workerText] = await Promise.all([
        fetchTextSmart(base + 'pdf.mjs'),
        fetchTextSmart(base + 'pdf.worker.mjs'),
      ]);
      const workerUrl = URL.createObjectURL(new Blob([workerText], { type: 'text/javascript' }));
      const libUrl = URL.createObjectURL(new Blob([libText], { type: 'text/javascript' }));
      const mod = await import(libUrl);
      mod.GlobalWorkerOptions.workerSrc = workerUrl;
      return mod;
    })().catch((e) => { pdfJsPromise = null; throw e; });
    return pdfJsPromise;
  }

  async function extractPdfText(file) {
    const pdfjsLib = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const parts = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      parts.push((tc.items || []).map((it) => it.str || '').join(' '));
    }
    return parts.join('\n').replace(/[ \t]+/g, ' ').trim();
  }

  async function handlePdfFile(file) {
    if (!file) return;
    const st = document.querySelector('#ai-resume-doc-status');
    if (st) st.textContent = '正在解析 PDF…';
    try {
      const text = await extractPdfText(file);
      if (!text) throw new Error('未从 PDF 中提取到文字（扫描版 PDF 需 OCR）');
      aiConfig.resumeText = text.slice(0, 40000);
      aiConfig.resumeSource = 'pdf';
      aiConfig.resumeName = file.name;
      const ta = document.querySelector('#ai-resume');
      if (ta) ta.value = aiConfig.resumeText;
      saveAIConfig();
      if (st) st.textContent = `${file.name} · 已提取 ${text.length} 字`;
      aiSetResult(`PDF 简历已解析：${file.name}\n提取 ${text.length} 字，可点「AI 解析简历摘要」生成摘要。`);
      log(`[简历] PDF 解析成功：${file.name}，${text.length} 字`);
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      if (st) st.textContent = '解析失败：' + msg;
      log('PDF 解析失败：' + msg);
    }
  }

  // Word(.docx) 简历：mammoth.js 在浏览器本地解析，不上传服务器
  let mammothPromise = null;
  async function loadMammoth() {
    if (window.mammoth) return window.mammoth;
    if (mammothPromise) return mammothPromise;
    mammothPromise = (async () => {
      const url = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js';
      const txt = await fetchTextSmart(url);
      const blobUrl = URL.createObjectURL(new Blob([txt], { type: 'text/javascript' }));
      // 优先 ESM import（规避页面 CSP 对 script 标签的限制）
      try { await import(blobUrl); } catch (e) {}
      if (!window.mammoth) {
        await new Promise((resolve, reject) => {
          const old = document.querySelector('#boss-ai-mammoth'); if (old) old.remove();
          const sc = document.createElement('script');
          sc.id = 'boss-ai-mammoth'; sc.src = blobUrl;
          sc.onload = resolve; sc.onerror = () => reject(new Error('Word 解析组件加载失败'));
          document.head.appendChild(sc);
        }).catch(() => {});
      }
      if (!window.mammoth) throw new Error('Word 解析组件未初始化');
      return window.mammoth;
    })().catch((e) => { mammothPromise = null; throw e; });
    return mammothPromise;
  }

  async function handleWordFile(file) {
    if (!file) return;
    const st = document.querySelector('#ai-resume-doc-status');
    if (st) st.textContent = '正在解析 Word 文档…';
    try {
      const buf = await file.arrayBuffer();
      const head = new Uint8Array(buf.slice(0, 2));
      const isZip = head[0] === 0x50 && head[1] === 0x4b; // PK = .docx
      if (!isZip) throw new Error('旧版 .doc 不受支持，请先在 Word 中另存为 .docx 再上传');
      const mammoth = await loadMammoth();
      const result = await mammoth.extractRawText({ arrayBuffer: buf });
      const text = String((result && result.value) || '').trim();
      if (!text) throw new Error('未从 Word 文档中提取到文字');
      aiConfig.resumeText = text.slice(0, 40000);
      aiConfig.resumeSource = 'word';
      aiConfig.resumeName = file.name;
      const ta = document.querySelector('#ai-resume');
      if (ta) ta.value = aiConfig.resumeText;
      saveAIConfig();
      if (st) st.textContent = `${file.name} · 已提取 ${text.length} 字并填入简历框`;
      aiSetResult(`Word 简历已解析并填入：${file.name}\n提取 ${text.length} 字，可点「AI 解析简历摘要」生成摘要。`);
      log(`[简历] Word 解析成功：${file.name}，${text.length} 字`);
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      if (st) st.textContent = '解析失败：' + msg;
      log('Word 解析失败：' + msg);
    }
  }

  // 在「AI 分析和建议的输出框」内继续对话（带上历史输出 + 简历作为上下文）
  async function aiChatSend() {
    if (!aiConfig.enabled) { aiSetResult('请先开启 AI 功能总开关'); return; }
    const input = document.querySelector('#ai-chat-input');
    const q = String((input && input.value) || '').trim();
    if (!q) return;
    if (input) input.value = '';
    // 用户消息气泡
    aiChatMessages.push({ role: 'user', content: q });
    // AI 思考中占位气泡
    aiChatMessages.push({ role: 'assistant', content: '思考中…', pending: true });
    if (aiChatMessages.length > 40) aiChatMessages = aiChatMessages.slice(-40);
    renderAiChatView();
    try {
      readAiForm();
      // 历史对话作为上下文（排除思考中占位），带上简历
      const convo = aiChatMessages
        .filter((m) => !m.pending)
        .map((m) => (m.role === 'user' ? '我：' : '你：') + m.content)
        .join('\n');
      const system = [
        '你是资深求职顾问，基于上面的分析和我的简历继续回答问题。用中文、简洁、具体，不编造事实。',
        '我的简历：\n' + String(aiConfig.resumeText || '').slice(0, 4000),
      ].join('\n\n');
      const ans = await callAI(convo, { system, maxTokens: 2500, reasoning: 'low' });
      // 替换思考中占位为正式回复
      const last = aiChatMessages[aiChatMessages.length - 1];
      if (last && last.role === 'assistant' && last.pending) { last.content = ans; last.pending = false; }
      renderAiChatView();
      log('AI 对话已回复');
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      const last = aiChatMessages[aiChatMessages.length - 1];
      if (last && last.role === 'assistant' && last.pending) { last.content = '回复失败：' + msg; last.pending = false; }
      renderAiChatView();
      log('AI 对话失败：' + msg);
    }
  }

  async function generateCustomGreeting() {
    readAiForm();
    const box = null;
    try {
      const txt = await callAI(
        `请基于下面简历写一段通用的 BOSS 直聘打招呼语，40-100 字，自然、不空话、不提及 AI。只输出正文。\n简历：${String(aiConfig.resumeText || '').slice(0, 6000)}`,
        { system: '你是求职者本人。', maxTokens: 1500, reasoning: 'low' }
      );
      aiConfig.customGreeting = txt.trim();
      saveAIConfig();
      aiSetResult('专有打招呼语：\n' + aiConfig.customGreeting);
      try { localStorage.setItem(PENDING_GREETING_KEY, aiConfig.customGreeting); } catch (e) {}
      log('专有打招呼用语已生成，点击「立即沟通」后会自动填入（不发送）');
      updateTokenUsageUI();
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      log('生成专有打招呼语失败：' + msg);
    }
  }

  function readAiForm() {
    const q = (s) => document.querySelector(s);
    const p = q('#ai-provider'); if (p) aiConfig.provider = p.value;
    const b = q('#ai-baseurl'); if (b) aiConfig.baseUrl = b.value.trim();
    const k = q('#ai-apikey'); if (k) aiConfig.apiKey = k.value.trim();
    const m = q('#ai-model'); if (m) aiConfig.model = m.value.trim();
    const r = q('#ai-reasoning'); if (r) aiConfig.reasoning = r.value;
    const t = q('#ai-temperature'); if (t) aiConfig.temperature = parseFloat(t.value) || 0;
    const e = q('#ai-enabled'); if (e) aiConfig.enabled = e.checked;
    const s = q('#boss-ai-deliver-score'); if (s) { aiConfig.minScore = Math.max(0, Math.min(100, parseInt(s.value, 10) || 0)); state.aiDeliverScore = aiConfig.minScore; }
    const f = q('#ai-onfail'); if (f) aiConfig.onFail = f.value;
    const res = q('#ai-resume'); if (res) aiConfig.resumeText = res.value;
    const god = q('#ai-greet-on-deliver'); if (god) aiConfig.greetOnDeliver = god.checked;
    const gd = q('#ai-greet-dialog'); if (gd) aiConfig.greetDialog = gd.checked;
    saveAIConfig();
    return aiConfig;
  }

  function openPromptEditor() {
    let modal = document.querySelector('#ai-prompt-modal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'ai-prompt-modal';
    modal.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;width:min(760px,92vw);max-height:86vh;background:#fff;border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.35);display:flex;flex-direction:column;font-family:-apple-system,"Microsoft YaHei",sans-serif;color:#333;overflow:hidden;';
    const tabs = [
      ['score', 'AI 评分'], ['greet', '打招呼语'], ['reply', '回复语'], ['diagnose', '职位诊断'], ['resume', '简历优化'], ['interview', '面试真题'], ['autoTune', '简历自动调参'],
    ];
    modal.innerHTML = `
      <div style="padding:12px 16px;background:#1d6fb8;color:#fff;font-weight:bold;font-size:14px;display:flex;justify-content:space-between;align-items:center;">
        <span>可视化提示词编辑</span>
        <span id="ai-prompt-close" style="cursor:pointer;font-size:18px;line-height:1;">×</span>
      </div>
      <div style="padding:10px 16px 0;display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #eee;">
        ${tabs.map(([k, label], i) => `<button type="button" data-ptab="${k}" style="background:${i === 0 ? '#eaf4ff' : '#f7f7f7'};color:${i === 0 ? '#1d6fb8' : '#555'};border:1px solid ${i === 0 ? '#b8d9f7' : '#ddd'};border-radius:6px;padding:5px 10px;font-size:12px;cursor:pointer;">${label}</button>`).join('')}
      </div>
      <div style="padding:10px 16px;flex:1;overflow:auto;">
        <div style="font-size:11px;color:#888;margin-bottom:6px;">可用变量：{{resume}} {{resumeSummary}} {{title}} {{company}} {{city}} {{salary}} {{degree}} {{experience}} {{description}} {{history}} {{message}}。只替换已提供的变量，未提供则留空。</div>
        <textarea id="ai-prompt-text" style="width:100%;height:320px;box-sizing:border-box;border:1px solid #ddd;border-radius:8px;padding:10px;font-size:12px;line-height:1.6;font-family:Consolas,monospace;resize:vertical;"></textarea>
      </div>
      <div style="padding:10px 16px 14px;display:flex;gap:8px;justify-content:flex-end;border-top:1px solid #eee;">
        <button id="ai-prompt-reset" type="button" style="background:#e4e4e4;color:#555;border:none;border-radius:6px;padding:6px 14px;font-size:12px;cursor:pointer;">恢复默认</button>
        <button id="ai-prompt-cancel" type="button" style="background:#f7f7f7;color:#555;border:1px solid #ddd;border-radius:6px;padding:6px 14px;font-size:12px;cursor:pointer;">取消</button>
        <button id="ai-prompt-save" type="button" style="background:#1d6fb8;color:#fff;border:none;border-radius:6px;padding:6px 16px;font-size:12px;cursor:pointer;">保存</button>
      </div>
    `;
    document.body.appendChild(modal);
    let current = 'score';
    const ta = modal.querySelector('#ai-prompt-text');
    const switchTab = (key) => {
      current = key;
      ta.value = aiConfig.prompts[key] || '';
      modal.querySelectorAll('[data-ptab]').forEach((btn) => {
        const active = btn.getAttribute('data-ptab') === key;
        btn.style.background = active ? '#eaf4ff' : '#f7f7f7';
        btn.style.color = active ? '#1d6fb8' : '#555';
        btn.style.borderColor = active ? '#b8d9f7' : '#ddd';
      });
    };
    switchTab('score');
    modal.querySelectorAll('[data-ptab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-ptab')));
    });
    modal.querySelector('#ai-prompt-close').onclick = () => modal.remove();
    modal.querySelector('#ai-prompt-cancel').onclick = () => modal.remove();
    modal.querySelector('#ai-prompt-reset').onclick = () => {
      if (confirm('恢复该提示词为默认值？')) {
        aiConfig.prompts[current] = DEFAULT_PROMPTS[current];
        switchTab(current);
      }
    };
    modal.querySelector('#ai-prompt-save').onclick = () => {
      aiConfig.prompts[current] = ta.value;
      saveAIConfig();
      log(`提示词已保存：${current}`);
      modal.remove();
    };
  }

  // ============================================================
  //  批量极速分析 + 岗位卡片匹配度浮标
  // ============================================================
  const RESUME_CORE_SKILLS = [
    'python', 'fastapi', 'rag', 'llamaindex', 'langchain', 'langgraph', 'llm', 'agent',
    'docker', 'mysql', 'redis', 'embedding', 'rerank', 'prompt', 'mcp', 'coze', 'dify',
    'qwen', 'deepseek', 'vllm', 'ollama', 'neo4j', 'milvus', 'elasticsearch', 'vue3',
    'git', 'lora', 'graphrag', 'flask', 'django', 'java', 'spring', 'kafka', 'postgresql',
  ];
  // 目标方向关键词（命中说明岗位方向与简历方向一致）
  const RESUME_DIRECTION_RE = /大模型|rag|llm|人工智能|智能体|机器学习|深度学习|nlp|算法|ai应用|ai工程|\bai\b/i;

  // ---- 用户画像：从简历文本解析，带缓存。默认值匹配“本科 / 1年内 / AI应用开发” ----
  let _resumeProfileCache = null;
  function getResumeProfile() {
    const rt = String(aiConfig.resumeText || '');
    const rs = String(aiConfig.resumeSummary || '');
    const sig = rt.slice(0, 12000) + '|' + rs;
    if (_resumeProfileCache && _resumeProfileCache.sig === sig) return _resumeProfileCache.profile;

    // 学历：取文本里出现的最高学历
    let degreeLevel = 6, degreeText = '本科';
    if (/博士/.test(rt)) { degreeLevel = 8; degreeText = '博士'; }
    else if (/硕士|研究生/.test(rt)) { degreeLevel = 7; degreeText = '硕士'; }
    else if (/本科/.test(rt)) { degreeLevel = 6; degreeText = '本科'; }
    else if (/大专|专科/.test(rt)) { degreeLevel = 5; degreeText = '大专'; }

    // 经验年限：优先“N年工作经验”，其次“近N年…实习/经验”，默认 1 年
    let expYears = 1;
    let m = rt.match(/(\d+)\s*年(?:以上)?(?:工作|开发|相关|落地)?经验/);
    if (!m) m = rt.match(/近?\s*(\d+)\s*年[^。；\n]{0,20}(?:实习|经验|工作)/);
    if (m) expYears = Math.max(0, Math.min(15, Number(m[1]) || 0));
    const isFresh = /应届|在校|实习/.test(rt) && expYears <= 1;

    // 期望城市：简历开头常见“XX市”；无则留空（不参与加分）
    let city = '';
    const cm = rt.match(/([\u4e00-\u9fa5]{2,4})市/);
    if (cm) city = cm[1];

    const profile = { degreeLevel, degreeText, expYears, isFresh, city };
    _resumeProfileCache = { sig, profile };
    return profile;
  }

  // ---- 岗位要求解析：从 JD 文本里提取学历门槛与经验门槛 ----
  function parseJobRequirement(text) {
    const t = String(text || '');
    let degree = 0, degreeLabel = '';
    if (/博士/.test(t)) { degree = 8; degreeLabel = '博士'; }
    else if (/硕士|研究生/.test(t)) { degree = 7; degreeLabel = '硕士'; }
    else if (/本科/.test(t)) { degree = 6; degreeLabel = '本科'; }
    else if (/大专|专科/.test(t)) { degree = 5; degreeLabel = '大专'; }

    let expMin = 0, expLabel = '';
    if (/10年以上/.test(t)) { expMin = 10; expLabel = '10年以上'; }
    else if (/5-10年/.test(t)) { expMin = 5; expLabel = '5-10年'; }
    else if (/3-5年/.test(t)) { expMin = 3; expLabel = '3-5年'; }
    else if (/1-3年/.test(t)) { expMin = 1; expLabel = '1-3年'; }
    else if (/1年以内/.test(t)) { expMin = 0; expLabel = '1年以内'; }
    else if (/经验不限/.test(t)) { expMin = 0; expLabel = '经验不限'; }
    else if (/应届|在校/.test(t)) { expMin = 0; expLabel = '应届/在校'; }
    else {
      // 兜底：识别裸数字年数，如“2年工作经验”“2年以上经验”
      const nm = t.match(/(\d+)\s*年(?:以上|工作|相关|开发|以上工作)?/);
      if (nm) { const y = Number(nm[1]); if (y >= 1 && y <= 15) { expMin = y; expLabel = y + '年'; } }
    }
    return { degree, degreeLabel, expMin, expLabel };
  }

  // ---- 多维客观保底：技能 + 方向 + 学历 + 经验 + 城市 ----
  // 目的：AI 打分过低时，用可核对的客观维度把分数拉回合理区间。
  function applyResumeSkillFloor(score, ctx) {
    const c = ctx || {};
    const degStr = typeof c.degree === 'string' ? c.degree : ((c.degree && (c.degree.label || c.degree.text)) || '');
    const expStr = typeof c.experience === 'string' ? c.experience : ((c.experience && (c.experience.label || c.experience.text)) || '');
    const body = [c.title, c.description || c.text, c.degreeLabel || degStr, expStr, c.company].filter(Boolean).join(' ');
    const hay = String(body).toLowerCase();
    const p = getResumeProfile();
    const matches = RESUME_CORE_SKILLS.filter((k) => hay.includes(k));
    const dirHit = RESUME_DIRECTION_RE.test(hay);
    const req = parseJobRequirement(body);

    let floor = 38;
    const parts = [];
    // 方向
    if (dirHit) { floor += 20; parts.push('方向匹配+20'); }
    // 技能
    if (matches.length >= 1) { floor += 5; }
    if (matches.length >= 3) { floor += 7; }
    if (matches.length >= 5) { floor += 6; }
    if (matches.length) parts.push('技能' + matches.length + '项+' + (matches.length >= 5 ? 18 : matches.length >= 3 ? 12 : 5));
    // 学历梯度：岗位要求 vs 我的学历，差1级以内仍算“勉强可投”，不封顶
    let degreeFit = 0;
    if (req.degree === 0) { degreeFit = 2; parts.push('学历未写明+2'); }
    else if (req.degree <= p.degreeLevel) { degreeFit = 6; parts.push('学历满足+6'); }
    else if (req.degree === p.degreeLevel + 1) { degreeFit = 4; parts.push('学历差1级·勉强可投+4'); }
    else { degreeFit = 1; parts.push('学历差' + (req.degree - p.degreeLevel) + '级+1'); }
    floor += degreeFit;

    // 经验梯度：岗位要2年/我1年=差1年→“勉强可以投”给+4；差2年+2；差≥3年+0
    let expGap = 0;
    if (req.expLabel) {
      expGap = req.expMin - p.expYears;
      if (expGap <= 0) { floor += 6; parts.push('经验满足+6'); }
      else if (expGap === 1) { floor += 4; parts.push('经验差1年·勉强可投+4'); }
      else if (expGap === 2) { floor += 2; parts.push('经验差2年+2'); }
      else { parts.push('经验差' + expGap + '年+0'); }
    }
    // 城市
    if (p.city && c.city && c.city.indexOf(p.city) >= 0) { floor += 4; parts.push('城市匹配+4'); }

    // 封顶只针对“方向完全不符”或“经验/学历差距过大(≥3年 或 ≥2级)”，
    // 差1年/差1级属于“勉强可以投”，不封顶，避免误杀可投岗位。
    if (!dirHit && matches.length < 2) { floor = Math.min(floor, 55); parts.push('非目标方向封顶55'); }
    const expFar = req.expLabel && req.expMin - p.expYears >= 3;
    const degFar = req.degree > 0 && req.degree - p.degreeLevel >= 2;
    if (expFar && degFar) { floor = Math.min(floor, 45); parts.push('经验学历双差距封顶45'); }
    else if (expFar || degFar) { floor = Math.min(floor, 58); parts.push('单项差距大封顶58'); }
    floor = Math.max(35, Math.min(85, Math.round(floor)));

    const out = Math.max(Number(score) || 0, floor);
    c._fitDetail = {
      floor,
      raised: out > (Number(score) || 0),
      skills: matches,
      direction: dirHit,
      degree: p.degreeText,
      degreeReq: req.degreeLabel || '不限',
      degreeFit,
      expYears: p.expYears,
      expReq: req.expLabel || '未写明',
      expGap,
      // 勉强可投：仅当“经验差1年且学历满足”或“学历差1级且经验满足”，
      // 多维度同时大差距不算勉强可投。
      borderline: (expGap === 1 && (req.degree === 0 || req.degree <= p.degreeLevel)) ||
                  (req.degree === p.degreeLevel + 1 && expGap <= 0),
      parts,
    };
    return out;
  }

  function scoreLabel(score) {
    const s = Number(score) || 0;
    if (s >= 85) return { text: '高度匹配', color: '#e0f2fe', fg: '#0369a1' };
    if (s >= 70) return { text: '比较匹配', color: '#dcfce7', fg: '#166534' };
    if (s >= 50) return { text: '一般匹配', color: '#fef3c7', fg: '#92400e' };
    if (s >= 30) return { text: '勉强匹配', color: '#ffedd5', fg: '#9a3412' };
    return { text: '不匹配', color: '#fee2e2', fg: '#991b1b' };
  }

  function extractJsonArray(text) {
    const s = String(text || '').trim();
    try { const d = JSON.parse(s); return Array.isArray(d) ? d : null; } catch (e) {}
    const f = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (f) { try { const d = JSON.parse(f[1].trim()); return Array.isArray(d) ? d : null; } catch (e) {} }
    const m = s.match(/\[[\s\S]*\]/);
    if (m) { try { const d = JSON.parse(m[0]); return Array.isArray(d) ? d : null; } catch (e) {} }
    return null;
  }

  function injectScoreBadges() {
    const cards = getJobCards();
    cards.forEach((card, i) => {
      const old = card.querySelector('.boss-ai-score-badge');
      if (old) old.remove();
      const rec = scanResults[i];
      if (!aiConfig.enabled || !rec || rec.aiScore == null) return;
      const lab = scoreLabel(rec.aiScore);
      const badge = document.createElement('div');
      badge.className = 'boss-ai-score-badge';
      badge.style.cssText = `position:absolute;top:-12px;left:-2px;z-index:5;display:flex;align-items:center;gap:4px;background:${lab.color};color:${lab.fg};border-radius:6px;padding:2px 6px;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,.12);white-space:nowrap;`;
      badge.innerHTML = `<span>${rec.aiScore}</span><span style="font-weight:500;">${lab.text}</span><span style="font-size:10px;">+</span>`;
      const fd = rec.fitDetail;
      if (fd) {
        const fitTip = (v) => v === 6 ? '满足' : v === 4 ? '勉强可投' : v === 2 ? '基本符合' : v >= 1 ? '差距较大' : '未写明';
        badge.title = ['匹配度 ' + rec.aiScore + '（客观保底 ' + fd.floor + '）' + (fd.borderline ? ' · 勉强可投' : ''),
          '学历：简历 ' + fd.degree + ' / 岗位 ' + fd.degreeReq + '（' + fitTip(fd.degreeFit) + '）',
          '经验：简历 ' + fd.expYears + '年 / 岗位 ' + fd.expReq + (fd.expGap > 0 ? '（差' + fd.expGap + '年' + (fd.expGap === 1 ? '·勉强可投' : '') + '）' : '（满足）'),
          '技能命中 ' + fd.skills.length + (fd.skills.length ? '：' + fd.skills.join('、') : ''),
          '方向匹配 ' + (fd.direction ? '是' : '否')].join('\n');
      }
      if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
      card.insertBefore(badge, card.firstChild);
    });
  }

  function quickCardInfo(card) {
    const text = (card && card.innerText || '').replace(/\s+/g, ' ').trim();
    const sm = text.match(/(\d+(?:\.\d+)?)\s*[-~]\s*(\d+(?:\.\d+)?)\s*[kK]/);
    let city = '';
    const names = CITY_OPTIONS.map((c) => c.label).concat((aiConfig.resumeText ? [] : []));
    for (const n of names) { if (text.includes(n)) { city = n; break; } }
    let degreeLabel = '';
    let experience = '';
    if (/博士/.test(text)) degreeLabel = '博士';
    else if (/硕士|研究生/.test(text)) degreeLabel = '硕士';
    else if (/本科/.test(text)) degreeLabel = '本科';
    else if (/大专|专科/.test(text)) degreeLabel = '大专';
    const em = text.match(/1-3年|3-5年|5-10年|10年以上|1年以内|经验不限|应届|在校/);
    if (em) experience = em[0];
    return {
      title: getCardTitle(card) || '',
      company: getCardCompany(card) || '',
      salary: sm ? `${sm[1]}-${sm[2]}K` : '',
      city,
      degreeLabel,
      experience,
      text: text.slice(0, 200),
    };
  }

  let batchBusy = false;
  function firstUnscoredIndex(cards) {
    for (let i = 0; i < cards.length; i++) {
      if (!scanResults[i] || scanResults[i].aiScore == null) return i;
    }
    return -1;
  }

  // 一次筛选 n 个：startIdx 省略时从第一个未评分岗位开始（滚动加载后自动续筛）
  async function batchAnalyzeCards(startIdx) {
    if (!aiConfig.enabled || batchBusy) return;
    if (!aiConfig.apiKey && !/127\.0\.0\.1|localhost/.test(aiConfig.baseUrl || '')) { log('[批量分析] 未配置 API Key'); return; }
    const cards = getJobCards();
    if (!cards.length) { log('[批量分析] 未找到职位卡片'); return; }
    const total = cards.length;
    let start = Number.isInteger(startIdx) ? startIdx : firstUnscoredIndex(cards);
    if (start < 0 || start >= total) return; // 全部已评分
    const n = Math.max(1, Math.min(Number(state.scanCount) || 10, total - start));
    const jobs = [];
    for (let i = 0; i < n; i++) jobs.push(Object.assign({ i: start + i }, quickCardInfo(cards[start + i])));
    const t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    batchBusy = true;
    const prompt = `给下面 ${n} 个岗位逐一打匹配分。以 60 为中性基准；未写明的信息按中性处理，不要按 0 处理；技能部分匹配给 60-75，完全不匹配给 35-50，除非完全无关否则不要低于 30。输出严格 JSON 数组，不要 Markdown：\n[{"i":0,"score":0-100,"reason":"一句话"}]\n简历：${String(aiConfig.resumeText || '').slice(0, 4000)}\n岗位：${JSON.stringify(jobs)}`;
    try {
      const txt = await callAI(prompt, { system: '你是招聘顾问，只输出 JSON 数组。', maxTokens: 4000, reasoning: 'low' });
      const arr = extractJsonArray(txt);
      if (!arr) throw new Error('批量评分返回格式异常');
      arr.forEach((row) => {
        const idx = Number(row && row.i);
        if (!isFinite(idx) || idx < start || idx >= start + n) return;
        const job = jobs[idx - start];
        const rawScore = Math.max(0, Math.min(100, Number(row.score) || 0));
        const score = applyResumeSkillFloor(rawScore, job);
        const det = job._fitDetail;
        const fitNote = det ? ' [客观保底' + det.floor + (det.skills.length ? '·技能' + det.skills.length : '') + (det.direction ? '·方向' : '') + (det.degreeReq !== '不限' ? '·' + det.degreeReq : '') + (det.expReq !== '未写明' ? '·' + det.expReq : '') + ']' : '';
        const rec = Object.assign({}, job, { aiScore: score, aiReason: (row.reason || '') + fitNote, fitDetail: det || null, selected: true });
        scanResults[idx] = rec;
      });
      saveScanResults();
      renderScanResults();
      injectScoreBadges();
      updateTokenUsageUI();
      const ms = Math.round(((window.performance && performance.now) ? performance.now() : Date.now()) - t0);
      log(`[批量分析] 第 ${start + 1}-${start + n} 个岗位完成，耗时 ${ms}ms`);
    } catch (e) {
      log('[批量分析] 失败：' + (e && e.message ? e.message : String(e)));
    } finally {
      batchBusy = false;
    }
  }

  let badgeTimer = null;
  function ensureBadgeAutoRefresh() {
    if (badgeTimer) return;
    bindScrollAutoScan();
    badgeTimer = setInterval(() => {
      if (!aiConfig.enabled) { injectScoreBadges(); return; }
      const cards = getJobCards();
      if (!cards.length) return;
      const need = firstUnscoredIndex(cards) >= 0;
      if (need) batchAnalyzeCards(); else injectScoreBadges();
    }, 5000);
  }

  // 滚动到未筛选岗位附近时，自动续筛下一批 n 个（与「AI一次筛选数量」一致）
  let scrollScanTimer = null;
  let scrollScanBound = false;
  function bindScrollAutoScan() {
    if (scrollScanBound) return;
    scrollScanBound = true;
    window.addEventListener('scroll', () => {
      if (!aiConfig.enabled || batchBusy) return;
      if (scrollScanTimer) clearTimeout(scrollScanTimer);
      scrollScanTimer = setTimeout(() => {
        const cards = getJobCards();
        if (!cards.length) return;
        // 视口靠近尚未评分的岗位 → 续筛
        const idx = firstUnscoredIndex(cards);
        if (idx < 0) return;
        const target = cards[Math.min(idx, cards.length - 1)];
        const r = target.getBoundingClientRect();
        if (r.top < window.innerHeight + 500) batchAnalyzeCards(idx);
      }, 500);
    }, { passive: true });
  }

  function renderScanResults() {
    const box = document.querySelector('#ai-scan-list');
    if (!box) return;
    box.innerHTML = '';
    if (!scanResults.length) {
      box.innerHTML = '<span style="color:#bbb;">暂无扫描结果，先点「扫描本页」</span>';
      return;
    }
    scanResults.forEach((r, i) => {
      if (!r) return;
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:flex-start;gap:6px;padding:4px 2px;border-bottom:1px dashed #eee;cursor:pointer;';
      row.innerHTML = `<input type="checkbox" data-scan-idx="${i}" ${r.selected !== false ? 'checked' : ''} style="margin-top:2px;"/>
        <span style="flex:1;word-break:break-all;"><b>${String(r.title || '未识别').slice(0, 40)}</b> @ ${String(r.company || '').slice(0, 20)}<br/>
        <span style="color:#888;">${r.city || ''} ${r.salary || ''} ${r.active || ''} · ${r.aiScore != null ? `AI ${r.aiScore} 分` : '未评分'}</span></span>`;
      row.querySelector('input').addEventListener('change', (e) => {
        scanResults[i].selected = e.target.checked;
        saveScanResults();
      });
      box.appendChild(row);
    });
  }

  async function scanCurrentPage() {
    const cards = getJobCards();
    if (!cards.length) { log('[扫描] 未找到职位卡片'); aiSetResult('未找到职位卡片'); return; }
    log(`[扫描] 开始扫描本页 ${cards.length} 个职位`);
    aiSetResult(`正在扫描 ${cards.length} 个职位…`);
    const out = [];
    for (let i = 0; i < cards.length; i++) {
      if (state.abort) break;
      try {
        await clickJobByIndex(i);
        await sleep(500);
        const title = detectTitle() || getCardTitle(cards[i]);
        const company = detectCompany();
        const sal = detectSalary();
        const city = detectCity();
        const active = detectActive();
        const desc = detectDescription();
        const rec = {
          title, company, salary: sal ? sal.text : '', city: city ? city.name : '',
          active: active ? active.text : '', description: desc.slice(0, 1200),
          selected: true, aiScore: null, greeting: '',
        };
        if (aiConfig.enabled && aiConfig.resumeText) {
          try {
            const s = await aiScoreJob(jobAiContext(rec));
            rec.aiScore = s.score;
            rec.aiReason = s.reason || '';
          } catch (e) { rec.aiReason = '评分失败'; }
        }
        out.push(rec);
        log(`[扫描] ${i + 1}/${cards.length} ${title || ''} ${rec.aiScore != null ? `AI=${rec.aiScore}` : ''}`);
      } catch (e) {
        log(`[扫描] 第 ${i + 1} 个职位扫描失败：${e && e.message ? e.message : String(e)}`);
      }
      await sleep(250);
    }
    scanResults = out;
    saveScanResults();
    renderScanResults();
    const lines = scanResults.map((r, i) => `${i + 1}. ${r.title || '未识别'} @ ${r.company || ''} | ${r.city || ''} ${r.salary || ''} | AI ${r.aiScore != null ? r.aiScore : '-'} ${r.aiReason || ''}`);
    aiSetResult(`扫描完成，共 ${scanResults.length} 个职位：\n${lines.join('\n')}`);
    log(`[扫描] 完成，共 ${scanResults.length} 个职位`);
  }

  function findChatInput() {
    const sels = [
      'textarea[placeholder*="消息"]', 'textarea[placeholder*="输入"]', 'textarea[placeholder*="聊天"]',
      '.chat-input textarea', '.conversation-input textarea', '.biz-chat-editor textarea',
      '[class*="chat-input"] textarea', '[class*="editor"] textarea',
      'textarea', '[contenteditable="true"]',
    ];
    for (const sel of sels) {
      const els = Array.from(document.querySelectorAll(sel));
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width > 80 && r.height > 20) return el;
      }
    }
    return null;
  }

  function setNativeValue(el, text) {
    try {
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, text);
    } catch (e) {
      el.value = text;
    }
  }

  function fillChatInput(text) {
    const el = findChatInput();
    if (!el) { log('[回复] 未找到聊天输入框'); return false; }
    try {
      if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
        setNativeValue(el, String(text || ''));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        el.innerText = String(text || '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      el.focus();
      log('[回复] 草稿已填入输入框');
      return true;
    } catch (e) { log('[回复] 填入失败', e); return false; }
  }

  function findSendButton() {
    const sels = ['button', 'a[role="button"]', 'div[role="button"]', 'span[role="button"]', '[class*="send-btn"]', '[class*="send"]'];
    for (const sel of sels) {
      const els = Array.from(document.querySelectorAll(sel));
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 15) continue;
        const t = (el.innerText || '').trim();
        const title = el.getAttribute('title') || '';
        if (t === '发送' || t === 'send' || title.includes('发送') || /send[-_ ]?btn/i.test(String(el.className || ''))) return el;
      }
    }
    return null;
  }

  async function sendChatMessage(text) {
    if (!fillChatInput(text)) return false;
    await sleep(180);
    const btn = findSendButton();
    if (btn) {
      btn.click();
      log('[回复] 已点击发送按钮');
      return true;
    }
    const el = findChatInput();
    if (el) {
      el.focus();
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
      log('[回复] 已模拟回车发送');
      return true;
    }
    return false;
  }

  function getChatMessages() {
    const items = Array.from(document.querySelectorAll('[class*="chat-message"], [class*="message-item"], .conversation-item'));
    const out = [];
    items.forEach((el) => {
      const t = (el.innerText || '').trim();
      if (!t || t.length > 1000) return;
      const cls = String(el.className || '');
      const mine = /self|mine|geek|right/i.test(cls);
      out.push({ role: mine ? '我' : 'HR', text: t });
    });
    // 去重：连续相同文本只保留最后一个
    return out.filter((m, i) => i === 0 || m.text !== out[i - 1].text).slice(-30);
  }

  // AI 关闭时：彻底移除聊天助手面板与图标（不显示任何助手 UI）
  function removeChatPanel() {
    const pnl = document.querySelector('#boss-ai-chat-panel');
    if (pnl) pnl.remove();
    const mini = document.querySelector('#boss-ai-chat-mini');
    if (mini) mini.remove();
  }

  function initChatPanel() {
    if (!/\/web\/geek\/chat|\/chat\//.test(location.href)) return;
    if (!aiConfig.enabled) { removeChatPanel(); return; } // AI 总开关关闭 → 助手完全不显示
    if (document.querySelector('#boss-ai-chat-panel')) return;
    const panel = document.createElement('div');
    panel.id = 'boss-ai-chat-panel';
    panel.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483640;width:330px;background:#fff;border:1px solid #d8e6f5;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.18);font-family:-apple-system,"Microsoft YaHei",sans-serif;color:#333;overflow:hidden;';
    panel.innerHTML = `
      <div id="boss-ai-chat-head" style="background:#1d6fb8;color:#fff;padding:9px 12px;font-size:13px;font-weight:bold;display:flex;justify-content:space-between;align-items:center;">
        <span>UP 风格 AI 回复助手</span>
        <span id="boss-ai-chat-min" style="cursor:pointer;font-size:16px;">－</span>
      </div>
      <div id="boss-ai-chat-body" style="padding:10px;">
        <div style="font-size:11px;color:#888;margin-bottom:6px;">读取当前会话后生成回复草稿，可复制或填入输入框；<b>不会自动发送</b>。</div>
        <div style="display:flex;gap:6px;margin-bottom:8px;">
          <button id="boss-ai-chat-once" type="button" style="flex:1.2;background:linear-gradient(90deg,#1d6fb8,#00c7a3);color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">一键回复</button>
          <button id="boss-ai-chat-gen" type="button" style="flex:1;background:#00c7a3;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">生成回复</button>
        </div>
        <textarea id="boss-ai-chat-draft" placeholder="回复草稿（可手动编辑）" style="width:100%;height:110px;box-sizing:border-box;border:1px solid #ddd;border-radius:6px;padding:6px 8px;font-size:12px;resize:vertical;"></textarea>
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button id="boss-ai-chat-fill" type="button" style="flex:1;background:#409eff;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">发送</button>
          <button id="boss-ai-chat-copy" type="button" style="flex:1;background:#e8e8e8;color:#555;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">复制</button>
        </div>
        <label style="display:flex;align-items:center;font-size:11px;color:#666;margin-top:8px;cursor:pointer;">
          <input id="boss-ai-chat-autodraft" type="checkbox" ${aiConfig.autoSend ? 'checked' : ''} style="margin-right:4px;"/>是否直接发送（一键回复/新消息生成后直接发出）
        </label>
        <div id="boss-ai-chat-status" style="font-size:11px;color:#888;margin-top:6px;"></div>
      </div>
    `;
    document.body.appendChild(panel);
    let history = [];
    let lastMessage = '';
    const status = (s) => { const el = panel.querySelector('#boss-ai-chat-status'); if (el) el.textContent = s; };
    // 从列表页「使用这段打招呼语沟通」带过来的草稿
    try {
      const pending = localStorage.getItem(PENDING_GREETING_KEY);
      if (pending) {
        fillChatInput(pending);
        localStorage.removeItem(PENDING_GREETING_KEY);
        const box = panel.querySelector('#boss-ai-chat-draft');
        if (box) box.value = pending;
        status('已填入一键分析生成的招呼语（未发送）');
      }
    } catch (e) {}
    let mini = document.querySelector('#boss-ai-chat-mini');
    if (!mini) {
      mini = document.createElement('div');
      mini.id = 'boss-ai-chat-mini';
      mini.title = '展开 AI 回复助手';
      mini.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483640;width:52px;height:52px;border-radius:50%;background:#1d6fb8;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.25);display:none;align-items:center;justify-content:center;font-size:14px;font-weight:bold;cursor:pointer;user-select:none;';
      mini.textContent = 'UP';
      document.body.appendChild(mini);
      makeDraggable(mini, 'bossFilter6_chatMiniPos');
    }
    // 展开态也可拖动：以标题栏为手柄（不误触面板内按钮/输入框）
    const chatHead = panel.querySelector('#boss-ai-chat-head');
    if (chatHead) makeDraggable(panel, 'bossFilter6_chatPanelPos', chatHead);
    // 面板打开即自动读取会话
    history = getChatMessages();
    lastMessage = history.length ? history[history.length - 1].text : '';
    status(`已自动读取 ${history.length} 条消息`);
    panel.querySelector('#boss-ai-chat-min').onclick = () => {
      panel.style.display = 'none';
      mini.style.display = 'flex';
    };
    mini.onclick = () => {
      mini.style.display = 'none';
      panel.style.display = '';
    };
    const generate = async (silent, forceFill) => {
      if (!aiConfig.enabled) { removeChatPanel(); return; }
      if (!history.length) {
        history = getChatMessages();
        lastMessage = history.length ? history[history.length - 1].text : '';
      }
      if (!lastMessage) { status('未读到招聘者消息，请先点「读取会话」'); return; }
      if (!aiConfig.apiKey && !/127\.0\.0\.1|localhost/.test(aiConfig.baseUrl || '')) { status('请先在筛选面板配置 API Key'); return; }
      status('生成中…');
      try {
        const ctx = {
          title: detectTitle() || '', company: detectCompany() || '',
          resume: aiConfig.resumeText || '', resumeSummary: aiConfig.resumeSummary || '',
        };
        const draft = await aiReply(history.map((m) => `${m.role}: ${m.text}`).join('\n'), lastMessage, ctx);
        const box = panel.querySelector('#boss-ai-chat-draft');
        if (box) box.value = draft;
        if (silent || forceFill) {
          if (aiConfig.autoSend) {
            const sent = await sendChatMessage(draft);
            status(sent ? `一键回复已生成并发送 ${draft.length} 字` : '发送失败，已保留草稿，请手动发送');
          } else {
            fillChatInput(draft);
            status(forceFill ? `一键回复已生成并填入 ${draft.length} 字（未发送）` : '新消息已自动填入草稿（未发送）');
          }
        } else {
          if (aiConfig.autoSend) {
            const sent = await sendChatMessage(draft);
            status(sent ? `已生成并发送 ${draft.length} 字` : '发送失败，已保留草稿');
          } else {
            fillChatInput(draft);
            status(`已生成 ${draft.length} 字草稿（未发送）`);
          }
        }
        log(`[回复] 生成草稿 ${draft.length} 字`);
      } catch (e) {
        status('生成失败：' + (e && e.message ? e.message : String(e)));
      }
    };
    panel.querySelector('#boss-ai-chat-gen').onclick = () => generate(false);
    panel.querySelector('#boss-ai-chat-once').onclick = () => {
      history = getChatMessages();
      lastMessage = history.length ? history[history.length - 1].text : '';
      generate(false, true);
    };
    panel.querySelector('#boss-ai-chat-fill').onclick = async () => {
      const v = panel.querySelector('#boss-ai-chat-draft').value;
      if (!v) { status('草稿为空'); return; }
      const sent = await sendChatMessage(v);
      status(sent ? '已发送草稿' : '发送失败，请手动发送');
    };
    panel.querySelector('#boss-ai-chat-copy').onclick = () => {
      const v = panel.querySelector('#boss-ai-chat-draft').value;
      if (copyText(v)) status('草稿已复制');
      else status('复制失败，请手动选择');
    };
    const autoCb = panel.querySelector('#boss-ai-chat-autodraft');
    if (autoCb) autoCb.onchange = () => { aiConfig.autoSend = autoCb.checked; saveAIConfig(); log(`直接发送：${autoCb.checked ? '开启' : '关闭'}`); };

    // 轮询新消息（仅生成草稿，不发送）
    setInterval(() => {
      if (!aiConfig.autoDraft || !aiConfig.enabled) return;
      const msgs = getChatMessages();
      if (!msgs.length) return;
      const latest = msgs[msgs.length - 1].text;
      if (latest && latest !== lastMessage && /HR/.test(msgs[msgs.length - 1].role)) {
        history = msgs; lastMessage = latest;
        generate(true);
      }
    }, 6000);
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
    const savedSize = safeGetItem(STORAGE_KEY_PANEL_SIZE) || {};
    const hasPos = Number(savedSize.left) >= 0 && Number(savedSize.top) >= 0;
    panel.style.cssText = [
      'position:fixed', 'left:' + (hasPos ? savedSize.left + 'px' : 'auto'),
      'top:' + (hasPos ? savedSize.top + 'px' : '120px'),
      'right:' + (hasPos ? 'auto' : '20px'), 'z-index:2147483000',
      'width:' + (Number(savedSize.w) > 0 ? savedSize.w + 'px' : '340px'),
      'min-width:300px', 'max-width:min(96vw,1400px)',
      'height:' + (Number(savedSize.h) > 0 ? savedSize.h + 'px' : 'auto'),
      'min-height:220px', 'max-height:96vh',
      'display:flex', 'flex-direction:column', 'overflow:hidden',
      'background:#ffffff', 'border:1px solid #e5e5e5',
      'border-radius:12px', 'box-shadow:0 8px 24px rgba(0,0,0,0.15)',
      'font-family:-apple-system,"Microsoft YaHei",sans-serif', 'color:#333',
      'padding:0',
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
      <div id="boss-filter-head" style="position:sticky;top:0;z-index:30;background:#00c7a3;color:#fff;padding:10px 14px;font-weight:bold;font-size:14px;cursor:move;user-select:none;display:flex;align-items:center;justify-content:space-between;box-shadow:0 2px 6px rgba(0,0,0,.12);">
        <span>筛选自动沟通面板</span>
        <span id="boss-header-token" title="累计 Token 消耗" style="background:rgba(255,255,255,.24);border-radius:12px;padding:2px 9px;font-size:11px;font-weight:600;white-space:nowrap;">0 token</span>
        <span id="boss-filter-minbtn" title="最小化" style="cursor:pointer;font-size:18px;line-height:1;padding:0 4px;user-select:none;">－</span>
      </div>
      <div id="boss-filter-body" style="flex:1 1 auto;min-height:0;overflow-y:auto;padding:14px;">

        <!-- 配置复制 / 粘贴（顶部固定，不可折叠） -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="share" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;color:#00a884;">复制 / 粘贴配置</span>
            <span class="fold-arrow" data-fold="share" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-share" style="display:none;padding:10px 12px;">
            <div style="font-size:11px;color:#999;margin-bottom:8px;">复制：导出全部配置（含 AI/API Key/模型/提示词/简历）到剪贴板；粘贴：贴进下方框一键恢复。脚本文件本身不含 Key，可安全分享</div>
            <div style="display:flex;gap:6px;margin-bottom:8px;">
              <button id="boss-share-copy" type="button" style="flex:1;background:#00c7a3;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">复制配置</button>
              <button id="boss-share-paste" type="button" style="flex:1;background:#409eff;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">粘贴配置</button>
            </div>
            <textarea id="boss-share-code" placeholder="把配置代码粘贴到这里，然后点「粘贴配置」" style="width:100%;height:48px;box-sizing:border-box;border:1px solid #ddd;border-radius:6px;padding:6px 8px;font-size:11px;font-family:Consolas,monospace;resize:vertical;"></textarea>
          </div>
        </div>

        <!-- 当前职位诊断（AI 开关 + 配置 + 工具） -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="diagall" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;color:#00a884;">当前职位诊断（AI 开关 + 配置 + 工具）</span>
            <span class="fold-arrow" data-fold="diagall" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-diagall" style="display:none;padding:8px;">
        <!-- AI 总开关（仅开 / 关） -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;background:#f7fbff;">
          <div style="padding:9px 12px;background:#eaf4ff;font-size:12px;font-weight:bold;color:#1d6fb8;">AI 功能总开关</div>
          <div style="padding:9px 12px;">
            <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;">
              <input id="boss-ai-master" type="checkbox" ${aiConfig.enabled ? 'checked' : ''} style="margin-right:6px;"/>AI 功能
            </label>
          </div>
        </div>
        <!-- 6.0 AI 配置 -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;background:#f7fbff;">
          <div data-fold="ai" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;color:#1d6fb8;">大模型配置</span>
            <span class="fold-arrow" data-fold="ai" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-ai" style="padding:10px 12px;display:none;">
            <div style="font-size:11px;color:#888;margin-bottom:8px;">密钥与配置只保存在本机浏览器 localStorage，不上传、不登录。建议使用专用 API Key 并设置额度上限。</div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
              <label style="font-size:12px;width:64px;flex-shrink:0;">服务商</label>
              <select id="ai-provider" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 6px;font-size:12px;">
                ${Object.keys(AI_PROVIDERS).map((k) => `<option value="${k}" ${aiConfig.provider === k ? 'selected' : ''}>${AI_PROVIDERS[k].label}</option>`).join('')}
              </select>
            </div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
              <label style="font-size:12px;width:64px;flex-shrink:0;">API 地址</label>
              <input id="ai-baseurl" type="text" value="${(aiConfig.baseUrl || '').replace(/"/g, '&quot;')}" placeholder="https://api.openai.com/v1" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 6px;font-size:12px;"/>
            </div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
              <label style="font-size:12px;width:64px;flex-shrink:0;">API Key</label>
              <input id="ai-apikey" type="password" value="${(aiConfig.apiKey || '').replace(/"/g, '&quot;')}" placeholder="sk-..." style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 6px;font-size:12px;"/>
            </div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
              <label style="font-size:12px;width:64px;flex-shrink:0;">模型</label>
              <input id="ai-model" type="text" list="ai-model-options" value="${(aiConfig.model || '').replace(/"/g, '&quot;')}" placeholder="gpt-4o-mini" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 6px;font-size:12px;"/>
              <datalist id="ai-model-options"></datalist>
              <button id="ai-fetch-models" type="button" style="background:#409eff;color:#fff;border:none;border-radius:6px;padding:4px 8px;font-size:11px;cursor:pointer;">拉取</button>
            </div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
              <label style="font-size:12px;width:64px;flex-shrink:0;">思考等级</label>
              <select id="ai-reasoning" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:4px 6px;font-size:12px;">
                <option value="off" ${aiConfig.reasoning === 'off' ? 'selected' : ''}>关闭</option>
                <option value="low" ${aiConfig.reasoning === 'low' ? 'selected' : ''}>低 / 快速</option>
                <option value="medium" ${aiConfig.reasoning === 'medium' ? 'selected' : ''}>中 / 平衡</option>
                <option value="high" ${aiConfig.reasoning === 'high' ? 'selected' : ''}>高 / 深度思考</option>
              </select>
              <label style="font-size:12px;">温度</label>
              <input id="ai-temperature" type="number" min="0" max="2" step="0.1" value="${aiConfig.temperature}" style="width:52px;border:1px solid #ddd;border-radius:6px;padding:4px 6px;font-size:12px;"/>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;">
                <input id="ai-enabled" type="checkbox" ${aiConfig.enabled ? 'checked' : ''} style="margin-right:4px;"/>启用 AI 筛选
              </label>
              <label style="font-size:12px;display:flex;align-items:center;">失败时
                <select id="ai-onfail" style="margin-left:4px;border:1px solid #ddd;border-radius:6px;padding:2px 4px;font-size:12px;">
                  <option value="pass" ${aiConfig.onFail === 'pass' ? 'selected' : ''}>放行</option>
                  <option value="skip" ${aiConfig.onFail === 'skip' ? 'selected' : ''}>跳过</option>
                </select>
              </label>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;">
                <input id="ai-greet-on-deliver" type="checkbox" ${aiConfig.greetOnDeliver !== false ? 'checked' : ''} style="margin-right:4px;"/>投递时生成独有招呼语
              </label>
              <label style="display:flex;align-items:center;font-size:12px;cursor:pointer;">
                <input id="ai-greet-dialog" type="checkbox" ${aiConfig.greetDialog !== false ? 'checked' : ''} style="margin-right:4px;"/>单个投递弹窗确认招呼语
              </label>
            </div>
            <div style="display:flex;gap:6px;margin-bottom:8px;">
              <button id="ai-test" type="button" style="flex:1;background:#00c7a3;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">测试连接</button>
              <button id="ai-save" type="button" style="flex:1;background:#409eff;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">保存配置</button>
              <button id="ai-prompts" type="button" style="flex:1;background:#f59e0b;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">提示词编辑</button>
            </div>
            <div id="ai-config-status" style="font-size:11px;color:#888;margin-bottom:8px;">当前：${AI_PROVIDERS[aiConfig.provider] ? AI_PROVIDERS[aiConfig.provider].label : aiConfig.provider} · ${aiConfig.model || '未设置模型'} · Key ${maskKey(aiConfig.apiKey)}</div>

          </div>
        </div>

        <!-- 本地简历（独立可折叠） -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div style="padding:8px 12px;background:#e6f7f2;">
            <span style="font-size:13px;font-weight:bold;color:#00a884;">本地简历（匹配 / 招呼语 / 回复）</span>
          </div>
          <div id="fold-resume" style="padding:10px 12px;">
            <div style="font-size:12px;font-weight:bold;color:#1d6fb8;margin-bottom:6px;">本地简历（必填，用于匹配/招呼语/回复）</div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
              <label style="font-size:11px;color:#666;white-space:nowrap;">上传简历文档（补充简历功能）</label>
              <input id="ai-resume-doc" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" style="flex:1;min-width:0;font-size:11px;"/>
            </div>
            <div id="ai-resume-doc-status" style="font-size:11px;color:#888;margin-bottom:8px;">${aiConfig.resumeName ? '已上传：' + aiConfig.resumeName : '未上传简历文档（支持 PDF / Word，上传后自动转为文字填入下方输入框）'}</div>
            <textarea id="ai-resume" placeholder="把简历文本粘贴到这里（支持中文/英文），只存在本机，不会上传。建议包含技能、项目、年限、学历。" style="width:100%;height:90px;box-sizing:border-box;border:1px solid #ddd;border-radius:6px;padding:6px 8px;font-size:12px;resize:vertical;">${(aiConfig.resumeText || '').replace(/</g, '&lt;')}</textarea>
            <div style="display:flex;gap:6px;margin-top:6px;">
              <button id="ai-parse-resume" type="button" style="flex:1;background:#8b5cf6;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">AI 解析简历摘要</button>
              <button id="ai-resume-advice" type="button" style="flex:1;background:#6366f1;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">岗位简历优化建议</button>
            </div>
            <div style="display:flex;gap:6px;margin-top:6px;">
              <button id="ai-auto-tune" type="button" style="width:100%;background:linear-gradient(90deg,#0ea5e9,#8b5cf6);color:#fff;border:none;border-radius:6px;padding:6px 0;font-size:12px;font-weight:bold;cursor:pointer;">根据简历自动设置筛选范围与提示词</button>
            </div>
          </div>
        </div>

        <!-- 6.0 AI 工具（无折叠，无标题文字） -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div style="padding:10px 12px;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <button id="ai-diagnose" type="button" style="flex:1;min-width:90px;background:#409eff;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">分析当前职位</button>
              <button id="ai-greet" type="button" style="flex:1;min-width:90px;background:#00c7a3;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">生成打招呼语</button>
              <button id="ai-scan" type="button" style="flex:1;min-width:90px;background:#f59e0b;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">扫描本页</button>
              <button id="ai-interview" type="button" style="flex:1;min-width:90px;background:#ec4899;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">面试真题</button>
            </div>
            <div style="display:flex;gap:6px;margin-bottom:8px;">
              <button id="ai-result-copy" type="button" style="flex:1;background:#e8e8e8;color:#555;border:none;border-radius:6px;padding:4px 0;font-size:11px;cursor:pointer;">复制结果</button>
              <button id="ai-result-clear" type="button" style="flex:1;background:#e8e8e8;color:#555;border:none;border-radius:6px;padding:4px 0;font-size:11px;cursor:pointer;">清空结果</button>
            </div>
            <div id="ai-chat-view" style="width:100%;height:170px;min-height:90px;max-height:70vh;overflow:auto;box-sizing:border-box;border:1px solid #ddd;border-radius:6px;padding:8px;font-size:12px;background:#fff;resize:both;"></div>
            <textarea id="ai-result" style="display:none;"></textarea>
            <div style="display:flex;gap:6px;margin-top:6px;">
              <input id="ai-chat-input" type="text" placeholder="就上面的分析和建议继续提问…（Enter 发送）" style="flex:1;min-width:0;border:1px solid #ddd;border-radius:6px;padding:5px 8px;font-size:12px;"/>
              <button id="ai-chat-send" type="button" style="background:#1d6fb8;color:#fff;border:none;border-radius:6px;padding:5px 12px;font-size:12px;cursor:pointer;">发送</button>
            </div>
            <div style="font-size:11px;color:#999;margin:8px 0 6px;">扫描结果（可勾选后批量生成招呼语）：</div>
            <div id="ai-scan-list" style="max-height:170px;overflow:auto;border:1px solid #eee;border-radius:6px;padding:4px 6px;background:#fafafa;font-size:11px;"></div>
            <div style="display:flex;gap:6px;margin-top:8px;">
              <button id="ai-batch-greet" type="button" style="flex:1;background:#8b5cf6;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">批量生成招呼语</button>
              <button id="ai-scan-clear" type="button" style="flex:1;background:#e4e4e4;color:#666;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">清空扫描结果</button>
            </div>
          </div>
        </div>

          </div>
        </div>

        <!-- 开始筛选合适职位 -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="filterall" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;color:#00a884;">开始筛选合适职位（全部筛选）</span>
            <span class="fold-arrow" data-fold="filterall" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-filterall" style="display:none;padding:8px;">
        <!-- 活跃度 -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="active" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">HR活跃度（多选）</span>
            <span class="fold-arrow" data-fold="active" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-active" style="padding:8px 12px;display:none;flex-wrap:wrap;">
            ${activeCheckboxes}
          </div>
        </div>

        <!-- 学历 -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="degree" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;">学历要求（多选）</span>
            <span class="fold-arrow" data-fold="degree" style="color:#999;pointer-events:none;">▼</span>
          </div>
          <div id="fold-degree" style="padding:8px 12px;display:none;flex-wrap:wrap;">
            ${degreeCheckboxes}
          </div>
        </div>

        <!-- 工作经验 -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="exp" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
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
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="salary" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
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
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="city" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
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
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="keyword" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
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
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="interview" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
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

          </div>
        </div>

        <!-- 投递参数（融合后台与记录 + 参数） -->
        <div style="border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="param" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;color:#00a884;">投递参数</span>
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
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <label style="font-size:12px;">ai投递匹配度门槛<span style="color:#999;">（分，所有匹配度统一要求）</span></label>
              <input id="boss-ai-deliver-score" type="number" min="0" max="100" value="${state.aiDeliverScore}" style="width:70px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <label style="font-size:12px;">AI一次筛选数量<span style="color:#999;">（个，滚动到未筛选岗位自动再筛）</span></label>
              <input id="boss-scan-count" type="number" min="1" max="100" value="${state.scanCount}" style="width:70px;border:1px solid #ddd;border-radius:6px;padding:4px 8px;font-size:13px;"/>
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
          <button id="boss-filter-start" style="flex:1;background:#00c7a3;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">开始</button>
          <button id="boss-filter-pause" style="flex:1;background:#ffa500;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">暂停</button>
          <button id="boss-filter-stop" style="flex:1;background:#f56c6c;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">停止</button>
        </div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button id="boss-ai-deliver" type="button" style="flex:1;background:linear-gradient(90deg,#7c3aed,#1d6fb8);color:#fff;border:none;border-radius:6px;padding:6px 0;font-size:12px;font-weight:bold;cursor:pointer;">AI 一键投递（按匹配分）</button>
        </div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button id="ai-custom-greet-quick" type="button" style="flex:1;background:#1d6fb8;color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">生成专有打招呼用语</button>
          <button id="boss-filter-onekey" type="button" style="flex:1;background:linear-gradient(90deg,#1d6fb8,#00c7a3);color:#fff;border:none;border-radius:6px;padding:5px 0;font-size:12px;cursor:pointer;">一键分析当前职位</button>
        </div>

        <div id="boss-filter-status" style="margin-top:12px;font-size:12px;color:#666;text-align:center;">
          已沟通 0 · 跳过 0
        </div>

        <!-- 日志区 -->
        <div style="margin-top:10px;border:1px solid #e0f5ef;border-radius:8px;margin-bottom:12px;overflow:hidden;background:#f4fdfa;">
          <div data-fold="log" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#e6f7f2;cursor:pointer;user-select:none;">
            <span style="font-size:13px;font-weight:bold;color:#00a884;">运行日志</span>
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

      <!-- 拉伸把手：右边缘左右拉宽、底边缘上下拉高、右下角同时拉 -->
      <div id="boss-resize-e" data-resize="e" title="左右拉宽" style="position:absolute;top:42px;right:0;width:6px;height:calc(100% - 62px);cursor:ew-resize;z-index:32;"></div>
      <div id="boss-resize-s" data-resize="s" title="上下拉高" style="position:absolute;left:0;bottom:0;width:calc(100% - 8px);height:6px;cursor:ns-resize;z-index:32;"></div>
      <div id="boss-resize-se" data-resize="se" title="拖动：左右拉宽 + 上下拉高" style="position:absolute;right:0;bottom:0;width:22px;height:22px;cursor:nwse-resize;z-index:33;background:linear-gradient(135deg,transparent 45%,#00a884 45%,#00a884 55%,transparent 55%,transparent 68%,#00a884 68%,#00a884 78%,transparent 78%);border-bottom-right-radius:12px;"></div>
    `;
    document.body.appendChild(panel);

    // 拉伸把手事件（document 监听只绑定一次）
    const resizers = panel.querySelectorAll('[data-resize]');
    resizers.forEach((rz) => {
      rz.addEventListener('mousedown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const rect = panel.getBoundingClientRect();
        panelResize.active = true;
        panelResize.el = panel;
        panelResize.mode = rz.getAttribute('data-resize');
        panelResize.startX = e.clientX; panelResize.startY = e.clientY;
        panelResize.w = rect.width; panelResize.h = rect.height;
        panel.style.left = rect.left + 'px'; panel.style.top = rect.top + 'px';
        panel.style.right = 'auto'; panel.style.bottom = 'auto';
      });
    });
    if (!panelResizeBound) {
      panelResizeBound = true;
      document.addEventListener('mousemove', (e) => {
        if (!panelResize.active || !panelResize.el) return;
        const el = panelResize.el;
        const rect = el.getBoundingClientRect();
        const maxW = Math.max(300, window.innerWidth - rect.left - 4);
        const maxH = Math.max(220, window.innerHeight - rect.top - 4);
        const dw = e.clientX - panelResize.startX;
        const dh = e.clientY - panelResize.startY;
        if (panelResize.mode === 'e' || panelResize.mode === 'se') {
          el.style.width = Math.max(300, Math.min(maxW, panelResize.w + dw)) + 'px';
        }
        if (panelResize.mode === 's' || panelResize.mode === 'se') {
          el.style.height = Math.max(220, Math.min(maxH, panelResize.h + dh)) + 'px';
        }
        e.preventDefault();
      });
      document.addEventListener('mouseup', () => {
        if (!panelResize.active || !panelResize.el) return;
        panelResize.active = false;
        const r = panelResize.el.getBoundingClientRect();
        try {
          const prev = safeGetItem(STORAGE_KEY_PANEL_SIZE) || {};
          safeSetItem(STORAGE_KEY_PANEL_SIZE, {
            w: Math.round(r.width), h: Math.round(r.height),
            left: Math.round(r.left), top: Math.round(r.top),
          });
        } catch (err) {}
      });
    }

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
      document.addEventListener('mouseup', () => {
        if (panelDrag.active && panelDrag.el) {
          panelDrag.active = false;
          try {
            const r = panelDrag.el.getBoundingClientRect();
            const prev = safeGetItem(STORAGE_KEY_PANEL_SIZE) || {};
            safeSetItem(STORAGE_KEY_PANEL_SIZE, {
              w: Math.round(prev.w || r.width), h: Math.round(prev.h || r.height),
              left: Math.round(r.left), top: Math.round(r.top),
            });
          } catch (err) {}
        } else {
          panelDrag.active = false;
        }
      });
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
        const blockKeys = ['log', 'salary', 'city', 'exp', 'param', 'keyword', 'kw-title', 'kw-exclude', 'kw-desc', 'kw-descex', 'kw-company', 'kw-excompany', 'interview', 'ai', 'aitools', 'resume', 'filterall', 'share', 'diagall'];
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
      log(copied ? '配置代码已复制到剪贴板（含全部筛选配置 + AI 配置含 API Key/模型/提示词/简历）' : '复制失败：浏览器未授权剪贴板，请检查站点权限');
    });
    if (sharePasteBtn) sharePasteBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const raw = shareCode ? shareCode.value : '';
      const cfg = parseConfigCode(raw);
      if (!cfg) { log('粘贴失败：配置代码无效，请检查是否完整复制'); return; }
      const ok = applyConfigObject(cfg);
      if (!ok) { log('粘贴失败：配置解析异常'); return; }
      aiConfig.minScore = state.aiDeliverScore; saveAIConfig();
      saveConfig();
      log('粘贴成功：已恢复全部配置（筛选 + AI/API Key/模型/提示词/简历），正在刷新面板');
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

    // ================= 6.0 AI 面板事件 =================
    const aiQ = (sel) => panel.querySelector(sel);
    if (aiQ('#ai-provider')) aiQ('#ai-provider').addEventListener('change', (e) => {
      const p = AI_PROVIDERS[e.target.value] || AI_PROVIDERS.custom;
      aiConfig.provider = e.target.value;
      if (aiQ('#ai-baseurl')) aiQ('#ai-baseurl').value = p.baseUrl || aiConfig.baseUrl || '';
      if (p.model && aiQ('#ai-model')) aiQ('#ai-model').value = p.model;
      saveAIConfig();
      log(`AI 服务商切换为 ${p.label}`);
    });
    if (aiQ('#ai-save')) aiQ('#ai-save').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      const st = aiQ('#ai-config-status');
      if (st) st.textContent = `当前：${AI_PROVIDERS[aiConfig.provider] ? AI_PROVIDERS[aiConfig.provider].label : aiConfig.provider} · ${aiConfig.model || '未设置模型'} · Key ${maskKey(aiConfig.apiKey)}`;
      log(`AI 配置已保存：${aiConfig.provider} / ${aiConfig.model || '未设置'} / 思考=${aiConfig.reasoning} / Key ${maskKey(aiConfig.apiKey)}`);
    });
    if (aiQ('#ai-test')) aiQ('#ai-test').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      const st = aiQ('#ai-config-status');
      if (st) st.textContent = '正在测试连接…';
      try {
        // 讯飞 spark-x2.6 等推理模型会把 reasoning_tokens 计入 max_tokens，
        // 16 太小会导致正文为空；用 256 保证测试能拿到实际回复。
        const r = await callAI('请只回复 OK', { system: '连接测试', maxTokens: 256, reasoning: 'off', ignoreEnabled: true });
        if (st) st.textContent = '连接成功：' + r.slice(0, 40);
        log('AI 连接测试成功：' + r.slice(0, 80));
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (st) st.textContent = '连接失败：' + msg.slice(0, 80);
        log('AI 连接测试失败：' + msg);
      }
    });
    if (aiQ('#ai-fetch-models')) aiQ('#ai-fetch-models').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      const st = aiQ('#ai-config-status');
      if (st) st.textContent = '正在拉取模型列表…';
      try {
        const models = await fetchModels();
        const dl = panel.querySelector('#ai-model-options');
        if (dl) { dl.innerHTML = ''; models.forEach((m) => { const o = document.createElement('option'); o.value = m; dl.appendChild(o); }); }
        if (st) st.textContent = models.length ? `已拉取 ${models.length} 个模型，可从下拉候选选择` : '未拉取到模型（检查地址/Key）';
        log(`已拉取模型 ${models.length} 个`);
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (st) st.textContent = '拉取失败：' + msg.slice(0, 80);
        log('拉取模型失败：' + msg);
      }
    });
    if (aiQ('#ai-prompts')) aiQ('#ai-prompts').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openPromptEditor(); });
    if (aiQ('#ai-resume-doc')) aiQ('#ai-resume-doc').addEventListener('change', (e) => {
      e.preventDefault(); e.stopPropagation();
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      if (/\.pdf$/i.test(f.name)) handlePdfFile(f);
      else if (/\.doc$/i.test(f.name) || /\.docx$/i.test(f.name)) handleWordFile(f);
      else log('[简历] 仅支持 PDF / Word 文档');
    });
    if (aiQ('#ai-chat-send')) aiQ('#ai-chat-send').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation(); aiChatSend();
    });
    if (aiQ('#ai-chat-input')) aiQ('#ai-chat-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); aiChatSend(); }
    });
    if (aiQ('#ai-greet-on-deliver')) aiQ('#ai-greet-on-deliver').addEventListener('change', (e) => {
      e.stopPropagation(); readAiForm(); log('投递时生成独有招呼语：' + (e.target.checked ? '开启' : '关闭'));
    });
    if (aiQ('#ai-greet-dialog')) aiQ('#ai-greet-dialog').addEventListener('change', (e) => {
      e.stopPropagation(); readAiForm(); log('单个投递弹窗确认招呼语：' + (e.target.checked ? '开启' : '关闭'));
    });
    if (aiQ('#ai-parse-resume')) aiQ('#ai-parse-resume').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      aiSetResult('正在解析简历摘要…');
      try {
        const s = await parseResume();
        aiSetResult('简历摘要：\n' + s);
        log('简历摘要已生成');
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        aiSetResult('解析失败：' + msg);
        log('简历解析失败：' + msg);
      }
    });
    if (aiQ('#ai-resume-advice')) aiQ('#ai-resume-advice').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      aiSetResult('正在生成简历优化建议…');
      try {
        const txt = await aiResumeAdvice(jobAiContext());
        aiSetResult(txt);
        log('简历优化建议已生成');
      } catch (err) { aiSetResult('生成失败：' + (err && err.message ? err.message : String(err))); }
    });
    if (aiQ('#ai-auto-tune')) aiQ('#ai-auto-tune').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      aiSetResult('正在根据简历分析待修改的配置…');
      try {
        const applied = await autoTuneFromResume();
        const msg = applied === null ? '已取消自动设置' : ('已应用：' + (applied.length ? applied.join('、') : '未识别到可设置项'));
        aiSetResult(msg);
        log('[自动调参] ' + msg);
      } catch (err) {
        const m = err && err.message ? err.message : String(err);
        aiSetResult('自动调参失败：' + m);
        log('[自动调参] 失败：' + m);
      }
    });
    if (aiQ('#ai-diagnose')) aiQ('#ai-diagnose').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      aiSetResult('正在诊断当前职位…');
      try {
        const d = await aiDiagnose(jobAiContext());
        const text = d.raw ? d.raw : [
          `匹配度：${d.match != null ? d.match : '-'}`,
          `优势：${(d.advantages || []).join('；') || '无'}`,
          `短板：${(d.weaknesses || []).join('；') || '无'}`,
          `下一步：${(d.nextSteps || []).join('；') || '无'}`,
          `风险：${d.risk || '无'}`,
        ].join('\n');
        aiSetResult(text);
        log('当前职位诊断完成');
      } catch (err) { aiSetResult('诊断失败：' + (err && err.message ? err.message : String(err))); }
    });
    if (aiQ('#ai-greet')) aiQ('#ai-greet').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      aiSetResult('正在生成打招呼语…');
      try {
        const g = await aiGreeting(jobAiContext());
        aiSetResult(g);
        log(`打招呼语已生成（${g.length} 字）`);
      } catch (err) { aiSetResult('生成失败：' + (err && err.message ? err.message : String(err))); }
    });
    if (aiQ('#ai-interview')) aiQ('#ai-interview').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      aiSetResult('正在生成面试真题…');
      try {
        const txt = await aiInterviewQuestions(jobAiContext());
        aiSetResult(txt);
        log('面试真题已生成');
      } catch (err) { aiSetResult('生成失败：' + (err && err.message ? err.message : String(err))); }
    });
    if (aiQ('#ai-scan')) aiQ('#ai-scan').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); readAiForm(); scanCurrentPage(); });
    if (aiQ('#ai-result-copy')) aiQ('#ai-result-copy').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const v = aiQ('#ai-result') ? aiQ('#ai-result').value : '';
      log(copyText(v) ? 'AI 结果已复制' : '复制失败');
    });
    if (aiQ('#ai-result-clear')) aiQ('#ai-result-clear').addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); aiSetResult(''); });
    if (aiQ('#ai-scan-clear')) aiQ('#ai-scan-clear').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      scanResults = []; saveScanResults(); renderScanResults(); log('扫描结果已清空');
    });
    if (aiQ('#ai-batch-greet')) aiQ('#ai-batch-greet').addEventListener('click', async (e) => {
      e.preventDefault(); e.stopPropagation();
      readAiForm();
      const chosen = scanResults.filter((r) => r && r.selected !== false);
      if (!chosen.length) { aiSetResult('请先扫描并勾选职位'); return; }
      aiSetResult(`正在为 ${chosen.length} 个职位生成招呼语…`);
      const lines = [];
      for (let i = 0; i < chosen.length; i++) {
        try {
          const r = chosen[i];
          const g = await aiGreeting(jobAiContext({
            title: r.title, company: r.company, description: r.description,
            city: r.city, salary: r.salary,
          }));
          r.greeting = g;
          lines.push(`【${i + 1}】${r.title || ''} @ ${r.company || ''}\n${g}`);
          log(`[批量招呼语] ${i + 1}/${chosen.length}`);
        } catch (err) {
          lines.push(`【${i + 1}】${chosen[i].title || ''} 生成失败：${err && err.message ? err.message : String(err)}`);
        }
      }
      saveScanResults();
      aiSetResult(lines.join('\n\n'));
    });
    renderScanResults();
    renderAiChatView();
    updateTokenUsageUI();

    // 6.0.1 新布局事件
    if (aiQ('#boss-ai-master')) aiQ('#boss-ai-master').addEventListener('change', (e) => {
      e.stopPropagation();
      aiConfig.enabled = e.target.checked;
      saveAIConfig();
      log(`AI 功能：${aiConfig.enabled ? '开启' : '关闭'}`);
      if (aiConfig.enabled) {
        ensureBadgeAutoRefresh(); batchAnalyzeCards();
        initChatPanel();
      } else {
        injectScoreBadges();
        removeChatPanel();
      }
    });
    if (aiQ('#boss-ai-deliver-score')) aiQ('#boss-ai-deliver-score').addEventListener('change', (e) => {
      e.stopPropagation();
      const v = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
      state.aiDeliverScore = v; aiConfig.minScore = v;
      saveConfig(); saveAIConfig();
      log(`ai投递匹配度门槛：${v} 分（所有匹配度统一要求）`);
    });
    if (aiQ('#boss-scan-count')) aiQ('#boss-scan-count').addEventListener('change', (e) => {
      e.stopPropagation();
      state.scanCount = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 10));
      saveConfig();
      log(`AI一次筛选数量：${state.scanCount}`);
      if (aiConfig.enabled) batchAnalyzeCards();
    });
    if (aiQ('#ai-custom-greet-quick')) aiQ('#ai-custom-greet-quick').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation(); generateCustomGreeting();
    });
    if (aiQ('#boss-filter-onekey')) aiQ('#boss-filter-onekey').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation(); oneClickAnalyze();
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
        const aiDeliverEl = panel.querySelector('#boss-ai-deliver-score');
        if (aiDeliverEl) { state.aiDeliverScore = Math.max(0, Math.min(100, parseInt(aiDeliverEl.value, 10) || 0)); aiConfig.minScore = state.aiDeliverScore; }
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

    panel.querySelector('#boss-ai-deliver').addEventListener('click', () => {
      try {
        // 同步当前投递参数（门槛/间隔/数量）
        const c = parseInt(panel.querySelector('#boss-filter-count').value, 10);
        const gapMinSec = parseFloat(panel.querySelector('#boss-filter-gapmin').value);
        const gapMaxSec = parseFloat(panel.querySelector('#boss-filter-gapmax').value);
        const aiDeliverEl = panel.querySelector('#boss-ai-deliver-score');
        if (aiDeliverEl) { state.aiDeliverScore = Math.max(0, Math.min(100, parseInt(aiDeliverEl.value, 10) || 0)); aiConfig.minScore = state.aiDeliverScore; }
        if (c > 0) state.targetCount = c;
        let gmin = (gapMinSec >= 0 ? gapMinSec : 0) || 0;
        let gmax = (gapMaxSec >= 0 ? gapMaxSec : 0) || 0;
        if (gmax < gmin) { const tmp = gmin; gmin = gmax; gmax = tmp; }
        state.gapMin = Math.round(gmin * 1000);
        state.gapMax = Math.round(gmax * 1000);
        state.delivered = 0; state.skipped = 0; state.paused = false;
        saveConfig(); updatePanel();
        if (!state.running) runAiDeliver();
      } catch (err) {
        log('【AI投递按钮异常】', err && err.message ? err.message : String(err));
      }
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
    // 统一门槛：投递参数里的分数是唯一匹配度要求
    aiConfig.minScore = state.aiDeliverScore;
    const isChatPage = /\/web\/geek\/chat|\/chat\//.test(location.href);
    if (!isChatPage) buildPanel();
    if (!aiConfig.enabled) removeChatPanel();
    initChatPanel();
    if (!isChatPage) { ensureBadgeAutoRefresh(); bindScrollAutoScan(); }
    log('筛选沟通脚本 6.0 AI 版已加载：5.4 全部筛选投递能力 + AI 诊断/招呼语/回复/扫描，无登录。');
    if (restoredConfig) log('[记录] 已从本地恢复上次的筛选配置');
    if (restoredRecord) log(`[记录] 已恢复投递记录：历史投递 ${state.visitedJobs.length} 个`);
    if (state.backgroundMode) log('[记录] 挂后台模式已开启，切到后台仍会继续投递');
    if (aiConfig.apiKey) log(`[AI] 已加载本地配置：${aiConfig.provider} / ${aiConfig.model || '未设置'} / Key ${maskKey(aiConfig.apiKey)} / 思考=${aiConfig.reasoning}`);
    else log('[AI] 尚未配置 API Key，请在「AI 配置」中填写；不配置也可继续使用 5.4 原生筛选投递');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
