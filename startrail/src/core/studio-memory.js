import {primary,typeNames} from './research-types.js';
import {validMarket} from './research-options.js';
import { createLocalIndex } from './index/local.js';

const format = 'startrail.preference.v1';
const invalid = () => { throw Object.assign(new Error('团队记忆格式不正确，请选择星迹导出的偏好文件。'), { status: 422 }); };

// Share complete per-project snapshots. Replacing an older revision also retracts
// any deleted signal when the original researcher restores a trend.
export function exportMemory(db) {
  const projects = db.projects.filter(p => !p.demo && !p.conflictCopy).map(p => {
    const signals = [];
    for (const t of p.trends) {
      const decision = t.state === '已移除' ? 'removed' : p.locked && t.state === '入选' ? 'approved' : null;
      if (!decision) continue;
      const markets = new Set(t.posts.filter(e => !e.excluded).map(e => e.market));
      for (const market of markets) signals.push({ name: t.name, market, decision, trend: t.id });
    }
    return { source: p.id, kind:primary(p), scene: p.scene, track: p.track, direction:p.track==="自定义"?p.direction:undefined, revision: p.memoryRev || 0,
      updated: p.updated || p.end, signals };
  });
  return { format, projects };
}

export function importMemory(db, bundle) {
  if (bundle?.format !== format || !Array.isArray(bundle.projects)) invalid();
  const own = new Set(db.projects.map(p => p.id));
  const incoming = new Map((db.team || []).map(item => [item.source, item]));
  let changed = 0;
  for (const snapshot of bundle.projects) {
    if (!snapshot || !Array.isArray(snapshot.signals)) invalid();
    const { source, scene, track, revision, updated } = snapshot;
    if (!typeNames.includes(snapshot.kind??'趋势发现')||!/^[a-f0-9-]{36}$/.test(source) || typeof source !== 'string' ||
      !['通用','创意','日常','通勤','节日'].includes(scene) ||
      !['美妆','网络热点','设计','自定义'].includes(track) ||
      (track==='自定义' && (typeof snapshot.direction!=='string'||!snapshot.direction||snapshot.direction.length>100)) || !Number.isSafeInteger(revision) || revision < 0 ||
      typeof updated !== 'string' || !Number.isFinite(Date.parse(updated))) invalid();
    if (own.has(source) || incoming.get(source)?.revision >= revision) continue;
    const signals = snapshot.signals.map(signal => {
      if (!signal) invalid();
      const { name, market, decision, trend } = signal;
      if (typeof name !== 'string' || !name.trim() || name.length > 256 || /[\r\n]/.test(name) ||
        !validMarket(market) ||
        typeof trend !== 'string' || !/^T-\d+$/.test(trend) || !['approved','removed'].includes(decision)) invalid();
      return { name, market, decision, trend };
    });
    incoming.set(source, { source, kind:snapshot.kind??'趋势发现', scene, track, direction: track==='自定义'?snapshot.direction:undefined, revision, updated, signals });
    changed++;
  }
  db.team = [...incoming.values()];
  return changed;
}

export function recall(db, p) {
  if (p.demo) return [];
  const index = createLocalIndex();
  const records = [];
  const projects = [...exportMemory(db).projects, ...(db.team || [])];
  for (const { source, kind, track, direction, scene, updated, signals } of projects) {
    if (source === p.id || (kind??'趋势发现')!==primary(p) || track !== p.track || (track==='自定义' && direction!==p.direction) || scene !== p.scene) continue;
    for (const row of signals) {
      if (!p.markets.includes(row.market)) continue;
      const id = String(records.length);
      records.push({ ...row, source, track, scene, updated });
      index.add({ id, title: row.name, text: [row.market, track, scene].join(' ') });
    }
  }
  const query = [p.prompt, p.track, p.scene, ...p.notes, ...p.trends.filter(t => t.state === '入选').map(t => t.name)].join(' ');
  const ranked = index.search(query, records.length).map(hit => records[hit.id]);
  return p.markets.flatMap(m => ranked.filter(hit => hit.market === m).slice(0, 8));
}

// Only local, approved source links can ground a new search. Imported team
// preferences carry no source evidence and never count as retrieved posts.
export function recallSources(db, p, job) {
  if (!job || p.demo) return [];
  const index = createLocalIndex();
  const records = [];
  const seen = new Set(p.trends.flatMap(t => t.posts.map(e => e.url)));
  for (const other of db.projects) {
    if (other.id === p.id || other.demo || !other.locked ||
        primary(other)!==primary(p) || other.track !== p.track || (p.track==='自定义' && other.direction!==p.direction) || other.scene !== p.scene) continue;
    const snapshot = other.versions.at(-1);
    for (const trend of snapshot?.samples || []) {
      for (const post of trend.posts) {
        if (post.market !== job.market || post.platform !== job.platform ||
            post.repost || post.excluded || !post.checked || !post.url || seen.has(post.url)) continue;
        seen.add(post.url);
        const id = String(records.length);
        records.push({ trend:trend.name, url:post.url, date:post.date });
        index.add({ id, title:trend.name, text:[other.track,other.scene,post.market].join(' ') });
      }
    }
  }
  const query = [p.prompt,job.query,...p.notes,p.track,p.scene,job.market].join(' ');
  return index.search(query, 12).map(hit => records[hit.id]);
}
