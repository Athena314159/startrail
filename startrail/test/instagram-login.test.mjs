import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { studio } from '../src/core/studio.js';
import { instagramBlocked, looksLikeLogin } from '../src/core/studio-auth.js';
import { parseHandoff } from '../frontend/api.js';

function scenario(t, text = '日本美妆 10 个趋势') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-profile-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let db = studio(dir, { type: 'new', rev: 0, text });
  const act = (a) => (db = studio(dir, { project: db.p.id, rev: db.rev, ...a }));
  return {
    dir,
    act,
    get db() {
      return db;
    },
  };
}
test('Instagram 验证期间不保存登录信息，继续时保留原检索单和游标', async (t) => {
  const c = scenario(t);
  const plan = c.db.plan;
  assert.equal(plan.next.platform, 'Instagram');
  assert.match(c.db.brief, /钥匙串填充/);
  assert.match(c.db.brief, /不处理安全验证/);
  c.act({
    type: 'import',
    batch: { jobId: plan.next.id, query: plan.next.query, posts: [], cursor: 'ig-page2' },
  });
  const job = c.db.plan.next;
  const paused = c.act(await parseHandoff('星迹-' + job.ticket + ' 受阻 需要验证码 123456', job));
  assert.ok(instagramBlocked(paused.p));
  assert.equal(paused.brief, '');
  for (const text of ['123 456', '１２３４５６', '验证码是123456', '密码: example-test-only']) {
    assert.ok(looksLikeLogin(text));
    assert.throws(() => c.act({ type: 'chat', text }), /验证码/);
  }
  assert.doesNotMatch(
    fs.readFileSync(path.join(c.dir, 'studio.json'), 'utf8'),
    /123456|example-test-only/,
  );
  const resume = c.act({ type: 'chat', text: '继续' });
  assert.deepEqual(resume.plan.next, job);
  assert.equal(resume.plan.next.cursor, 'ig-page2');
  assert.equal(resume.plan.rounds, 1);
  assert.equal(resume.plan.remaining, 10);
});
test('其他平台和额度暂停不会触发 Instagram 账号流程', async (t) => {
  const c = scenario(t, '中国美妆 10 个趋势');
  assert.doesNotMatch(c.db.brief, /钥匙串填充/);
  assert.match(c.db.brief, /禁止登录/);
  assert.ok(!instagramBlocked(c.act({ type: 'chat', text: '额度用尽' }).p));
  assert.equal(c.db.plan.next, null);
  assert.equal(looksLikeLogin('调研数量改为 1000'), false);
});
test(
  '原生账号模块只允许 Instagram HTTPS 官网，禁止在任何验证页填充密码',
  { skip: process.platform !== 'darwin' },
  (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ig-origin-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const bin = path.join(tmp, 'ig-test');
    execFileSync('swiftc', [
      'desktop/InstagramAccount.swift',
      'test/instagram-account.swift',
      '-o',
      bin,
    ]);
    assert.match(execFileSync(bin, { encoding: 'utf8' }), /PASS/);
  },
);
