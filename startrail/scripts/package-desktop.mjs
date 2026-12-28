import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const root = resolve(import.meta.dirname, '..');
process.chdir(root);
const out = resolve(process.env.STARTRAIL_DIST || 'desktop-dist');
const temporary = mkdtempSync(join(tmpdir(), 'startrail-build-'));
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const electronVersion = json('node_modules/electron/package.json').version;
const checksums = json('node_modules/electron/checksums.json');
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const host = process.env.STARTRAIL_PACKAGE_HOST;
if (host && !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$/.test(host)) throw Error('请使用 SSH 别名');
const name = host ? '星迹研究台 云端' : '星迹研究台';
try {
  const dir = join(temporary, 'app');
  mkdirSync(dir);
  for (const item of ['src', 'desktop/electron', 'library'])
    cpSync(item, join(dir, item), { recursive: true });
  if (host) writeFileSync(join(dir, 'desktop/electron/cloud-host'), host);
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'startrail-desktop',
      author: 'Startrail',
      productName: name,
      version: '5.0.0',
      main: 'desktop/electron/main.mjs',
      type: 'module',
    }),
  );
  let icon;
  if (process.platform === 'darwin') {
    const set = join(temporary, 'Startrail.iconset');
    mkdirSync(set);
    run('swift', ['desktop/icon.swift', set]);
    icon = join(temporary, 'Startrail');
    run('iconutil', ['-c', 'icns', set, '-o', icon + '.icns']);
    const png = readFileSync(join(set, 'icon_256x256.png'));
    const header = Buffer.alloc(22);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(1, 4);
    header.writeUInt16LE(1, 10);
    header.writeUInt16LE(32, 12);
    header.writeUInt32LE(png.length, 14);
    header.writeUInt32LE(22, 18);
    writeFileSync(icon + '.ico', Buffer.concat([header, png]));
  }
  const targets = process.argv.slice(2);
  for (const target of targets.length ? targets : [process.platform]) {
    if (!['darwin', 'win32'].includes(target)) throw Error('请选择 darwin 或 win32');
    const arch = target === 'win32' ? 'x64' : process.arch;
    const zipDir = resolve('node_modules/.cache/startrail');
    const file = 'electron-v' + electronVersion + '-' + target + '-' + arch + '.zip';
    const cache = join(zipDir, file);
    if (
      existsSync(cache) &&
      createHash('sha256').update(readFileSync(cache)).digest('hex') !== checksums[file]
    )
      throw Error('Electron 压缩包校验失败');
    const extraResource = [];
    if (target === 'darwin') {
      const helper = join(temporary, 'startrail-vision');
      run('swiftc', [
        '-O',
        '-framework',
        'Vision',
        '-framework',
        'ImageIO',
        'desktop/vision.swift',
        '-o',
        helper,
      ]);
      const sender = join(temporary,'startrail-skydive');
      run('swiftc',['-O','desktop/skydive.swift','-o',sender]);
      extraResource.push(helper,sender);
    }
    const [folder] = await packager({
      dir,
      out,
      name,
      icon,
      arch,
      platform: target,
      electronVersion,
      electronZipDir: existsSync(cache) ? zipDir : undefined,
      appBundleId: host ? 'com.startrail.workbench.cloud' : 'com.startrail.workbench.desktop',
      appVersion: '5.0.0',
      overwrite: true,
      asar: true,
      extraResource,
      prune: false,
      osxSign: false,
      osxNotarize: false,
    });
    if (target === 'darwin') {
      const bundle = join(folder, name + '.app');
      run('codesign', ['--force', '--deep', '--sign', '-', bundle]);
      run('codesign', ['--verify', '--deep', '--strict', bundle]);
    }
    console.log(folder);
  }
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
