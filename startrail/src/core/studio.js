import { createLocalIndex } from './index/local.js';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const markets = {
  日本:['Instagram','TikTok','X','Pinterest','YouTube'],
  中国:['小红书','抖音'],
  美国:['TikTok','Instagram','Pinterest','YouTube','X'],
  韩国:['Instagram','YouTube','TikTok'],
  巴西:['TikTok','Instagram','YouTube'],
};
const tracks = {
  美妆:['妆效、颜色、质地与位置','トレンドメイク','makeup trends','메이크업','maquiagem'],
  设计:['构图、裁切、叠放与结构','デザイン','design trends','디자인','design'],
  网络热点:['事件、原始母题与传播链','話題','viral trends','인기','tendências'],
};
const unique = a => [...new Set(a)];
const key = s => s.normalize('NFKC').toLowerCase().replace(/[\s#_-]/g,'');
const fail = message => { throw Object.assign(new Error(message), {status:422}); };
const id = (prefix,n) => prefix + '-' + String(n).padStart(3,'0');
const date = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const matchingMarkets = text => Object.keys(markets).filter(m=>text.includes(m));
const selected = p => p.trends.filter(t=>t.state==='入选');
const gap = p => Math.max(0,p.goal-selected(p).length);
const say = (p,text,user=false) => p.chat.push({text,user});
function check(t){
  const originals = t.posts.filter(e=>!e.repost&&!e.excluded);
  t.authors = unique(originals.map(e=>key(e.author))).length;
  t.works = unique(originals.map(e=>key(e.work))).length;
  t.ready = t.authors>=3 && t.works>=3 && originals.some(e=>e.signal) && t.posts.every(e=>e.excluded||e.checked);
}
function balance(p){
  for(const t of p.trends){
    check(t);
    if(t.state!=='已移除' && !t.ready) t.state='潜在';
  }
  for(const t of p.trends){
    if(t.ready && !['入选','已移除'].includes(t.state)) t.state=gap(p)?'入选':'备选';
  }
}
function brief(p,all){
  const order = unique([...p.focus,...p.markets]);
  const lines = order.map(m=>{
    const word = tracks[p.track][Object.keys(markets).indexOf(m)+1] || p.track;
    const previous = all.filter(q=>!p.demo&&!q.demo&&q.id!==p.id&&q.track===p.track&&q.scene===p.scene)
      .flatMap(q=>q.trends.filter(t=>t.posts.some(e=>e.market===m)&&(t.state==='已移除'||(q.locked&&t.state==='入选')))
      .map(t=>t.name+(t.state==='已移除'?'（曾移除，弱参考）':'（曾批准）')));
    const index=createLocalIndex();
    unique(previous).forEach((title,i)=>index.add({id:String(i+1),title,text:m+' '+p.track+' '+p.scene}));
    const hits=index.search([p.prompt,...p.notes,...selected(p).map(t=>t.name)].join(' '),8);
    return [m,markets[m].join(' → '),word,...hits.map(h=>h.title)].join(' · ');
  });
  return [p.prompt,p.start+' 至 '+p.end+'，还缺 '+gap(p)+' 个独立趋势。只查社媒，按以下顺序查找原始作品。',
    ...lines,'区分维度为'+tracks[p.track][0]+'。从总结帖扩展新词，回查原作者。',...p.notes,
    '已见趋势（勿重复计数）'+p.trends.map(t=>t.name).join('、'),
    '已执行查询及游标 '+JSON.stringify(p.history),
    '已见原帖 '+p.trends.flatMap(t=>t.posts.map(e=>e.url)).join(' '),
    '返回 JSON，posts 每篇一行。work 用于标识原作品，同一作品沿用相同值。checked 仅在检查全部图片及相关性后填 true。signal 只填可核实的互动数据，未知留空。',
    JSON.stringify({query:'市场、平台、实际查询词',cursor:'下次起点',posts:[{trend:'趋势名',market:order[0],platform:markets[order[0]][0],author:'原作者',work:'作品编号',date:p.end,url:'https://...',images:['https://...'],repost:false,checked:false,signal:''}]})
  ].join('\n');
}
function create(text,demo){
  const goal=Number(text.match(/(\d+)\s*(?:个|款|组|种|条)/)?.[1]);
  if(/上月|上个月|去年|上周|本周|季度|\d+月/.test(text)) fail('预览版仅支持本月或近 N 天，请调整时间范围。');
  if(!Number.isSafeInteger(goal)||goal<1) fail('请写明趋势数量，例如「本月日本美妆 20 个趋势」。');
  const now=new Date(), start=new Date(now);
  const days=text.match(/近\s*(\d+)\s*天/);
  if(days && (+days[1]<1||+days[1]>3650)) fail('请指定近 1 到 3650 天的范围。');
  if(days) start.setDate(now.getDate()-Number(days[1])+1);
  else start.setDate(1);
  const scope=matchingMarkets(text);
  const track=/美妆|妆|腮红|唇/.test(text)?'美妆':/设计|拼图|模板/.test(text)?'设计':'网络热点';
  const p={id:randomUUID(),demo,prompt:text,goal,track,scene:text.match(/节日|日常|通勤|创意/)?.[0]||'通用',
    markets:scope.length?scope:Object.keys(markets),focus:[],start:date(start),end:date(now),chat:[],notes:[],history:[],trends:[],seq:0,versions:[]};
  say(p,text,true);
  say(p,[track,p.start+' 至 '+p.end,p.markets.join('、'),goal+' 个独立趋势'].join(' · '));
  if(demo){
    const names=['冰蓝眼妆','杏桃晒红','莓果玻璃唇','银箔眼线','柔雾奶茶妆','青柠下眼影','珍珠点妆','玫瑰烟熏','珊瑚亮唇'];
    names.forEach((name,i)=>{
      const posts=Array.from({length:i===0?8:i===8?2:3+i%3},(_,j)=>({
        id:id('E',++p.seq),market:p.markets[i%p.markets.length],platform:['Instagram','TikTok','YouTube'][j%3],
        author:'示例作者 '+(1+j%5),work:String(j%5),date:p.end,checked:true,signal:'模拟点赞 '+(7700-i*315+j*97),repost:j>=5,images:[],url:''
      }));
      p.trends.push({id:id('T',i+1),name,posts});
    });
    balance(p);
    say(p,'演示数据与正式研究隔离。点开冰蓝眼妆可核对 8 篇帖子。试着移除一款，再输入「恢复 T-001」。');
  }else say(p,'订阅通道尚未连接。展开检索单，将任务交给 Skydive，再导入返回的 JSON。可分批导入。');
  return p;
}
const hosts={'Instagram':'instagram.com',TikTok:'tiktok.com',Pinterest:'pinterest.com','小红书':'xiaohongshu.com','抖音':'douyin.com',YouTube:'youtube.com',X:'x.com',Facebook:'facebook.com',Reddit:'reddit.com'};
function https(s){
  let u;
  try { u=new URL(s); } catch { fail('来源或图片地址无效'); }
  if(u.protocol!=='https:'||u.username||u.password) fail('只接受 HTTPS 链接');
  return u;
}
function ingest(p,b){
  if(p.demo||p.paused) fail('当前项目不能导入');
  if(!Array.isArray(b?.posts)||typeof b.query!=='string'||!b.query.trim()) fail('需要 query 和 posts 数组，请参考检索单。');
  const seen=new Set(p.trends.flatMap(t=>t.posts.map(e=>e.url)));
  let added=0;
  for(const r of b.posts){
    if(!r||!['trend','market','author','platform','date','work'].every(k=>typeof r[k]==='string'&&key(r[k]))) fail('缺少趋势、市场、平台、日期、作者或作品编号');
    const u=https(r.url), host=hosts[r.platform];
    if(!Object.hasOwn(hosts,r.platform)||!(u.hostname===host||u.hostname.endsWith('.'+host))||u.pathname==='/') fail('请提供平台对应的原帖链接');
    const url=u.origin+u.pathname.replace(/\/$/,'')+(r.platform==='YouTube'&&u.searchParams.has('v')?'?v='+encodeURIComponent(u.searchParams.get('v')):'');
    if(seen.has(url)) continue;
    if(!p.markets.includes(r.market)||!/^\d{4}-\d\d-\d\d$/.test(r.date)||r.date<p.start||r.date>p.end||date(new Date(r.date+'T12:00:00'))!==r.date) fail('证据超出本项目的市场或日期范围');
    if(!Array.isArray(r.images)||!r.images.length) fail('请提供完整图集');
    let t=p.trends.find(t=>key(t.name)===key(r.trend)||t.aliases?.includes(key(r.trend))||t.posts.some(e=>key(e.work)===key(r.work)));
    if(!t){t={name:r.trend,id:id('T',p.trends.length+1+(p.merged||0)),posts:[]};p.trends.push(t);}
    t.posts.push({id:id('E',++p.seq),url,images:r.images.map(s=>https(s).href),date:r.date,market:r.market,platform:r.platform,author:r.author,work:r.work,
      checked:r.checked===true,repost:r.repost!==false,signal:typeof r.signal==='string'&&/\d/.test(r.signal)?r.signal:''});
    seen.add(url);added++;
  }
  p.history.push({query:b.query,cursor:String(b.cursor||''),added});
  balance(p);
  say(p,'新增 '+added+' 篇，跳过重复 '+(b.posts.length-added)+' 篇。');
}
function act(p,a){
  const s=String(a.text||'').trim();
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
  if(a.type==='import') return ingest(p,a.batch);
  const merge=s.match(/^合并\s*(T-\d+)\s*(?:和|与|、|到|\s)\s*(T-\d+)$/i);
  if(merge){
    const [from,to]=merge.slice(1).map(code=>p.trends.find(t=>t.id===code.toUpperCase()));
    if(!from||!to||from===to||[from,to].some(t=>t.state==='已移除')) return say(p,'请指定两个未移除的趋势编号。');
    to.posts.push(...from.posts);
    to.aliases=[...(to.aliases||[]),key(from.name),...(from.aliases||[])];
    p.trends.splice(p.trends.indexOf(from),1);
    p.merged=(p.merged||0)+1;
    balance(p);
    return say(p,from.id+' 已并入 '+to.id+'，保留 '+to.posts.length+' 篇帖子。');
  }
  const post=s.match(/^(移除|剔除|删除|恢复|代表图)\s*(E-\d+)$/i);
  if(post){
    const t=p.trends.find(t=>t.posts.some(e=>e.id===post[2].toUpperCase()));
    if(!t) return say(p,'没有找到该证据编号。');
    const e=t.posts.find(e=>e.id===post[2].toUpperCase());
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
  if(a.type==='remove'||/^(恢复|找回|撤销|删除|移除)/.test(s)){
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
    return say(p,(restore?'已恢复 ':'已移除 ')+t.id+' '+t.name+'。'+(selected(p).length>p.goal?'已超额，请移除多余项。':gap(p)?'还缺 '+gap(p)+' 个趋势。':'已达到目标。'));
  }
  if(/^(暂停|额度用尽)/.test(s)){p.paused=true;return say(p,'已暂停，保留当前进度。输入「继续」恢复。');}
  if(/^继续/.test(s)){p.paused=false;return say(p,'已恢复。原有证据与查询记录保留。');}
  if(/^(确认这批|这批可以|确认样本|确认)(?:[，, ]*选\s*\d+\s*款(?:给美术做)?)?[。！!]?$/.test(s)){
    if(selected(p).length!==p.goal) return say(p,'请先将入选数调整到 '+p.goal+' 个。');
    if(count>p.goal||count===0) return say(p,'请指定本批范围内的制作数量。');
    p.locked=true;
    p.versions.push({samples:structuredClone(selected(p).map(t=>({...t,posts:t.posts.filter(e=>!e.excluded)}))),count:count||null,notes:[],queries:p.history.map(h=>h.query)});
    return say(p,'样本已锁定，已生成两份本地提纲。尚未执行模型分析。'+(count?'':'请输入美术制作数量，例如「制作 1 款」。'));
  }
  if(/^多看/.test(s)){
    p.focus=matchingMarkets(s);
    p.markets=unique([...p.markets,...p.focus]);
  }
  p.notes.push(s);
  say(p,'已记入下一轮检索单。'+(p.focus.length?'优先 '+p.focus.join('、')+'。':'')+'已有样本未改变。');
}

export function studio(dir,a={}){
  const file=path.join(dir,'studio.json');
  const db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{rev:0,projects:[]};
  let p=db.projects.find(t=>t.id===a.project);
  if(a.type){
    if(a.rev!==db.rev) throw Object.assign(new Error('项目已更新，请刷新后重试'),{status:409});
    if(a.type==='new'||a.type==='demo'){
      p=a.type==='demo'?create('本月日本、韩国、美国美妆 6 个趋势',true):create(String(a.text||''),false);
      db.projects.unshift(p);
    }else{
      if(!p) fail('找不到项目');
      act(p,a);
    }
    db.rev++;
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file+'.tmp',JSON.stringify(db),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  }
  p ||= db.projects[0];
  return {rev:db.rev,projects:db.projects.map(({id,prompt,demo})=>({id,prompt,demo})),p,brief:p&&!p.paused&&!p.locked&&gap(p)?brief(p,db.projects):''};
}
