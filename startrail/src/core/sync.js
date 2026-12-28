import { createHash } from 'node:crypto';

// Independent units prevent an edit in one project from overwriting another project.
const fields = { projects: 'id', presets: 'name', team: 'source' };
export function entries(db) {
  return new Map(
    Object.entries(fields).flatMap(([type, field]) =>
      (db[type] || []).map((row) => [type + ':' + row[field], row]),
    ),
  );
}
export function digest(row) {
  return row == null ? null : createHash('sha256').update(JSON.stringify(row)).digest('hex');
}
export function replace(db, key, row) {
  const colon = key.indexOf(':'),
    type = key.slice(0, colon),
    id = key.slice(colon + 1);
  if (
    !Object.hasOwn(fields, type) ||
    !id ||
    (row !== null && row?.[fields[type]] !== id) ||
    (type === 'projects' &&
      (!/^[0-9a-f-]{36}$/.test(id) ||
        !Array.isArray(row?.trends) ||
        !Array.isArray(row?.chat) ||
        !Array.isArray(row?.versions))) ||
    (type !== 'presets' && row === null)
  )
    throw Object.assign(Error('同步内容格式不正确'), { status: 422 });
  const list = (db[type] ??= []);
  const i = list.findIndex((x) => x[fields[type]] === id);
  if (row === null) {
    if (i >= 0) list.splice(i, 1);
  } else if (i < 0) list.unshift(row);
  else list[i] = row;
}
export function exchange(db, { base, changes }) {
  const rows = entries(db);
  const replies = [];
  for (const [key, row] of Object.entries(changes)) {
    const before = digest(rows.get(key));
    if (before === digest(row) || before !== (base[key] ?? null)) continue;
    replace(db, key, row);
    db.rev++;
  }
  const current = entries(db);
  for (const key of new Set([...Object.keys(base), ...current.keys(), ...Object.keys(changes)])) {
    const row = current.get(key) ?? null;
    const hash = digest(row);
    if (Object.hasOwn(changes, key) && hash === digest(changes[key])) replies.push({ key, hash });
    else if (hash !== (base[key] ?? null)) replies.push({ key, hash, row });
  }
  return { rev: db.rev, replies };
}
