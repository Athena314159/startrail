import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { studio } from '../src/core/studio.js';
import { planInput, normalizeProposal } from '../src/core/studio-codex.js';
import { parseHandoff } from '../frontend/api.js';
import { createApp } from '../src/server/app.js';

function setup(t) {
  const dir = fs.mkdtempSync(os.tmpdir() + '/p1-tests-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let s = studio(dir, { type: 'new', text: '日本 3 个美妆趋势', rev: 0 });
  function act(action, prop) {
    s = studio(dir, { project: s.p.id, rev: s.rev, ...action }, prop);
    return s;
  }
  return {
    dir,
    get state() {
      return s;
    },
    act,
    async receive(msg) {
      return act(await parseHandoff('星迹-' + s.plan.next.ticket + ' ' + msg, s.plan.next));
    },
    batch(data) {
      return act({
        type: 'import',
        batch: { query: s.plan.next.query, jobId: s.plan.next.id, posts: [], ...data },
      });
    },
  };
}
const idea = {
  reason: '查找独立作者的复刻',
  check: '核对是否集中投放',
  queries: ['粉色眼线', '粉色眼线', 'https://example.org'],
};
test('规划只接受去重短词，禁止修改数量和市场，执行中游标优先', (t) => {
  const c = setup(t);
  const s = c.batch({ cursor: 'page2' });
  const input = planInput(s.p, s.plan);
  const proposal = normalizeProposal({ ...idea, market: '美国', goal: 99 }, input);
  assert.deepEqual(proposal.queries, ['粉色眼线']);
  assert.equal(proposal.market, '日本');
  assert.throws(() => normalizeProposal({ ...idea, queries: input.existing }, input), /没有新增/);
  assert.throws(() => c.act({ type: 'agent.plan', proposal }), /不支持/);
  const next = c.act({ type: 'agent.plan' }, proposal);
  assert.equal(next.plan.next.cursor, 'page2');
  assert.equal(next.p.goal, 3);
  assert.equal(c.batch({ done: true }).plan.next.query, '粉色眼线');
  assert.equal(c.act({ type: 'chat', text: '暂停' }).plan.next, null);
  assert.throws(() => planInput(c.state.p, c.state.plan), /不需要/);
});
test('受阻、额度与短回执保留断点，错误编号和错误平台不写入', async (t) => {
  const c = setup(t);
  const first = c.batch({ cursor: 'jp2' }).plan.next;
  await assert.rejects(parseHandoff('星迹-1111111111 受阻 登录', first), /当前轮次/);
  await assert.rejects(c.receive('线索 https://x.com/unrelated'), /平台/);
  const paused = await c.receive('受阻 需要登录');
  assert.equal(paused.p.pauseReason, 'blocked');
  assert.equal(paused.plan.rounds, 1);
  assert.equal(paused.plan.next, null);
  assert.equal(c.act({ type: 'chat', text: '继续' }).plan.next.cursor, 'jp2');
  assert.equal((await c.receive('额度用尽')).plan.status, 'quota');
  assert.equal(c.act({ type: 'chat', text: '继续' }).plan.next.cursor, 'jp2');
});
test('待核线索只保留一份，完整证据导入后消除待核线索', async (t) => {
  const c = setup(t);
  const { ticket } = c.state.plan.next;
  const url = 'https://instagram.com/p/abc';
  const lead = await c.receive('线索 ' + url + '?ref=test 眼线');
  assert.equal(lead.p.clues[0].url, url);
  assert.equal(lead.plan.rounds, 0);
  assert.equal(lead.plan.remaining, 3);
  assert.notEqual(lead.plan.next.ticket, ticket);
  await assert.rejects(c.receive('线索 ' + url), /已记录/);
  const post = {
    market: '日本',
    platform: 'Instagram',
    trend: '眼线',
    date: lead.p.end,
    author: 'a',
    work: 'w',
    url,
    images: ['https://example.invalid/test'],
  };
  assert.equal(c.batch({ posts: [post], done: true }).p.clues.length, 0);
});
test('受阻平台可暂时跳过，恢复后原游标保留，额度暂停禁止绕过', async (t) => {
  const c = setup(t);
  c.batch({ cursor: 'IG2' });
  await c.receive('受阻 平台要求登录');
  const skip = c.act({ type: 'chat', text: '换个平台' });
  assert.equal(skip.plan.next.platform, 'TikTok');
  assert.equal(skip.plan.rounds, 1);
  assert.ok(!skip.plan.coverage.some((x) => x.platform === 'Instagram'));
  const restored = c.act({ type: 'chat', text: '恢复受阻平台' });
  assert.equal(restored.plan.next.cursor, 'IG2');
  await c.receive('额度用尽');
  assert.equal(c.act({ type: 'chat', text: '换个平台' }).plan.status, 'quota');
});
async function local(t, c, codexPlan) {
  const runtime = {
    service: {},
    dataDir: c.dir,
    localOrigin: () => 'http://127.0.0.1:' + app.address().port,
    codexPlan,
  };
  const app = createApp(runtime);
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  t.after(() => app.close());
  const url = runtime.localOrigin() + '/api/studio/plan';
  return (origin = runtime.localOrigin()) =>
    fetch(url, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ project: c.state.p.id, rev: c.state.rev }),
    });
}
test('规划端点拒绝外站、重复请求，过期返回不覆盖正在编辑的项目', async (t) => {
  const c = setup(t);
  const entered = Promise.withResolvers(),
    result = Promise.withResolvers();
  const post = await local(t, c, async (input) => {
    entered.resolve(input);
    return result.promise;
  });
  assert.equal((await post('https://example.invalid')).status, 403);
  const job = post();
  const input = await entered.promise;
  assert.equal((await post()).status, 409);
  c.act({ type: 'chat', text: '更偏向眼妆' });
  result.resolve(normalizeProposal(idea, input));
  assert.equal((await job).status, 409);
  assert.equal(studio(c.dir).p.ideas, undefined);
});
test('规划结果跨会话保存，额度用尽停止且不重复请求', async (t) => {
  const c = setup(t);
  let calls = 0;
  const post = await local(t, c, async (input) => {
    if (++calls === 1) return normalizeProposal(idea, input);
    throw Object.assign(new Error('额度用尽'), { status: 429 });
  });
  assert.equal((await post()).status, 200);
  assert.equal(studio(c.dir).plan.next.query, '粉色眼线');

  assert.equal(studio(c.dir).plan.skill.agent.check, idea.check);
  const d = setup(t);
  const quota = await local(t, d, async () => {
    calls++;
    throw Object.assign(new Error('额度用尽'), { status: 429 });
  });
  const paused = await (await quota()).json();
  assert.equal(paused.plan.status, 'quota');
  assert.equal(paused.plan.next, null);
  assert.equal(paused.p.history.length, 0);
  assert.equal(calls, 2);
});
test('只向 YouTube 公开端点核对标题和频道，线索不变成入选', async (t) => {
  const { checkVideo, videoID } = await import('../src/core/studio-youtube.js');
  const c = setup(t);
  const url = 'https://youtu.be/abcdefghijk?test=true';
  const s = c.act({
    type: 'new',
    text: '日本美妆 3 个趋势',
    options: { direction: '美妆', quantity: '3', market: '日本', platforms: ['YouTube'] },
  });
  assert.equal(s.plan.next.platform, 'YouTube');
  const lead = await c.receive('线索 ' + url + ' 视频');
  const canonical = lead.p.clues[0].url;
  assert.equal(canonical, 'https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(videoID('https://www.youtube.com.evil.invalid/watch?v=abcdefghijk'), null);
  const meta = await checkVideo(canonical, async (endpoint) => {
    assert.equal(endpoint.origin, 'https://www.youtube.com');
    assert.equal(endpoint.searchParams.get('url'), canonical);
    return {
      ok: true,
      json: async () => ({
        title: '妆效盘点',
        author_name: '频道',
        thumbnail_url: 'https://example.invalid/cover',
      }),
    };
  });
  assert.equal(meta.cover, undefined);
  const result = c.act({ type: 'clue.verify', url: canonical }, meta);
  assert.equal(result.plan.remaining, 3);
  assert.deepEqual(planInput(result.p, result.plan).publicTitles, ['妆效盘点']);
  assert.equal(result.p.trends.length, 0);
  assert.throws(() => c.act({ type: 'clue.verify', url: canonical, meta }), /不支持/);
});
