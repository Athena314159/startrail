import { primary, policy } from './research-types.js';

// Keep locale columns independent of the order in which markets get searched.
const locales = ['日本', '中国', '美国', '韩国', '巴西'];
const languageMarkets = {
  中文: '中国',
  英语: '美国',
  日语: '日本',
  韩语: '韩国',
  葡萄牙语: '巴西',
};
const skills = {
  美妆: {
    focus: '按妆效、颜色、质地和位置区分同款，核对独立作者的模仿。',
    freshness: '对照最早作品与本期独立复刻时间，区分新妆效和旧妆回潮。',
    topic: ['メイク', '美妆', 'makeup', '메이크업', 'maquiagem'],
    trend: [
      'トレンドメイク',
      '流行妆容',
      'makeup trends',
      '메이크업 트렌드',
      'tendências de maquiagem',
    ],
    expand: ['再現メイク', '仿妆教程', 'makeup tutorial', '커버 메이크업', 'tutorial de maquiagem'],
    reason: '用复刻教程核查独立模仿',
  },
  设计: {
    focus: '比较构图、层次、裁切及装饰关系，区分换图复用和结构创新。',
    freshness: '对照模板首次发布与本期改版日期，旧模板换图不算新结构。',
    topic: ['デザイン', '设计', 'design', '디자인', 'design'],
    trend: [
      'デザイントレンド',
      '设计趋势',
      'design trends',
      '디자인 트렌드',
      'tendências de design',
    ],
    expand: [
      'レイアウト事例',
      '排版案例',
      'layout examples',
      '레이아웃 사례',
      'exemplos de layout',
    ],
    reason: '用排版实例核查结构变化',
  },
  网络热点: {
    focus: '追溯原始事件与传播链，区分同源搬运和独立二创。',
    freshness: '分别核实事件发生、首发及本期再次传播时间，勿将旧闻标为新事件。',
    topic: ['話題', '网络热点', 'viral', '화제', 'viral'],
    trend: ['話題の動画', '热门话题', 'viral trends', '인기 급상승', 'tendências virais'],
    expand: ['元ネタ', '原始出处', 'original post', '원본', 'post original'],
    reason: '追溯原始事件和首发来源',
  },
  自定义: {
    focus: '按调研方向提取可辨认的主题特征，核查独立作者。',
    freshness: '核查原始来源及本期发布日期。',
  },
};
const taskWords = {
  竞品对比: ['商品比較', '竞品对比', 'product comparison', '제품 비교', 'comparação de produtos'],
  案例收集: ['事例', '案例收集', 'examples', '사례', 'exemplos'],
  用户洞察: ['口コミ', '用户洞察', 'user feedback', '사용 후기', 'opiniões de usuários'],
};
const lipTerms = ['リップ', '唇妆', 'lip looks', '립 메이크업', 'maquiagem labial'];
const originalModifiers = [
  [/眼妆|眼影/, ['アイメイク', '眼妆', 'eye makeup', '아이 메이크업', 'maquiagem dos olhos']],
  [/腮红/, ['チーク', '腮红', 'blush', '블러셔', 'blush']],
  [/唇/, lipTerms],
  [/创意/, ['個性派', '创意', 'creative', '창의적인', 'criativa']],
  [/节日/, ['ホリデー', '节日', 'holiday', '홀리데이', 'festiva']],
  [/拼图/, ['コラージュ', '拼图', 'collage', '콜라주', 'colagem']],
  [/模板/, ['テンプレート', '模板', 'template', '템플릿', 'modelo']],
  [/挑战/, ['チャレンジ', '挑战', 'challenge', '챌린지', 'desafio']],
];
const modifiers = [
  ...originalModifiers,
  [/口红/, lipTerms],
  [/通勤/, ['通勤', '通勤', 'office', '출근', 'trabalho']],
  [/日常/, ['日常', '日常', 'everyday', '데일리', 'dia a dia']],
  [/排版/, ['レイアウト', '排版', 'layout', '레이아웃', 'layout']],
  [/热梗/, ['ミーム', '热梗', 'meme', '밈', 'meme']],
];
export const clean = (s) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const join = (...words) => clean([...new Set(words.filter(Boolean))].join(' '));

export function skillQueries(p, market, gaps = []) {
  const name = p.track;
  const skill = skills[name] || skills.自定义;
  const col = locales.indexOf(languageMarkets[p.options?.language] || market);
  const kind = primary(p);
  const topic = skill.topic?.[col];
  const trend = skill.trend?.[col];
  const task = taskWords[kind]?.[col] || (kind === '趋势发现' ? '' : policy(p).term);
  const text = p.direction || p.prompt;
  const match = (text, rules = modifiers) =>
    rules
      .filter(([re]) => re.test(text))
      .map(([, words]) => words[col])
      .filter(Boolean);
  const terms = match(text);
  // Preserve brands, uncommon modifiers and free-form subjects verbatim.
  let remainder = p.direction || '';
  if (topic) {
    for (const [pattern] of modifiers) remainder = remainder.replace(pattern, ' ');
    remainder = remainder.replace(/美妆|妆容|设计|网络热点|趋势|热点/g, ' ').trim();
  }
  const detail = [...terms, ...match(p.scene), remainder];
  const base = kind === '趋势发现' ? trend : topic;
  const history = p.history.filter((h) => h.market === market);
  const initial = join(base, ...detail, task) || clean(text);
  // Retain the original spelling across platforms for projects started with
  // an earlier planner, including completed pages which must not run again.
  const old = join(
    kind === '趋势发现' ? trend : null,
    ...match(text, originalModifiers),
    p.direction,
    kind === '趋势发现' ? null : col === 1 ? kind : policy(p).term,
  );
  const seed = history.find((h) => h.jobId)?.query === old ? old : initial;
  const queries = new Map();
  function add(query, reason) {
    if (query && !queries.has(query)) queries.set(query, reason);
  }
  const agent=p.ideas?.find(i=>i.market===market && i.notes===p.notes.length);
  if(agent) {
    for (const term of agent.queries) add(term,agent.reason);
  }
  for (const note of [...p.notes].reverse()) {
    const additions = match(note);
    if (/^多看/.test(note) && !additions.length) continue;
    add(join(seed, ...(additions.length ? additions : [note])), '按本轮反馈调整关键词');
  }
  add(seed, '按调研方向与主任务检索' + market + '社媒');
  for (const page of history)
    for (const lead of page.leads || []) add(clean(lead), '沿本市场原帖线索回查');
  // Preserve the active page and explicit leads. Try to complete the nearest
  // evidence gaps before expanding to a more general topic.
  for (const gap of gaps.filter(g => g.markets.includes(market) && g.missing.length).slice(0,3)) {
    add(clean(gap.name), '补查 ' + gap.id + '，还缺 ' + gap.missing.join('、'));
  }
  if (p.options && skill.expand?.[col]) {
    add(join(topic, ...detail, skill.expand[col], task), skill.reason);
  }
  return {
    skill: { name, agent, focus: skill.focus, freshness: skill.freshness, terms: [...queries.keys()] },
    queries,
  };
}
