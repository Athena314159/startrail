import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openWorkspace } from '../cloud/store.mjs';
import { localFirst } from '../src/server/local-first.js';

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sync-'));
  const server = openWorkspace(':memory:');
  const clients = [];
  const remote = {
    close() {},
    exchange(base, changes) {
      return server.execute({ op: 'sync', action: { base, changes } });
    },
  };
  function open(name = 'a', transport = remote) {
    const c = localFirst(dir, transport, { automatic: false, name });
    clients.push(c);
    return c;
  }
  t.after(() => {
    clients.forEach((c) => c.close());
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { open, remote, read: (project) => server.execute({ op: 'studio', action: { project } }) };
}
const create = (c) =>
  c.workspace({ type: 'new', rev: c.status().rev, text: '日本美妆 10 个趋势' }).p.id;
const edit = (c, project, text) =>
  c.workspace({ type: 'chat', project, text, rev: c.status().rev });
test('断网可建项目，重启后补传，断线禁止发布', async (t) => {
  const { open, read } = setup(t);
  const a = open('a', {
    close() {},
    exchange() {
      throw Error();
    },
  });
  const id = create(a);
  await assert.rejects(a.claim('', { project: id, rev: 1 }), { status: 409 });
  assert.equal(a.status().mode, 'offline');
  a.close();
  const b = open();
  assert.equal(b.workspace().p.id, id);
  await b.sync();
  assert.equal(b.status().count, 0);
  assert.equal(read().projects.length, 1);
});
test('云端已写入但回执丢失，重启后保留后续修改且不重复创建', async (t) => {
  const { open, remote, read } = setup(t);
  const a = open('a', {
    close() {},
    exchange(...args) {
      remote.exchange(...args);
      throw Error();
    },
  });
  const id = create(a);
  await a.sync();
  edit(a, id, '偏好粉色');
  a.close();
  const b = open();
  await b.sync();
  await b.sync();
  assert.equal(b.status().count, 0);
  assert.equal(read().projects.length, 1);
  assert.deepEqual(read().p.chat, b.workspace().p.chat);
});
test('同项目并发修改保留双方，其他项目独立同步', async (t) => {
  const { open, read } = setup(t);
  const a = open(),
    b = open('b');
  const id = create(a);
  await a.sync();
  await b.sync();
  edit(a, id, '偏好红色');
  edit(b, id, '偏好蓝色');
  create(b);
  await a.sync();
  await b.sync();
  assert.equal(read().projects.length, 2);
  assert.equal(b.status().conflicts, 1);
  b.resolve();
  await b.sync();
  await a.sync();
  assert.equal(b.status().conflicts, 0);
  assert.equal(a.workspace().projects.length, 3);
  assert.match(
    JSON.stringify(read(read().projects.find((p) => p.prompt.startsWith('本机副本')).id).p.chat),
    /偏好蓝色/,
  );
  assert.match(JSON.stringify(read(id).p.chat), /偏好红色/);
});
