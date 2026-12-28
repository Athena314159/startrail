import { createHash } from 'node:crypto';
import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import { existsSync, mkdirSync, cpSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { createRuntime } from '../../src/runtime.js';
import { localFirst } from '../../src/server/local-first.js';
import { openCloud } from '../../src/server/cloud.js';
import { createApp } from '../../src/server/app.js';
import { studio } from '../../src/core/studio.js';
import { secure, createCenter } from './center.mjs';

// Cloud builds carry only a local SSH alias. Authentication stays with OpenSSH.
const hostFile = join(import.meta.dirname, 'cloud-host');
const cloudHost =
  process.env.STARTRAIL_CLOUD_SSH ||
  (app.isPackaged && existsSync(hostFile) ? readFileSync(hostFile, 'utf8').trim() : '');
const state = resolve(
  process.env.STARTRAIL_DESKTOP_HOME ||
    join(app.getPath('appData'), cloudHost ? 'StartrailCloudWorkbench' : 'StartrailWorkbench'),
);
const userData = join(state, 'Desktop');
mkdirSync(userData, { recursive: true, mode: 0o700 });
app.setPath('userData', userData);
app.setPath('sessionData', userData);
process.env.STARTRAIL_ACCOUNT_CENTER = '1';
async function openSkydive() {
  const candidates =
    process.platform === 'darwin'
      ? ['/Applications/ChatGPT.app/Contents/Resources/Skydive.app', '/Applications/Skydive.app']
      : [process.env.LOCALAPPDATA, process.env.ProgramFiles]
          .filter(Boolean)
          .flatMap((root) => [
            join(root, 'Programs', 'Skydive', 'Skydive.exe'),
            join(root, 'Skydive', 'Skydive.exe'),
            join(root, 'ChatGPT', 'Skydive.exe'),
          ]);
  const path = candidates.find(existsSync);
  return !!path && !(await shell.openPath(path));
}
function external(url) {
  try {
    if (new URL(url).protocol === 'https:') shell.openExternal(url).catch(() => {});
  } catch {}
}
async function start() {
  await app.whenReady();
  const libraryDir = join(state, 'library');
  if (!existsSync(libraryDir))
    cpSync(resolve(import.meta.dirname, '../../library'), libraryDir, { recursive: true });
  const runtime = createRuntime({ cwd: state, dataDir: join(state, 'data') });
  if (cloudHost) {
    const acceptance = process.env.STARTRAIL_ACCEPTANCE === '1';
    runtime.cloud = localFirst(runtime.dataDir, openCloud(cloudHost, { acceptance }), {
      name:
        (acceptance ? 'acceptance-' : 'research-') +
        createHash('sha256').update(cloudHost).digest('hex').slice(0, 16),
    });
    app.on('before-quit', () => runtime.cloud.close());
  }
  runtime.cwd = state;
  runtime.libraryDir = libraryDir;
  const server = createApp(runtime);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  runtime.localOrigin = () => origin;
  const win = new BrowserWindow({
    title: cloudHost ? '星迹研究台 · 云端' : '星迹研究台',
    width: 1420,
    height: 940,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: '#17181e',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { ...secure('studio.cjs'), partition: 'studio' },
  });
  const wc = win.webContents;
  wc.session.setPermissionRequestHandler((_wc, permission, reply, details) =>
    reply(permission === 'clipboard-sanitized-write' && details.requestingUrl === origin + '/'),
  );
  wc.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event) => {
    const { url } = event;
    if (
      url === origin + '/' ||
      url.startsWith('blob:' + origin + '/') ||
      url.startsWith(origin + '/api/library/archive?')
    )
      return;
    event.preventDefault();
    external(url);
  });
  wc.on('will-redirect', (e) => e.preventDefault());
  wc.on('page-title-updated', (e) => e.preventDefault());
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      {
        label: '编辑',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: '窗口',
        submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }, { role: 'close' }],
      },
    ]),
  );
  createCenter(win, origin, join(userData, 'Accounts'), openSkydive,
    project=>runtime.cloud ? runtime.cloud.workspace({project}) : studio(runtime.dataDir,{project}),
    join(app.isPackaged ? process.resourcesPath : resolve(import.meta.dirname,'../../desktop-dist'),'startrail-skydive'),
    !app.isPackaged && !!process.env.STARTRAIL_DESKTOP_HOME && process.env.STARTRAIL_TEST_HANDOFF==='1');
  app.on('second-instance', () => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  win.on('closed', () => {
    runtime.cloud?.close();
    server.close();
    app.quit();
  });
  await win.loadURL(origin + '/');
  win.show();
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  start().catch((error) => {
    console.error('Desktop startup:', error.code || error.name);
    dialog.showErrorBox('星迹未能启动', '请检查本机数据目录和安装文件是否完整。');
    app.quit();
  });
