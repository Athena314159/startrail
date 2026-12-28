import { mobileFailure } from './studio-scheduler.js';
import {accountCenter, restorePlatform, suspendPlatform, waitingFor} from './studio-scheduler.js';
import {looksLikeLogin,authWarning,instagramBlocked} from './studio-auth.js';
import {videoID} from './studio-youtube.js';
import {policy,primary,qualifies} from './research-types.js';
import {channels,resolveOptions,artCount,marketPresets} from './research-options.js';
import { activeSheet, syncAuthPause, markets, brief, prepareBatch, finishBatch, researchPlan } from './studio-plan.js';
import { exportMemory, importMemory } from './studio-memory.js';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const unique = a => [...new Set(a)];
const key = s => s.normalize('NFKC').toLowerCase().replace(/[\s#_-]/g,'');
const fail = message => { throw Object.assign(new Error(message), {status:422}); };
const id = (prefix,n) => prefix + '-' + String(n).padStart(3,'0');
const date = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const matchingMarkets = text => Object.keys(markets).filter(m=>text.includes(m)).sort((a,b)=>text.indexOf(a)-text.indexOf(b));
const selected = p => p.trends.filter(t=>t.state==='入选');
const gap = p => Math.max(0,p.goal-selected(p).length);
const say = (p,text,user=false) => p.chat.push({text,user});
function check(t,p){
  const originals = t.posts.filter(e=>!e.repost&&!e.excluded);
  t.authors = unique(originals.map(e=>key(e.author))).length;
  t.works = unique(originals.map(e=>key(e.work))).length;
  t.ready = qualifies(p,t.authors,t.works,originals.some(e=>e.signal)) && t.posts.every(e=>e.excluded||e.checked);
}
function balance(p){
  for(const t of p.trends){
    check(t,p);
    if(t.state!=='已移除' && !t.ready) t.state='潜在';
  }
  for(const t of p.trends){
    if(t.ready && !['入选','已移除'].includes(t.state)) t.state=gap(p)?'入选':'备选';
  }
}
// Scope changes never delete evidence or override explicit exclusions.
function setMarkets(p, next){
  p.allMarkets=unique([...(p.allMarkets||p.markets),...next]);
  p.markets=next;
  p.focus=p.focus.filter(m=>next.includes(m));
  for(const t of p.trends){
    for(const e of t.posts){
      if(!next.includes(e.market)){
        if(!e.outOfScope) e.userExcluded=!!e.excluded;
        e.outOfScope=true;
        e.excluded=true;
      }else if(e.outOfScope){
        e.excluded=e.userExcluded;
        delete e.userExcluded;
        delete e.outOfScope;
      }
    }
    t.posts.sort((a,b)=>Number(!!a.excluded)-Number(!!b.excluded));
  }
  balance(p);
}
function create(text,demo,options){
  const resolved=options?resolveOptions(options):null;
  if(resolved){
    const {direction,markets,goal}=resolved;
    text=text.trim()||[direction,markets.join('、'),goal+' 个'+policy(resolved).unit].join(' · ');
  }
  if(/论文检索|学术检索|毕业论文|论文研究|搜索论文|搜索.*篇论文/.test(text+(resolved?.direction||""))) fail('本工作台支持美妆、设计和网络热点，暂不支持论文检索。');
  const goal=resolved?.goal??Number(text.match(/(\d+)\s*(?:个|款|组|种|条)/)?.[1]);
  if(!resolved&&/上月|上个月|去年|上周|本周|季度|\d+月/.test(text)) fail('预览版仅支持本月或近 N 天，请调整时间范围。');
  if(!Number.isSafeInteger(goal)||goal<1) fail('请写明调研数量，例如「本月日本美妆 20 个趋势」。');
  const now=new Date(), start=new Date(now);
  const days=text.match(/近\s*(\d+)\s*天/);
  if(!resolved && days && (+days[1]<1||+days[1]>3650)) fail('请指定近 1 到 3650 天的范围。');
  if(days) start.setDate(now.getDate()-Number(days[1])+1);
  else start.setDate(1);
  const scope=matchingMarkets(text);
  const track=/美妆|妆|腮红|唇|眼影|眉笔|口红|睫毛|粉底|makeup/i.test(text)?'美妆':/设计|拼图|模板/.test(text)?'设计':'网络热点';
  const p={id:randomUUID(),demo,prompt:text,goal,track,scene:text.match(/节日|日常|通勤|创意/)?.[0]||'通用',
    markets:scope.length?scope:Object.keys(markets),focus:[],start:date(start),end:date(now),chat:[],notes:[],history:[],trends:[],seq:0,versions:[]};
  if(resolved){
    Object.assign(p,resolved);
    p.production=artCount(text);
  }
  say(p,text,true);
  say(p,[p.direction||track,primary(p),...(p.options?.extra||[]),p.start+' 至 '+p.end,p.markets.join('、'),goal+' 个独立'+policy(p).unit,...(p.production?['制作 '+p.production+' 款']:[])].join(' · '));
  if(demo){
    p.frames=track==='设计';
    const names=p.frames?['逆光特写','高空都市','框景与倒影','花瓣叙事','暮色剪影','雪原远景','深海异境','冷暖对话','留白构图']:['冰蓝眼妆','杏桃晒红','莓果玻璃唇','银箔眼线','柔雾奶茶妆','青柠下眼影','珍珠点妆','玫瑰烟熏','珊瑚亮唇'];
    names.forEach((name,i)=>{
      const posts=Array.from({length:i===0?8:i===8?2:3+i%3},(_,j)=>({
        id:id('E',++p.seq),market:p.markets[i%p.markets.length],platform:['Instagram','TikTok','YouTube'][j%3],
        author:'示例作者 '+(1+j%5),work:String(j%5),date:p.end,checked:true,signal:'模拟点赞 '+(7700-i*315+j*97),repost:j>=5,images:[],url:''
      }));
      p.trends.push({id:id('T',i+1),name,posts});
    });
    balance(p);
    say(p,p.frames?'6 组构图已入选，另有 2 组备选。点开图片查看证据，移除后可输入「恢复 T-001」。':'演示数据与正式研究隔离。点开冰蓝眼妆可核对 8 篇帖子。试着移除一款，再输入「恢复 T-001」。');
  }else say(p,'已生成检索单，尚未访问社媒。每轮按原帖证据重新计数，同款只算一次。');
  return p;
}
const hosts={'Instagram':'instagram.com',TikTok:'tiktok.com',Pinterest:'pinterest.com','小红书':'xiaohongshu.com','抖音':'douyin.com',YouTube:'youtube.com',X:'x.com',Facebook:'facebook.com',Reddit:'reddit.com'};
function https(s){
  let u;
  try { u=new URL(s); } catch { fail('来源或图片地址无效'); }
  if(u.protocol!=='https:'||u.username||u.password) fail('只接受 HTTPS 链接');
  return u;
}
function postURL(link,platform){
    const u=https(link), host=hosts[platform];
    if(platform==='YouTube'&&videoID(u))return 'https://www.youtube.com/watch?v='+videoID(u);
    if(!Object.hasOwn(hosts,platform)||!(u.hostname===host||u.hostname.endsWith('.'+host))||u.pathname==='/') fail('请提供平台对应的原帖链接');
    return u.origin+u.pathname.replace(/\/$/,'')+(platform==='YouTube'&&u.searchParams.has('v')?'?v='+encodeURIComponent(u.searchParams.get('v')):'');
}
function ingest(p,b,db){
  const history=new Set();
  if(p.options?.fresh){
    for(const q of db.projects){
      if(q.demo||q.id===p.id||!q.locked||q.track!==p.track||primary(p)!==primary(q))continue;
      for(const t of q.versions.at(-1).samples)for(const e of t.posts)if(p.markets.includes(e.market))history.add(e.url);
    }
  }
  const job=prepareBatch(p,b);
  if(b?.status==='lead'){
    if(!job.id || b.query!==job.query || !Array.isArray(b.posts) || b.posts.length) fail('请核对线索对应的检索单。');
    if(job.route==='mobile' && b.pending===true && b.url==null){
      const note=String(b.reason||'').trim();
      if(!/^.{1,180}｜.{1,80}｜.{1,50}$/u.test(note)||looksLikeLogin(note)||/:\/\//.test(note))fail('待核回执需要公开标题｜作者｜日期，不可包含登录信息。');
      if(p.clues?.some(c=>c.platform===job.platform&&c.note===note))fail('已记录这条待核笔记。');
      (p.clues??=[]).push({id:randomUUID(),market:job.market,platform:job.platform,note,route:'mobile'});
      p.handoffSeq=(p.handoffSeq||0)+1;
      say(p,'已记录手机原帖信息，需补链接核验，暂不计入调研数量。');
      return;
    }
    const candidate=job.platform==='小红书' && typeof b.url==='string' &&
      /^http:\/\/(?:www\.)?xhslink\.com\/(?:[ao]\/)?[A-Za-z0-9_-]{3,128}\/?(?:[?#]\S*)?$/i.test(b.url)
      ? b.url.replace(/^http:/i,'https:') : b.url;
    const link=https(candidate);
    const short=job.platform==='小红书' && /^(www\.)?xhslink\.com$/.test(link.hostname) && !link.port && /^\/(?:[ao]\/)?[A-Za-z0-9_-]{3,128}\/?$/.test(link.pathname);
    const url=short ? link.origin+link.pathname.replace(/\/$/,'') : postURL(b.url,job.platform);
    if(p.trends.some(t=>t.posts.some(e=>e.url===url)) || p.clues?.some(c=>c.url===url)) fail('该链接已记录，请继续核查原帖。');
    const note=typeof b.reason==='string'?b.reason.trim().slice(0,180):'';
    if(accountCenter()&&looksLikeLogin(note))fail('待核线索不能包含密码或验证码。');
    (p.clues??=[]).push({url,market:job.market,platform:job.platform,note,...(short?{short:true}:{}),...(job.route?{route:job.route}:{})});
    p.handoffSeq=(p.handoffSeq||0)+1;
    say(p,'已保存一条待核线索。请补齐作者、日期和图集后再计入样本。');
    return;
  }
  if(b?.status==='blocked'){
    if(!job.id || b.query!==job.query || !Array.isArray(b.posts) || b.posts.length)fail('受阻回执须匹配本轮检索单，且 posts 为空。');
    if(accountCenter()){
      suspendPlatform(p,job);
      if(job.route==='mobile'){
        const cause=mobileFailure(b.cause??b.reason);
        (p.mobileFailures??={})[job.platform]=cause;
        const next=activeSheet(p);
        return say(p,job.platform+' · '+cause+'。已保存原查询和进度。'+(next?'可继续调研 '+next.platform+'。':'恢复后输入「重试 '+job.platform+'」。'));
      }
      if(b.unavailable===true)(p.unavailable??=[]).push(job.platform);
      const next=activeSheet(p);
      say(p,job.platform+(b.unavailable===true?' 官网暂时无法访问，':' 等待登录或验证，')+'已保留原检索位置。'+(next
        ? '当前检索单已切换到'+next.market+' · '+next.platform+'。'
        : '其他渠道暂无可执行任务。恢复访问后可输入「重试 '+job.platform+'」。'));
      return;
    }
    const reason=typeof b.reason==='string'?b.reason.trim().slice(0,140):'';
    p.paused=true;
    p.pauseReason='blocked';
    p.blocked={market:job.market,platform:job.platform};
    if(job.platform==='Instagram') {
      say(p,'Instagram 需要登录或验证。请在账号窗口处理，原检索位置已保留。');
      return;
    }
    say(p,job.platform+' 检索受阻。'+(reason||'请检查平台访问权限。')+' 已保留原检索位置，处理后输入「继续」。');
    return;
  }
  if(b?.status==='quota') b={posts:[],query:job.query||'额度暂停',...b};
  if(!Array.isArray(b?.posts)||typeof b.query!=='string'||!b.query.trim()) fail('需要 query 和 posts 数组，请参考检索单。');
  const seen=new Set(p.trends.flatMap(t=>t.posts.map(e=>e.url)));
  let added=0;
  for(const r of b.posts){
    if(!r||!['trend','market','author','platform','date','work'].every(k=>typeof r[k]==='string'&&key(r[k]))) fail('缺少趋势、市场、平台、日期、作者或作品编号');
    if(r.trend.length>256||/[\r\n]/.test(r.trend)) fail('趋势名不能超过 256 字或包含换行。');
    if(r.perceptualHash!=null && (typeof r.perceptualHash!=='string'||!/^[a-f0-9]{16}$/.test(r.perceptualHash))) fail('图片指纹格式无效。');
    const capturedAt=typeof r.capturedAt==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(r.capturedAt)&&Number.isFinite(Date.parse(r.capturedAt))
      ? new Date(r.capturedAt).toISOString() : undefined;
    const url=postURL(r.url,r.platform);
    if(seen.has(url)||history.has(url)) continue;
    if(p.options?.platforms.length&&!p.options.platforms.includes(r.platform))fail('原帖不在选定平台内。');
    if(!p.markets.includes(r.market)||!/^\d{4}-\d\d-\d\d$/.test(r.date)||r.date<p.start||r.date>p.end||date(new Date(r.date+'T12:00:00'))!==r.date) fail('证据超出本项目的市场或日期范围');
    if(!Array.isArray(r.images)||!r.images.length) fail('请提供完整图集');
    let t=p.trends.find(t=>key(t.name)===key(r.trend)||t.aliases?.includes(key(r.trend))||t.posts.some(e=>key(e.work)===key(r.work)));
    if(!t){t={name:r.trend,id:id('T',p.trends.length+1+(p.merged||0)),posts:[]};p.trends.push(t);}
    const findings={};
    for(const k of [primary(p),...(p.options?.extra||[])]){
      const note=r.findings?.[k];
      if(typeof note==='string' && note.trim())findings[k]=note.trim().slice(0,1000);
    }
    t.posts.push({findings,id:id('E',++p.seq),url,images:r.images.map(s=>https(s).href),date:r.date,market:r.market,platform:r.platform,author:r.author,work:r.work,
      capturedAt,perceptualHash:r.perceptualHash,checked:r.checked===true,repost:r.repost!==false,signal:typeof r.signal==='string'&&/\d/.test(r.signal)?r.signal:''});
    seen.add(url);added++;
  }
  if(p.clues)p.clues=p.clues.filter(c=>!seen.has(c.url));
  finishBatch(p,b,job,added);
  balance(p);
  say(p,'新增 '+added+' 篇，跳过重复 '+(b.posts.length-added)+' 篇。');
}
function splitTrend(p,s){
  const match=s.match(/^拆分\s*(T-\d+)\s+(E-\d+(?:[\s、,，]+E-\d+)*)\s*为\s*(.+)$/i);
  if(!match || !key(match[3]) || match[3].length>256)
    return say(p,'请指定样本、证据和新名称，例如「拆分 T-001 E-001 E-002 为 新名称」。');
  const source=p.trends.find(t=>t.id===match[1].toUpperCase());
  if(!source || source.state==='已移除') return say(p,'请指定一个未移除的样本编号。');
  const ids=new Set(match[2].toUpperCase().split(/[\s、,，]+/));
  const posts=source.posts.filter(e=>ids.has(e.id));
  const keep=source.posts.filter(e=>!ids.has(e.id));
  if(posts.length!==ids.size || !keep.length) return say(p,'证据必须同属该样本，原样本至少保留一篇。');
  const name=match[3].trim(), normalized=key(name);
  if(p.trends.some(t=>key(t.name)===normalized || (t!==source && t.aliases?.includes(normalized))))
    return say(p,'该名称已有样本，请换一个名称。');

  // Restore the original number when reversing a merge. A partial split gets
  // a new number and never reuses a number still referenced by another group.
  const groups=source.mergedGroups||[];
  const moved=groups.filter(g=>g.posts.every(code=>ids.has(code)));
  const original=moved.find(g=>g.posts.length===ids.size);
  if(groups.some(g=>g.names.includes(normalized)) && !moved.some(g=>g.names.includes(normalized)))
    return say(p,'该名称对应另一组合并证据，请选择整组或换一个名称。');
  const aliases=unique([normalized,...moved.flatMap(g=>g.names)]);
  const child={name,posts,id:original?.id||id('T',p.trends.length+1+(p.merged||0)),
    aliases:aliases.filter(k=>k!==normalized),mergedGroups:moved.filter(g=>g!==original)};
  if(original) p.merged--;
  source.posts=keep;
  source.aliases=(source.aliases||[]).filter(k=>!aliases.includes(k));
  source.mergedGroups=groups.filter(g=>!g.posts.some(code=>ids.has(code)));
  p.trends.push(child);
  balance(p);
  say(p,source.id+' 保留 '+keep.length+' 篇（'+source.state+'），拆出 '+child.id+' '+name+' '+posts.length+' 篇（'+child.state+'）。还缺 '+gap(p)+' 个。');
}
function act(p,a,db){
  const s=String(a.text||'').trim();
  if(!['chat','remove','import','handoff.cancel'].includes(a.type)) fail('不支持的工作台操作');
  if(a.type==='chat' && looksLikeLogin(s)){
    if(accountCenter())fail('请在对应平台的官方页面填写登录信息或验证码。研究对话不接收这些内容。');
    if(instagramBlocked(p)||researchPlan(p,db).next?.platform==='Instagram')fail(authWarning);
  }
  if(a.type==='chat') say(p,s,true);
  if(a.type==='chat'&&/^重新筛选/.test(s)&&p.locked){
    p.locked=false;
    return say(p,'已重新开放筛选，旧版草稿保留。');
  }
  const count=Number(s.match(/(\d+)\s*款/)?.[1]);
  if(p.locked){
    if(a.type!=='chat') fail('请先输入「重新筛选」');
    const v=p.versions.at(-1);
    if(/^(选|制作|美术|做)/.test(s)&&count>0&&count<=v.samples.length){
      v.count=count;
      return say(p,'制作目标已改为 '+count+' 款。');
    }
    if(/^备注\s*.+/.test(s)){
      v.notes.push(s.slice(2).trim());
      return say(p,'已加入本版评审备注。');
    }
    return say(p,'当前为本地草稿。可输入「制作 2 款」「备注 …」或「重新筛选」。未连接飞书，不会自动发布。');
  }
  if(a.type==='handoff.cancel'){
    const job=activeSheet(p);
    if(!job || job.ticket!==a.ticket) fail('检索单已更新，请刷新后核对。');
    p.attempt=(p.attempt||0)+1;
    return say(p,'已撤销原检索单，保留原进度。未自动重发。');
  }
  if(a.type==='import') return ingest(p,a.batch,db);
  const target=s.match(/^(?:将|把)?(?:目标|调研数量|趋势数量|数量)(?:改为|改成|调整为|设为)\s*(\d+)\s*(?:个|款|组|种|条)?[。！!]?$/);
  if(target){
    const n=Number(target[1]);
    if(n<1||!Number.isSafeInteger(n)) return say(p,'请输入大于零的整数。');
    p.goal=n;
    balance(p);
    return say(p,'目标已调整为 '+n+' 个。'+(selected(p).length>n?'保留已有样本，请移除超额项。':'当前入选 '+selected(p).length+' 个。'));
  }
  if(/^(?:仅保留|只保留|仅看|只看|恢复全部市场)/.test(s)){
    const area=s.replace(/^(仅保留|只保留|仅看|只看)/,'').trim();
    const scope=s.startsWith('恢复全部市场')?(p.allMarkets||p.markets):
      Object.hasOwn(marketPresets,area)?marketPresets[area]:unique([...matchingMarkets(s),...(p.allMarkets||p.markets).filter(m=>s.includes(m))]);
    if(!scope.length) return say(p,'可选市场有 '+Object.keys(markets).join('、')+'。已有样本未改变。');
    setMarkets(p,scope);
    return say(p,'已按 '+scope.join('、')+' 重新核验，入选 '+selected(p).length+' 个。其他市场的证据已保留，输入「恢复全部市场」可重新计入。');
  }
  if(a.type==='chat' && /^拆分/.test(s)) return splitTrend(p,s);
  const merge=s.match(/^合并\s*(T-\d+)\s*(?:和|与|、|到|\s)\s*(T-\d+)$/i);
  if(merge){
    const [from,to]=merge.slice(1).map(code=>p.trends.find(t=>t.id===code.toUpperCase()));
    if(!from||!to||from===to||[from,to].some(t=>t.state==='已移除')) return say(p,'请指定两个未移除的样本编号。');
    to.posts.push(...from.posts);
    const names=[key(from.name),...(from.aliases||[])];
    to.aliases=[...(to.aliases||[]),...names];
    to.mergedGroups=[...(to.mergedGroups||[]),...(from.mergedGroups||[]),
      {id:from.id,names,posts:from.posts.map(e=>e.id)}];
    p.trends.splice(p.trends.indexOf(from),1);
    p.merged=(p.merged||0)+1;
    balance(p);
    return say(p,from.id+' 已并入 '+to.id+'，保留 '+to.posts.length+' 篇帖子。');
  }
  const verify=s.match(/^(已核图|撤销核图)\s*(E-\d+)$/i);
  if(verify){
    const t=p.trends.find(t=>t.posts.some(e=>e.id===verify[2].toUpperCase()));
    const e=t?.posts.find(e=>e.id===verify[2].toUpperCase());
    if(!e||e.excluded||t.state==='已移除') return say(p,'请指定未移除、市场范围内的一篇证据。');
    e.checked=verify[1]==='已核图';
    balance(p);
    return say(p,verify[1]+' '+e.id+'。'+t.id+' 当前为'+t.state+'。');
  }
  const post=s.match(/^(移除|剔除|删除|恢复|代表图)\s*(E-\d+)$/i);
  if(post){
    const t=p.trends.find(t=>t.posts.some(e=>e.id===post[2].toUpperCase()));
    if(!t) return say(p,'没有找到该证据编号。');
    const e=t.posts.find(e=>e.id===post[2].toUpperCase());
    if(e.outOfScope)return say(p,'该证据不在当前市场内。请先调整市场范围。');
    if(post[1]==='代表图'){
      if(e.excluded)return say(p,'请先恢复这篇证据。');
      t.posts=[e,...t.posts.filter(x=>x!==e)];
    }else{
      e.excluded=post[1]!=='恢复';
      t.posts.sort((a,b)=>Number(!!a.excluded)-Number(!!b.excluded));
    }
    balance(p);
    return say(p,post[1]+' '+e.id+'。'+t.id+' 当前为'+t.state+'。');
  }
  if(a.type==='remove'||/^(恢复(?!检索|受阻平台)|找回|撤销|删除|移除)/.test(s)){
    const restore=/^(恢复|找回|撤销)/.test(s);
    const pool=p.trends.filter(t=>(t.state==='已移除')===restore);
    const code=a.id||s.match(/T-\d+/i)?.[0]?.toUpperCase();
    const needle=s.replace(/^(恢复|找回|撤销|删除|移除)|刚才|那个|色|的/g,'');
    const matches=code?pool.filter(t=>t.id===code):!needle&&restore?pool.filter(t=>t.id===p.last):pool.filter(t=>needle&&t.name.replaceAll('色','').includes(needle));
    if(matches.length!==1) return say(p,'请指定一个编号。'+(matches.length?matches:pool).map(t=>t.id+' '+t.name).join('、'));
    const t=matches[0];
    t.state=restore?(t.ready?'入选':'潜在'):'已移除';
    if(!restore) p.last=t.id;
    balance(p);
    return say(p,(restore?'已恢复 ':'已移除 ')+t.id+' '+t.name+'。'+(selected(p).length>p.goal?'已超额，请移除多余项。':gap(p)?'还缺 '+gap(p)+' 个'+policy(p).unit+'。':'已达到目标。'));
  }
  const retry=accountCenter() && s.match(/^重试\s*(.+?)[。！!]?$/);
  if(retry){
    const name=channels.find(channel=>channel.toLowerCase()===retry[1].toLowerCase());
    if(name){
      if(!waitingFor(p,name))return say(p,name+' 当前没有待恢复的登录断点。');
      restorePlatform(p,name,activeSheet(p));
      if(p.options?.route==='mobile')return say(p,name+' 已重新排队，沿用原检索位置。');
      return say(p,name+' 已重新排队，沿用原检索位置。请在平台窗口核对登录状态。');
    }
  }
  if(s==='恢复受阻平台'){
    if(!accountCenter() && p.authPending?.length){
      for(const platform of p.authPending) restorePlatform(p,platform,activeSheet(p));
      return say(p,'已重新加入受阻平台，请核对账号登录状态。');
    }
    if(!p.skipped?.length)return say(p,'没有已跳过的平台。');
    p.skipped=[];
    return say(p,'已恢复原平台队列，保留各自的检索位置。');
  }
  if(/^(换个平台|跳过受阻平台|换平台)$/.test(s)){
    if(p.pauseReason!=='blocked'||!p.blocked)return say(p,'只有平台访问受阻时才可跳过，其他暂停仍有效。');
    const skipped=[...(p.skipped||[]),p.blocked];
    const trial=researchPlan({...p,skipped,paused:false},db);
    if(!trial.next)return say(p,'限定范围内没有其他可用平台。原检索单已保留，处理后输入「继续」。');
    p.skipped=skipped;
    p.paused=false;
    delete p.pauseReason;
    delete p.blocked;
    return say(p,'已切换到'+trial.next.market+' · '+trial.next.platform+'。输入「恢复受阻平台」可重新加入原平台。');
  }
  if(/^(暂停|继续暂停|额度用尽|额度耗尽)/.test(s)){
    p.paused=true;
    if(s.startsWith('额度'))p.pauseReason='quota';
    else if(p.pauseReason==='auth'||p.pauseReason==='blocked')p.pauseReason='manual';
    return say(p,p.pauseReason==='quota'?'订阅额度已用尽。已保存进度，确认额度恢复后输入「继续」。':'已暂停，保留当前进度。输入「继续」恢复。');
  }
  if(/^(继续|额度已恢复|恢复检索)[。！!]?$/.test(s)){
    p.paused=false;
    delete p.pauseReason;
    delete p.blocked;
    syncAuthPause(p);
    return say(p,p.paused?(p.options?.route==='mobile'?'手机检索仍有断点，恢复后输入「重试 平台名」。':'仍有平台等待登录，请在账号管理中完成验证。'):'已恢复。原有证据与查询记录保留。');
  }
  if(/^(确认这批|这批可以|确认样本|确认)(?:[，, ]*选\s*\d+\s*款(?:给美术做)?)?[。！!]?$/.test(s)){
    if(selected(p).length!==p.goal) return say(p,'请先将入选数调整到 '+p.goal+' 个。');
    const production=Number.isNaN(count)?p.production:count;
    if(production>p.goal||production===0) return say(p,'请指定本批范围内的制作数量。');
    p.locked=true;
    p.versions.push({markets:[...p.markets],samples:structuredClone(selected(p).map(t=>({...t,posts:t.posts.filter(e=>!e.excluded)}))),count:production||null,notes:[],queries:p.history.map(h=>h.query)});
    return say(p,'样本已锁定，已生成两份本地提纲。尚未执行模型分析。'+(production?'':'请输入美术制作数量，例如「制作 1 款」。'));
  }
  if(/^多看/.test(s)){
    p.focus=matchingMarkets(s);
    setMarkets(p,unique([...p.markets,...p.focus]));
  }
  delete p.inFlight;
  p.notes.push(s);
  say(p,'已记入下一轮检索单。'+(p.focus.length?'优先 '+p.focus.join('、')+'。':'')+'已有样本未改变。');
}

export function studio(dir,a={},proposal=null){
  const file=path.join(dir,'studio.json');
  const db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{rev:0,projects:[]};
  const previous=db.rev;
  const result=applyStudio(db,a,proposal);
  if(db.rev!==previous){
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file+'.tmp',JSON.stringify(db),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  }
  return result;
}

// The caller owns a private snapshot. Commit only after validation and planning succeed.
export function applyStudio(db,a={},proposal=null){
  let p=db.projects.find(t=>t.id===a.project);
  // A different project may be open when a stopped local handoff is cleared.
  // Invalidate its original receipt without switching the visible project.
  if(a.type==='handoff.cancel' && a.other===true){
    if(a.rev!==db.rev) throw Object.assign(new Error('项目已更新，请刷新后重试'),{status:409});
    if(!/^[a-f0-9]{10}$/.test(a.ticket))fail('检索单编号无效');
    const owners=db.projects.filter(q=>!q.demo && !q.locked && activeSheet(q)?.ticket===a.ticket);
    if(owners.length>1)fail('检索单存在冲突，请核对原项目。');
    if(owners.length)applyStudio(db,{...a,project:owners[0].id,other:false});
    return applyStudio(db,{project:a.project});
  }
  if(a.type==='memory.export') return {memory:exportMemory(db)};
  let imported;
  const resume=a.type==='account.resume';
  if(resume && p?.options?.route==='mobile')fail('请在手机端核实后手动重试。');
  if(resume&&(!accountCenter()||!p||!channels.includes(a.platform)))fail('请选择当前项目的账号平台。');
  // A repeated connection event must not create messages, change the revision,
  // or mark a second attempt as successful.
  if(a.type&&(!resume||waitingFor(p,a.platform))){
    if(a.rev!==db.rev) throw Object.assign(new Error('项目已更新，请刷新后重试'),{status:409});
    if(a.type==='preset.save'||a.type==='preset.delete'){
      const name=String(a.name||'').trim();
      if(!name||name.length>60)fail('请填写 1 到 60 字的预设名称。');
      const presets=(db.presets||[]).filter(r=>r.name!==name);
      if(a.type==='preset.save'){
        if(presets.length!==(db.presets||[]).length)fail('已有同名预设，请换一个名称。');
        const {options}=resolveOptions(a.options);
        presets.unshift({name,options});
      }
      db.presets=presets;
      p=null;
    }else if(a.type==='memory.import'){
      imported=importMemory(db,a.bundle);
    }else if(a.type==='new'||a.type==='demo'){
      if(accountCenter() && a.type==='new' && looksLikeLogin(a.text))fail('请在对应平台的官方页面填写登录信息或验证码。');
      p=a.type==='demo'?create(a.frames?'本月日本、美国、韩国电影感设计 6 个趋势':'本月日本、韩国、美国美妆 6 个趋势',true):create(String(a.text||''),false,a.options);
      db.projects.unshift(p);
    }else{
      if(!p) fail('找不到项目');
      if(resume){
        restorePlatform(p,a.platform,activeSheet(p));
        say(p,a.platform+' 已重新加入队列，保留原检索位置。');
      }else if(a.type==='clue.verify' && proposal){
        const clue=p.clues?.find(c=>c.platform==='YouTube' && c.url===a.url);
        if(!clue||p.locked||p.paused||p.demo)fail('当前不能核对这条线索。');
        clue.meta=proposal;
        say(p,'已核对 YouTube 标题和频道。日期、完整画面与传播证据仍待核实。');
      }else if(a.type==='agent.plan' && proposal){
        const plan=researchPlan(p,db);
        if(!plan.next||plan.next.market!==proposal.market)fail('本轮检索单已更新。');
        const old=p.ideas||[];
        const same=old.find(i=>i.market===proposal.market&&i.notes===p.notes.length);
        const queries=[...new Set([...proposal.queries,...(same?.queries||[])])].slice(0,24);
        p.ideas=[{...proposal,queries,notes:p.notes.length},...old.filter(i=>i.market!==proposal.market)];
        say(p,'ChatGPT 已为'+proposal.market+'生成 '+proposal.queries.length+' 个检索词。'+proposal.reason);
      }else act(p,a,db);
    }
    if(p&&a.type!=='memory.import'){
      if(a.type==='agent.plan')delete p.inFlight;
      syncAuthPause(p);
      p.updated=new Date().toISOString();
      if(!resume)p.memoryRev=(p.memoryRev||0)+1;
    }
    db.rev++;
  }
  p ||= db.projects[0];
  const plan=p?researchPlan(p,db):null;
  return {rev:db.rev,presets:db.presets||[],projects:db.projects.map(({id,prompt,demo})=>({id,prompt,demo})),p,plan,imported,brief:p?brief(p,plan):''};
}
