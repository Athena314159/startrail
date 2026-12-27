// Local-only thumbnail comparison. The dHash measures edge similarity, not
// semantic identity. Never merge, count, exclude or approve based on a hit.
const validHash = value => typeof value === 'string' && /^[a-f0-9]{16}$/i.test(value);
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_DISTANCE = 4;
const MIME = /^image\/(jpeg|png|webp)$/i;

// Input is 9 × 8 RGBA, scaled down and composited against white.
export function differenceHash(pixels) {
  if (pixels?.length !== 9 * 8 * 4) return null;
  let hash = 0n;
  let edges = 0;
  let ones = 0;
  for (let y = 0; y < 8; y++) {
    let previous;
    for (let x = 0; x < 9; x++) {
      const i = (9 * y + x) * 4;
      const light = (77 * pixels[i] + 150 * pixels[i+1] + 29 * pixels[i+2]) / 256;
      if (x) {
        const bit = Number(previous > light);
        hash = (hash << 1n) | BigInt(bit);
        ones += bit;
        if (Math.abs(previous - light) > 5) edges++;
      }
      previous = light;
    }
  }
  // Blank tiles, loading placeholders and smooth ramps are not useful matches.
  if (edges < 8 || ones < 5 || ones > 59) return null;
  return hash.toString(16).padStart(16, '0');
}

function localThumbnail(post, files) {
  const name = post.thumbnail;
  if (typeof name === 'string' && /^data:/i.test(name)) {
    if (name.length > MAX_BYTES * 1.34) return;
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/]+=*)$/i.exec(name);
    if (!match) return;
    const bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
    return new Blob([bytes], {type: match[1]});
  }
  if (name) return files.get(name);
  if (files.size && post.images?.[0]) {
    return files.get(decodeURIComponent(new URL(post.images[0]).pathname.split('/').pop()));
  }
}

async function readHash(blob) {
  if (!blob || !MIME.test(blob.type) || blob.size > MAX_BYTES) return null;
  const image = await createImageBitmap(blob, {resizeWidth:9, resizeHeight:8, resizeQuality:'high'});
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 9;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 9, 8);
    ctx.drawImage(image, 0, 0, 9, 8);
    return differenceHash(ctx.getImageData(0, 0, 9, 8).data);
  } finally {
    image.close();
  }
}

// Supports a local filename, an embedded thumbnail, or an existing dHash.
// Decode one at a time. A corrupt image must not prevent text import.
export async function enrichBatch(batch, localFiles = []) {
  if (!Array.isArray(batch?.posts)) return batch;
  const files = new Map();
  for (const file of localFiles) {
    if (MIME.test(file.type)) files.set(file.name, files.has(file.name) ? null : file);
  }
  const cached = new Map();
  for (const post of batch.posts) {
    if (!post || typeof post !== 'object') continue;
    const old = post.perceptualHash;
    delete post.perceptualHash;
    if (validHash(old)) post.perceptualHash = old.toLowerCase();
    try {
      const file = localThumbnail(post, files);
      if (!file) continue;
      const hash = cached.has(file) ? cached.get(file) : await readHash(file);
      if (file.name) cached.set(file, hash);
      if (hash) post.perceptualHash = hash;
    } catch {
      // Unsupported, damaged or missing thumbnail. Keep the original evidence.
    } finally {
      delete post.thumbnail;
    }
  }
  return batch;
}

function distance(a,b) {
  let n = a ^ b, bits = 0;
  while (n && bits <= MAX_DISTANCE) {
    n &= n - 1n;
    bits++;
  }
  return bits;
}

// At most four changed bits means one of five non-overlapping slices must
// match. Index by slice, then verify the whole hash to rule out collisions.
export function findSimilar(trends) {
  const urls = new Map(), slices = new Map(), matches = new Map();
  function note(a,b,d) {
    if (a === b || d > MAX_DISTANCE) return;
    const [left,right] = a < b ? [a,b] : [b,a];
    const pair = left + ':' + right;
    if (!matches.has(pair) || matches.get(pair).distance > d) {
      matches.set(pair, {left,right,distance:d});
    }
  }
  for (const trend of trends || []) {
    if (!trend?.id || trend.state === '已移除') continue;
    const hashes = new Set();
    for (const post of trend.posts || []) {
      if (post.excluded) continue;
      for (const url of post.images || []) {
        if (typeof url !== 'string' || !url.startsWith('https://')) continue;
        if (!urls.has(url)) urls.set(url, new Set());
        const owners = urls.get(url);
        for (const other of owners) note(trend.id,other,0);
        owners.add(trend.id);
      }
      if (validHash(post.perceptualHash)) hashes.add(post.perceptualHash.toLowerCase());
    }
    for (const hash of hashes) {
      const value = BigInt('0x' + hash);
      const candidates = new Set();
      const item = {id:trend.id,value};
      for (let i = 0; i < 5; i++) {
        const key = i + ':' + hash.slice(3*i, i===4 ? 16 : 3*i+3);
        if (!slices.has(key)) slices.set(key, []);
        const bucket = slices.get(key);
        for (const other of bucket) if (other.id !== trend.id) candidates.add(other);
        bucket.push(item);
      }
      for (const other of candidates) note(trend.id,other.id,distance(value,other.value));
    }
  }
  return [...matches.values()].sort((a,b) => a.distance - b.distance || a.left.localeCompare(b.left) || a.right.localeCompare(b.right));
}
