import { enrichBatch } from '../src/ui/similarity.js';

export async function request(url, body, signal) {
  const response = await fetch(
    url,
    body === undefined
      ? {}
      : {
          method: 'POST',
          signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '操作失败，请重试');
  return data;
}

export async function importFiles(files, memory) {
  const json = files.filter((f) => /\.json$/i.test(f.name));
  if (json.length !== 1) throw Error('请选择一个 JSON 文件');
  const data = JSON.parse(await json[0].text());
  if (memory) return { type: 'memory.import', bundle: data };
  return { type: 'import', batch: await enrichBatch(data, files) };
}

export const coverURL = (p, t) => '/covers/' + p.id + '/' + t.id;
export function source(db, t) {
  if (db.covers?.includes(t.id)) return coverURL(db.p, t);
  if (db.p.frames && db.frames) return '/frames/' + Number(t.id.slice(2));
  return t.posts.find((e) => !e.excluded)?.images[0] || t.posts[0]?.images[0];
}

export async function saveCover(p, t, file) {
  if (file?.size > 11_000_000) throw Error('本地封面请使用 11 MB 以内的图片');
  const data = file
    ? await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      })
    : null;
  await request(coverURL(p, t), { data });
}

export async function parseHandoff(text, job) {
  const raw = text.trim().replace(/^`{3}(?:json)?\s*([\s\S]*?)\s*`{3}$/i, '$1');
  const receipt = /^星迹-([a-f0-9]{10})\s+(受阻|线索|待核|额度用尽)(?:\s+([\s\S]+))?$/i.exec(raw);
  if (receipt) {
    if (!job?.ticket || receipt[1].toLowerCase() !== job.ticket)
      throw Error('回执不属于当前轮次，请核对检索单。');
    const status = { 受阻: 'blocked', 线索: 'lead', 待核:'lead', 额度用尽: 'quota' }[receipt[2]];
    const fields = (receipt[3] || '').trim().split(/\s+/);
    const pending=receipt[2]==='待核';
    if(pending && job.route!=='mobile')throw Error('待核文字回执仅用于手机检索。');
    const url = receipt[2]==='线索' ? fields.shift() : undefined;
    return {
      type: 'import',
      batch: { query: job.query, jobId: job.id, status, posts: [], url, ...(pending?{pending:true}:{}), reason: fields.join(' ') },
    };
  }
  let batch;
  try {
    batch = JSON.parse(raw);
  } catch {
    throw Error('无法解析结果，请粘贴本轮完整的 JSON。');
  }
  if (!job || batch?.jobId !== job.id || batch.query !== job.query)
    throw Error('检索单编号或关键词不匹配，请核对当前轮次。');
  if (
    !['quota', 'blocked', 'lead'].includes(batch.status) &&
    (!Array.isArray(batch.posts) ||
      (batch.done !== true && !(typeof batch.cursor === 'string' && batch.cursor.trim())))
  )
    throw Error('请提供 posts 和下一页 cursor，已查完请设 done 为 true。');
  return { type: 'import', batch: await enrichBatch(batch) };
}
