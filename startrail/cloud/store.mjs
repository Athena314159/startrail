import { DatabaseSync } from 'node:sqlite';
import { exchange } from '../src/core/sync.js';
import { applyStudio } from '../src/core/studio.js';

function reject(message, status = 422) {
  throw Object.assign(Error(message), { status });
}
export function openWorkspace(file) {
  const sql = new DatabaseSync(file);
  sql.exec(`PRAGMA journal_mode=WAL;
 PRAGMA synchronous=FULL;
 PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), rev INTEGER NOT NULL, state TEXT NOT NULL);
 INSERT OR IGNORE INTO workspace VALUES (1,0,'{"rev":0,"projects":[]}');
 CREATE TABLE IF NOT EXISTS publisher (project TEXT NOT NULL, version INTEGER NOT NULL, device TEXT NOT NULL, PRIMARY KEY(project,version));`);
  const read = sql.prepare('SELECT state FROM workspace WHERE id=1');
  const write = sql.prepare('UPDATE workspace SET rev=?,state=? WHERE id=1 AND rev=?');
  const owner = sql.prepare('SELECT device FROM publisher WHERE project=? AND version=?');
  const reserve = sql.prepare('INSERT OR IGNORE INTO publisher VALUES (?,?,?)');
  function execute({ op, action = {}, proposal, device }) {
    if (op === 'health')
      return {
        ok: sql.prepare('SELECT rev FROM workspace WHERE id=1').get().rev >= 0,
        protocol: 1,
      };
    if (
      !['studio', 'publish', 'sync'].includes(op) ||
      !action ||
      typeof action !== 'object' ||
      Array.isArray(action)
    )
      reject('不支持的请求');
    const db = JSON.parse(read.get().state);
    const previous = db.rev;
    if (op === 'publish') {
      const { project, version, rev } = action;
      const p = db.projects.find((q) => q.id === project);
      if (
        rev !== db.rev ||
        !p?.locked ||
        p.demo ||
        p.conflictCopy ||
        !Number.isInteger(version) ||
        version !== p.versions.length - 1 ||
        !p.versions[version]
      )
        reject('请重新确认当前交付版本。', 409);
      if (typeof device !== 'string' || !/^[a-f0-9-]{36}$/.test(device)) reject('无效的交付设备');
      reserve.run(project, version, device);
      if (owner.get(project, version).device !== device)
        reject('此版本已由另一台设备接手，请在原设备核对飞书交付。', 409);
      return { ok: true };
    }
    const result = op === 'sync' ? exchange(db, action) : applyStudio(db, action, proposal);
    if (db.rev !== previous) {
      const state = JSON.stringify(db);
      if (Buffer.byteLength(state) > 96 * 1024 * 1024)
        reject('云端工作区已达容量限制，请联系管理员备份归档。', 413);
      if (write.run(db.rev, state, previous).changes !== 1)
        reject('项目已更新，请刷新后重试。', 409);
    }
    return { ...result, cloud: true };
  }
  return { execute, close: () => sql.close() };
}
