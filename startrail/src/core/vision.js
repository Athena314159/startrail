import {execFile} from 'node:child_process';
import {dirname, join} from 'node:path';

const maxBytes = 512 * 1024;
let busy = false;
const failure = (message, status = 422) => Object.assign(new Error(message), {status});
const invalid = () => failure('请使用单张不超过 512 KiB、最长边不超过 2048 像素的 JPEG、PNG 或 WebP 静态缩略图。');

function thumbnail(url) {
  if (typeof url !== 'string' || url.length > Math.ceil(maxBytes / 3) * 4 + 23) throw invalid();
  const header = /^data:image\/(jpeg|png|webp);base64,/.exec(url);
  if (!header) throw invalid();
  const encoded = url.slice(header[0].length);
  const data = Buffer.from(encoded, 'base64');
  if (data.length > maxBytes || data.toString('base64') !== encoded) throw invalid();
  const matches = {
    jpeg: data.subarray(0, 3).toString('hex') === 'ffd8ff',
    png: data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    webp: data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP'
  };
  if (!matches[header[1]]) throw invalid();
  return encoded;
}

function readPairs(stdout, count) {
  const pairs = JSON.parse(stdout);
  if (!Array.isArray(pairs) || pairs.length !== count * (count - 1) / 2) throw new Error();
  const result = [];
  for (let left = 0; left < count; left++) {
    for (let right = left + 1; right < count; right++) {
      const pair = pairs[result.length];
      if (pair?.left !== left || pair.right !== right || !Number.isFinite(pair.distance) || pair.distance < 0) {
        throw new Error();
      }
      result.push({left, right, distance: pair.distance});
    }
  }
  return result;
}

// Bound dimensions before nativeImage allocates decoded pixels in the desktop process.
// The UI converts all supported file types (including WebP) to JPEG on a canvas.
function checkDimensions(data) {
  const valid = (w, h) => w > 0 && w <= 2048 && h > 0 && h <= 2048;
  if (data[0] === 0x89 && data.length >= 33 && data.toString('ascii', 12, 16) === 'IHDR') {
    if (!valid(data.readUInt32BE(16), data.readUInt32BE(20))) throw invalid();
    for (let pos = 8; pos + 12 <= data.length; pos += 12 + data.readUInt32BE(pos)) {
      const type = data.toString('ascii', pos + 4, pos + 8);
      if (type === 'acTL') throw invalid();
      if (type === 'IDAT') return;
    }
  }
  if (data[0] === 0xff) {
    let pos = 2;
    while (pos + 9 <= data.length && data[pos++] === 0xff) {
      if (data[pos] === 0xff) continue;
      const marker = data[pos++];
      const size = data.readUInt16BE(pos);
      if (size < 2 || pos + size > data.length || marker === 0xda) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        if (size >= 8 && valid(data.readUInt16BE(pos + 5), data.readUInt16BE(pos + 3))) return;
        break;
      }
      pos += size;
    }
  }
  throw invalid();
}

// Color/layout distance only. Distances must not be compared with Apple Vision's scale.
export async function windowsPairs(encoded, nativeImage) {
  const side = 16;
  const prints = [];
  const pairs = [];
  for (const item of encoded) {
    const data = Buffer.from(item, 'base64');
    checkDimensions(data);
    const image = nativeImage.createFromBuffer(data);
    if (image.isEmpty()) throw invalid();
    const pixels = image.resize({width: side, height: side, quality: 'best'}).toBitmap();
    if (pixels.length !== side * side * 4) throw invalid();
    prints.push(pixels);
    // Allow IPC and other platforms to progress between decodes.
    await new Promise(resolve => setImmediate(resolve));
  }
  for (const [left, a] of prints.entries()) {
    for (let right = left + 1; right < prints.length; right++) {
      const b = prints[right];
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
      pairs.push({left, right, distance: Math.sqrt(sum / a.length) / 255});
    }
  }
  return pairs;
}

// Compare only within a batch, never across platforms or Vision revisions.
export async function compareImages(images) {
  if (!Array.isArray(images) || images.length < 2 || images.length > 32) {
    throw failure('每次请选择 2 至 32 张缩略图。');
  }
  if (busy) throw failure('本机正在对照图片，请稍后重试。', 429);
  const count = images.length;
  let bytes = 1 + 3 * count;
  const encoded = Array.from(images, url => {
    const data = thumbnail(url);
    bytes += data.length;
    if (bytes > 8_000_000) throw failure('缩略图合计过大，请分批对照。', 413);
    return data;
  });
  busy = true;
  try {
    if (process.platform === 'win32' && process.versions.electron) {
      const {nativeImage} = await import('electron');
      return await windowsPairs(encoded, nativeImage);
    }
    if (process.platform !== 'darwin') throw failure('请在星迹桌面版中对照图片。', 503);
    const helper = join(process.resourcesPath || dirname(process.execPath), 'startrail-vision');
    return await new Promise((resolve, reject) => {
      const child = execFile(helper, [], {timeout: 45_000, maxBuffer: 64 * 1024}, (err, stdout) => {
        if (err?.code === 2) return reject(invalid());
        if (err) return reject(failure(err.killed ? '图片对照超时，请减少图片数量。' : '本机 Vision 不可用，请检查星迹桌面版。', 503));
        try { resolve(readPairs(stdout, count)); }
        catch { reject(failure('本机图片对照结果不完整，请重试。', 502)); }
      });
      child.stdin.on('error', () => {}); // An early helper exit is handled by the callback.
      child.stdin.end(JSON.stringify(encoded));
    });
  } finally {
    busy = false;
  }
}
