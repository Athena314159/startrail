// Isolated integration fixture. Never visit a live sign-in page or load a user's project.

import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { windowsPairs } from '../src/core/vision.js';
if (!process.versions.electron) {
  const dir = mkdtempSync(join(tmpdir(), 'startrail-test-'));
  try {
    const executable = createRequire(import.meta.url)('electron');
    const child = spawnSync(executable, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, STARTRAIL_TEST_HOME: dir },
      stdio: 'inherit',
      timeout: 80000,
    });
    process.exitCode = child.status ?? 1;
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
} else {
  const { app, webContents, BrowserWindow, session, nativeImage, safeStorage } =
    await import('electron');
  const home = process.env.STARTRAIL_TEST_HOME;
  assert(home && home.startsWith(join(tmpdir(), 'startrail-test-')));
  process.env.STARTRAIL_DESKTOP_HOME = home;
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  async function wait(check) {
    for (let i = 0; i < 100; i++) {
      const value = await check();
      if (value) return value;
      await delay(100);
    }
    throw Error('Timeout: ' + check);
  }
  let root;
  const run = (wc, code) => wc.executeJavaScript(code, true);
  const page = (code) => run(root.webContents, code);
  const find = (pattern) => webContents.getAllWebContents().find((w) => pattern.test(w.getURL()));
  async function capture(name, wc) {
    if (process.env.STARTRAIL_SCREENSHOTS)
      writeFileSync(
        join(process.env.STARTRAIL_SCREENSHOTS, name + '.png'),
        (await wc.capturePage()).toPNG(),
      );
  }
  async function smoke() {
    try {
      await import('../desktop/electron/main.mjs');
      await app.whenReady();
      if (process.env.STARTRAIL_TEST_VAULT === '1') {
        const { Vault } = await import('../desktop/electron/accounts.mjs');
        const vault = new Vault(join(home, 'fixture-vault'), safeStorage);
        await vault.save({ account: 'nonexistent', password: 'offline-only', automatic: false });
        assert.equal((await vault.read()).password, 'offline-only');
        assert(!readFileSync(vault.file).includes('offline-only'));
        vault.clear();
        console.log('PASS OS safeStorage roundtrip (synthetic data)');
      }
      const profile = session.fromPartition('persist:channel-www.instagram.com');
      const fake =
        '<form method=post><input name="username"><input type="password"><button type="submit">Log in</button></form><script>document.querySelector("form").onsubmit=e=>{e.preventDefault();if(document.querySelectorAll("input")[1].value==="fixture-only") document.body.innerHTML=\'<input autocomplete="one-time-code">\'}</script>';
      profile.protocol.handle(
        'https',
        () => new Response(fake, { headers: { 'Content-Type': 'text/html' } }),
      );
      root = await wait(() => BrowserWindow.getAllWindows()[0]);
      root.webContents.on('preload-error', (_e, _path, err) =>
        console.error('preload failure', err.message),
      );
      await wait(() => page('!!document.querySelector(\'[aria-label="账号管理"]\')'));
      assert.equal((await page('window.startrail.accounts()')).length, 7);
      await page('document.querySelector(\'[aria-label="账号管理"]\').click()');
      await wait(() => page('document.querySelectorAll(".accountRow").length===7'));
      await delay(700);
      await capture('list', root.webContents);
      assert.equal(
        await page('document.querySelector(".accountList").textContent.includes("Skydive")'),
        false,
      );
      await page('document.querySelector(\'[aria-label="连接 Instagram"]\').click()');
      const panel = await wait(() => find(/panel\.html$/));
      await wait(() => run(panel, 'document.querySelector("main")?.hidden===false'));
      await delay(200);
      await capture('panel', panel);
      assert.equal(await run(panel, 'typeof window.startrail'), 'undefined');
      assert.equal(await page('document.querySelectorAll("input[type=password]").length'), 0);
      await run(
        panel,
        'document.querySelector("#account").value="fixture";document.querySelector("#password").value="fixture-only";document.querySelector("#submit").click()',
      );
      const site = await wait(() => find(/^https:\/\/www.instagram.com/));
      await wait(() => page('window.startrail.accounts().then(a=>a[0].status==="challenge")'));
      assert.equal(await run(site, 'typeof window.startrail'), 'undefined');
      assert.equal(await page('window.startrail.confirmAccount("Instagram")'), false);
      assert.equal(await page('window.startrail.openSkydive("Instagram","blocked")'), 'blocked');
      await wait(() => page('document.querySelector(".accountHint")?.innerText.includes("Stop")'));
      assert.equal(await page('window.startrail.accounts().then(a=>a[0].saved)'), false);
      await run(
        site,
        'history.replaceState(null,"","/");document.body.innerHTML=\'<a href="/direct/inbox/">Inbox</a>\'',
      );
      await wait(() => page('window.startrail.accounts().then(a=>a[0].status==="connected")'));
      assert.ok(await page('window.startrail.launchPlatform("Instagram")'));
      assert.equal(await page('window.startrail.launchPlatform("unknown")'), false);
      if (process.env.STARTRAIL_TEST_VAULT === '1') {
        const { Vault } = await import('../desktop/electron/accounts.mjs');
        const vault = new Vault(join(home, 'Desktop', 'Accounts'), safeStorage);
        await vault.save({ account: 'fixture', password: 'fixture-only', automatic: true });
        await site.loadURL('https://www.instagram.com/accounts/login/');
        await wait(() => page('window.startrail.accounts().then(a=>a[0].status==="challenge")'));
        await site.reload();
        await wait(() => page('window.startrail.accounts().then(a=>a[0].status==="login")'));
        await delay(1250);
        assert.equal(await run(site, 'document.querySelector("input[type=password]")?.value'), '');
        vault.clear();
        console.log('PASS one automatic login after expiry, no repeated attempt on verification');
      }
      profile.protocol.unhandle('https');
      profile.protocol.handle(
        'https',
        () => new Response(fake, { status: 400, headers: { 'Content-Type': 'text/html' } }),
      );
      await site.loadURL('https://www.instagram.com/accounts/login/');
      await delay(1200);
      const failure = await page('window.startrail.accounts().then(rows=>rows[0])');
      assert.equal(failure.status, 'error');
      assert.equal(failure.httpError, 400);
      console.log('PASS HTTP 400 is not a login prompt');
      // Return from the external Instagram window before interacting with the main window.
      root.show();
      root.focus();
      const tiktok = session.fromPartition('persist:channel-www.tiktok.com');
      tiktok.protocol.handle(
        'https',
        () => new Response('<main>profile</main>', { headers: { 'Content-Type': 'text/html' } }),
      );
      await page(`document.querySelector('[aria-label="返回账号列表"]').click()`);
      await wait(() => page(`!!document.querySelector('[aria-label="连接 TikTok"]')`));
      await page(`document.querySelector('[aria-label="连接 TikTok"]').click()`);
      const tk = await wait(() => find(/^https:\/\/www.tiktok.com/));
      const tkState = () =>
        page('window.startrail.accounts().then(a=>a.find(r=>r.platform==="TikTok"))');
      await wait(async () => (await tkState()).canConfirm);
      await wait(() => page('!!document.querySelector(".accountHint button")'));
      assert.equal(
        await page('document.querySelector(".accountHint").innerText.includes("Stop")'),
        false,
      );
      await page('document.querySelector(".accountHint button").click()');
      await wait(async () => (await tkState()).status === 'confirmed').catch(async (err) => {
        console.log(
          'Fixture status',
          await tkState(),
          await run(tk, '[document.readyState,document.hidden]'),
          await page('document.querySelector(".accountHint")?.innerText'),
        );
        throw err;
      });
      await run(tk, `document.body.innerHTML='<input autocomplete="one-time-code">'`);
      await wait(async () => (await tkState()).status === 'challenge');
      assert.equal(await page('window.startrail.confirmAccount("TikTok")'), false);
      await run(tk, `document.body.innerHTML='<button data-e2e="top-login-button">Login</button>'`);
      await wait(async () => (await tkState()).status === 'login');
      assert.ok((await tkState()).expired);
      await run(tk, `document.body.innerHTML='<button data-e2e="profile-icon">Profile</button>'`);
      await wait(async () => (await tkState()).status === 'connected');
      console.log('PASS TikTok manual confirmation, challenge, expired login, reconnection');
      // Intercept only the outbound application launch. No real task or clipboard writes.
      const { ipcMain } = await import('electron');
      let launches = 0;
      ipcMain.removeHandler('studio:openSkydive');
      ipcMain.handle('studio:openSkydive', (_event, name) => {
        if (name !== 'TikTok') return 'blocked';
        launches++;
        return true;
      });
      const snapshot = () => page("fetch('/api/studio').then(r=>r.json())");
      const start = await page(
        `fetch('/api/studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'new',rev:0,options:{direction:'美妆',quantity:'1',market:'日本',platforms:['TikTok','YouTube']}})}).then(r=>r.json())`,
      );
      assert.equal(start.plan.next.platform, 'TikTok');
      root.webContents.reload();
      await delay(500);
      await wait(() => page('!!document.querySelector("button.plan")'));
      await page('document.querySelector("button.plan").click()');
      await wait(() => page('!!document.querySelector("#batch-result")'));
      await page(
        `[...document.querySelectorAll('button')].find(b=>b.innerText.includes('复制并打开 Skydive')).click()`,
      );
      await wait(() => launches === 1);
      const draft = (value) =>
        page(
          `(()=>{const el=document.querySelector('#batch-result');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event("input",{bubbles:true}));})()`,
        );
      await draft('partial');
      await run(tk, `document.body.innerHTML='<input autocomplete="one-time-code">' `);
      await wait(async () => (await tkState()).status === 'challenge');
      await wait(() => page('document.body.innerText.includes("已保留回执")'));
      assert.equal((await snapshot()).plan.next.ticket, start.plan.next.ticket);
      await draft('');
      await wait(async () => (await snapshot()).plan.next?.platform === 'YouTube');
      assert.deepEqual((await snapshot()).p.authPending, ['TikTok']);
      await run(tk, `document.body.innerHTML='<button data-e2e="profile-icon">Profile</button>'`);
      await wait(async () => !(await snapshot()).p.authPending.length);
      assert.equal((await snapshot()).plan.next.platform, 'YouTube');
      assert.equal(launches, 1);
      console.log(
        'PASS late challenge preserves draft, switches platform, requeues without relaunch',
      );
      // Exercise real IPC, persistence and renderer with synthetic delivery only.
      const {clipboard,shell}=await import('electron');
      const write=clipboard.writeText,open=shell.openPath;
      let copies=0;
      clipboard.writeText=()=>{copies++;};
      shell.openPath=async()=>'fixture: not launched';
      try {
        const rev=(await snapshot()).rev;
        const mobile=await page(`fetch('/api/studio',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'new',rev:${rev},options:{direction:'通勤底妆',quantity:'1',scope:'国内',route:'mobile',platforms:['小红书']}})}).then(r=>r.json())`);
        const showPlan=async()=>{
          root.webContents.reload();
          await delay(500);
          await wait(()=>page('!!document.querySelector("button.plan")'));
          await page('document.querySelector("button.plan").click()');
          await wait(()=>page('!!document.querySelector("#batch-result")'));
        };
        const issue=async ticket=>page(`fetch('/api/studio').then(r=>r.json()).then(db=>window.startrail.handoffMobile('小红书',db.brief,true,'${ticket}'))`);
        const current=()=>page('window.startrail.executionStatus()');
        const ticket=mobile.plan.next.ticket;
        assert.equal(await issue('invalid'),'blocked');
        assert.equal(await issue(ticket),false);
        assert.equal(await issue(ticket),'occupied');
        assert.equal(copies,1);
        const first=await current();
        await showPlan();
        await wait(()=>page('!!document.querySelector(".handoffState")'));
        assert.equal((await current()).attempt,first.attempt);
        await page('document.querySelector(".handoffState summary").click()');
        await page('document.querySelector(".handoffState input").click()');
        await wait(()=>page('!document.querySelector(".handoffState button").disabled'));
        await page('document.querySelector(".handoffState button").click()');
        await wait(async()=>!(await current()));
        const next=(await snapshot()).plan.next;
        assert.notEqual(next.ticket,ticket);
        assert.equal(next.query,mobile.plan.next.query);
        assert.equal(await issue(next.ticket),false);
        await showPlan();
        await draft('星迹-'+next.ticket+' 待核 示例笔记｜示例作者｜待核');
        await page(`[...document.querySelectorAll('button')].find(b=>b.innerText.includes('核对并导入本轮结果')).click()`);
        await wait(async()=>!(await current()));
        assert.equal((await snapshot()).p.clues.length,1);
        assert.equal((await snapshot()).p.trends.length,0);
        assert.equal(copies,2);
        console.log('PASS mobile lock, reload, explicit cancellation, ticket rotation and receipt release');
      } finally {
        clipboard.writeText=write;
        shell.openPath=open;
      }
      const image = nativeImage
        .createFromBitmap(Buffer.alloc(16 * 16 * 4, 255), { width: 16, height: 16 })
        .toPNG()
        .toString('base64');
      assert.equal((await windowsPairs([image, image], nativeImage))[0].distance, 0);
      const project = join(home, 'data', 'studio.json');
      if ((await import('node:fs')).existsSync(project))
        assert(!readFileSync(project, 'utf8').includes('fixture-only'));
      console.log(
        'PASS Electron shell, 7 platforms, private form, offline verification, resume event, external window, nativeImage',
      );
      app.exit(0);
    } catch (err) {
      console.error(err);
      app.exit(1);
    }
  }
  smoke();
}
