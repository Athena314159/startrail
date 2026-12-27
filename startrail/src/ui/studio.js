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
function card(t){
  const e=t.posts[0];
  return `<section class="card"><button data-open="${t.id}" aria-expanded="${expanded===t.id}">
    ${p.demo?swatch(Number(t.id.slice(2))-1):`<img src="${esc(e.images[0])}" alt="${esc(t.name)}" loading="lazy">`}
    <b>${t.id}</b><strong>${esc(t.name)}</strong><small>${esc([...new Set(t.posts.map(e=>e.market))].join('/'))} · ${t.posts.filter(x=>!x.excluded).length} 篇原帖　${expanded===t.id?'收起':'展开'}</small></button>
    ${!p.locked&&t.state!=='已移除'?`<button data-remove="${t.id}" aria-label="移除 ${t.id}">×</button>`:''}
    </section>${expanded===t.id?evidence(t):''}`;
}
function draft(v){
  const posts=v.samples.flatMap(t=>t.posts);
  const summary=[...new Set(posts.map(e=>e.market))].map(m=>m+' '+posts.filter(e=>e.market===m).length+' 篇').join('、');
  const lines=['# '+(p.demo?'演示 · ':'')+tab+' v'+(version+1),'','本地提纲 · 未完成深度分析 · 未发布',p.prompt,p.start+' 至 '+p.end,''];
  if(tab==='竞品调研'){
    lines.push('## 核心发现',v.samples.length+' 个趋势，留存 '+posts.length+' 篇帖子，含转载 '+posts.filter(e=>e.repost).length+' 篇。','## 样本范围',summary,
      '已见平台 '+[...new Set(posts.map(e=>e.platform))].join('、'),'样本量不代表市场热度，增长与平台覆盖待验证。',...v.queries);
    for(const t of v.samples){
      lines.push('','## '+t.id+' '+t.name,t.authors+' 位独立原创作者，'+t.works+' 件作品。视觉共性与反例待复核。','',
        '|证据|市场与平台|作者|关系|日期|信号|原帖|图集|','|---|---|---|---|---|---|---|---|');
      for(const e of t.posts) lines.push('|'+[e.id,e.market+' '+e.platform,e.author,e.repost?'转载':'原创',e.date,e.signal||'未知',e.url,e.images.join(' ')].map(x=>x.replaceAll('|','／').replaceAll('\n',' ')).join('|')+'|');
    }
    lines.push('','## 竞品对照与建议','尚未核验竞品版本、入口和实际效果。产品机会待评估。');
  }else{
    lines.push('## 制作范围',v.count?'计划制作 '+v.count+' 款，以下为候选池，具体款式待指定。':'等待确认制作数量。','## 参考与验收');
    for(const t of v.samples) lines.push('### '+t.id+' '+t.name,'参考 '+t.posts.map(e=>e.id).join('、'),'待明确视觉特征、分层、适配范围、输出规格与验收条件。');
  }
  return [...lines,'','## 评审备注',...v.notes].join('\n');
}
function render(){
  $('#projects').innerHTML=db.projects.map(q=>button((q.demo?'示例 · ':'')+q.prompt,'project',q.id,q.id===p?.id)).join('');
  $('#title').textContent=p?(p.demo?'演示 · ':'')+p.track+'趋势':'研究台';
  $('#progress').textContent=p?(p.paused?'暂停 · ':p.locked?'已确认 · ':'')+list('入选').length+' / '+p.goal:'';
  $('#plan').hidden=!p||p.demo||!db.brief;
  $('#brief').value=db.brief;
  $('#chat').innerHTML=(p?p.chat:[{text:'先告诉我研究范围和数量。支持本月或近 N 天，默认本月。可选日本、中国、美国、韩国、巴西。'}]).map(m=>`<p class="${m.user?'user':''}">${esc(m.text)}</p>`).join('');
  $('#chat').scrollTop=$('#chat').scrollHeight;
  $('#input').placeholder=!p?'输入研究目标、市场和数量…':p.locked?'制作 2 款 / 备注 … / 重新筛选':'恢复 T-001 / 多看日本 / 确认这批';
  $('#tabs').innerHTML=p?[...tabs,...(p.versions.length?['竞品调研','美术 PRD']:[])].map(k=>button(k+(tabs.includes(k)?' '+list(k).length:''),'tab',k,k===tab)).join(''):'';
  const b=$('#board');
  if(!p){
    b.innerHTML=`<section class="intro"><small>新建研究</small><h1>这次想研究什么？</h1><p>选择一个起点，在右侧调整需求</p>
    ${['本月日本美妆 50 个热点趋势，做竞品调研','近 14 天美国拼图设计 20 个趋势','近 7 天巴西网络热点 10 个趋势'].map((s,i)=>`<button data-example="${esc(s)}">${swatch([0,4,7][i])}${s}<span>↗</span></button>`).join('')}
    <button data-demo="1">用示例体验筛选与报告预览<span>→</span></button></section>`;
  }else if(tabs.includes(tab)){
    const help=p.demo?'演示色板与数据，非真实原帖':p.paused?'暂停中，请输入「继续」':p.locked?'样本已锁定':list('入选').length===p.goal?'已达标，请在右侧输入「确认这批」':list('入选').length>p.goal?'请移除超额趋势':'等待导入 · 在右侧展开检索单';
    b.innerHTML=`<p>${help}</p><div class="grid">${list(tab).map(card).join('')}</div>${list(tab).length?'':`<p>暂无${tab}趋势</p>`}`;
  }else{
    b.innerHTML=p.versions.map((_,i)=>button('v'+(i+1),'version',i,i===version)).join('')+'<button id="copy">复制 Markdown</button><pre>'+esc(draft(p.versions[version]))+'</pre>';
  }
}
async function load(id,action){
  if(busy)return;
  busy=true;
  $('#error').textContent='';
  try{
    const res=await fetch('/api/studio?id='+(id||''),action?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...action,project:p?.id,rev:db.rev})}:{});
    const data=await res.json();
    if(!res.ok) throw Error(data.error);
    if(data.p?.id!==p?.id||data.p?.locked!==p?.locked){
      tab=data.p?.locked?'竞品调研':'入选';expanded='';version=(data.p?.versions.length||1)-1;
      $('#board').scrollTop=0;
      $('#plan').open=!!data.brief;
      $('#input').value='';
    }
    db=data;p=db.p;
    if(action?.type==='chat') $('#input').value='';
    render();
  }catch(e){$('#error').textContent=e.message;}
  finally{busy=false;}
}
document.onclick=async e=>{
  const b=e.target.closest('button');if(!b||busy)return;
  const d=b.dataset;
  if(b.id==='new'){p=null;$('#input').value='';render();$('#input').focus();}
  if(b.id==='toggle') document.body.classList.toggle('fold');
  if(b.id==='demo'||d.demo) load(null,{type:'demo'});
  if(d.example){$('#input').value=d.example;$('#input').focus();}
  if(d.project) load(d.project);
  if(d.remove) load(null,{type:'remove',id:d.remove});
  if(d.open){expanded=expanded===d.open?'':d.open;render();$('.evidence')?.scrollIntoView({block:'nearest'});}
  if(d.tab){tab=d.tab;expanded='';render();$('#board').scrollTop=0;}
  if(d.version){version=Number(d.version);render();}
  if(b.id==='copy'){
    const r=document.createRange();r.selectNodeContents($('pre'));const sel=getSelection();sel.removeAllRanges();sel.addRange(r);
    b.textContent=document.execCommand('copy')?'已复制':'请按 ⌘C 复制';
  }
};
$('form').onsubmit=e=>{e.preventDefault();const text=$('#input').value.trim();if(text)load(null,{type:p?'chat':'new',text});};
$('#input').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('form').requestSubmit();}};
$('#upload').onchange=async e=>{
  const file=e.target.files[0],project=p.id;e.target.value='';
  if(!file)return;
  try{const batch=JSON.parse(await file.text());if(p?.id===project)load(null,{type:'import',batch});}
  catch{$('#error').textContent='请选择有效的 JSON 文件';}
};
$('#grip').onpointerdown=e=>e.target.setPointerCapture(e.pointerId);
$('#grip').onpointermove=e=>{if(e.target.hasPointerCapture(e.pointerId))document.body.style.setProperty('--side',Math.max(280,Math.min(innerWidth*.45,innerWidth-e.clientX))+'px');};
load();
