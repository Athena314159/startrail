import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOptions } from '../src/core/research-options.js';
import { brief, researchPlan, finishBatch } from '../src/core/studio-plan.js';

const project = (options = {}) => ({
  id: 'p',
  notes: [],
  trends: [],
  history: [],
  focus: [],
  chat: [],
  prompt: '近30天日本美妆10个趋势，竞品对比和用户洞察',
  ...resolveOptions(
    {
      direction: '美妆',
      quantity: '10',
      market: '日本',
      period: '近30天',
      extra: ['竞品对比', '用户洞察'],
      ...options,
    },
    new Date('2026-05-31T12:00:00'),
  ),
});
const plan = (p) => researchPlan(p, { projects: [] });
function page(p, data = {}) {
  const job = plan(p).next;
  finishBatch(p, { query: job.query, ...data }, job, 0);
}

test('日本美妆按近 30 天生成本地检索词，主附任务共用证据', () => {
  const p = project();
  const result = plan(p);
  assert.deepEqual([p.start, p.end, result.remaining], ['2026-05-02', '2026-05-31', 10]);
  assert.equal(result.next.query, 'トレンドメイク');
  assert.equal(result.next.platform, 'Instagram');
  assert.match(result.skill.terms[1], /再現メイク/);
  const text = brief(p, result);
  assert.match(text, /附加任务 竞品对比/);
  assert.match(text, /附加任务 用户洞察/);
  assert.match(text, /禁止启用额外付费/);
  assert.match(text, /本期独立复刻时间/);
  assert.deepEqual(Object.keys(JSON.parse(text.split('\n').at(-1)).posts[0].findings), [
    '趋势发现',
    '竞品对比',
    '用户洞察',
  ]);
});
test('三套方向分别扩展主任务词，自填方向保留品牌，显式语言优先', () => {
  for (const [direction, kind, first, expanded] of [
    ['NARS 眼妆', '竞品对比', /アイメイク nars 商品比較/, /再現メイク/],
    ['拼图设计', '案例收集', /コラージュ 事例/, /レイアウト事例/],
    ['网络热点', '用户洞察', /話題 口コミ/, /元ネタ/],
  ]) {
    const p = project({ direction, kind, platforms: ['X'] });
    assert.match(plan(p).next.query, first);
    page(p, { done: true });
    assert.match(plan(p).next.query, expanded);
  }
  assert.match(plan(project({ language: '英语' })).next.query, /makeup trends/);
  assert.match(plan(project({ direction: '运动饮料包装' })).next.query, /运动饮料包装/);
});
test('同市场原帖线索去重并先于规则扩展，循环游标不会重查，最终耗尽', () => {
  const p = project({ platforms: ['Instagram'] });
  page(p, { leads: ['トレンドメイク', ' NEW  Look ', 'ＮＥＷ look'], cursor: 'A' });
  page(p, { leads: ['new LOOK'], cursor: 'B' });
  page(p, { cursor: 'A' });
  assert.deepEqual(
    p.history.map((h) => h.leads),
    [['new look'], [], []],
  );
  assert.equal(plan(p).next.query, 'new look');
  assert.match(plan(p).next.reason, /线索/);
  page(p, { done: true });
  assert.match(plan(p).next.query, /再現メイク/);
  page(p, { done: true });
  assert.equal(plan(p).status, 'exhausted');
});
test('多市场额度恢复优先续原平台，旧版混合语言游标仍有效', () => {
  const p = project({ market: '日本、美国' });
  page(p, { status: 'quota', cursor: 'saved' });
  assert.equal(plan(p).status, 'quota');
  assert.equal(plan(p).next, null);
  p.paused = false;
  const next = plan(p).next;
  assert.deepEqual([next.market, next.platform, next.cursor], ['日本', 'Instagram', 'saved']);
  p.history[0].query = 'トレンドメイク 美妆';
  assert.equal(plan(p).next.query, 'トレンドメイク 美妆');
  assert.equal(plan(p).next.cursor, 'saved');
});
