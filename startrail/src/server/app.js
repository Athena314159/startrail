import {checkVideo} from '../core/studio-youtube.js';
import {codexPlan,planInput} from '../core/studio-codex.js';
import { compareImages } from '../core/vision.js';
import {deliverStudio,deliveryStatus} from '../core/studio-delivery.js';
import { studio } from '../core/studio.js';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginMarked } from '../adapters/social.js';
import { LANGUAGES } from '../core/languages.js';
import { DIRECTION_HOTSPOT, STUDY_TRACKS, describeParams } from '../core/modes.js';
import { createService } from '../core/service.js';
import { pushFeishu } from '../core/export.js';
import { CATEGORIES as RESOURCE_CATEGORIES } from '../library/resources.js';
import { merge, read, restore, snapshots } from '../library/store.js';
import { loadConfig, publicConfig, saveLocalConfig } from '../config.js';
import { createPlanner } from '../model/planner.js';
import { VERSION } from '../version.js';
import zlib from 'node:zlib';

const uiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../ui');
const STATIC = {
  '/classic': ['index.html', 'text/html; charset=utf-8'],
  '/reports.js': ['reports.js', 'text/javascript; charset=utf-8'],
  '/similarity.js': ['similarity.js', 'text/javascript; charset=utf-8'],
  '/studio.js': ['dist/studio.js', 'text/javascript; charset=utf-8'],
  '/studio.css': ['dist/studio.css', 'text/css; charset=utf-8'],
  '/': ['studio.html', 'text/html; charset=utf-8'],
  '/index.html': ['studio.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
};

async function workspace(runtime,action,proposal){
  const result=runtime.cloud ? await runtime.cloud.workspace(action,proposal) : studio(runtime.dataDir,action,proposal);
  if(runtime.localOrigin && result.projects){
    result.desktop=true;
    result.frames=fs.existsSync(path.join(runtime.dataDir,'frames','1.jpg'));
    const p=result.p;
    if(p)result.covers=p.trends.filter(t=>fs.existsSync(path.join(runtime.dataDir,p.id+'-'+t.id+'.cover'))).map(t=>t.id);
  }
  return result;
}

function coverType(bytes){
  const magic=bytes.subarray(0,8).toString('hex');
  if(magic==='89504e470d0a1a0a')return 'image/png';
  if(magic.startsWith('ffd8ff'))return 'image/jpeg';
  if(magic.startsWith('52494646')&&bytes.toString('ascii',8,12)==='WEBP')return 'image/webp';
  return '';
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'cache-control': 'no-store', ...headers });
  res.end(body);
}

function json(res, status, payload) {
  send(res, status, JSON.stringify(payload), { 'content-type': 'application/json; charset=utf-8' });
}

function libraryRoot(runtime) {
  return path.resolve(runtime.libraryDir || path.join(runtime.cwd || process.cwd(), 'library'));
}

async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error('请求过大');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('请求不是 JSON');
    error.status = 400;
    throw error;
  }
}

async function defaultProbe(runtime) {
  let searxng = 'offline';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    const response = await fetch(new URL('/healthz', runtime.config.searxngURL), { signal: controller.signal });
    clearTimeout(timer);
    searxng = response.ok ? 'online' : 'offline';
  } catch {
    searxng = 'offline';
  }
  return {
    searxng,
    xiaohongshu: loginMarked(path.join(runtime.dataDir, 'browser', 'xiaohongshu')) ? 'login-recorded' : 'absent',
    douyin: loginMarked(path.join(runtime.dataDir, 'browser', 'douyin')) ? 'login-recorded' : 'absent',
  };
}

