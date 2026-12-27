import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {draft,audit} from '../ui/reports.js';

function executable(){
  const fallback=[path.join(os.homedir(),'.npm-global/bin'),'/opt/homebrew/bin','/usr/local/bin',...(process.env.PATH||'').split(path.delimiter)];
  const paths=process.env.STARTRAIL_LARK_CLI?[process.env.STARTRAIL_LARK_CLI]:fallback.map(dir=>path.join(dir,process.platform==='win32'?'lark-cli.exe':'lark-cli'));
  return paths.find(file=>{
    if(!path.isAbsolute(file))return false;
    try{fs.accessSync(file,fs.constants.X_OK);return fs.statSync(file).isFile();}catch{return false;}
  });
}

function invoke(exe,command,args,content=''){
  return new Promise((resolve,reject)=>{
    const proc=execFile(exe,['docs',command,'--as','user','--doc-format','markdown',...args],{
      timeout:60000,maxBuffer:16*1024*1024,
      env:{...process.env,PATH:path.dirname(process.execPath)+path.delimiter+process.env.PATH}
    },(err,out,stderr)=>{
      for(const value of [out,stderr]){
        try{
          const reply=JSON.parse(value);
          if(!err&&reply.ok===true)return resolve(reply.data);
          if(reply.ok===false&&['authorization','authentication','validation','configuration','permission'].includes(reply.error?.type)){
            return reject(Object.assign(new Error('飞书拒绝请求，请检查登录与文档权限。'),{definite:true}));
          }
        }catch{ /* Unclear responses cannot safely be retried. */ }
      }
      reject(Object.assign(new Error('请核对云空间中的实际结果。'),{definite:err?.code==='ENOENT'||err?.code===10}));
    });
    proc.stdin.on('error',()=>{});
    proc.stdin.end(content);
  });
}

const reject=(message,status=422)=>{throw Object.assign(new Error(message),{status});};
function snapshot(dir,{project,version},remote){
  const db=remote?{rev:remote.rev,projects:remote.p?[remote.p]:[]}:JSON.parse(fs.readFileSync(path.join(dir,'studio.json'),'utf8'));
  const p=db.projects.find(q=>q.id===project);
  if(!p||!Number.isInteger(version)||!p.versions[version]) reject('未找到已确认的样本版本。',404);
  const v=p.versions[version];
  const docs=['竞品调研','美术 PRD'].map(tab=>{
    const content=draft(p,v,tab,version);
    const hash=createHash('sha256').update(JSON.stringify([project,version,tab,content])).digest('hex');
    const file=path.join(dir,'delivery-'+hash+'.json');
    const title='星迹 · '+p.track+' · '+content.split('\n')[0].slice(2)+' · '+hash.slice(0,8);
    const state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{title,status:'pending'};
    return {content,file,state};
  });
  return {rev:db.rev,p,v,docs};
}

function save({file,state}){
  fs.writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600});
  fs.renameSync(file+'.tmp',file);
}

export function deliveryStatus(dir,req,remote){
  return {configured:Boolean(executable()),documents:snapshot(dir,req,remote).docs.map(d=>d.state)};
}

function verifiedURL(value){
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||!/(^|\.)(feishu\.cn|larksuite\.com)$/.test(url.hostname)||!url.pathname.startsWith('/docx/'))reject('无法核验文档地址。');
  return url.href;
}

// A persisted uncertainty marker precedes every external write. A lost response
// never causes automatic re-creation. Known links can be rechecked read-only.
export async function deliverStudio(dir,req,run=invoke,cloud){
  if(req.approved!==true)reject('请先明确批准两份文档的发布。',403);
  const remote=cloud?await cloud.workspace({project:req.project}):undefined;
  const {p,v,rev,docs}=snapshot(dir,req,remote);
  if(rev!==req.rev||!p.locked||p.versions.at(-1)!==v)reject('批次已变化，请重新确认预览。',409);
  if(p.demo||!v.count||audit(p,v).length)reject('请先完成真实样本、证据复核及制作数量确认。');
  const exe=executable();
  if(!exe&&run===invoke)reject('本机未配置飞书 CLI。',503);
  for(const doc of docs){
    if(cloud)await cloud.claim(dir,req);
    else if(snapshot(dir,req).rev!==rev)reject('项目已更新，已停止后续交付。',409);
    // Another request may have completed during the preceding await.
    if(fs.existsSync(doc.file))doc.state=JSON.parse(fs.readFileSync(doc.file,'utf8'));
    const s=doc.state;
    if(s.status==='published'||(s.status==='uncertain'&&!s.url))continue;
    if(!s.url){
      s.status='uncertain';
      s.error='写入结果未知，请按标题核对飞书云空间，暂不重复创建。';
      save(doc);
      try{
        const reply=await run(exe,'+create',['--title',s.title,'--content','-'],doc.content);
        s.url=verifiedURL(reply.document.url);
        if(reply.warnings?.length)s.warning='飞书返回导入警告，请核对文档格式。';
      }catch(error){
        if(error.definite){s.status='failed';s.error='飞书未接受请求，请检查登录和写入权限。';}
        save(doc);
        continue;
      }
    }
    s.status='uncertain';
    s.error='已取得链接，等待读回核验。重试只会复查此文档。';
    save(doc);
    try{
      const reply=await run(exe,'+fetch',['--doc',verifiedURL(s.url)]);
      const text=reply.document.content;
      const ids=doc.content.match(/\b[TEA]-\d{3,}\b/g)||[];
      if(typeof text==='string'&&text.includes('评审备注')&&text.includes('规则复核')&&ids.every(id=>text.includes(id))){
        s.status='published';
        delete s.error;
      }
    }catch{ /* Preserve the URL so a retry only performs a read. */ }
    save(doc);
  }
  return {configured:Boolean(exe),documents:docs.map(d=>d.state)};
}
