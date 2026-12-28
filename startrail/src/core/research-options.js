import { typeNames } from './research-types.js';
// Shared between the draft preview and the server. The server resolves every
// option again before creating a task, including the date of a relative preset.
export const marketPresets = {
  国内: ['中国'],
  海外: ['日本', '美国', '韩国', '巴西'],
  全球: ['中国', '日本', '美国', '韩国', '巴西'],
};
export const channels = ['Instagram', 'TikTok', 'Pinterest', '小红书', '抖音', 'YouTube', 'X'];
export const scenes = ['通用', '通勤', '日常', '创意', '节日'];
export const languages = ['跟随市场', '中文', '英语', '日语', '韩语', '葡萄牙语'];
export const defaults = {
  kind: '趋势发现',
  extra: [],
  direction: '',
  scope: '全球',
  market: '',
  period: '本月',
  days: '14',
  from: '',
  to: '',
  quantity: '',
  scene: '通用',
  language: '跟随市场',
  fresh: false,
  platforms: [],
};
const distinct = (a) => [...new Set(a)];
const names = [
  ...marketPresets.全球,
  '英国',
  '法国',
  '德国',
  '印度尼西亚',
  '印度',
  '泰国',
  '越南',
  '新加坡',
  '马来西亚',
  '菲律宾',
  '澳大利亚',
  '加拿大',
  '墨西哥',
  '西班牙',
  '意大利',
  '俄罗斯',
  '南非',
  '东南亚',
  '欧洲',
  '北美',
  '中东',
  '拉美',
];
const invalid = (message) => {
  throw Object.assign(new Error(message), { status: 422 });
};
const production = /(?:给美术做|美术制作|制作|给美术选|美术做|选)\s*(\d+)\s*款/;
export const artCount = (s) => Number(s.match(production)?.[1]) || null;
export const ymd = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');

export function infer(text) {
  const s = text.normalize('NFKC').replace(production, '');
  const auto = {};
  const purposes = [
    ['趋势发现', /趋势|热点/],
    ['竞品对比', /竞品|对比产品/],
    ['案例收集', /案例|收集素材/],
    ['用户洞察', /用户洞察|用户反馈|用户需求|痛点/],
  ]
    .map(([kind, re]) => [kind, s.search(re)])
    .filter(([, pos]) => pos >= 0)
    .sort((a, b) => a[1] - b[1]);
  if (purposes.length) auto.kind = purposes[0][0];
  if (purposes.length > 1) auto.extra = purposes.slice(1).map(([kind]) => kind);
  const hits = distinct(s.match(new RegExp(names.join('|'), 'g')) || []);
  const scope = s.match(/国内|海外|全球/)?.[0];
  if (hits.length) auto.market = hits.join('、');
  else if (scope) auto.scope = scope;
  const days = s.match(/(?:近|过去)\s*(\d+)\s*天/)?.[1];
  if (days) {
    auto.period = ['7', '30'].includes(days) ? '近' + days + '天' : '近N天';
    auto.days = days;
  } else if (/本月|这个月/.test(s)) auto.period = '本月';
  const count =
    s.match(/(\d+)\s*(?:个(?!月|国家|市场|平台)|款|组|种|条|项|份|家|个产品|款产品)/)?.[1] ||
    s.match(/调研数量\s*[：:为]?\s*(\d+)/)?.[1];
  if (count) auto.quantity = count;
  if (/全新|只看新款/.test(s)) auto.fresh = true;
  const scene = s.match(/节日|日常|通勤|创意/)?.[0];
  if (scene) auto.scene = scene;
  const chosen = channels.filter((k) =>
    k === 'X' ? /\bX\b/.test(s) : s.toLowerCase().includes(k.toLowerCase()),
  );
  if (chosen.length && !/排除|不要|除外/.test(s)) auto.platforms = chosen;
  const direction = s
    .replace(/(?:给我)?(?:做|出|写|生成)(?:一份)?竞品(?:调研|对比)?报告/g, '')
    .replace(/趋势发现|竞品对比|对比竞品|案例收集|用户洞察/g, '')
    .split(/[，,。\n]/)
    .map((part) =>
      part
        .replace(new RegExp([...names, ...channels.filter((x) => x !== 'X')].join('|'), 'gi'), ' ')
        .replace(
          /\bX\b|本月|这个月|国内|全球|海外|(?:近|过去)\s*\d+\s*天|\d+\s*(?:个|款|组|种|条|项|份|家|个产品|款产品)|帮我|请帮忙|帮忙|最新|搜索|寻找|找出|找|收集|调研|市场|只看|仅看|只要|只从|仅从|调研报告|竞品报告|给我|全新/g,
          ' ',
        )
        .replace(/^[\s和与的、仅及]+|[\s和与的、]+$/g, '')
        .replace(/\s+/g, ' ')
        .replace(/(.+?)趋势$/, '$1')
        .trim(),
    )
    .find((x) => x && !/^(趋势|做竞品报告|做报告|报告|做|给美术)$/.test(x));
  if (direction) auto.direction = direction;
  return auto;
}

