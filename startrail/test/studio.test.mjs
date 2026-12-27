import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {studio} from '../src/core/studio.js';

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'startrail-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let db=studio(dir);
  return (type,text,extra={})=>db=studio(dir,{project:db.p?.id,rev:db.rev,type,text,...extra});
}
test('恢复后超额需要再筛选，确认与修改分版',t=>{
  const run=fixture(t);
  const {p}=run('demo');
  assert.equal(p.trends[0].posts.length,8);
  assert.equal(p.trends[0].authors,5);
  assert.equal(p.trends[8].state,'潜在');
  run('remove',null,{id:'T-001'});
  assert.equal(run().p.trends[6].state,'入选');
  run('chat','恢复刚才那个蓝色眼妆');
  assert.equal(run().p.trends[0].state,'入选');
  assert.equal(run('chat','确认这批').p.versions.length,0);
  run('chat','移除 T-007');
  assert.equal(run('chat','这批可以再看看吗').p.versions.length,0);
  const v=run('chat','这批可以，选 2 款给美术做').p.versions[0];
  assert.equal(v.samples.length,6);
  assert.equal(v.count,2);
  run('chat','重新筛选');
  run('remove',null,{id:'T-001'});
  assert.equal(run().p.versions[0].samples[0].id,'T-001');
});
test('重复导入、缺口、暂停、恢复和项目间地域隔离',t=>{
  const run=fixture(t);
  const {p}=run('new','本月日本美妆 2 个趋势');
  const posts=[1,2,3].map(i=>({trend:'冰蓝眼妆',date:p.end,market:'日本',author:'作者'+i,work:'作品'+i,checked:true,signal:'点赞 125',repost:false,platform:'Instagram',url:'https://instagram.com/p/'+i,images:['https://example.org/a.jpg']}));
  const batch={posts,query:'青',cursor:'next'};
  run('import',null,{batch});
  const db=run('import',null,{batch});
  assert.equal(db.p.trends[0].posts.length,3);
  assert.match(db.brief,/还缺 1/);
  assert.equal(run('chat','额度用尽').brief,'');
  assert.throws(()=>run('import',null,{batch}));
  assert.match(run('chat','继续').brief,/next/);
  run('chat','删除 T-001');
  assert.doesNotMatch(run('new','巴西美妆 3 个趋势').brief,/冰蓝/);
  assert.match(run('new','日本美妆 3 个趋势').brief,/冰蓝/);
  assert.throws(()=>run('new','日本美妆 3 个趋势',{rev:0}),/刷新/);
});
test('导入失败整批回滚，转载不构成原创证据',t=>{
  const run=fixture(t);
  const {p}=run('new','近 7 天美国设计 1 个趋势');
  const posts=[1,2,3].map(i=>({trend:'拼图',date:p.end,market:'美国',author:'a'+i,work:'w'+i,checked:true,repost:i===3,signal:'点赞 99',platform:'X',url:'https://x.com/a/status/'+i,images:['https://example.org/a.jpg']}));
  assert.throws(()=>run('import',null,{batch:{query:'a',posts:[...posts,{}]}}));
  assert.equal(run().p.seq,0);
  assert.equal(run('import',null,{batch:{query:'a',posts}}).p.trends[0].state,'潜在');
});
test('单帖剔除会重新检查资格，合并保留原帖及原编号',t=>{
  const run=fixture(t);
  const {p}=run('demo');
  const trend=p.trends[3];
  const code=trend.posts[0].id;
  assert.equal(run('chat','剔除 '+code).p.trends[3].state,'潜在');
  assert.equal(run('chat','恢复 '+code).p.trends[3].state,'备选');
  assert.equal(run('chat','代表图 E-002').p.trends[0].posts[0].id,'E-002');
  const merged=run('chat','合并 T-002 到 T-001').p;
  assert.equal(merged.trends[0].posts.length,12);
  assert.equal(merged.trends[1].id,'T-003');
});