export function createApp(runtime) {
  const service = runtime.service || createService(runtime);
  const planning = new Set();
  return http.createServer(async (req, res) => {
    try {
      if(runtime.cloud && (!runtime.localOrigin || (req.method!=='GET' && req.headers.origin!==runtime.localOrigin())))return json(res,403,{error:'云端只接受本机工作台请求'});
      if (runtime.localOrigin) {
        const origin = runtime.localOrigin();
        if (`http://${req.headers.host}` !== origin
          || (req.headers.origin && req.headers.origin !== origin)
          || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) {
          return json(res, 403, { error: '桌面应用仅接受本机工作台的请求' });
        }
      }
      const url = new URL(req.url, 'http://127.0.0.1');
      const { pathname } = url;
      if(runtime.cloud?.status){
        if(pathname==='/api/studio/sync'){
          if(req.method==='POST'&&req.headers['content-type']==='application/json'){
            const {resolve,rev}=await readBody(req,100);
            if(resolve===true)runtime.cloud.resolve(rev);
            void runtime.cloud.sync();
          } else if(req.method!=='GET')return json(res,405,{error:'需要 JSON'});
          return json(res,200,runtime.cloud.status());
        }
        // Never expose legacy model, settings, or paid search routes to the local-first app.
        if(!['/','/index.html','/studio.js','/studio.css','/api/studio'].includes(pathname) &&
            !/^\/(?:api\/studio|frames|covers)\//.test(pathname))
            return json(res,404,{error:'此版本仅开放研究工作台'});
      }
      const match=pathname.match(/^\/covers\/([0-9a-f-]{36})\/(T-\d{3,})$/);
      if(runtime.localOrigin && match){
        const file=path.join(runtime.dataDir,match[1]+'-'+match[2]+'.cover');
        if(req.method==='POST' && req.headers.origin===runtime.localOrigin() && req.headers['content-type']==='application/json'){
          const {data}=await readBody(req,16_000_000);
          if(data===null)fs.rmSync(file,{force:true});
          else{
            const bytes=Buffer.from(String(data),'base64');
            if(!coverType(bytes))return json(res,422,{error:'请选择 JPEG、PNG 或 WebP 图片'});
            fs.writeFileSync(file+'.tmp',bytes,{mode:0o600});
            fs.renameSync(file+'.tmp',file);
          }
          return json(res,200,{ok:true});
        }
        if(req.method==='GET' && fs.existsSync(file)){
          const bytes=fs.readFileSync(file);
          return send(res,200,bytes,{'content-type':coverType(bytes),'x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'});
        }
        return send(res,404,'');
      }
      if (runtime.localOrigin && /^\/frames\/[1-9]$/.test(pathname)) {
        const base = path.join(runtime.dataDir,'frames',pathname.at(-1));
        for(const ext of ['png','jpg']){
          const file=base+'.'+ext;
          if(fs.existsSync(file)) return send(res,200,fs.readFileSync(file),{
            'content-type':ext==='jpg'?'image/jpeg':'image/png','cross-origin-resource-policy':'same-origin'
          });
        }
        return send(res,404,'');
      }
      if (pathname === '/api/studio/plan' || pathname === '/api/studio/video') {
        if (!runtime.localOrigin || req.method !== 'POST' || req.headers.origin !== runtime.localOrigin()
          || req.headers['content-type'] !== 'application/json') return json(res,403,{error:'仅允许本机工作台请求规划'});
        const {project,rev,url:source}=await readBody(req,4096);
        const current=await workspace(runtime,{project});
        if (!current.p || current.p.id!==project || current.rev!==rev)
          return json(res,409,{error:'任务已变化，请刷新后重试。'});
        if (pathname === '/api/studio/video') {
          const p=current.p;
          const clue=p.clues?.find(c=>c.platform==='YouTube' && c.url===source);
          if(!clue||p.locked||p.paused||p.demo)return json(res,422,{error:'当前不能核对这条线索。'});
          const meta=await checkVideo(clue.url);
          return json(res,200,await workspace(runtime,{project,rev,type:'clue.verify',url:source},meta));
        }
        if (planning.has(project))return json(res,409,{error:'本项目正在规划，请勿重复提交。'});
        const input=planInput(current.p,current.plan);
        planning.add(project);
        const controller=new AbortController();
        res.once('close',()=>controller.abort());
        try {
          const proposal=await (runtime.codexPlan || codexPlan)(input,controller.signal);
          if(!controller.signal.aborted)return json(res,200,await workspace(runtime,{project,rev,type:'agent.plan'},proposal));
        } catch(err) {
          if(err.status===429&&!controller.signal.aborted)
            return json(res,200,await workspace(runtime,{project,rev,type:'chat',text:'额度用尽'}));
          throw err;
        } finally {planning.delete(project);}
        return;
      }
      if (pathname === '/api/studio/vision') {
        if (!runtime.localOrigin || req.method !== 'POST' || req.headers.origin !== runtime.localOrigin()
          || req.headers['content-type'] !== 'application/json') return json(res,403,{error:'仅允许在本机桌面版对照图片'});
        const {images} = await readBody(req,8_000_000);
        return json(res,200,await compareImages(images));
      }
      if(pathname === '/api/studio/delivery' && req.method==='GET'){
        const query={project:url.searchParams.get('project'),version:Number(url.searchParams.get('version'))};
        const snapshot=runtime.cloud?await runtime.cloud.workspace({project:query.project}):undefined;
        return json(res,200,deliveryStatus(runtime.dataDir,query,snapshot));
      }
      if(pathname === '/api/studio/deliver'){
        if(!runtime.localOrigin || req.method!=='POST'||req.headers.origin!==runtime.localOrigin()
          || req.headers['content-type']!=='application/json') return json(res,403,{error:'仅允许在桌面工作台确认交付'});
        return json(res,200,await deliverStudio(runtime.dataDir,await readBody(req,2048),undefined,runtime.cloud));
      }
      if (pathname === '/api/studio') {
        if (req.method === 'GET') return json(res,200,await workspace(runtime,{project:url.searchParams.get('id')}));
        if (req.method === 'POST' && req.headers['content-type'] === 'application/json') {
          return json(res, 200, await workspace(runtime,await readBody(req,8_000_000)));
        }
        return json(res, 415, { error: '需要 JSON' });
      }
      if (req.method === 'GET' && STATIC[pathname]) {
        const [file, type] = STATIC[pathname];
        const full = path.join(uiDir, file);
        return send(res, 200, fs.readFileSync(full), { 'content-type': type });
      }
      if (req.method === 'GET' && pathname === '/api/meta') {
        return json(res, 200, {
          version: VERSION,
          product: '星迹',
          direction: DIRECTION_HOTSPOT,
          tracks: STUDY_TRACKS,
          languages: LANGUAGES,
          defaultEngine: 'model',
          engines: [
            { id: 'model', label: '调用模型', default: true },
            { id: 'rules', label: '纯规则', default: false },
          ],
          resourceCategories: RESOURCE_CATEGORIES,
          params: {
            work: describeParams('work'),
            thesis: describeParams('study', 'thesis'),
            design: describeParams('study', 'design'),
          },
          model: publicConfig(runtime.config),
        });
      }
      if (req.method === 'GET' && pathname === '/api/health') {
        const probe = runtime.probe ? await runtime.probe() : await defaultProbe(runtime);
        return json(res, 200, { version: VERSION, ...probe, model: publicConfig(runtime.config).mode });
      }
      if (req.method === 'GET' && pathname === '/api/settings') return json(res, 200, publicConfig(runtime.config));
      if (req.method === 'POST' && pathname === '/api/settings') {
        const body = await readBody(req);
        const partial = {};
        for (const slot of ['primary', 'backup', 'paid']) {
          if (!body[slot]) continue;
          partial[slot] = {};
          for (const key of ['baseURL', 'model', 'apiKey', 'unitUsd']) {
            if (body[slot][key]) partial[slot][key] = body[slot][key];
          }
        }
        if (body.searxngURL) partial.searxngURL = body.searxngURL;
        if (body.mailto !== undefined) partial.mailto = String(body.mailto || '');
        if (body.feishuWebhook) partial.feishuWebhook = body.feishuWebhook;
        saveLocalConfig(partial, runtime.cwd || process.cwd());
        runtime.config = loadConfig({ cwd: runtime.cwd || process.cwd(), env: process.env });
        runtime.planner = createPlanner(runtime.config, { fetchImpl: runtime.fetchImpl || globalThis.fetch });
        return json(res, 200, publicConfig(runtime.config));
      }
      if (req.method === 'GET' && pathname === '/api/presets') return json(res, 200, service.presets());
      if (req.method === 'POST' && pathname === '/api/presets') return json(res, 200, service.savePreset(await readBody(req)));
      if (req.method === 'DELETE' && pathname === '/api/presets') {
        service.deletePreset(url.searchParams.get('name') || '');
        return json(res, 200, service.presets());
      }
      if (req.method === 'POST' && pathname === '/api/tasks') return json(res, 201, await service.create(await readBody(req)));
      if (req.method === 'GET' && pathname === '/api/tasks') return json(res, 200, service.list());
      const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)(?:\/(confirm|run|export|images\/([^/]+)))?$/);
      if (taskMatch) {
        const id = decodeURIComponent(taskMatch[1]);
        if (!/^task_[a-z0-9]+$/i.test(id)) return json(res, 404, { error: '找不到这个任务' });
        const action = taskMatch[2] || '';
        const image = taskMatch[3] ? path.basename(decodeURIComponent(taskMatch[3])) : '';
        if (req.method === 'GET' && !action) return json(res, 200, service.get(id));
        if (req.method === 'POST' && action === 'confirm') return json(res, 200, service.confirm(id, (await readBody(req)).queries));
        if (req.method === 'POST' && action === 'run') {
          if (url.searchParams.get('wait') === '1') return json(res, 200, await service.run(id));
          service.run(id).catch(() => {});
          return json(res, 202, { id, status: 'running' });
        }
        if (req.method === 'GET' && action === 'export') {
          const { pack } = service.exportTask(id);
          const feishu = await pushFeishu(pack.feishu, { fetchImpl: runtime.fetchImpl || globalThis.fetch, webhook: runtime.config.feishuWebhook });
          return send(res, 200, pack.zip, {
            'content-type': 'application/zip',
            'content-disposition': `attachment; filename="startrail-${id}.zip"`,
            'x-feishu-status': feishu.status,
          });
        }
        if (req.method === 'GET' && image) {
          const full = path.join(runtime.dataDir, 'tasks', id, 'images', image);
          if (!full.startsWith(path.join(runtime.dataDir, 'tasks', id, 'images')) || !fs.existsSync(full)) {
            return json(res, 404, { error: '找不到图片' });
          }
          const type = image.endsWith('.png') ? 'image/png' : image.endsWith('.webp') ? 'image/webp' : image.endsWith('.gif') ? 'image/gif' : 'image/jpeg';
          return send(res, 200, fs.readFileSync(full), { 'content-type': type });
        }
      }
      if (req.method === 'POST' && pathname === '/api/queue/run') {
        if (url.searchParams.get('wait') === '1') return json(res, 200, await service.runQueue());
        service.runQueue().catch(() => {});
        return json(res, 202, { status: 'running' });
      }
      if (req.method === 'POST' && pathname === '/api/import/v3') return json(res, 200, service.importV3(await readBody(req)));
      if (pathname === '/api/library' || pathname.startsWith('/api/library/')) {
        const root = libraryRoot(runtime);
        const category = url.searchParams.get('category') || '';
        if (req.method === 'GET' && pathname === '/api/library') return json(res, 200, read(root, category));
        if (req.method === 'GET' && pathname === '/api/library/snapshots') return json(res, 200, snapshots(root, category));
        if (req.method === 'GET' && pathname === '/api/library/archive') {
          const data = read(root, category);
          const body = zlib.gzipSync(Buffer.from(JSON.stringify(data), 'utf8'));
          return send(res, 200, body, {
            'content-type': 'application/gzip',
            'content-disposition': `attachment; filename="startrail-${category}.json.gz"`,
          });
        }
        if (req.method === 'POST' && pathname === '/api/library/merge') {
          const body = await readBody(req, 10_000_000);
          return json(res, 200, merge(root, body.resource_category, body));
        }
        if (req.method === 'POST' && pathname === '/api/library/restore') {
          const body = await readBody(req);
          return json(res, 200, restore(root, body.resource_category, body.snapshot));
        }
      }
      if (req.method === 'GET' && pathname.startsWith('/library/')) {
        const root = libraryRoot(runtime);
        const rel = decodeURIComponent(pathname.slice('/library/'.length));
        const target = path.resolve(root, rel);
        if (!target.startsWith(`${root}${path.sep}`) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
          return json(res, 404, { error: '找不到资源文件' });
        }
        const type = target.endsWith('.html') ? 'text/html; charset=utf-8' : target.endsWith('.json') ? 'application/json; charset=utf-8' : target.endsWith('.gz') ? 'application/gzip' : target.endsWith('.txt') || target.endsWith('.md') ? 'text/plain; charset=utf-8' : 'application/octet-stream';
        return send(res, 200, fs.readFileSync(target), { 'content-type': type });
      }
      return json(res, 404, { error: '没有这个接口' });
    } catch (error) {
      json(res, error.status || 500, { error: error.message || '请求失败' });
    }
  });
}
