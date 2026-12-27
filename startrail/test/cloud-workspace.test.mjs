import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { openWorkspace } from '../cloud/store.mjs';
import { openCloud } from '../src/server/cloud.js';
import { createApp } from '../src/server/app.js';
import { createRuntime } from '../src/runtime.js';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';

const create = {
  type: 'new',
  rev: 0,
  options: {
    direction: '美妆',
    market: '日本',
    quantity: '50',
    platforms: ['Instagram', 'TikTok'],
  },
};
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'startrail-db-'));
  const file = join(dir, 'store.sqlite');
  let store = openWorkspace(file);
  const old = process.env.STARTRAIL_ACCOUNT_CENTER;
  process.env.STARTRAIL_ACCOUNT_CENTER = '1';
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    if (old == null) delete process.env.STARTRAIL_ACCOUNT_CENTER;
    else process.env.STARTRAIL_ACCOUNT_CENTER = old;
  });
  return {
    dir,
    restart() {
      store.close();
      store = openWorkspace(file);
    },
    run: (action) => store.execute({ op: 'studio', action }),
  };
}
test('云端保存翻页断点，拒绝过期写入与验证码，重启后继续', (t) => {
  const { run, restart } = setup(t);
  const db = run(create);
  const job = db.plan.next;
  assert.equal(job.platform, 'Instagram');
  const page = run({
    type: 'import',
    rev: db.rev,
    project: db.p.id,
    batch: { jobId: job.id, query: job.query, posts: [], cursor: 'next' },
  });
  assert.throws(() => run(create), { status: 409 });
  assert.throws(
    () => run({ type: 'chat', rev: page.rev, project: db.p.id, text: '验证码 123456' }),
    { status: 422 },
  );
  restart();
  assert.deepEqual(run({}), page);
  assert.equal(page.plan.next.cursor, 'next');
});
test('桌面云端模式走同一项目接口，拒绝非同源请求，不把云项目写回本地', async (t) => {
  const { run, dir } = setup(t);
  const runtime = createRuntime({ cwd: dir, dataDir: dir });
  runtime.cloud = { workspace: async (action) => run(action) };
  const server = createApp(runtime);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  runtime.localOrigin = () => origin;
  t.after(() => server.close());
  const url = origin + '/api/studio';
  const post = (o) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: o },
      body: JSON.stringify(create),
    });
  assert.equal((await post('http://example.com')).status, 403);
  const db = await (await post(origin)).json();
  assert.equal(db.cloud, true);
  assert.equal(db.desktop, true);
  assert.equal(db.p.goal, 50);
  assert.equal((await post(origin)).status, 409);
  assert.equal((await (await fetch(url)).json()).p.id, db.p.id);
  assert.equal(existsSync(join(dir, 'studio.json')), false);
});
test('SSH 中断后不重放写入，下一次读取重建连接', async () => {
  assert.throws(() => openCloud('-oProxyCommand=invalid'));
  let connects = 0;
  const remote = openCloud('test', {
    connect() {
      connects++;
      const child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
        kill() {},
      });
      child.stdin.on('data', (line) => {
        const req = JSON.parse(line);
        if (connects === 1) child.emit('close');
        else child.stdout.write(JSON.stringify({ id: req.id, result: { rev: 0 } }) + '\n');
      });
      return child;
    },
  });
  await assert.rejects(() => remote.workspace(create), { status: 503 });
  assert.equal(connects, 1);
  assert.deepEqual(await remote.workspace({}), { rev: 0 });
  remote.close();
});
