// Resolve one public video ID. Never fetch an address from an untrusted receipt.
const fail = (message, status = 422) => Object.assign(new Error(message), { status });
export function videoID(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  let id;
  if (u.hostname === 'youtu.be') id = u.pathname.slice(1);
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(u.hostname))
    id =
      u.pathname === '/watch'
        ? u.searchParams.get('v')
        : u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)\/?$/)?.[1];
  return /^[\w-]{11}$/.test(id || '') ? id : null;
}
export async function checkVideo(url, request = fetch) {
  const id = videoID(url);
  if (!id) throw fail('请使用完整的 YouTube 视频链接。');
  const endpoint = new URL('https://www.youtube.com/oembed');
  endpoint.searchParams.set('format', 'json');
  endpoint.searchParams.set('url', 'https://www.youtube.com/watch?v=' + id);
  try {
    const res = await request(endpoint, { redirect: 'error', signal: AbortSignal.timeout(8500) });
    if (!res.ok) throw Error();
    const { title, author_name: author, thumbnail_url } = await res.json();
    if (typeof title !== 'string' || !title.trim() || typeof author !== 'string' || !author.trim())
      throw Error();
    const image = new URL(thumbnail_url);
    const cover =
      image.origin === 'https://i.ytimg.com' && image.pathname.startsWith('/vi/' + id + '/')
        ? image.origin + image.pathname
        : undefined;
    return {
      title: title.slice(0, 250),
      author: author.slice(0, 120),
      cover,
      checkedAt: new Date().toISOString(),
    };
  } catch {
    throw fail('YouTube 暂未返回可核对的标题和频道。原线索已保留。', 502);
  }
}
