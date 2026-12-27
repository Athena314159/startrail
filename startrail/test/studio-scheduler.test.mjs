import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { studio } from '../src/core/studio.js';

function scenario(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'startrail-queue-'));
  const original = process.env.STARTRAIL_ACCOUNT_CENTER;
  process.env.STARTRAIL_ACCOUNT_CENTER = '1';
  t.after(() => {
    if (original == null) delete process.env.STARTRAIL_ACCOUNT_CENTER;
    else process.env.STARTRAIL_ACCOUNT_CENTER = original;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let db = studio(dir, {
    type: 'new',
    rev: 0,
    options: {
      direction: '美妆',
      quantity: '1',
      market: '日本',
      platforms: ['Instagram', 'TikTok'],
      ...options,
    },
  });
  const run = (action, proposal) =>
    (db = studio(dir, { project: db.p.id, rev: db.rev, ...action }, proposal));
  function batch(data) {
    const { id: jobId, query } = db.plan.next;
    return run({ type: 'import', batch: { jobId, query, posts: [], ...data } });
  }
  return {
    dir,
    run,
    batch,
    get db() {
      return db;
    },
    block: () => batch({ status: 'blocked', reason: '验证码是 123456789' }),
    chat: (text) => run({ type: 'chat', text }),
    resume: (platform) => run({ type: 'account.resume', platform }),
  };
}

test('验证仅阻塞该平台，重启后仍能优先收回在途回执并按原游标恢复', (t) => {
  const c = scenario(t);
  assert.match(c.db.brief, /「Instagram」专用窗口/);
  assert.doesNotMatch(c.db.brief, /钥匙串填充/);
  const ig = c.batch({ cursor: 'page2' }).plan.next;
  assert.equal(ig.platform, 'Instagram');
  const other = c.block();
  assert.deepEqual(other.p.authPending, ['Instagram']);
  assert.equal(other.plan.next.platform, 'TikTok');
  assert.equal(other.plan.rounds, 1);
  assert.match(other.brief, /「TikTok」专用窗口/);
  assert.throws(() => c.chat('123456'), /验证码/);
  assert.doesNotMatch(
    fs.readFileSync(path.join(c.dir, 'studio.json'), 'utf8'),
    /123456789/,
  );
  const back = c.resume('Instagram');
  assert.deepEqual(back.plan.next, other.plan.next);
  assert.deepEqual(c.resume('Instagram'), back);
  assert.deepEqual(studio(c.dir).plan.next, other.plan.next);
  const next = c.batch({ done: true }).plan.next;
  assert.deepEqual(
    [next.platform, next.cursor, next.query],
    ['Instagram', 'page2', ig.query],
  );
  assert.equal(c.batch({ done: true }).p.authCheckpoints.length, 0);
});

test('同一平台跨市场等待，全部等待时暂停，恢复一个平台不释放其他平台', (t) => {
  const c = scenario(t, { market: '日本、韩国' });
  const next = c.block();
  assert.ok(next.plan.coverage.every((row) => row.platform === 'TikTok'));
  const paused = c.block();
  assert.equal(paused.plan.next, null);
  assert.equal(paused.p.pauseReason, 'auth');
  assert.equal(c.chat('继续').plan.status, 'paused');
  assert.deepEqual(c.resume('YouTube').p.authPending, ['Instagram', 'TikTok']);
  assert.equal(c.resume('TikTok').plan.next.platform, 'TikTok');
  assert.deepEqual(c.db.p.authPending, ['Instagram']);
  assert.equal(c.db.plan.rounds, 0);
});

test('验证完成不可解除额度暂停或用户暂停，旧的受阻回执不能再次导入', (t) => {
  const c = scenario(t, { platforms: ['Instagram'] });
  const stale = c.db.plan.next;
  c.block();
  c.chat('暂停');
  assert.equal(c.resume('Instagram').plan.status, 'paused');
  const retry = c.chat('继续').plan.next;
  assert.notEqual(retry.ticket, stale.ticket);
  assert.throws(
    () => c.batch({ jobId: stale.id, status: 'blocked' }),
    /旧轮次/,
  );
  c.block();
  c.chat('额度用尽');
  assert.equal(c.resume('Instagram').plan.status, 'quota');
  assert.equal(c.chat('额度已恢复').plan.next.query, stale.query);
});

test('其余平台达标即停止，恢复账号不会继续补量或改写已确认批次', (t) => {
  const c = scenario(t, { kind: '案例收集' });
  c.block();
  const result = c.batch({
    done: true,
    posts: [
      {
        trend: '冬日腮红',
        author: '样本',
        work: '作品',
        market: '日本',
        platform: 'TikTok',
        url: 'https://www.tiktok.com/example',
        images: ['https://example.org/test.jpg'],
        date: c.db.p.end,
        checked: true,
        repost: false,
      },
    ],
  });
  assert.equal(result.plan.status, 'complete');
  const locked = c.chat('确认这批');
  const restored = c.resume('Instagram');
  assert.equal(restored.plan.status, 'locked');
  assert.deepEqual(restored.p.versions, locked.p.versions);
  assert.equal(restored.plan.next, null);
});

test('其余平台耗尽后仍显示待验证，不误报所有渠道查完', (t) => {
  const c = scenario(t, { direction: '自定义词' });
  c.block();
  assert.equal(c.batch({ done: true }).p.pauseReason, 'auth');
  assert.equal(c.resume('Instagram').plan.next.platform, 'Instagram');
  assert.equal(c.batch({ done: true }).plan.status, 'exhausted');
});

test('未识别官网状态时允许从右侧指定平台重试，保留在途单和额度暂停', t=>{
  const c=scenario(t);
  const first=c.db.plan.next;
  const other=c.block().plan.next;
  assert.deepEqual(c.chat('重试 instagram').plan.next,other);
  assert.equal(c.batch({done:true}).plan.next.query,first.query);
  c.block();
  c.chat('额度用尽');
  assert.equal(c.chat('重试 Instagram').plan.status,'quota');
});

test('官网访问失败保留断点，切换后按平台重试，避免误报为验证',t=>{
 const c=scenario(t);
 const next=c.batch({status:'blocked',unavailable:true});
 assert.deepEqual(next.p.unavailable,['Instagram']);
 assert.equal(next.plan.next.platform,'TikTok');
 assert.match(next.p.chat.at(-1).text,/无法访问/);
 assert.deepEqual(c.chat('重试 Instagram').p.unavailable,[]);
});
