import assert from 'node:assert/strict';
import { test } from 'node:test';
import { win32 } from 'node:path';
import { windowsCodexRuntime } from '../src/core/studio-codex.js';
import { windowsPairs } from '../src/core/vision.js';

const home = 'C:\\Users\\测试 账号';
const temp = win32.join(home, 'temp');

test('Windows 解析原生 Codex CLI 并限制传入的环境变量', () => {
  const source = {
    PATH: '.;bin;\\\\server\\share;"D:\\CLI Tools"',
    OPENAI_API_KEY: 'unused',
    OTHER_KEY: 'unused',
  };
  const exe = 'D:\\CLI Tools\\codex.exe';
  const checked = [];
  const result = windowsCodexRuntime(home, source, 'x64', temp, (path) => {
    checked.push(path);
    return path === exe;
  });
  assert.equal(result.tool, exe);
  assert.ok(checked.every((p) => /^[CD]:\\/.test(p)));
  assert.equal(result.env.USERPROFILE, home);
  assert.equal(result.env.TEMP, temp);
  assert.equal(result.env.PATH.split(';')[0], 'D:\\CLI Tools');
  assert.equal(result.env.OPENAI_API_KEY, undefined);
  assert.equal(result.env.OTHER_KEY, undefined);
  assert.equal(
    windowsCodexRuntime(home, source, 'x64', temp, (p) => p.endsWith('.cmd')).tool,
    undefined,
  );
});

test('Windows 检测 x64 和 ARM64 npm 安装的原生 CLI', () => {
  const source = { APPDATA: 'D:\\Roaming' };
  const dir = win32.join(source.APPDATA, 'npm', 'node_modules', '@openai');
  const codex = win32.join(dir, 'codex');
  const cases = [
    ['x64', win32.join(codex, 'node_modules', '@openai', 'codex-win32-x64'), 'bin'],
    ['arm64', win32.join(dir, 'codex-win32-arm64'), 'bin'],
    ['x64', codex, 'codex'],
  ];
  for (const [arch, base, folder] of cases) {
    const cpu = arch === 'arm64' ? 'aarch64' : 'x86_64';
    const exe = win32.join(base, 'vendor', cpu + '-pc-windows-msvc', folder, 'codex.exe');
    assert.equal(
      windowsCodexRuntime(home, source, arch, temp, (p) => p === codex || p === exe).tool,
      exe,
    );
  }
});

// Mock the native decoder only. Keep size checks, ordering and distance computation real.
test('Windows 本地图片识别先检查尺寸，按输入顺序返回距离', async () => {
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAWjR9awAAAABJRU5ErkJggg==';
  const jpgHeader = Buffer.from('ffd8ffe00004ff00ffc00008080020001000', 'hex').toString('base64');
  let decodes = 0;
  const nativeImage = {
    createFromBuffer(data) {
      ++decodes;
      return {
        isEmpty: () => false,
        resize: ({ width, height }) => ({
          toBitmap: () => Buffer.alloc(width * height * 4, data[0]),
        }),
      };
    },
  };
  const pairs = await windowsPairs([png, png, jpgHeader], nativeImage);
  assert.deepEqual(
    pairs.map(({ left, right }) => [left, right]),
    [
      [0, 1],
      [0, 2],
      [1, 2],
    ],
  );
  assert.equal(pairs[0].distance, 0);
  assert.ok(pairs[1].distance > 0);
  assert.equal(pairs[1].distance, pairs[2].distance);
  const large = Buffer.from(png, 'base64');
  large.writeUInt32BE(2049, 16);
  const tall = Buffer.from(jpgHeader, 'base64');
  tall.writeUInt16BE(4096, 13);
  for (const image of [large.toString('base64'), tall.toString('base64'), 'iVBORw0KGgo='])
    await assert.rejects(windowsPairs([image], nativeImage), { status: 422 });
  assert.equal(decodes, 3);
});
