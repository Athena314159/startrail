import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {draft,audit} from '../src/ui/reports.js';
import {deliverStudio,deliveryStatus} from '../src/core/studio-delivery.js';

function scenario(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-doc-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const posts=Array.from({length:8},(_,i)=>({
    id:'E-00'+(i+1),work:'w'+i,author:'author'+i,market:i%2?'日本':'美国',platform:'Instagram',
    date:'2026-01-01',checked:true,repost:i>=5,signal:'点赞 12',url:'https://instagram.com/p/'+i,
    images:['https://example.org/img/'+i,'https://example.org/img/'+i+'-b']
  }));
  const v={samples:[{id:'T-001',name:'冰蓝眼妆',posts}],queries:['眼妆'],count:1,notes:['<img src="file:///local"/>']};
  const p={id:'p',goal:1,scene:'节日',prompt:'搜索眼妆',track:'美妆',start:'2026-01-01',end:'2026-01-31',versions:[v],locked:true};
  const req={project:'p',version:0,rev:1,approved:true};
  const save=()=>fs.writeFileSync(path.join(dir,'studio.json'),JSON.stringify({rev:1,projects:[p]}));
  save();
  return {dir,p,v,req,save};
}

test('两份报告保留证据索引、来源与图集，并区分转载和原创',t=>{
  const {p,v}=scenario(t);
  const report=draft(p,v,'竞品调研',0);
  assert.equal(report.match(/^\| E-/gm).length,8);
  assert.equal(report.match(/\[图2\]/g).length,8);
  assert.match(report,/5 位作者/);
  assert.match(report,/转载 3 篇/);
  assert.doesNotMatch(report,/<img/);
  assert.match(draft(p,v,'美术 PRD',0),/A-001/);
  assert.deepEqual(audit(p,v),[]);
  v.samples[0].posts[1].checked=false;
  assert.match(audit(p,v)[0],/核图/);
});

test('未批准、演示数据、过期批次及缺制作数量均拦截外发',async t=>{
  const {dir,p,v,req,save}=scenario(t);
  let calls=0;
  const run=()=>calls++;
  await assert.rejects(deliverStudio(dir,{...req,approved:false},run),/批准/);
  await assert.rejects(deliverStudio(dir,{...req,rev:0},run),/批次/);
  p.demo=true;save();
  await assert.rejects(deliverStudio(dir,req,run),/真实/);
  p.demo=false;v.count=null;save();
  await assert.rejects(deliverStudio(dir,req,run),/制作/);
  assert.equal(calls,0);
});

test('部分失败仅补发失败文档，读回核验通过后不重复创建',async t=>{
  const {dir,req}=scenario(t);
  let creates=0;
  const content=new Map();
  const run=async (_exe,cmd,args,body)=>{
    if(cmd==='+fetch')return {document:{content:content.get(args[1])}};
    if(++creates===2)throw Object.assign(new Error(),{definite:true});
    const url='https://test.feishu.cn/docx/'+creates;
    content.set(url,body);
    return {document:{url}};
  };
  assert.deepEqual((await deliverStudio(dir,req,run)).documents.map(x=>x.status),['published','failed']);
  await deliverStudio(dir,req,run);
  await deliverStudio(dir,req,run);
  assert.equal(creates,3);
  assert.ok(deliveryStatus(dir,req).documents.every(x=>x.status==='published'));
});

test('未知写入结果禁止重发，已取得链接仅重跑读取',async t=>{
  const {dir,req}=scenario(t);
  let writes=0,reads=0,last;
  const run=async (_exe,cmd,args,body)=>{
    if(cmd==='+fetch')return {document:{content:++reads===1?'截断':last}};
    if(++writes===1)throw Error('timeout');
    last=body;
    return {document:{url:'https://test.feishu.cn/docx/test'}};
  };
  await deliverStudio(dir,req,run);
  const result=await deliverStudio(dir,req,run);
  assert.deepEqual(result.documents.map(x=>x.status),['uncertain','published']);
  assert.equal(writes,2);
  assert.equal(reads,2);
});
