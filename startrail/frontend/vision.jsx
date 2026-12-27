import { useState } from 'react';
import { Button } from '@heroui/react';
import { request, source } from './api.js';

async function thumbnail(file) {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size > 11_000_000)
    throw Error('请选择 11 MB 以内的 JPEG、PNG 或 WebP 图片。');
  const image = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 512 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    image.close();
  }
}

export function Vision({ db, t, suggest, picker: Picker }) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [limit, setLimit] = useState(4);
  const local = [t, ...db.p.trends.filter((other) => other.id !== t.id && other.state !== '已移除')]
    .map((item) => ({ id: item.id, name: item.id + ' ' + item.name, src: source(db, item) }))
    .filter((item) => /^\/(covers|frames)\//.test(item.src));
  const available = local.length > 1 && local[0].id === t.id;
  async function compare(items, anchor) {
    setResult(null);
    setError('');
    setLimit(4);
    setChecking(true);
    try {
      if (items.length < 2 || items.length > 32) throw Error('每次可对照 2 至 32 张图片。');
      const images = [];
      for (const item of items) {
        const blob = item.file || (await fetch(item.src, { mode: 'same-origin' }).then((r) => r.blob()));
        images.push(await thumbnail(blob));
      }
      const pairs = await request('/api/studio/vision', { images });
      setResult({
        items,
        images,
        pairs: pairs
          .filter((pair) => !anchor || pair.left === 0)
          .sort((a, b) => a.distance - b.distance),
      });
    } catch (e) {
      setError(e.message || '请检查图片是否可以打开。');
    } finally {
      setChecking(false);
    }
  }
  return (
    <details className="visualCheck">
      <summary>本机图片对照</summary>
      <p>只在本机比较，按同批图片的相似程度排列。不会自动合并或标记已核图。</p>
      <div className="row wrap">
        {available && (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={checking}
            onPress={() => compare(local.slice(0, 32), true)}
          >
            与{local.length > 32 ? '前' : ''} {Math.min(31, local.length - 1)} 张本地封面对照
          </Button>
        )}
        <Picker
          multiple
          data-vision
          accept="image/jpeg,image/png,image/webp"
          disabled={checking}
          onFiles={(files) =>
            compare(
              files.map((file) => ({ file, name: file.name })),
              false,
            )
          }
        >
          选择 2–32 张本地图
        </Picker>
      </div>
      {checking && <p role="status">正在本机比对…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p>共 {result.pairs.length} 对，距离越小表示视觉特征越接近。</p>
          {result.pairs.slice(0, limit).map(({ left, right, distance }) => (
            <section className="visionPair" key={left + '-' + right}>
              {[left, right].map((index) => (
                <figure key={index}>
                  <img src={result.images[index]} alt={result.items[index].name} />
                  <figcaption>{result.items[index].name}</figcaption>
                </figure>
              ))}
              <small>距离 {distance.toFixed(3)}</small>
              {result.items[right].id && !db.p.locked && t.state !== '已移除' && (
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => suggest('合并 ' + result.items[right].id + ' 到 ' + t.id)}
                >
                  填入合并指令
                </Button>
              )}
            </section>
          ))}
          {limit < result.pairs.length && (
            <Button size="sm" variant="secondary" onPress={() => setLimit(limit + 8)}>
              查看更多
            </Button>
          )}
        </>
      )}
    </details>
  );
}
