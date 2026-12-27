import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { studio } from '../src/core/studio.js';
import { defaults, infer } from '../src/core/research-options.js';
import { createApp } from '../src/server/app.js';

const question = '帮我调研近30天日本市场最新的10个美妆趋势，附加竞品对比和用户洞察';
function project(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'startrail-p0-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let state = studio(dir, {
    rev: 0,
    type: 'new',
    text: question,
    options: { ...defaults, ...infer(question), ...options },
  });
  function run(type, data) {
    state = studio(dir, { type, rev: state.rev, project: state.p.id, ...data });
    return state;
  }
  return {
    start: state,
    chat: (text) => run('chat', { text }),
    batch: (posts, more = {}) => {
      const { id: jobId, query } = state.plan.next;
      return run('import', { batch: { jobId, query, posts, done: true, ...more } });
    },
  };
}
function sample(date, index, num) {
  return Array.from({ length: num }, (_, i) => ({
    trend: '候选' + index,
    work: 'w' + index + '-' + i,
    market: '日本',
    platform: 'Instagram',
    date,
    author: '作者' + i,
    signal: '赞 128',
    repost: i >= 3,
    checked: true,
    url: 'https://instagram.com/p/p0-' + index + '-' + i,
    images: ['https://example.invalid/p0-' + index + '-' + i + '.jpg'],
  }));
}
test('日本 10 个趋势，8 篇只计 1 项，原帖完整保留，核图可撤销，确认后锁定', (t) => {
  const c = project(t);
  const { p, plan } = c.start;
  assert.deepEqual(
    [p.goal, p.markets, p.track, p.options.extra],
    [10, ['日本'], '美妆', ['竞品对比', '用户洞察']],
  );
  assert.equal(plan.decision.action, 'assist');
  assert.equal(plan.next.query, 'トレンドメイク');
  const first = sample(p.end, 1, 8);
  const result = c.batch([...first, first[0]], { cursor: 'page2', done: false });
  assert.equal(result.p.trends.length, 1);
  assert.equal(result.p.trends[0].posts.length, 8);
  assert.equal(result.plan.remaining, 9);
  const rest = Array.from({ length: 9 }, (_, i) => sample(p.end, i + 2, 3)).flat();
  rest.at(-1).checked = false;
  const pending = c.batch(rest);
  assert.equal(pending.plan.remaining, 1);
  assert.deepEqual(pending.plan.gaps[0].unchecked, ['E-035']);
  assert.deepEqual(pending.plan.decision.targets, []);
  assert.equal(c.chat('已核图 E-035').plan.decision.action, 'confirm');
  assert.equal(c.chat('撤销核图 E-035').plan.remaining, 1);
  assert.equal(c.chat('已核图 E-035').plan.next, null);
  const locked = c.chat('确认这批');
  assert.equal(locked.plan.decision.action, 'draft');
  assert.equal(locked.p.versions[0].samples[0].posts.length, 8);
  assert.equal(c.chat('撤销核图 E-035').p.trends.at(-1).posts.at(-1).checked, true);
});
test('单市场只追查缺失原创证据，移除后停止追查，不把潜在项当入选', (t) => {
  const c = project(t, { platforms: ['Instagram'] });
  const pending = c.batch(sample(c.start.p.end, 1, 2));
  assert.match(pending.plan.next.reason, /补查 T-001/);
  assert.equal(pending.plan.next.query, '候选1');
  assert.deepEqual(pending.plan.decision.targets[0].missing, ['1 位原创作者', '1 件独立作品']);
  assert.equal(pending.plan.remaining, 10);
  assert.match(pending.brief, /同市场待补证据/);
  const removed = c.chat('移除 T-001');
  assert.equal(removed.plan.gaps.length, 0);
  assert.notEqual(removed.plan.next.query, '候选1');
  assert.equal(c.chat('恢复 T-001').plan.next.query, '候选1');
  assert.equal(c.batch(sample(c.start.p.end, 1, 3)).plan.remaining, 9);
});
test('图片对照只开放给本机同源桌面视图，拒绝外部来源及 URL', async (t) => {
  const runtime = { service: {}, localOrigin: () => 'http://127.0.0.1:' + app.address().port };
  const app = createApp(runtime);
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  t.after(() => app.close());
  const url = runtime.localOrigin() + '/api/studio/vision';
  const post = async (origin) =>
    (
      await fetch(url, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ images: ['https://example.invalid/a', 'file:///a'] }),
      })
    ).status;
  assert.equal(await post('https://example.invalid'), 403);
  assert.equal(await post(runtime.localOrigin()), 422);
  const origin = runtime.localOrigin();
  delete runtime.localOrigin;
  assert.equal(await post(origin), 403);
});
