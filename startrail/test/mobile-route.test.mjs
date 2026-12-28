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
  return {result,job,receive};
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
