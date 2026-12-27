import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { studio } from '../src/core/studio.js';

function client(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'studio-plan-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let current = studio(dir);
  const run = (type, options={}) => {
    current = studio(dir,{ type, rev:current.rev, project:current.p?.id, ...options });
    return current;
  };
  return {
    run, read:()=>run(), start:text=>run('new',{text}), chat:text=>run('chat',{text}),
    share:()=>studio(dir,{type:'memory.export'}).memory,
    receive:bundle=>run('memory.import',{bundle}),
    batch:(data={})=>{
      const { id:jobId, query }=current.plan.next;
      return run('import',{batch:{jobId,query,posts:[],...data}});
    },
  };
}
function rows(date) {
  return [1,2,3].map(i=>({trend:'冰蓝眼妆',date,market:'日本',author:'作者'+i,work:'作品'+i,checked:true,
    perceptualHash:'0f02b4eeff330055', signal:'点赞 125',repost:false,platform:'Instagram',
    url:'https://instagram.com/p/'+i,images:['https://example.org/a.jpg']}));
}
test('按需求顺序分市场探索，完成首轮后续查原游标，拒绝迟到的重复页',t=>{
  const c=client(t);
  const first=c.start('本月巴西和日本拼图设计 5 个趋势').plan.next;
  assert.deepEqual([first.market,first.platform],['巴西','TikTok']);
  assert.match(first.query,/colagem/);
  const second=c.batch({cursor:'C1'}).plan.next;
  assert.equal(second.market,'日本');
  assert.match(second.query,/コラージュ/);
  const plan=c.batch({done:true}).plan;
  assert.equal(plan.next.cursor,'C1');
  assert.equal(plan.rounds,2);
  assert.throws(()=>c.batch({jobId:first.id}),/旧轮次/);
  assert.equal(c.read().plan.rounds,2);
  assert.notEqual(c.batch({cursor:'C1'}).plan.next.cursor,'C1');
});
test('额度用尽时保留结果和当前进度，必须显式恢复，不能付费回退',t=>{
  const c=client(t);
  const {p,plan}=c.start('本月日本眼妆 3 个趋势');
  const notice=c.batch({status:'quota'});
  assert.equal(notice.plan.status,'quota');
  assert.equal(notice.brief,'');
  assert.equal(c.chat('继续暂停').plan.status,'quota');
  assert.throws(()=>c.run('import',{batch:{query:'other',posts:[]}}),/不能导入/);
  assert.equal(c.chat('继续').plan.next.id,plan.next.id);
  const data=c.batch({status:'quota',posts:rows(p.end),cursor:'next-page'});
  assert.equal(data.p.trends[0].posts[0].perceptualHash,'0f02b4eeff330055');
  assert.equal(data.plan.remaining,2);
  assert.equal(data.plan.next,null);
  assert.equal(c.chat('额度已恢复').plan.next.cursor,'next-page');
  assert.equal(c.read().plan.coverage[0].added,3);
});
test('当前渠道耗尽后展开帖子提供的新线索，全部耗尽等待新指示',t=>{
  const c=client(t);
  const start=c.start('中国网络热点 8 个趋势');
  assert.equal(start.plan.next.platform,'小红书');
  assert.equal(c.batch({leads:['冰雪挑战']}).plan.next.platform,'抖音');
  assert.equal(c.batch().plan.next.query,'冰雪挑战');
  c.batch();
  const empty=c.batch();
  assert.equal(empty.plan.status,'exhausted');
  assert.equal(empty.brief,'');
  assert.equal(c.chat('多看日本挑战').plan.next.market,'日本');
});
test('团队偏好仅携带匿名项目决策，按赛道、场景及市场隔离，恢复撤销旧偏好',t=>{
  const a=client(t), b=client(t);
  const {p}=a.start('日本通勤美妆 1 个趋势');
  assert.equal(a.batch({posts:rows(p.end)}).plan.status,'complete');
  a.chat('确认这批');
  const positive=a.share();
  assert.doesNotMatch(JSON.stringify(positive),/instagram|作者|https|通勤美妆|点赞/);
  b.start('日本通勤美妆 3 个趋势');
  assert.equal(b.receive(positive).plan.memory[0].decision,'approved');
  a.chat('重新筛选');
  a.chat('移除 T-001');
  const negative=a.share();
  assert.equal(b.receive(negative).plan.memory[0].decision,'removed');
  assert.equal(b.receive(positive).imported,0);
  for(const s of ['韩国通勤美妆','日本节日美妆','日本通勤设计']) assert.deepEqual(b.start(s+' 3 个趋势').plan.memory,[]);
  a.chat('恢复 T-001');
  b.start('日本通勤美妆 3 个趋势');
  assert.deepEqual(b.receive(a.share()).plan.memory,[]);
  assert.throws(()=>b.receive({format:'unknown',projects:[]}),/记忆格式/);
});
test('新一轮仅补缺口，不能跨项目串单，确认锁定后停止规划',t=>{
  const c=client(t);
  const {plan}=c.start('日本美妆 2 个趋势');
  const {p}=c.start('日本美妆 1 个趋势');
  assert.throws(()=>c.batch({jobId:plan.next.id}),/旧轮次/);
  assert.throws(()=>c.batch({posts:[{market:'中国',platform:'小红书'}]}),/不匹配/);
  assert.throws(()=>c.batch({posts:rows(p.end).map(e=>({...e,perceptualHash:'bad'}))}),/指纹/);
  c.batch({posts:rows(p.end),cursor:'saved'});
  assert.equal(c.chat('移除 T-001').plan.next.cursor,'saved');
  c.chat('恢复 T-001');
  assert.equal(c.chat('确认这批').plan.status,'locked');
});
test('缩小市场重算资格，放宽市场保留手工排除，减少数量不替用户裁切',t=>{
  const c=client(t);
  c.run('demo');
  c.chat('剔除 E-009');
  const scoped=c.chat('仅保留日本').p;
  assert.deepEqual(scoped.markets,['日本']);
  assert.ok(scoped.trends.filter(t=>t.state==='入选').every(t=>t.posts.every(e=>e.market==='日本')));
  const restored=c.chat('恢复全部市场').p;
  assert.equal(restored.trends.flatMap(t=>t.posts).find(e=>e.id==='E-009').excluded,true);
  const lowered=c.chat('目标改为 2 个').p;
  assert.equal(lowered.goal,2);
  assert.equal(lowered.trends.filter(t=>t.state==='入选').length,6);
  assert.equal(c.chat('确认这批').p.versions.length,0);
});

