import { enrichBatch } from '../src/ui/similarity.js';

export async function request(url, body) {
  const response = await fetch(
    url,
    body === undefined
      ? {}
      : {
          method: 'POST',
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
