// Both admission and the pre-publication audit use the same evidence threshold.
export const types = {
  趋势发现: {
    unit: '趋势',
    group: '同一趋势的不同原帖归在一起',
    rule: '3 位原创作者、3 件作品及 1 个热度信号',
    authors: 3,
    signal: true,
    task: '核查传播轨迹、独立模仿和反例',
    term: 'trends',
  },
  竞品对比: {
    unit: '竞品',
    group: '同一品牌的同一产品统一命名，多帖只算一个竞品',
    rule: '至少 1 篇可核验的原创产品证据',
    authors: 1,
    task: '记录竞品名称、功能入口和实际差异，版本未知请标注',
    term: 'product comparison',
  },
  案例收集: {
    unit: '案例',
    group: '同款作品的不同发布归为一个案例',
    rule: '至少 1 件可溯源的原创作品',
    authors: 1,
    task: '记录可复用的做法、适用场景和限制',
    term: 'examples',
  },
  用户洞察: {
    unit: '需求主题',
    group: '同一需求或痛点归为一个主题，保留多位用户的独立反馈',
    rule: '至少 2 位独立用户、2 条原创反馈',
    authors: 2,
    task: '记录用户场景、需求、痛点与反例，省略个人身份信息',
    term: 'user feedback',
  },
};
export const typeNames = Object.keys(types);
export const primary = (p) => p?.options?.kind || '趋势发现';
export const policy = (p) => types[primary(p)];
export function qualifies(p, authors, works, hasSignal) {
  const rule = policy(p);
  return authors >= rule.authors && works >= rule.authors && (!rule.signal || hasSignal);
}
