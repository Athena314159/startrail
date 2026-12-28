import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExecution } from '../desktop/electron/execution.mjs';
import { createDispatch, mobileOrder } from '../desktop/electron/dispatch.mjs';
const ticket = '0123456abc';
const project = 'p1';
function fixture(t, state = 'submitted', count = 5) {
  const dir = mkdtempSync(join(tmpdir(), 'st-send-'));
  const lock = createExecution(dir);
  t.after(() => {
    lock.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = {
    p: { id: project, notes: ['内部信息'] },
    plan: {
      status: 'ready',
      next: { ticket, route: 'mobile', platform: '小红书', market: '中国', query: '通勤底妆' },
    },
  };
  const calls = [];
  const dispatch = createDispatch(
    lock,
    () => db,
    async (s) => {
      calls.push(s);
      if (s === 'changeCount') return { state: 'count', count };
      if (state === 'timeout') throw Error();
      return { state, count: 4 };
    },
    {
      readText: () => {
        calls.push('clipboard');
        return '轻薄底妆 http://xhslink.com/o/123456?ref=priv';
      },
    },
  );
  return { lock, db, calls, dispatch, send: () => dispatch.send(project, ticket, true) };
}
test('仅从本轮项目生成单条小红书指令，不外发内部备注', async (t) => {
  const { db, dispatch, calls, send } = fixture(t);
  assert.equal(await dispatch.send(project, ticket, false), 'blocked');
  assert.equal(await dispatch.send('wrong', ticket, true), 'blocked');
  assert.equal(mobileOrder(db, 'abc'), null);
  db.p.paused = true;
  assert.equal(await send(), 'blocked');
  db.p.paused = false;
  db.plan.next.route = 'web';
  assert.equal(await send(), 'blocked');
  db.plan.next.route = 'mobile';
  assert.deepEqual(await Promise.all([send(), send()]), ['submitted', 'occupied']);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /通勤底妆/);
  assert.ok(calls[0].includes(ticket) && !calls[0].includes('内部信息'));
});
test('只有明确未发送才释放，超时与未知投递保留占用', async (t) => {
  for (const state of [
    'draft',
    'permission',
    'focus',
    'instance',
    'busy',
    'mirror',
    'missing',
    'timeout',
    'uncertain',
    'unknown',
  ]) {
    const { lock, send } = fixture(t, state);
    await send();
    assert.equal(!!lock.status(), ['timeout', 'uncertain', 'unknown'].includes(state));
  }
});
test('仅允许本轮在两分钟内匹配一次分享内容，去除追踪参数', async (t) => {
  const { dispatch, send, calls } = fixture(t);
  await send();
  assert.equal(await dispatch.share('wrong', '轻薄底妆'), null);
  assert.equal(await dispatch.share(ticket, '轻薄底妆'), 'https://xhslink.com/o/123456');
  assert.equal(await dispatch.share(ticket, '轻薄底妆'), null);
  assert.equal(calls.filter((x) => x === 'clipboard').length, 1);
});
test('剪贴板未变化或已过期时不读任何内容', async (t) => {
  const clock = t.mock.method(Date, 'now', () => 123);
  for (const count of [4, 5]) {
    const { dispatch, send, calls } = fixture(t, 'submitted', count);
    await send();
    if (count === 5) clock.mock.mockImplementation(() => 130000);
    assert.equal(await dispatch.share(ticket, '轻薄底妆'), null);
    assert.ok(!calls.includes('clipboard'));
  }
});