test('只召回本地已确认、同场景和同市场平台的原帖，不挤占本轮目标',t=>{
  const c=client(t);
  const {p}=c.start('日本日常美妆 1 个趋势');
  c.batch({posts:rows(p.end)});
  c.chat('确认这批');
  const again=c.start('日本日常美妆 5 个趋势');
  assert.equal(again.plan.sources.length,3);
  assert.match(again.brief,/instagram\.com\/p\/1/);
  assert.equal(again.plan.remaining,5);
  assert.equal(again.p.trends.length,0);
  assert.deepEqual(c.batch({done:true}).plan.sources,[]);
  for(const s of ['美国日常美妆','日本节日美妆','日本日常设计']){
    assert.deepEqual(c.start(s+' 5 个趋势').plan.sources,[]);
  }
});

test('粘贴检索结果校验轮次、翻页与额度暂停',async t=>{
  const {parseHandoff}=await import('../frontend/api.js');
  const c=client(t);
  const {plan}=c.start('日本日常美妆 5 个趋势');
  const job=plan.next;
  const batch={jobId:job.id,query:job.query,posts:[],cursor:'c2'};
  const first=await parseHandoff('```json\n'+JSON.stringify(batch)+'\n```',job);
  assert.deepEqual(first,{type:'import',batch});
  await assert.rejects(parseHandoff('invalid',job),/解析/);
  await assert.rejects(parseHandoff(JSON.stringify({...batch,jobId:'old'}),job),/编号/);
  await assert.rejects(parseHandoff(JSON.stringify({...batch,cursor:''}),job),/cursor/);
  const quota=await parseHandoff(JSON.stringify({jobId:job.id,query:job.query,status:'quota'}),job);
  assert.equal(c.run('import',quota).plan.status,'quota');
  assert.equal(c.chat('继续').plan.next.id,job.id);
});
