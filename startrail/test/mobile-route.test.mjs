import test from 'node:test';
import assert from 'node:assert/strict';
import {applyStudio} from '../src/core/studio.js';
import {parseHandoff} from '../frontend/api.js';

process.env.STARTRAIL_ACCOUNT_CENTER='1';
function setup(route){
  const db={rev:0,projects:[]};
  const result=applyStudio(db,{rev:0,type:'new',options:{route,direction:'通勤底妆',scope:'国内',quantity:'1',platforms:['小红书'],kind:'趋势发现',extra:['趋势发现','竞品对比']}});
  const job=result.plan.next;
  const receive=async text=>applyStudio(db,{...await parseHandoff('星迹-'+job.ticket+' '+text,job),project:result.p.id,rev:db.rev});
  return {db,result,job,receive};
}
test('手机回执保留未核实线索，轮换票据，不占名额',async()=>{
  const {result,job,receive}=setup('mobile');
  assert.equal(job.route,'mobile');
  assert.match(result.brief,/拼音/);
  assert.deepEqual(result.p.options.extra,['竞品对比']);
  const receipt='待核 演示标题｜公开作者｜11-14';
  const next=await receive(receipt);
  assert.equal(next.p.clues.length,1);
  assert.equal(next.p.trends.length,0);
  assert.notEqual(next.plan.next.ticket,job.ticket);
  await assert.rejects(parseHandoff('星迹-'+job.ticket+' '+receipt,next.plan.next),/轮次/);
});
test('小红书分享链接仅作为待核线索，排除伪造域名',async()=>{
  const {receive}=setup('mobile');
  await assert.rejects(receive('线索 http://xhslink.com.invalid/o/12345'));
  const next=await receive('线索 http://xhslink.com/o/12345?tracking=1');
  assert.equal(next.p.clues[0].url,'https://xhslink.com/o/12345');
  assert.equal(next.p.trends.length,0);
});
test('电脑及历史项目不能导入手机文字回执',async()=>{
  for(const route of ['web',undefined]){
    const {receive}=setup(route);
    await assert.rejects(receive('待核 演示标题｜公开作者｜11-14'),/手机/);
  }
});

test('手机待核后拒绝迟到的 JSON 和缺失编号的回执，保留当前检索进度',async()=>{
  const {db,job,receive}=setup('mobile');
  const next=await receive('待核 演示标题｜公开作者｜11-14');
  const current=next.plan.next;
  assert.notEqual(current.id,job.id);
  assert.equal(current.query,job.query);
  assert.equal(current.cursor,job.cursor);
  const batch={jobId:job.id,query:job.query,status:'blocked',reason:'镜像断开',posts:[]};
  await assert.rejects(parseHandoff(JSON.stringify(batch),current),/编号/);
  const submit=b=>applyStudio(db,{rev:db.rev,project:next.p.id,type:'import',batch:b});
  assert.throws(()=>submit(batch),/旧轮次/);
  assert.throws(()=>submit({...batch,jobId:undefined}),/编号/);
  assert.throws(()=>submit({...batch,jobId:current.id,query:undefined}),/检索词/);
  const after=submit({...batch,jobId:current.id,status:'lead',pending:true,reason:'第二条｜作者｜11-15'});
  assert.equal(after.p.clues.length,2);
  assert.equal(after.p.history.length,0);
});

test('确认未发送后撤销交接会轮换编号，保留检索位置且拒收旧回执',async()=>{
  for(const route of ['mobile','web']){
    const {db,result,job,receive}=setup(route);
    const cancel=()=>applyStudio(db,{type:'handoff.cancel',project:result.p.id,rev:db.rev,ticket:job.ticket});
    const next=cancel().plan.next;
    assert.notEqual(next.ticket,job.ticket);
    assert.notEqual(next.id,job.id);
    assert.equal(next.query,job.query);
    assert.equal(next.cursor,job.cursor);
    assert.throws(cancel,/更新/);
    await assert.rejects(receive('受阻 连接中断'),/旧轮次/);
  }
});

test('手机输入失败不误报账号问题，只记类别，恢复时保留原查询',async()=>{
  const {job,db,receive}=setup('mobile');
  const b=await receive('受阻 输入失败 private-text');
  assert.equal(b.p.mobileFailures['小红书'],'输入失败');
  assert.ok(!JSON.stringify(b.p).includes('private-text'));
  assert.equal(b.p.history.length,0);
  const next=applyStudio(db,{type:'chat',project:b.p.id,rev:db.rev,text:'重试 小红书'});
  assert.equal(next.p.mobileFailures['小红书'],undefined);
  assert.equal(next.plan.next.query,job.query);
  assert.notEqual(next.plan.next.ticket,job.ticket);
});

test('切换项目后撤销旧交接，只轮换原项目票据',()=>{
  const {db,result,job}=setup('mobile');
  const other=applyStudio(db,{rev:db.rev,type:'new',options:{route:'web',direction:'底妆',quantity:'1',platforms:['小红书']}});
  const visible=applyStudio(db,{rev:db.rev,type:'handoff.cancel',other:true,project:other.p.id,ticket:job.ticket});
  assert.equal(visible.p.id,other.p.id);
  assert.equal(visible.plan.next.ticket,other.plan.next.ticket);
  assert.notEqual(applyStudio(db,{project:result.p.id}).plan.next.ticket,job.ticket);
});
