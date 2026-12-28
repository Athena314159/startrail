import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { applyStudio } from '../core/studio.js';
import { entries, digest, replace } from '../core/sync.js';

export function localFirst(dir, remote, { name = 'research', automatic = true } = {}) {
  const sql = new DatabaseSync(join(dir, name + '.sqlite'));
  sql.exec(
    'PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS cache(id INTEGER PRIMARY KEY,body TEXT NOT NULL)',
  );
  const save = sql.prepare('INSERT OR REPLACE INTO cache VALUES(1,?)');
  let state = JSON.parse(
    sql.prepare('SELECT body FROM cache WHERE id=1').get()?.body || 'null',
  ) || { db: { rev: 0, projects: [] }, base: {}, conflicts: {}, pending: null };
  let timer,
    active,
    closed = false,
    delay = 1000,
    mode = 'connecting';
  let dirtyKeys;
  function commit(next) {
    save.run(JSON.stringify(next));
    state = next;
    dirtyKeys = undefined;
  }
  function dirty() {
    if (dirtyKeys) return dirtyKeys;
    const rows = entries(state.db);
    return (dirtyKeys = [...new Set([...rows.keys(), ...Object.keys(state.base)])].filter(
      (k) => digest(rows.get(k)) !== (state.base[k] ?? null),
    ));
  }
  function status() {
    return {
      mode,
      rev: state.db.rev,
      count: Math.max(dirty().length, Object.keys(state.pending || {}).length),
      conflicts: Object.keys(state.conflicts).length,
    };
  }
  function schedule(ms) {
    if (closed || !automatic) return;
    clearTimeout(timer);
    timer = setTimeout(sync, ms);
    timer.unref();
  }
  function workspace(action = {}, proposal) {
    const db = structuredClone(state.db);
    const result = applyStudio(db, action, proposal);
    if (db.rev !== state.db.rev) {
      commit({ ...state, db });
      schedule(500);
    }
    return { ...result, cloud: true, sync: status() };
  }
  async function exchange() {
    if (!state.pending) {
      const rows = entries(state.db),
        changes = {};
      let size = 0;
      for (const key of dirty()) {
        if (Object.hasOwn(state.conflicts, key)) continue;
        const row = rows.get(key) ?? null;
        const bytes = Buffer.byteLength(JSON.stringify(row));
        if (size && bytes + size > 7500000) break;
        changes[key] = row;
        size += bytes;
      }
      if (Object.keys(changes).length) commit({ ...state, pending: changes });
    }
    const changes = state.pending || {};
    const { rev, replies } = await remote.exchange(state.base, changes);
    if (closed) return;
    const next = structuredClone(state);
    const current = entries(next.db);
    let changed = false;
    for (const { key, hash, row } of replies) {
      if (row !== undefined) {
        if (digest(row) !== hash) throw Error('不完整的同步响应');
        const local = digest(current.get(key));
        if (local !== hash && local !== (state.base[key] ?? null)) {
          if (digest(next.conflicts[key]) !== hash || !Object.hasOwn(next.conflicts, key))
            changed = true;
          next.conflicts[key] = row;
          continue;
        }
        if (local !== hash) {
          replace(next.db, key, row);
          changed = true;
        }
      }
      delete next.conflicts[key];
      if (hash === null) delete next.base[key];
      else next.base[key] = hash;
    }
    next.pending = null;
    next.remoteRev = rev;
    if (changed) next.db.rev++;
    if (replies.length || state.pending || state.remoteRev !== rev) commit(next);
    mode = 'online';
    delay = 1000;
  }
  function sync() {
    if (active || closed) return active;
    active = exchange()
      .catch((err) => {
        mode = err.status === 413 ? 'capacity' : err.status === 422 ? 'incompatible' : 'offline';
        delay = Math.min(60000, delay * 2);
      })
      .finally(() => {
        active = null;
        if (!closed)
          schedule(
            mode === 'online'
              ? dirty().some((k) => !Object.hasOwn(state.conflicts, k))
                ? 300
                : 20000
              : delay,
          );
      });
    return active;
  }
  function resolve(rev = state.db.rev) {
    if (rev !== state.db.rev) throw Object.assign(Error('请刷新后确认冲突'), { status: 409 });
    if (active) throw Object.assign(Error('正在同步，请稍后再试'), { status: 409 });
    const next = structuredClone(state);
    const rows = entries(next.db);
    for (const [key, cloud] of Object.entries(next.conflicts)) {
      const local = rows.get(key);
      if (key.startsWith('projects:') && local) {
        const copy = { ...local, id: randomUUID(), prompt: '本机副本 · ' + local.prompt };
        copy.conflictCopy = true;
        next.db.projects.unshift(copy);
      } else if (key.startsWith('presets:') && local) {
        next.db.presets.unshift({
          ...local,
          name: local.name.slice(0, 40) + ' · 本机 ' + randomUUID().slice(0, 8),
        });
      } else if (key.startsWith('team:') && local) {
        next.db.team.push({ ...local, source: randomUUID() });
      }
      replace(next.db, key, cloud);
      if (cloud === null) delete next.base[key];
      else next.base[key] = digest(cloud);
      delete next.conflicts[key];
    }
    next.db.rev++;
    commit(next);
    schedule(10);
  }
  schedule(10);
  return {
    workspace,
    status,
    sync,
    resolve,
    async claim(path, req) {
      await sync();
      if (
        mode !== 'online' ||
        dirty().length ||
        state.pending ||
        state.db.rev !== req.rev ||
        state.db.projects.find((p) => p.id === req.project)?.conflictCopy
      )
        throw Object.assign(Error('发布需要联网、完成同步并核对原项目。'), { status: 409 });
      return remote.claim(path, { ...req, rev: state.remoteRev });
    },
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      remote.close();
      sql.close();
    },
  };
}
