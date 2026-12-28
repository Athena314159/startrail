import {createDispatch,nativeBridge} from './dispatch.mjs';
import { createExecution } from './execution.mjs';
import {
  clipboard,
  BaseWindow,
  WebContentsView,
  ipcMain,
  session,
  safeStorage,
  dialog,
} from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sites, official, loginPage, isPair, Vault, LoginGate } from './accounts.mjs';

const panelPath = join(import.meta.dirname, 'panel.html');
export const secure = (script) => ({
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false,
  preload: join(import.meta.dirname, script),
  spellcheck: false,
});
const deny = () => ({ action: 'deny' });
const sameFrame = (event, contents) =>
  !!contents &&
  !contents.isDestroyed() &&
  event.sender === contents &&
  !!event.senderFrame &&
  event.senderFrame === contents.mainFrame;
function lockSession(profile) {
  profile.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  profile.setPermissionCheckHandler(() => false);
  profile.on('will-download', (event) => event.preventDefault());
}
function area(window, rect) {
  const [w, h] = window.getContentSize();
  return (
    rect &&
    ['x', 'y', 'width', 'height'].every((key) => Number.isInteger(rect[key]) && rect[key] >= 0) &&
    rect.width >= 300 &&
    rect.height >= 340 &&
    rect.x + rect.width <= w + 1 &&
    rect.y + rect.height <= h + 1
  );
}
const instagram = 'Instagram';
export function createCenter(win, origin, dir, openSkydive, readProject, sender, diagnostic=false) {
  const vault = new Vault(dir, safeStorage),
    gate = new LoginGate(dir);
  const rows = new Map(
    [...sites].map(([platform, [host]]) => [
      platform,
      {
        platform,
        host,
        status: 'unchecked',
        home: 'https://' + host + '/',
      },
    ]),
  );
  let panel,
    changing = false;
  const describe = (r) => ({
    platform: r.platform,
    status: r.status,
    expired: r.status === 'login' && !!r.wasConnected,
    canConfirm:
      r.status === 'unknown' &&
      panel?.r === r &&
      !panel.manage &&
      r.parent === win &&
      r.loaded === true,
    httpError: r.httpError || undefined,
    saved: r.platform === instagram && vault.saved,
    automatic: r.platform === instagram && vault.automatic,
  });
  function update(r, status) {
    if (status === 'connected' || status === 'confirmed') r.wasConnected = true;
    if (status === 'unchecked') r.wasConnected = false;
    r.status = status;
    if (!win.isDestroyed()) win.webContents.send('account:state', describe(r));
  }
  function profile(r) {
    if (!r.profile) {
      r.profile = session.fromPartition('persist:channel-' + r.host);
      lockSession(r.profile);
    }
    return r.profile;
  }
  function detach(r) {
    if (r.parent && !r.parent.isDestroyed()) r.parent.contentView.removeChildView(r.view);
    r.parent = null;
    clearTimeout(r.timer);
    r.pair = null;
  }
  function discard(r) {
    detach(r);
    r.external?.close();
    if (r.view && !r.view.webContents.isDestroyed()) r.view.webContents.close();
    r.view = null;
    r.loaded = false;
    r.httpError = null;
  }
  function check(r) {
    const wc = r.view?.webContents;
    if (!r.httpError && wc && !wc.isDestroyed() && official(r.platform, wc.getURL()))
      wc.send('official:check', r.platform);
  }
  function remote(r) {
    if (r.view && !r.view.webContents.isDestroyed()) return r.view;
    const view = new WebContentsView({
      webPreferences: { ...secure('official.cjs'), session: profile(r) },
    });
    r.view = view;
    const wc = view.webContents;
    const guard = (event) => {
      if (!official(r.platform, event.url)) event.preventDefault();
    };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', guard);
    wc.setWindowOpenHandler(({ url }) => {
      if (official(r.platform, url))
        setImmediate(() => {
          if (!wc.isDestroyed() && r.parent) wc.loadURL(url).catch(() => {});
        });
      return deny();
    });
    // Chromium treats HTTP error documents as navigations, including /accounts/login/.
    wc.on('did-navigate', (_event, _url, status) => {
      if (r.view !== view) return;
      r.httpError = status >= 400 ? status : null;
      if (r.httpError) {
        r.pair = null;
        update(r, 'error');
      }
    });
    wc.on('dom-ready', () => check(r));
    wc.on('did-finish-load', () => {
      if (r.view !== view || r.httpError) return;
      r.loaded = true;
      check(r);
    });
    wc.on('did-navigate-in-page', (_e, _url, main) => {
      if (main) check(r);
    });
    wc.on('did-start-navigation', (details) => {
      if (r.view === view && details.isMainFrame && !details.isSameDocument) {
        r.httpError = null;
        r.loaded = false;
        update(r, 'checking');
      }
    });
    wc.on('did-fail-load', (_e, code, _desc, _url, main) => {
      if (r.view === view && main && code !== -3) {
        r.pair = null;
        update(r, 'error');
      }
    });
    return view;
  }
  function hide() {
    if (!panel) return;
    const { r, view } = panel;
    panel = null;
    if (r.parent === win) detach(r);
    win.contentView.removeChildView(view);
    view.webContents.close();
  }
  function resize(bounds) {
    if (!panel || !area(win, bounds)) return false;
    panel.bounds = bounds;
    panel.view.setBounds({ ...bounds, height: panel.manage ? bounds.height : 44 });
    if (!panel.manage && panel.r.parent === win)
      panel.r.view.setBounds({ ...bounds, y: bounds.y + 44, height: bounds.height - 44 });
    return true;
  }
  function present(name, mode, bounds, pair) {
    const r = rows.get(name);
    if (!r || !area(win, bounds) || !['manage', 'browse'].includes(mode)) return false;
    hide();
    const manage = mode === 'manage' && name === instagram;
    const view = new WebContentsView({
      webPreferences: { ...secure('panel.cjs'), partition: 'private-controls' },
    });
    const wc = view.webContents;
    wc.setWindowOpenHandler(deny);
    wc.on('will-navigate', (e) => e.preventDefault());
    win.contentView.addChildView(view);
    panel = { r, manage, view, bounds };
    wc.loadFile(panelPath).catch(() => {
      if (panel?.view === view) hide();
    });
    if (manage && !win.isDestroyed())
      win.webContents.send('account:state', { ...describe(r), snapshot: true });
    if (!manage) {
      const site = remote(r);
      detach(r);
      r.external?.close();
      win.contentView.addChildView(site);
      r.parent = win;
      if (pair) {
        r.pair = pair;
        r.timer = setTimeout(() => {
          r.pair = null;
        }, 45000);
      }
      if (pair || !site.webContents.getURL() || r.status === 'error') {
        update(r, 'checking');
        site.webContents.loadURL(pair ? r.home + 'accounts/login/' : r.home).catch(() => {});
      } else check(r);
    }
    return resize(bounds);
  }
  async function launchPlatform(name) {
    const r = rows.get(name);
    if (!r || changing) return false;
    if (panel?.r === r) hide();
    const view = remote(r);
    if (!r.external) {
      const external = new BaseWindow({
        width: 1120,
        height: 810,
        title: '星迹 · ' + name,
        autoHideMenuBar: true,
      });
      r.external = external;
      detach(r);
      external.contentView.addChildView(view);
      r.parent = external;
      const fit = () => {
        const [width, height] = external.getContentSize();
        view.setBounds({ x: 0, y: 0, width, height });
      };
      external.on('resize', fit);
      external.on('close', () => {
        if (r.parent === external) detach(r);
      });
      external.on('closed', () => {
        if (r.external === external) r.external = null;
      });
      fit();
    }
    r.external.show();
    r.external.focus();
    const wc = view.webContents;
    try {
      if (!wc.getURL() || r.status === 'error') {
        let timeout;
        try {
          await Promise.race([
            wc.loadURL(r.home),
            new Promise((_, reject) => {
              timeout = setTimeout(reject, 15000);
            }),
          ]);
        } finally {
          clearTimeout(timeout);
        }
      }
      check(r);
      // Only hand off a rendered platform window, never a pending login form.
      await new Promise((resolve) => setTimeout(resolve, 550));
      return (
        !!r.external &&
        !wc.isDestroyed() &&
        !wc.isLoadingMainFrame() &&
        official(name, wc.getURL()) &&
        ['connected', 'confirmed'].includes(r.status)
      );
    } catch {
      return false;
    }
  }
  ipcMain.on('official:state', async (event, status, ready) => {
    const r = [...rows.values()].find((row) => sameFrame(event, row.view?.webContents));
    if (
      !r ||
      !r.parent ||
      r.httpError ||
      !official(r.platform, event.senderFrame.url) ||
      !['unknown', 'login', 'challenge', 'connected', 'confirmed'].includes(status)
    )
      return;
    if (status === 'confirmed' && !['unknown', 'confirmed'].includes(r.status)) return;
    update(r, status);
    if (r.platform !== instagram) return;
    try {
      if (status === 'connected') {
        gate.reset();
        r.pair = null;
        return;
      }
      if (status === 'challenge') {
        r.pair = null;
        gate.claim(vault, r.home);
        return;
      }
      if (!ready || status !== 'login' || !loginPage(event.senderFrame.url) || r.filling) return;
      const frame = event.senderFrame;
      if (!r.pair && !gate.claim(vault, frame.url)) return;
      r.filling = true;
      try {
        const pair = r.pair || (await vault.read());
        r.pair = null;
        if (
          r.parent &&
          sameFrame(event, r.view?.webContents) &&
          frame === event.senderFrame &&
          r.status === 'login' &&
          loginPage(frame.url)
        )
          frame.send('official:login', pair);
      } finally {
        r.filling = false;
      }
    } catch {
      update(r, 'error');
    }
  });
  function controls(event) {
    return (
      !!panel &&
      sameFrame(event, panel.view.webContents) &&
      event.senderFrame.url === pathToFileURL(panelPath).href
    );
  }
  ipcMain.handle('private:info', (event) =>
    controls(event) ? { ...describe(panel.r), manage: panel.manage } : null,
  );
  ipcMain.handle('private:action', async (event, action, value) => {
    if (!controls(event) || changing) return false;
    const current = panel,
      { r, manage } = current;
    changing = true;
    try {
      if (action === 'clear') {
        const answer = await dialog.showMessageBox(win, {
          type: 'question',
          message: '清除本机 ' + r.platform + ' 账号和登录状态？',
          detail: '研究项目和其他浏览器不受影响。',
          buttons: ['取消', '清除本机记录'],
          defaultId: 0,
          cancelId: 0,
        });
        if (answer.response !== 1 || current !== panel) return true;
        discard(r);
        if (r.platform === instagram) {
          vault.clear();
          gate.reset();
        }
        await profile(r).clearData();
        update(r, 'unchecked');
        if (current === panel) present(r.platform, 'manage', current.bounds);
        return true;
      }
      if (action === 'switch') {
        if (r.platform !== instagram) discard(r);
        return present(r.platform, manage ? 'browse' : 'manage', current.bounds);
      }
      if (!manage) return false;
      if (action === 'toggle') {
        vault.setAuto(value === true);
        if (value === true) gate.reset();
        update(r, r.status);
        return true;
      }
      if (action === 'reuse' || (action === 'login' && isPair(value))) {
        const pair =
          action === 'reuse'
            ? await vault.read()
            : { account: value.account.trim(), password: value.password };
        if (current !== panel) return false;
        if (action === 'login') {
          if (value.remember === true) await vault.save(value);
          else vault.clear();
          discard(r);
          await profile(r).clearData();
        }
        // A manual login consumes this login cycle too. Re-arm only after success.
        gate.reset();
        gate.claim(vault, r.home);
        update(r, 'login');
        return current === panel && present(instagram, 'browse', current.bounds, pair);
      }
      return false;
    } catch {
      return false;
    } finally {
      changing = false;
    }
  });
  const execution = createExecution(dir);
  win.once('closed', () => execution.close());
  async function handoff(name, brief, ticket, route) {
    if (!/^[a-f0-9]{10}$/.test(ticket) || !brief.includes('星迹-' + ticket + ' 受阻')) return 'blocked';
    if (!execution.claim(ticket, name, route)) return 'occupied';
    const held = execution.status();
    try {
      clipboard.writeText(brief);
    } catch (error) {
      execution.release(ticket, held.attempt);
      throw error;
    }
    // From this point a copy can have been sent even if the launcher fails.
    try { return await openSkydive(); } catch { return false; }
  }
  const dispatch=createDispatch(execution,readProject,payload=>{
    if(diagnostic && payload.startsWith('星迹单次只读调研')){
      const ticket=execution.status().ticket;
      return nativeBridge(sender,'星迹单次只读调研。仅在 Electron 星迹研究台「本轮结果」空框输入「星迹-'+ticket+' 受阻 联通测试」，不点导入，不访问其他应用、手机或网页，不授权、不付费，完成即停止。');
    }
    return nativeBridge(sender,payload);
  },clipboard);
  const calls = {
    async preflightMobile(){
      if(process.platform!=='darwin')return 'missing';
      const status=(await nativeBridge(sender,'preflight')).state;
      return diagnostic?'test-'+status:status;
    },
    async sendMobile(project,ticket,confirmed){
      if(process.platform!=='darwin' || !win.isFocused())return 'blocked';
      return dispatch.send(project,ticket,confirmed);
    },
    matchShare:(ticket,title)=>dispatch.share(ticket,title),
    executionStatus: () => execution.status(),
    releaseExecution: (ticket, attempt) => !dispatch.isSending() && execution.release(ticket, attempt),
    async openMirror(){
      if(process.platform!=='darwin')return 'manual';
      const {shell}=await import('electron');
      return (await shell.openPath('/System/Applications/iPhone Mirroring.app'))?'manual':'opened';
    },
    handoffMobile(name,brief,confirmed,ticket){
      if(confirmed!==true||!rows.has(name)||typeof brief!=='string'||!brief.includes('限当前手机镜像中的'+name+' App')||brief.length>500000)return 'blocked';
      return handoff(name, brief, ticket, 'mobile');
    },
    accounts: () => [...rows.values()].map(describe),
    present: (name, mode, bounds) => !changing && present(name, mode, bounds),
    resize,
    hide,
    confirmAccount(name) {
      const r = rows.get(name);
      const wc = r?.view?.webContents;
      if (
        !r ||
        changing ||
        !describe(r).canConfirm ||
        !wc ||
        wc.isDestroyed() ||
        wc.isLoadingMainFrame() ||
        r.httpError ||
        !win.isVisible() ||
        !official(name, wc.getURL())
      )
        return false;
      wc.send('official:confirm');
      return true;
    },
    launchPlatform,
    openSkydive(name, brief, ticket) {
      const r = rows.get(name),
        wc = r?.view?.webContents;
      if (
        !r?.external ||
        !wc ||
        wc.isDestroyed() ||
        wc.isLoadingMainFrame() ||
        !official(name, wc.getURL()) ||
        !['connected', 'confirmed'].includes(r.status)
      )
        return 'blocked';
      if (typeof brief !== 'string' || !brief.trim() || brief.length > 500000) return 'blocked';
      return handoff(name, brief, ticket, 'web');
    },
  };
  for (const [name, call] of Object.entries(calls))
    ipcMain.handle('studio:' + name, (event, ...args) => {
      if (!sameFrame(event, win.webContents) || event.senderFrame.url !== origin + '/')
        return false;
      return call(...args);
    });
  win.on('close', () => {
    hide();
    for (const r of rows.values()) discard(r);
  });
}
