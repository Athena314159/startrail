import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExecution } from '../desktop/electron/execution.mjs';

const ticket = '0123456789';
const other = 'abcdef1234';
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'st-exec-'));
  const dir = join(root, 'Accounts');
  const connections = [];
  t.after(() => {
    for (const db of connections) db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return {
    dir,
    open() {
      const db = createExecution(dir);
      connections.push(db);
      return db;
    },
  };
}

test('重启与两分钟超时均保留原交接，不能切换平台或路径绕开互斥', (t) => {
  const { open } = fixture(t);
  const clock = t.mock.method(Date, 'now', () => 1000);
  const first = open();
  assert.equal(first.status(), null);
  assert.ok(first.claim(ticket, '小红书', 'mobile'));
  const saved = first.status();
  assert.deepEqual(saved, {
    ticket, attempt: saved.attempt, platform: '小红书', route: 'mobile', startedAt: 1000, overdue: false,
  });
  first.close();
  const next = open();
  clock.mock.mockImplementation(() => 120999);
  assert.deepEqual(next.status(), saved);
  clock.mock.mockImplementation(() => 121000);
  assert.deepEqual(next.status(), { ...saved, overdue: true });
  assert.equal(next.claim(other, 'Instagram', 'web'), false);
  assert.ok(next.release(ticket, saved.attempt));
  assert.equal(next.status(), null);
});

test('同票号重新交接后，过期窗口不能解除新任务', (t) => {
  const { open } = fixture(t);
  const a = open(), b = open();
  assert.ok(a.claim(ticket, '小红书', 'mobile'));
  const old = a.status().attempt;
  assert.equal(b.claim(ticket, '小红书', 'mobile'), false);
  assert.equal(b.release(other, old), false);
  assert.equal(b.release(ticket), false);
  assert.ok(a.release(ticket, old));
  assert.ok(b.claim(ticket, '小红书', 'mobile'));
  const current = b.status().attempt;
  assert.notEqual(current, old);
  assert.equal(a.release(ticket, old), false);
  assert.equal(a.status().attempt, current);
  assert.ok(b.release(ticket, current));
  assert.equal(b.release(ticket, current), false);
});

test('无效票据、平台和路径不进入交接记录', (t) => {
  const db = fixture(t).open();
  assert.equal(db.claim('task', '小红书', 'mobile'), false);
  assert.equal(db.claim(ticket, 'unknown', 'web'), false);
  assert.equal(db.claim(ticket, 'X', 'unknown'), false);
  assert.equal(db.status(), null);
});

test('独立进程争用同一配置只有一个成功，获胜进程退出后仍保留任务', async (t) => {
  const { dir, open } = fixture(t);
  const module = new URL('../desktop/electron/execution.mjs', import.meta.url).href;
  const script = `
    import { createExecution } from ${JSON.stringify(module)};
    const db = createExecution(process.argv[1]);
    console.log(db.claim(process.argv[2], 'X', 'web'));
    db.close();
  `;
  const tickets = [ticket, other, '012345abcd'];
  const results = await Promise.all(tickets.map(async (id) => {
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script, dir, id]);
    return stdout.trim() === 'true';
  }));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(open().status().ticket, tickets[results.indexOf(true)]);
});
