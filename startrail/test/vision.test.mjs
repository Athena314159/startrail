import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {crc32, deflateSync} from 'node:zlib';
import {compareImages} from '../src/core/vision.js';

// Synthetic grayscale patterns only. Never read a user's photo library in CI.
function pattern(width, vertical = false) {
  function uint(n) {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32BE(n);
    return bytes;
  }
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    return Buffer.concat([uint(data.length), body, uint(crc32(body))]);
  };
  const rows = Buffer.alloc((width + 1) * 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < width; x++) rows[y * (width + 1) + 1 + x] = (vertical ? x : y) % 32 < 16 ? 0 : 255;
  }
  return 'data:image/png;base64,' + Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint(width), uint(128), Buffer.from([8, 0, 0, 0, 0])])),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ]).toString('base64');
}

const png = pattern(128);
test('图片对照拒绝路径、远程地址、伪装格式、异常编码和超限输入', async () => {
  for (const input of [null, [png], Array(33).fill(png), [png, '/etc/hosts'], [png, 'https://example.org/photo'],
    [png, png.replace('png', 'jpeg')], [png, png + '!'], [png, 'data:image/png;base64,' + 'A'.repeat(700000)]]) {
    await assert.rejects(compareImages(input), {status: 422});
  }
  const large = Buffer.alloc(512 * 1024);
  large.write('89504e470d0a1a0a', 'hex');
  await assert.rejects(compareImages(Array(12).fill('data:image/png;base64,' + large.toString('base64'))), {status: 413});
});

function temporaryHelper(t) {
  const dir = mkdtempSync(join(tmpdir(), 'test-vision-'));
  const original = process.execPath;
  process.execPath = join(dir, 'node');
  t.after(() => {
    process.execPath = original;
    rmSync(dir, {recursive: true, force: true});
  });
  return join(dir, 'startrail-vision');
}

test('本地助手缺失或返回非法配对时拒绝给出距离', {skip: process.platform !== 'darwin'}, async t => {
  const helper = temporaryHelper(t);
  await assert.rejects(compareImages([png, png]), {status: 503});
  for (const output of ['[]', '[{"left":1,"right":0,"distance":0}]', '[{"left":0,"right":1,"distance":-1}]']) {
    writeFileSync(helper, "#!/bin/sh\ncat >/dev/null\necho '" + output + "'\n", {mode: 0o700});
    await assert.rejects(compareImages([png, png]), {status: 502});
  }
});

test('macOS Vision 实测同图、不同图、配对顺序及解码限制', {skip: process.platform !== 'darwin'}, async t => {
  const helper = temporaryHelper(t);
  execFileSync('swiftc', ['-O', '-framework', 'Vision', '-framework', 'ImageIO',
    fileURLToPath(new URL('../desktop/vision.swift', import.meta.url)), '-o', helper]);
  const pending = compareImages([png, png, pattern(128, true)]);
  await assert.rejects(compareImages([png, png]), {status: 429});
  const pairs = await pending;
  assert.deepEqual(pairs.map(({left, right}) => [left, right]), [[0, 1], [0, 2], [1, 2]]);
  assert.equal(pairs[0].distance, 0);
  assert.ok(pairs[1].distance > pairs[0].distance);
  await assert.rejects(compareImages([png, pattern(2049)]), {status: 422});
  await assert.rejects(compareImages([png, 'data:image/png;base64,iVBORw0KGgo=']), {status: 422});
});
