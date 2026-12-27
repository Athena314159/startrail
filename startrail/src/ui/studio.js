import {draft,audit} from '/reports.js';
import {enrichBatch,findSimilar} from '/similarity.js';
const $=q=>document.querySelector(q);
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;').replaceAll('>','&gt;');
let db={},p,tab='入选',expanded='',version=0,busy=false;
const tabs=['入选','潜在','备选','已移除'];
const list=k=>p.trends.filter(t=>t.state===k);
const button=(name,k,v,active=false)=>`<button data-${k}="${esc(v)}" class="${active?'active':''}">${esc(name)}</button>`;
const palettes=['#aecfe6 #718dad #293949','#ffc398 #db7965 #812f2a','#e8a7ae #b33958 #63152d','#dedde0 #898996 #413b48','#e8c19f #b88569 #674638','#eceaa4 #b8c464 #64793a','#f9eed6 #d5bea3 #9f8690','#f3b2b9 #91506a #4c3340','#ffbf96 #f36c50 #ae3832'];
function swatch(i){
  const colors=palettes[i%palettes.length].split(' ');
  return `<div class="swatch" style="background:${colors[0]}">${colors.slice(1).map(c=>`<i style="background:${c}"></i>`).join('')}</div>`;
}
function evidence(t){
  return `<section class="evidence"><h3>${esc(t.name)} · ${t.authors} 位原创作者 · ${t.works} 件作品</h3>
    <p>对话指令示例　移除 E-001　恢复 E-001　代表图 E-002　合并 T-002 到 T-001</p><p>${t.ready?'达到导入证据门槛':'需 3 位原创作者、3 件作品、热度数据与全图检查'}</p>
    ${t.posts.map(e=>`<div><small>${e.id}　${esc(e.market)} · ${e.date} · ${esc(e.platform)}</small>
    <p>${e.excluded?'已剔除 · ':''}${esc(e.author)}　${e.repost?'转载':'原创'} · ${esc(e.signal||'热度未知')} · ${e.checked?'已标记核图':'待核图'}</p>
    ${e.url?`<a href="${esc(e.url)}" target="_blank" rel="noopener">查看原帖 ↗</a>`:''}
    ${e.images.map(u=>`<a href="${esc(u)}" target="_blank" rel="noopener"><img loading="lazy" src="${esc(u)}" alt="查看原图"></a>`).join('')}</div>`).join('')}</section>`;
}
let frames=false,market='',dense=false;
const cover=id=>'/covers/'+p.id+'/'+id;
const imageFor=t=>db.covers?.includes(t.id)?cover(t.id):p.frames?'/frames/'+Number(t.id.slice(2)):t.posts.find(e=>!e.excluded)?.images[0]||t.posts[0].images[0];
function card(t){
  const posts=t.posts.filter(e=>!e.excluded);
  const source=imageFor(t);
  return `<section class="card"><button data-open="${t.id}">
    ${source?`<img src="${esc(source)}" alt="${esc(t.name)}" loading="lazy">`:swatch(Number(t.id.slice(2))-1)}
    <strong>${esc(t.name)}</strong><small>${esc([...new Set(posts.map(e=>e.market))].join(' / '))}　·　${posts.length} 篇原帖</small>
    <b>${t.id}</b></button>
    ${!p.locked&&t.state!=='已移除'?`<button data-remove="${t.id}" aria-label="移除 ${t.id}">×</button>`:''}</section>`;
}
function modal(title,html){
  $('#caption').textContent=title;
  $('#detail').innerHTML=html;
  $('#panel').showModal();
  $('#detail').scrollTop=0;
}
const jsonPost=body=>({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
async function request(url,opts){
  const res=await fetch(url,opts);
  const data=await res.json();
  if(!res.ok)throw Error(data.error);
  return data;
}
function render(){
  $('#projects').innerHTML=db.projects.map(q=>button((q.demo?'示例 · ':'')+q.prompt,'project',q.id,q.id===p?.id)).join('')||'<p>暂无项目</p>';
  $('#frames').hidden=!frames;
  $('#title').textContent=p?(p.frames?'电影感构图':p.track+'趋势研究'):'新建研究';
  $('#scope').textContent=p?(p.demo?'示例项目　·　模拟数据':'本地项目'):'';
  $('#subtitle').textContent=p?[p.start+' — '+p.end,p.markets.join(' / '),p.frames?'本地图片':''].filter(Boolean).join('　·　'):'选择起点，再到右侧调整需求';
  const n=p?list('入选').length:0;
  $('#progress').innerHTML=p?`<strong>${n}</strong> / ${p.goal}　${p.paused?'已暂停':p.locked?'已确认':n===p.goal?'待确认':n>p.goal?'超额':'已入选'}<progress value="${n}" max="${p.goal}"></progress>`:'';
  $('#plan').hidden=!p||p.demo||!db.brief;
  $('#brief').value=db.brief||'';
  $('#chat').innerHTML=(p?p.chat:[{text:'给我一个赛道、市场和趋势数量。支持本月或近 N 天，可选日本、中国、美国、韩国、巴西。'}]).map(m=>`<p class="${m.user?'user':''}">${esc(m.text)}</p>`).join('');
  if(p){
    const plan=db.plan;
    const hints={quota:'额度耗尽，恢复后输入「继续」。',exhausted:'已完成当前检索单，试试「多看日本」或增加关键词。',paused:'已暂停，输入「继续」恢复。'};
    const hint=hints[plan.status]||(plan.next?[plan.next.market,plan.next.platform,plan.next.query].join(' · '):'');
    if(hint)$('#chat').innerHTML+='<p>'+esc(hint)+'</p>';
    if(!p.locked&&!p.paused&&n===p.goal)$('#chat').innerHTML+='<p class="ready">这批样本已达标。输入「确认这批」生成两份草稿。</p>';
  }
  $('#chat').scrollTop=$('#chat').scrollHeight;
  $('#input').placeholder=!p?'输入研究目标、市场和数量…':p.locked?'制作 2 款 / 备注 … / 重新筛选':'修改方向或恢复已移除的趋势…';
  $('#tabs').innerHTML=p?[...tabs,...(p.versions.length?['竞品调研','美术 PRD']:[])].map(k=>button(k+(tabs.includes(k)?'  '+list(k).length:''),'tab',k,k===tab)).join(''):'';
  const b=$('#board');
  if(!p){
    b.innerHTML=`<section class="intro">${frames?'<button data-frames><img src="/frames/2" alt="">打开本地设计示例　↗</button>':''}
    ${['本月日本美妆 50 个热点趋势，做竞品调研','近 14 天美国拼图设计 20 个趋势','近 7 天巴西网络热点 10 个趋势'].map(s=>`<button data-example="${esc(s)}">${s}<span>↗</span></button>`).join('')}
    <button data-demo="1">美妆示例<span>→</span></button></section>`;
  }else if(tabs.includes(tab)){
    $('#tabs').innerHTML+=`<select id="market" aria-label="筛选市场"><option value="">全部市场</option>${p.markets.map(m=>`<option ${market===m?'selected':''}>${esc(m)}</option>`).join('')}</select><button id="density" title="切换网格密度">▦</button>`;
    const pairs=findSimilar(p.trends);
    const rows=list(tab).filter(t=>!market||t.posts.some(e=>e.market===market&&!e.excluded));
    b.innerHTML=(pairs.length?`<details><summary>${pairs.length} 组疑似同图，请核对</summary>${pairs.map(x=>button('合并 '+x.right+' 到 '+x.left,'example','合并 '+x.right+' 到 '+x.left)).join('')}</details>`:'')+
      `<div class="grid ${dense?'dense':''}">${rows.map(card).join('')}</div>`+
      (rows.length?'':`<section class="empty"><h2>暂无${tab}趋势</h2><p>${market?'调整市场筛选后再查看':db.brief?'右侧检索单可交给 Skydive 执行。导入结果后，证据将在这里分组。':'当前分类没有匹配项'}</p></section>`);
  }else{
    const v=p.versions[version];
    const issues=audit(p,v);
    b.innerHTML=p.versions.map((_,i)=>button('v'+(i+1),'version',i,i===version)).join('')+'<button id="copy">复制 Markdown</button>'+
      (issues.length?'<p>'+esc(issues.join(' '))+'</p>':p.locked&&version===p.versions.length-1?'<button id="publish">核对飞书交付</button>':'')+'<pre>'+esc(draft(p,v,tab,version))+'</pre>';
  }
}
async function load(id,action){
  if(busy)return;
  busy=true;
  $('#error').textContent='';
  try{
    const data=await request('/api/studio?id='+(id||''),action?jsonPost({...action,project:p?.id,rev:db.rev}):undefined);
    frames=data.frames??frames;
    if(data.p?.id!==p?.id||data.p?.locked!==p?.locked){
      tab=data.p?.locked?'竞品调研':'入选';market='';version=(data.p?.versions.length||1)-1;
      $('#board').scrollTop=0;
      $('#plan').open=!!data.brief;
      $('#input').value='';
    }
    db=data;p=db.p;
    if(action?.type==='chat')$('#input').value='';
    render();
  }catch(e){$('#error').textContent=e.message;}
  finally{busy=false;}
}
async function delivery(approved=false){
  busy=true;
  try{
    modal('飞书交付','正在核对…');
    const r=await request(approved?'/api/studio/deliver':'/api/studio/delivery?project='+p.id+'&version='+version,
      approved?jsonPost({project:p.id,rev:db.rev,version,approved:true}):undefined);
    const status={pending:'待发布',failed:'失败',uncertain:'待核对',published:'已发布'};
    modal('飞书交付',r.documents.map(d=>`<p>${esc(d.title)} · ${status[d.status]} ${esc(d.error||d.warning)} ${d.url?`<a href="${esc(d.url)}" target="_blank">查看文档</a>`:''}</p>`).join('')+
      (!r.configured?'未检测到飞书 CLI':r.documents.some(d=>d.status==='pending'||d.status==='failed'||(d.status==='uncertain'&&d.url))?'<p>确认后将两份草稿及证据链接写入个人飞书空间，已成功的文档会跳过。</p><button class="primary" id="approve">确认交付两份文档</button>':''));
  }catch(e){modal('飞书交付',esc(e.message));}finally{busy=false;}
}
document.onclick=async e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  const d=b.dataset;
  if('close'in d){$('#panel').close();$('#drawer').hidden=true;}
  if(b.id==='new'){p=null;$('#input').value='';render();$('#input').focus();}
  $('#drawer').hidden=!['toggle','openProjects'].includes(b.id)||!$('#drawer').hidden;
  if(b.id==='theme')document.body.classList.toggle('night');
  if(b.id==='assistant')b.textContent=document.body.classList.toggle('chatOff')?'展开助手':'收起助手';
  if(b.id==='demo'||d.demo||b.id==='frames'||'frames'in d)load(null,{type:'demo',frames:b.id==='frames'||'frames'in d});
  if(d.example){$('#input').value=d.example;$('#input').focus();}
  if(d.project)load(d.project);
  if(d.remove)load(null,{type:'remove',id:d.remove});
  if(d.open){
    const t=p.trends.find(t=>t.id===d.open),src=imageFor(t);
    modal(t.id+'　'+t.name,(src?'<img class="hero" src="'+esc(src)+'" alt="">':'')+(db.desktop?`<label>选择本地图<input data-cover="${t.id}" type="file" accept="image/jpeg,image/png,image/webp"></label><small>仅作本机封面，不改变报告和证据</small>${db.covers?.includes(t.id)?button('恢复原图','reset',t.id):''}`:'')+evidence(t));
  }
  if(d.reset)await setCover(d.reset,null);
  if(d.tab){tab=d.tab;render();$('#board').scrollTop=0;}
  if(b.id==='density'){dense=!dense;render();}
  if(d.version){version=Number(d.version);render();}
  if(b.id==='publish')delivery();
  if(b.id==='approve')delivery(true);
  if(b.id==='archive'){
    modal('团队记忆','<p>仅交换项目偏好，不包含原图与对话。记忆文件会包含趋势名称和市场。</p><button id="export">查看导出 JSON</button><label>导入记忆<input id="memory" type="file" accept=".json"></label><pre></pre>');
  }
  if(b.id==='export'){
    const r=await request('/api/studio',jsonPost({type:'memory.export'}));
    $('#detail pre').textContent=JSON.stringify(r.memory,null,2);
    b.id='copy';b.textContent='复制 JSON';
  }else if(b.id==='copy'){
    const r=document.createRange();r.selectNodeContents($('#panel').open?$('#detail pre'):$('pre'));const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
    b.textContent=document.execCommand('copy')?'已复制':'请按 ⌘C 复制';
  }
};
$('form').onsubmit=e=>{e.preventDefault();const text=$('#input').value.trim();if(text)load(null,{type:p?'chat':'new',text});};
$('#input').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('form').requestSubmit();}};
async function setCover(id,file){
  try{
    if(file?.size>11_000_000)throw Error('本地封面请使用 11 MB 以内的图片');
    const data=file?await new Promise((ok,fail)=>{
      const reader=new FileReader();
      reader.onload=()=>ok(reader.result.split(',')[1]);
      reader.onerror=()=>fail(reader.error);
      reader.readAsDataURL(file);
    }):null;
    await request(cover(id),jsonPost({data}));
    $('#panel').close();
    await load(p.id);
  }catch(e){$('#panel').close();$('#error').textContent=e.message;}
}
document.onchange=async e=>{
  if(e.target.dataset.cover&&e.target.files.length)return setCover(e.target.dataset.cover,e.target.files[0]);
  if(e.target.id==='market'){market=e.target.value;render();return;}
  if(!['memory','upload'].includes(e.target.id))return;
  const files=Array.from(e.target.files),project=p?.id;
  e.target.value='';
  try{
    const batch=JSON.parse(await files.find(f=>/\.json$/i.test(f.name)).text());
    if(e.target.id==='memory'){$('#panel').close();await load(null,{type:'memory.import',bundle:batch});return;}
    await enrichBatch(batch,files);
    if(p?.id===project)await load(null,{type:'import',batch});
  }catch{$('#panel').close();$('#error').textContent='请提供有效的 JSON 文件';}
};
$('#grip').onpointerdown=e=>e.target.setPointerCapture(e.pointerId);
$('#grip').onpointermove=e=>{if(e.target.hasPointerCapture(e.pointerId))document.body.style.setProperty('--side',Math.max(280,Math.min(innerWidth*.45,innerWidth-e.clientX))+'px');};
await load();
