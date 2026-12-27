import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { studio } from '../src/core/studio.js';
import { infer, defaults, resolveOptions, artCount } from '../src/core/research-options.js';
import { audit, draft } from '../src/ui/reports.js';

function session(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'research-ui-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let db = studio(dir);
  return (type, data = {}) => (db = studio(dir, { type, project: db.p?.id, rev: db.rev, ...data }));
}
const opt = { direction: '运动饮料包装', quantity: '1', market: '泰国、日本', platforms: ['TikTok'] };
const post = (date, i) => ({
  trend: '玻璃瓶',
  author: '用户' + i,
  work: '作品' + i,
  date,
  market: '泰国',
  platform: 'TikTok',
  checked: true,
  repost: false,
  url: 'https://www.tiktok.com/@abc/video/' + i,
  images: ['https://example.org/1.jpg'],
  findings: { 竞品对比: '瓶身易握', 用户洞察: '更喜欢轻便包装', 案例收集: '透明标签' },
});
test('调研方向、范围、相对日期及输入校验', () => {
  const now = new Date('2026-02-01T12:00:00');
  const base = { ...opt, market: '', period: '近7天' };
  for (const [scope, count] of [
    ['国内', 1],
    ['海外', 4],
    ['全球', 5],
  ]) {
    const p = resolveOptions({ ...base, scope }, now);
    assert.equal(p.markets.length, count);
    assert.equal(p.markets.includes('中国'), scope !== '海外');
    assert.equal(p.start, '2026-01-26');
  }
  assert.deepEqual(resolveOptions({ ...opt, market: '泰国, 日本、泰国' }).markets, ['泰国', '日本']);
  assert.throws(() => resolveOptions({ ...opt, kind: '市场扫描' }));
  assert.throws(() => resolveOptions({ ...opt, quantity: '0' }));
  assert.throws(() =>
    resolveOptions({ ...opt, period: '自定义', from: '2026-02-29', to: '2026-02-28' }),
  );
  assert.equal(
    resolveOptions({ ...opt, period: '自定义', from: '2025-09-10', to: '2025-10-12' }).start,
    '2025-09-10',
  );
});
test('对话解析主类型，附加任务和制作数量分开', () => {
  const s = '帮我搜索这个月最新的50个美妆热点趋势给我做竞品调研报告，给美术做 8 款';
  const o = infer(s);
  assert.equal(o.quantity, '50');
  assert.equal(o.kind, '趋势发现');
  assert.deepEqual(o.extra, ['竞品对比']);
  assert.equal(artCount(s), 8);
  assert.equal(infer('给美术做 5 款').quantity, undefined);
  assert.equal(infer('近7天海外十字绣用户反馈 10 个痛点').scope, '海外');
});
test('自填方向进入检索单，预设只保存配置', (t) => {
  const run = session(t),
    options = { ...opt, extra: ['竞品对比'], language: '英语' };
  const presets = run('preset.save', { options, name: '包装' }).presets;
  assert.equal(presets.length, 1);
  assert.deepEqual(presets[0].options, { ...defaults, ...options });
  const { plan, brief } = run('new', { options: presets[0].options });
  assert.equal(plan.next.market, '泰国');
  assert.match(plan.next.query, /运动饮料包装/);
  assert.deepEqual([...new Set(plan.coverage.map((x) => x.platform))], ['TikTok']);
  assert.match(brief, /英语/);
  assert.match(brief, /附加任务 竞品对比/);
  assert.equal(run('preset.delete', { name: '包装' }).presets.length, 0);
});
for (const [kind, required] of [
  ['竞品对比', 1],
  ['案例收集', 1],
  ['用户洞察', 2],
  ['趋势发现', 3],
]) {
  test(kind + '按主类型计数，附加任务不能替代原始证据', (t) => {
    const run = session(t);
    const { p } = run('new', {
      options: { ...opt, kind, extra: ['用户洞察', '竞品对比'] },
      text: '给美术做 1 款',
    });
    const batch = (posts) => run('import', { batch: { posts, query: '包装' } });
    const first = batch(Array.from({ length: required - 1 }, (_, i) => post(p.end, i)));
    assert.equal(first.plan.remaining, 1);
    const final = batch([{ ...post(p.end, required), signal: '点赞 20' }]);
    assert.equal(final.plan.remaining, 0);
    const locked = run('chat', { text: '确认这批' }).p;
    const v = locked.versions[0];
    assert.equal(v.count, 1);
    assert.deepEqual(audit(locked, v), []);
    const doc = draft(locked, v, '竞品调研', 0);
    assert.ok(doc.includes('主任务 · ' + kind));
    assert.match(doc, /附加任务 ·/);
    assert.match(doc, /瓶身易握/);
    assert.match(doc, /更喜欢轻便包装/);
    assert.ok(!doc.includes('附加任务 · ' + kind));
  });
}
