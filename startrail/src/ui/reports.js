import {primary,policy,qualifies} from '../core/research-types.js';
// Pure renderer shared by the browser preview and the server-side release gate.
const unique = values => [...new Set(values.filter(Boolean))];
const clean = value => String(value ?? '').replace(/[\r\n\t]+/g,' ')
  .replaceAll('<','＜').replaceAll('>','＞').replaceAll('|','｜')
  .replace(/([\\*_`[\]!~#])/g,'\\$1');
const postsOf = t => t.posts.filter(e=>!e.excluded);
const originals = t => postsOf(t).filter(e=>!e.repost);
const names = (rows,key) => unique(rows.map(e=>e[key]));
const count = (rows,key) => unique(rows.map(e=>String(e[key]??'').normalize('NFKC').toLowerCase().replace(/[\s#_-]/g,''))).length;
const row = cells => '| '+cells.join(' | ')+' |';
function link(url,label) {
  try {
    const u=new URL(url);
    if(u.protocol==='https:'&&!u.username&&!u.password)
      return '['+label+']('+u.href.replace(/[()|<>\\[\]]/g,encodeURIComponentSafe)+')';
  } catch { /* Demo evidence has no external links. */ }
  return '未提供';
}
const encodeURIComponentSafe=c=>'%'+c.charCodeAt(0).toString(16).toUpperCase();

export function audit(p,v) {
  const issues=[];
  if(p.demo) issues.push('演示素材仅供本地预览。');
  if(v.samples.length!==p.goal) issues.push('锁定样本与目标数量不符。');
  if(!v.count) issues.push('尚未确认制作数量。');
  const urls=new Set(),works=new Map();
  for(const t of v.samples){
    const orig=originals(t),posts=postsOf(t);
    if(!qualifies(p,count(orig,'author'),count(orig,'work'),orig.some(e=>e.signal)))
      issues.push(t.id+' 原创证据或互动依据不足。');
    if(posts.some(e=>!e.checked)) issues.push(t.id+' 含未完成核图的帖子。');
    if(!p.demo && posts.some(e=>!e.images?.length||!e.url)) issues.push(t.id+' 缺原帖或图集。');
    for(const e of posts){
      if(e.url&&urls.has(e.url)) issues.push(e.id+' 与其他证据共用链接。');
      if(e.url) urls.add(e.url);
      if(!e.work) continue;
      const prev=works.get(e.work);
      if(prev&&prev!==t.id) issues.push(prev+' 与 '+t.id+' 出现相同作品编号。');
      works.set(e.work,t.id);
    }
  }
  return unique(issues);
}

function score(t){
  const orig=originals(t);
  return [count(orig,'market'),count(orig,'author'),count(orig,'work'),orig.filter(e=>e.signal).length];
}

function research(p,v,ranked){
  const unit=policy(p).unit;
  const posts=v.samples.flatMap(postsOf);
  const lead=ranked[0], coverage=score(lead);
  const lines=[
    '## 核心发现',
    '建议先复核 '+lead.id+' '+clean(lead.name)+'。原创样本覆盖 '+coverage[0]+' 个市场、'+coverage[1]+' 位作者、'+coverage[2]+' 件作品。按原创市场覆盖、作者数、作品数和互动记录数依次排序，同分沿用入选顺序。',
    '本批 '+v.samples.length+' 个'+unit+'共 '+posts.length+' 篇帖子，其中转载 '+posts.filter(e=>e.repost).length+' 篇，缺互动数据 '+posts.filter(e=>!e.signal).length+' 篇。转载只用于追溯传播。',
    '## 研究范围与市场差异',
    '仅统计已确认的样本。按导入记录区分作者、作品及归属市场。不同平台的互动指标分列保留，单次快照无法证明增长。',
    ...(v.queries||[]).map(q=>'- 检索记录　'+clean(q)),
    '', '| 市场 | '+unit+'数 | 原创帖 | 转载 | 样本平台 |','|---|---|---|---|---|'
  ];
  for(const market of unique([...(v.markets||p.markets||[]),...names(posts,'market')])){
    const rows=posts.filter(e=>e.market===market);
    lines.push(row([clean(market),v.samples.filter(t=>postsOf(t).some(e=>e.market===market)).length,
      rows.filter(e=>!e.repost).length,rows.filter(e=>e.repost).length,names(rows,'platform').map(clean).join('、')||'未覆盖']));
  }
  if(p.options){
    for(const [index,kind] of [primary(p),...p.options.extra].entries()){
      lines.push('', '## '+(index?'附加任务 · ':'主任务 · ')+kind);
      const evidence=posts.filter(e=>e.findings?.[kind]);
      if(!evidence.length){lines.push('暂无可引用的原帖观察，待核验。');continue;}
      lines.push('', '| 原帖 | 市场 | 观察记录 |','|---|---|---|');
      for(const e of evidence)lines.push(row([link(e.url,e.id),clean(e.market),clean(e.findings[kind])]));
    }
  }
  lines.push('','## '+unit+'与原帖索引');
  for(const t of v.samples){
    const orig=originals(t);
    lines.push('### '+t.id+' '+clean(t.name),
      count(orig,'author')+' 位原创作者 · '+count(orig,'work')+' 件作品 · '+count(orig,'platform')+' 个平台。'+
      (count(orig,'market')>1?'可对照不同市场的表达差异。':'当前原创证据仅覆盖单一市场，跨市场复用需补样。'),
      '', '| 编号 | 来源 | 图集 | 作者与关系 | 市场 | 发布及采集 | 原始互动 |','|---|---|---|---|---|---|---|');
    for(const e of postsOf(t)){
      lines.push(row([e.id,link(e.url,clean(e.platform)),e.images.map((u,i)=>link(u,'图'+(i+1))).join(' ')||'未提供',
        clean(e.author)+' · '+(e.repost?'转载':'原创')+' · '+clean(e.work),clean(e.market),
        clean(e.date)+' / '+clean(e.capturedAt||'未记录'),clean(e.signal||'未知')]));
    }
    lines.push('');
  }
  if(!p.options||[primary(p),...p.options.extra].includes('竞品对比'))lines.push('## 竞品对照与验证建议',
    '当前输入仅含社媒证据。竞品版本、功能入口、同条件对照截图与可复现差异均待核实。',
    '建议先用 '+lead.id+' 的代表作品对照各竞品，再找同类反例。记录测试市场、日期、版本和入口后再判断产品机会。');
  return lines;
}

function art(p,v,ranked){
  const focus={美妆:'核对眼妆、唇色、腮红位置及肤质层次，检查不同肤色下的边界与遮挡。',
    设计:'核对主体占比、裁切、叠放和装饰层次，检查替换素材后的构图稳定性。',
    网络热点:'核对母题、表达方式、适用市场和时效，发布前复查语境与使用权。'};
  const plan=v.count?ranked.slice(0,v.count):ranked;
  const lines=['## 目标与范围',clean(p.scene)+' · '+clean(p.direction||p.track)+' · '+names(v.samples.flatMap(postsOf),'market').map(clean).join('、'),
    v.count?'计划制作 '+v.count+' 款。以下按原创市场覆盖和独立作者等证据排序，建议每项先打样一款，待美术确认分配。未列样本保留作参考。':'等待确认制作数量。以下仅列参考池。',
    '', '| 编号 | 款式 | 主参考 | '+policy(p).unit+' | 顺序 | 状态 |','|---|---|---|---|---|---|'];
  plan.forEach((t,i)=>{
    const e=postsOf(t)[0];
    lines.push(row(['A-'+String(i+1).padStart(3,'0'),clean(t.name),link(e?.images[0],e?.id),t.id,i+1,'待评审']));
  });
  lines.push('','## 逐款说明');
  for(const t of plan){
    const [main,...rest]=postsOf(t);
    lines.push('### '+t.id+' '+clean(t.name),
      '主参考 '+(main?.id||'缺失')+'。辅助原创 '+rest.filter(e=>!e.repost).map(e=>link(e.url,e.id)).join('、')+'。',
      '保留「'+clean(t.name)+'」的辨识特征。对照独立作品标注共性与可变细节，避免直接复刻单一作者。');
  }
  lines.push('## 验收与附件',focus[p.track]||'逐项核对批准的主参考。','- 逐款回链研究报告中的样本和原帖编号。','- 按目标场景对照主参考与成品，标明差异及理由。','- 文件格式、分层方式、尺寸、适配范围和交付日期待确认。');
  return lines;
}

export function draft(p,v,tab,version){
  const ranked=v.samples.map(t=>({t,score:score(t)})).sort((a,b)=>{
    for(let i=0;i<a.score.length;i++) if(a.score[i]!==b.score[i]) return b.score[i]-a.score[i];
    return 0;
  }).map(r=>r.t);
  const issues=audit(p,v);
  return ['# '+(p.demo?'演示 · ':'')+(tab==='竞品调研'?(p.options?primary(p)+'报告':'市场趋势与竞品调研报告'):'美术资源需求 PRD')+' v'+(version+1),
    '',clean(p.prompt),...(p.options?['调研方向 · '+clean(p.direction)+'　主类型 · '+primary(p)+'　附加任务 · '+(p.options.extra.join('、')||'无')]:[]),p.start+' 至 '+p.end+' · 样本批次 v'+(version+1)+' · 本地统计，未执行模型视觉分析',
    '',...(ranked.length?(tab==='竞品调研'?research:art)(p,v,ranked):['无可用样本。']),
    '', '## 规则复核',...(issues.length?issues.map(x=>'- '+x):['样本数量、原创门槛与来源字段检查通过。链接可访问性、图像内容和市场归属仍需人工核实。']),
    '', '## 评审备注',...(v.notes?.length?v.notes.map(n=>'- '+clean(n)):['暂无'])].join('\n');
}
