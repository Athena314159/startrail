import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {studio} from '../src/core/studio.js';

function workspace(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'startrail-recovery-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let state=studio(dir);
  function run(type,data={}) {
    state=studio(dir,{type,project:state.p?.id,rev:state.rev,...data});
    return state;
  }
  function batch(data) {
    const {id:jobId,query}=state.plan.next;
    return run('import',{batch:{jobId,query,...data}});
  }
  // The child must recover the project and revision from disk before acting.
  function restart(command='') {
    const moduleURL=new URL('../src/core/studio.js',import.meta.url).href;
    const child=spawnSync(process.execPath,['--input-type=module','-e',
      `import {studio} from ${JSON.stringify(moduleURL)};
       const [,dir,text]=process.argv;
       const saved=studio(dir);
       const next=text?studio(dir,{type:'chat',text,project:saved.p.id,rev:saved.rev}):saved;
       process.stdout.write(JSON.stringify(next));`,dir,command],
      {encoding:'utf8',maxBuffer:4*1024*1024});
    assert.equal(child.status,0,child.stderr);
    state=JSON.parse(child.stdout);
    return state;
  }
  return {run,batch,restart,chat:text=>run('chat',{text})};
}

// Each three independent posts count as one trend. No network access.
function rows(date,first,count) {
  return Array.from({length:count*3},(_,offset)=>{
    const i=(first-1)*3+offset+1;
    return {trend:'合成样本'+Math.ceil(i/3),market:'日本',platform:'Instagram',date,
      author:'作者'+i,work:'作品'+i,signal:'点赞 100',checked:true,repost:false,
      url:'https://instagram.com/p/synthetic-'+i,images:['https://example.invalid/'+i+'.jpg']};
  });
}
const selected=p=>p.trends.filter(t=>t.state==='入选').map(t=>t.id);

test('50/50 删三恢复一，跨进程续查日本，只补两项，保留额外备选并锁定',t=>{
  const c=workspace(t);
  const start=c.run('new',{text:'本月日本、美国美妆 50 个趋势'});
  const first=start.plan.next;
  const posts=rows(start.p.end,1,50);
  const full=c.batch({posts,cursor:'jp-2'});
  assert.equal(selected(full.p).length,50);
  assert.equal(full.plan.status,'complete');
  assert.equal(full.plan.next,null);
  for(const id of ['T-001','T-002','T-003']) c.run('remove',{id});
  assert.equal(c.chat('恢复 T-002').plan.remaining,2);
  const focused=c.chat('多看日本');
  const restored=c.restart();
  assert.deepEqual(restored.plan.next,focused.plan.next);
  assert.deepEqual(restored.p.focus,['日本']);
  assert.deepEqual(selected(restored.p),selected(focused.p));
  assert.equal(selected(restored.p).length,48);
  assert.equal(restored.plan.remaining,2);
  assert.match(restored.brief,/还缺 2 个/);
  const next=restored.plan.next;
  assert.deepEqual([next.market,next.platform,next.query,next.cursor],
    ['日本','Instagram',first.query,'jp-2']);
  assert.throws(()=>c.batch({jobId:first.id,posts,cursor:'jp-2'}),/旧轮次/);
  const paused=c.batch({status:'quota'});
  assert.equal(paused.plan.status,'quota');
  assert.equal(paused.brief,'');
  assert.equal(c.restart().plan.next,null);
  assert.equal(c.chat('继续暂停').plan.status,'quota');
  assert.throws(()=>c.run('import',{batch:{jobId:next.id,query:next.query,posts:[]}}),/不能导入/);
  assert.deepEqual(c.restart('额度已恢复').plan.next,next);
  const result=c.batch({done:true,posts:[...posts.slice(0,6),...rows(start.p.end,51,3)]});
  assert.equal(result.plan.status,'complete');
  assert.equal(result.plan.next,null);
  assert.equal(result.plan.remaining,0);
  assert.deepEqual(selected(result.p),[...selected(restored.p),'T-051','T-052']);
  assert.deepEqual(result.p.trends.filter(t=>t.state==='已移除').map(t=>t.id),['T-001','T-003']);
  assert.equal(result.p.trends.at(-1).state,'备选');
  assert.equal(result.p.seq,159);
  assert.deepEqual(result.p.history.map(h=>[h.query,h.from,h.done,h.added]),
    [[first.query,'',false,150],[first.query,'jp-2',true,9]]);
  assert.throws(()=>c.run('import',{batch:{query:next.query,posts:[]}}),/已达标/);
  assert.equal(c.chat('确认这批').plan.status,'locked');
  c.chat('制作 12 款');
  const locked=c.restart();
  assert.equal(locked.p.versions[0].count,12);
  assert.equal(locked.p.goal,50);
  assert.deepEqual(locked.p.versions[0].samples.map(t=>t.id),selected(result.p));
  assert.equal(locked.plan.next,null);
  assert.throws(()=>c.run('remove',{id:'T-002'}),/重新筛选/);
  c.chat('重新筛选');
  assert.equal(c.chat('移除 T-002').plan.remaining,0);
  const reopened=c.chat('移除 T-004');
  assert.equal(reopened.plan.remaining,1);
  assert.notDeepEqual([reopened.plan.next.market,reopened.plan.next.platform,reopened.plan.next.query],
    ['日本','Instagram',first.query]);
  assert.deepEqual(reopened.p.versions[0],locked.p.versions[0]);
});

test('拆分保留证据编号，重核两组资格，整组撤销合并恢复编号与旧名路由',t=>{
  const c=workspace(t);
  const {p}=c.run('new',{text:'本月日本美妆 3 个趋势'});
  c.batch({posts:rows(p.end,1,2),cursor:'next'});
  const original=c.restart().p;
  for(const command of ['拆分 T-001 E-001 E-004 为 混组','拆分 T-001 E-001 E-002 E-003 为 全部',
    '拆分 T-001 E-001 为 合成样本2','拆分 T-001 E-001 为 #']){
    assert.deepEqual(c.chat(command).p.trends,original.trends);
  }
  assert.equal(c.chat('合并 T-002 到 T-001').plan.remaining,2);
  assert.equal(c.chat('拆分 T-001 E-001 为 合成样本2').p.trends.length,1);
  const undo=c.restart('拆分 T-001 E-004 E-005 E-006 为 新名称');
  assert.equal(undo.plan.remaining,1);
  assert.deepEqual(selected(undo.p),['T-001','T-002']);
  assert.deepEqual(undo.p.trends.map(t=>t.posts),original.trends.map(t=>t.posts));
  const extra={...rows(p.end,3,1)[0],trend:'合成样本2'};
  const again=c.batch({posts:[extra],cursor:'next-2'});
  assert.deepEqual(again.p.trends.map(t=>t.posts.length),[3,4]);
  const split=c.chat('拆分 T-001 E-001 E-002 为 另一种妆效');
  assert.equal(split.plan.remaining,2);
  assert.deepEqual(split.p.trends.map(t=>[t.id,t.state,t.posts.map(e=>e.id)]),[
    ['T-001','潜在',['E-003']],['T-002','入选',['E-004','E-005','E-006','E-007']],
    ['T-003','潜在',['E-001','E-002']]
  ]);
  assert.equal(c.chat('合并 T-003 到 T-001').plan.remaining,1);
  const redo=c.chat('拆分 T-001 E-001 E-002 为 另一种妆效');
  assert.equal(redo.p.trends.at(-1).id,'T-003');
  assert.equal(redo.plan.remaining,2);
});