export function scopeOf(o) {
  if (!o.market.trim()) return marketPresets[o.scope] || [];
  return distinct(
    o.market
      .normalize('NFKC')
      .split(/[,、;；\n/]+/)
      .map((m) => m.trim())
      .filter(Boolean)
      .map((m) => (['中国大陆', '国内', '中国内地'].includes(m) ? '中国' : m)),
  );
}
export function dateRange(o, now = new Date()) {
  if (o.period === '自定义') return [o.from, o.to];
  const start = new Date(now);
  if (o.period === '本月') start.setDate(1);
  else {
    const n = Number(o.period === '近N天' ? o.days : o.period.slice(1, -1));
    if (!Number.isInteger(n) || n < 1 || n > 3650) return ['', ''];
    start.setDate(start.getDate() - n + 1);
  }
  return [ymd(start), ymd(now)];
}
export function resolveOptions(input, now = new Date()) {
  const o = {};
  for (const k in defaults) {
    const v = input?.[k] ?? defaults[k];
    if (typeof v !== typeof defaults[k] || (typeof v === 'string' && v.length > 512))
      invalid('调研条件格式不正确');
    o[k] = typeof v === 'string' ? v.trim() : v;
  }
  if (input?.route !== undefined) {
    if (!['mobile','web'].includes(input.route)) invalid('请选择手机 App 或电脑网页。');
    o.route=input.route;
  }
  if (!o.direction || o.direction.length > 100 || /[\r\n]/.test(o.direction))
    invalid('请填写调研方向，最多 100 字。');
  if (!/^\d+$/.test(o.quantity) || !Number.isSafeInteger(+o.quantity) || +o.quantity < 1)
    invalid('请填写调研数量，使用正整数。');
  if (
    !typeNames.includes(o.kind) ||
    !Array.isArray(o.extra) ||
    o.extra.some((k) => !typeNames.includes(k))
  )
    invalid('请选择有效的调研类型。');
  o.extra = distinct(o.extra).filter((k) => k !== o.kind);
  if (
    !Object.hasOwn(marketPresets, o.scope) ||
    !scenes.includes(o.scene) ||
    !languages.includes(o.language) ||
    !Array.isArray(o.platforms) ||
    o.platforms.some((x) => !channels.includes(x)) ||
    !['本月', '近7天', '近30天', '近N天', '自定义'].includes(o.period)
  )
    invalid('请核对调研条件。');
  o.platforms = distinct(o.platforms);
  const markets = scopeOf(o);
  if (!markets.length || markets.some((m) => !validMarket(m))) invalid('请用顿号或逗号分隔市场名称。');
  const [start, end] = dateRange(o, now);
  if (
    [start, end].some((s) => !/^\d{4}-\d\d-\d\d$/.test(s) || ymd(new Date(s + 'T12:00:00')) !== s) ||
    start > end ||
    end > ymd(now)
  )
    invalid('请核对起止日期或最近天数，结束日期不能晚于今天。');
  const direction = o.direction;
  const track = /美妆|妆|腮红|唇|眼影|眉笔|口红|睫毛|粉底|makeup/i.test(direction)
    ? '美妆'
    : /设计|拼图|模板|排版/.test(direction)
      ? '设计'
      : /热点|热梗|挑战|事件|热搜/.test(direction)
        ? '网络热点'
        : '自定义';
  return { options: o, track, direction, scene: o.scene, markets, start, end, goal: +o.quantity };
}
export const validMarket = (m) =>
  typeof m === 'string' &&
  /^[\p{L}][\p{L}\p{M} .·-]{0,39}$/u.test(m) &&
  !['全部市场', '国内', '海外', '全球'].includes(m);
