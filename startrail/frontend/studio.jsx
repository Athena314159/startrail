import { mobileFailure } from '../src/core/studio-scheduler.js';
import { instagramBlocked, looksLikeLogin, authWarning } from '../src/core/studio-auth.js';
import { policy, primary } from '../src/core/research-types.js';
import { createRoot } from 'react-dom/client';
import { useState, useRef, useEffect } from 'react';
import { Button, TextArea, Chip, Spinner, Tooltip } from '@heroui/react';
import {
  Plus,
  FolderOpen,
  Database,
  Sun,
  Moon,
  KeyRound,
  PanelRightClose,
  PanelRightOpen,
  ArrowUp,
  ChevronRight,
  Files,
  Search,
  Orbit,
  CheckCircle2,
} from 'lucide-react';
import {
  AccountCenter,
  PendingAccounts,
  hasAccounts,
  pendingAccounts,
  useAccounts,
} from './accounts.jsx';
import { Start } from './research.jsx';
import { defaults, infer, resolveOptions } from '../src/core/research-options.js';
import { Board } from './board.jsx';
import { Delivery, Panel, Evidence, Transfer } from './panels.jsx';
import { request, importFiles, saveCover, parseHandoff } from './api.js';

function IconButton({ label, children, ...props }) {
  return (
    <Tooltip delay={400}>
      <Button isIconOnly variant="ghost" aria-label={label} {...props}>
        {children}
      </Button>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

function Assistant({
  openAccount,
  openInstagram,
  resumeInstagram,
  verifyVideo,
  replan,
  planning,
  stopPlan,
  db,
  n,
  ready,
  busy,
  send,
  text,
  setText,
  show,
  collapse,
  suggest,
}) {
  const p = db.p,
    plan = db.plan,
    chat = useRef(null);
  const hint =
    {
      quota: '额度耗尽，恢复后输入「继续」。',
      exhausted: '已完成当前检索单，可增加关键词或市场。',
      paused:
        ['auth', 'blocked'].includes(p?.pauseReason) && openAccount
          ? ''
          : p?.pauseReason === 'blocked'
            ? '输入「继续」重试原平台，或输入「换个平台」保留断点。'
            : '已暂停，输入「继续」恢复。',
    }[plan?.status] || '';
  const posts =
    p?.trends
      .filter((t) => t.state === '入选')
      .flatMap((t) => t.posts.filter((e) => !e.excluded)) || [];
  useEffect(() => {
    chat.current.scrollTop = chat.current.scrollHeight;
  }, [p]);
  return (
    <aside className={p ? undefined : 'draftAssistant'}>
      <div
        className="grip"
        onPointerDown={(e) => e.target.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.target.hasPointerCapture(e.pointerId))
            document.documentElement.style.setProperty(
              '--side',
              Math.max(294, Math.min(innerWidth * 0.44, innerWidth - e.clientX)) + 'px',
            );
        }}
      />
      <header className="row">
        <Orbit className="accent" />
        <strong>研究助手</strong>
        <Chip size="sm" variant="secondary">
          {planning ? '规划中' : plan?.skill?.agent ? 'ChatGPT 规划' : '本地规则'}
        </Chip>
        {p && (
          <IconButton label="收起助手" onPress={collapse}>
            <PanelRightClose />
          </IconButton>
        )}
      </header>
      <div className="chat" ref={chat}>
        {!p && <p>直接描述调研方向、目标市场和调研数量，或在左侧填写。你也可以在这里补充要求。</p>}
        {p?.chat.map((m, i) => (
          <div key={i} className={m.user ? 'user' : 'reply'}>
            {i === 1 && (
              <div className="speaker">
                <Orbit />
                星迹
              </div>
            )}
            <p>{m.text}</p>
          </div>
        ))}
        {openAccount && <PendingAccounts db={db} open={openAccount} />}
        {instagramBlocked(p) && openInstagram ? (
          <section className="summaryBox igAccount">
            <div className="row">
              <KeyRound size={16} />
              Instagram 登录与验证
            </div>
            <p>账号密码可存入本机钥匙串，验证码只在 Instagram 官网填写。</p>
            <Button size="sm" variant="secondary" onPress={openInstagram} isDisabled={busy}>
              打开 Instagram 账号
            </Button>
            <Button size="sm" variant="ghost" onPress={resumeInstagram} isDisabled={busy}>
              已完成验证，继续本轮
            </Button>
            <small>或输入「换个平台」暂时跳过。</small>
          </section>
        ) : (
          hint && <p>{hint}</p>
        )}
        {plan?.next && (
          <div className="roundInfo">
            <strong>
              第 {plan.rounds + 1} 轮 · {plan.next.market} / {plan.next.platform}
            </strong>
            <p>{plan.next.query}</p>
            <small>
              {plan.next.reason}。还缺 {plan.remaining} 个{policy(p).unit}。
            </small>
            {plan.skill.agent && (
              <details>
                <summary>查看规划与核验重点</summary>
                <p>{plan.skill.agent.queries.join(' / ')}</p>
                <small>{plan.skill.agent.check}</small>
              </details>
            )}
            {db.desktop && (
              <div className="agentAction">
                {planning ? (
                  <Button size="sm" variant="secondary" onPress={stopPlan}>
                    停止规划
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" isDisabled={busy} onPress={replan}>
                    {plan.skill.agent ? '拓展检索词' : '用 ChatGPT 规划'}
                  </Button>
                )}
                <small>
                  {planning
                    ? '正在分析检索方向与证据缺口…'
                    : '通过本机 Codex 使用 ChatGPT 登录额度，需联网。只发送研究需求、反馈及同市场样本摘要。'}
                </small>
              </div>
            )}
            {openAccount && plan.next.route!=='mobile' && (
              <Button
                size="sm"
                variant="ghost"
                onPress={() => openAccount(plan.next.platform)}
                isDisabled={busy}
              >
                <KeyRound />
                {plan.next.platform} 账号与验证
              </Button>
            )}
            {plan.next.platform === 'Instagram' && openInstagram && (
              <Button size="sm" variant="ghost" onPress={openInstagram} isDisabled={busy}>
                <KeyRound size={15} />
                Instagram 账号与验证
              </Button>
            )}
            <small>{plan.next.route==='mobile'?'手机 App':'电脑网页'} · 等待原帖回传</small>
          </div>
        )}
        {!!p?.clues?.length && (
          <details>
            <summary>待核原帖 · {p.clues.length} 条，不计入选</summary>
            {p.clues.map((c) => (
              <section className="clue" key={c.url||c.id}>
                {c.meta?.cover && <img loading="lazy" src={c.meta.cover} alt="YouTube 视频封面" />}
                {c.url?<a target="_blank" rel="noopener noreferrer" href={c.url}>
                  {c.market} · {c.platform}{c.short?' · 分享短链待核实':''} ↗ {c.meta?.title}
                </a>:<small>{c.market} · {c.platform} · 手机笔记 · 标题、作者及链接待核验</small>}
                {c.meta ? (
                  <small>{c.meta.author} · 已核标题和频道，画面待核</small>
                ) : (
                  <p>{c.note}</p>
                )}
                {c.meta && (
                  <details>
                    <summary>原始回执</summary>
                    <p>{c.note}</p>
                  </details>
                )}
                {db.desktop && c.url && c.platform === 'YouTube' && !c.meta && !p.paused && !p.locked && (
                  <Button
                    size="sm"
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() => verifyVideo(c.url)}
                  >
                    核对 YouTube 标题和频道
                  </Button>
                )}
              </section>
            ))}
          </details>
        )}
        {plan?.decision?.action === 'reduce' && (
          <p>已超出目标 {plan.decision.extra} 个，请先调整入选样本。</p>
        )}
        {plan?.gaps?.length > 0 && !p.locked && !p.demo && (
          <details>
            <summary>查看 {plan.gaps.length} 个潜在样本的证据缺口</summary>
            {plan.gaps.map((g) => (
              <p key={g.id}>
                {g.id} {g.name} ·{' '}
                {[
                  ...g.missing,
                  ...(g.unchecked.length ? ['待核图 ' + g.unchecked.join('、')] : []),
                ].join('、')}
              </p>
            ))}
          </details>
        )}
        {ready && (
          <div className="summaryBox">
            <div className="row">
              <CheckCircle2 />
              样本已达标
            </div>
            <p>
              {n} 个独立{policy(p).unit}，关联 {posts.length} 篇{p.demo ? '模拟' : ''}
              原帖。确认后生成调研报告和美术 PRD 两份草稿。
            </p>
            <Button variant="secondary" size="sm" onPress={() => suggest('确认这批')}>
              <Files />
              填入确认指令
            </Button>
          </div>
        )}
      </div>
      {p && !p.demo && db.brief && (
        <Button className="plan" isDisabled={busy} variant="secondary" onPress={() => show('plan')}>
          <Search />
          检索单与导入
        </Button>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && (!p || text.trim())) send(text.trim());
        }}
      >
        <TextArea
          fullWidth
          id="input"
          aria-label="研究要求"
          placeholder={
            !p
              ? '描述想调研的方向…'
              : p.locked
                ? '制作 2 款、添加备注或重新筛选…'
                : pendingAccounts(p).length
                  ? '验证码请在平台官网填写…'
                  : instagramBlocked(p)
                    ? '验证码请在 Instagram 窗口填写…'
                    : '调整研究方向、恢复已移除的样本…'
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              e.nativeEvent.keyCode !== 229
            ) {
              e.preventDefault();
              e.currentTarget.form.requestSubmit();
            }
          }}
          rows={3}
        />
        <footer>
          <small>Shift + Enter 换行</small>
          <Button
            type="submit"
            className={p ? 'sendMessage' : 'startResearch'}
            isIconOnly={!!p}
            aria-label={p ? '发送' : '开始检索'}
            isDisabled={busy || (!!p && !text.trim())}
          >
            {p ? <ArrowUp /> : '开始检索'}
          </Button>
        </footer>
      </form>
      <small className="footnote">订阅与已有点数 · 星迹不充值</small>
    </aside>
  );
}

function App() {
  const [connection,setConnection]=useState(null);
  const [confirmSync,setConfirmSync]=useState(null);
  const [db, setDB] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [panel, setPanel] = useState(null),
    [text, setText] = useState(''),
    [bundle, setBundle] = useState('');
  const [dark, setDark] = useState(true),
    [side, setSide] = useState(true);
  const [manual, setManual] = useState({});
  const [confirmed, setConfirmed] = useState({});
  const [result, setResult] = useState(null);
  const inFlight = useRef(false);
  const [planning, setPlanning] = useState(null);
  function verifyVideo(url) {
    task(async () =>
      setDB(await request('/api/studio/video', { project: p.id, rev: db.rev, url })),
    );
  }
  function replan() {
    task(async () => {
      const controller = new AbortController();
      setPlanning(controller);
      try {
        const next = await request(
          '/api/studio/plan',
          { project: p.id, rev: db.rev },
          controller.signal,
        );
        setDB(next);
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      } finally {
        setPlanning(null);
      }
    });
  }
  const p = db?.p;
  const accounts = useAccounts(p, busy, (platform) => {
    task(async () => {
      const latest = await request('/api/studio', {
        type: 'account.resume',
        platform,
        project: p.id,
        rev: db.rev,
      });
      setDB(latest);
      if (accounts.view?.platform === platform) {
        accounts.close();
        setSide(true);
      }
    });
  });
  // Watch only a sheet handed off on this device. A stale window must never block another project.
  const [issued,setIssued]=useState(null);
  const [receiptDraft,setReceiptDraft]=useState('');
  const job=db?.plan?.next;
  const sheet=job && p.id+'-'+job.ticket;
  useEffect(()=>{setReceiptDraft('');setIssued(null)},[sheet]);
  function blockSheet(status){
    return sync({type:'import',batch:{
      jobId:job.id,query:job.query,status:'blocked',unavailable:status==='error',posts:[]
    }},undefined,true);
  }
  const platformState=accounts.directory[job?.platform]?.status;
  const interrupted=job?.route!=='mobile' && issued===sheet && !!issued && ['login','challenge','error'].includes(platformState);
  useEffect(()=>{
    if(!interrupted || busy || inFlight.current || receiptDraft.trim())return;
    setIssued(null);
    task(()=>blockSheet(platformState));
  },[interrupted,busy,platformState,sheet,receiptDraft]);
  async function launchPlatform(automatic=false) {
    let result='blocked';
    await task(async()=>{
      if(receiptDraft.trim())return;
      if(await window.startrail.executionStatus?.()){result='occupied';return;}
      if(job.route==='mobile'){
        if(automatic===true){result=await window.startrail.sendMobile(p.id,job.ticket,true);return;}
        result=await window.startrail.handoffMobile(job.platform,db.brief,true,job.ticket);
        return;
      }
      const ready=await window.startrail.launchPlatform(job.platform);
      if(ready) {
        result=await window.startrail.openSkydive(job.platform,db.brief,job.ticket);
        if(result==='occupied')return;
        if(result!=='blocked'){ setIssued(sheet);return; }
      }
      const row=(await window.startrail.accounts()).find(a=>a.platform===job.platform);
      if(receiptDraft.trim())return;
      if(['login','challenge','error'].includes(row?.status)) await blockSheet(row.status);
      else openAccount(job.platform,'browse');
    });
    return result;
  }
  function openAccount(platform, mode) {
    close();
    accounts.open(platform, mode);
  }
  const n = p?.trends.filter((t) => t.state === '入选').length;
  const ready = p && !p.paused && !p.locked && n === p.goal;
  const small = () => window.matchMedia('(max-width:760px)').matches;
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('light', !dark);
  }, [dark]);
  async function task(fn) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function show(name, item) {
    setPanel({ name, item });
    setError('');
    setBundle('');
  }
  function close() {
    setPanel(null);
    setError('');
  }
  function suggest(s) {
    accounts.close();
    setText(s);
    setSide(true);
    requestAnimationFrame(() => document.getElementById('input')?.focus());
  }
  async function cancelHandoff(held) {
    await task(async()=>{
      const current=await window.startrail.executionStatus();
      if(current?.attempt!==held.attempt)throw Error('占用状态已变化，请重新核对。');
      if(receiptDraft.trim())throw Error('请先核对已有回执。');
      await sync({type:'handoff.cancel',ticket:current.ticket,other:current.ticket!==job.ticket});
      await window.startrail.releaseExecution(current.ticket,current.attempt);
    });
  }
  async function sync(action, id, localBlock=false) {
    const receipt=!localBlock && action?.type==='import' && job && action.batch?.jobId===job.id &&
      action.batch.query===job.query ? await window.startrail?.executionStatus?.() : null;

    if (hasAccounts && action?.type === 'import' && action.batch?.status === 'blocked') {
      // An access checkpoint never needs the free-form explanation or page contents.
      const { query, jobId, posts } = action.batch;
      if (!Array.isArray(posts) || posts.length) throw Error('受阻回执不能包含原帖。');
      action = {
        type: 'import',
        batch: {
          query,
          jobId,
          status: 'blocked',
          ...(job?.route==='mobile'?{cause:mobileFailure(action.batch.reason)}:{}),
          unavailable: action.batch.unavailable === true,
          posts: [],
        },
      };
    }
    const next = await request(
      '/api/studio?id=' + (id || ''),
      action ? { ...action, project: p?.id, rev: db.rev } : undefined,
    );
    if(receipt && receipt.ticket===job.ticket && next.plan?.next?.ticket!==job.ticket){
      await window.startrail.releaseExecution(receipt.ticket,receipt.attempt)
        .catch(()=>setError('回执已保存，请核对本机交接状态。'));
    }
    // Refreshing a stale draft must not silently select an older project.
    setDB(db && !p && !action && !id ? { ...next, p: null, brief: '', plan: null } : next);
    if (!(
      panel?.name === 'plan' &&
      action?.type === 'import' &&
      action.batch?.status !== 'lead' &&
      next.plan?.next
    ))
      setPanel(null);
    if(action?.type==='new' && next.plan?.next?.route==='mobile')show('plan');
    if (next.p?.id !== p?.id) accounts.close();
    if (action?.type === 'import' && action.batch?.status === 'blocked') {
      const platform = db.plan?.next?.platform;
      if (action.batch.unavailable || next.p?.options?.route==='mobile') {
        setSide(true);
        if (!next.plan?.next) setPanel(null);
      } else if (pendingAccounts(next.p).includes(platform)) openAccount(platform, 'browse');
    }
    if (action?.type === 'chat' || (next.p?.id !== p?.id && (p || action || id))) setText('');
    if (small() && next.p && (!action || action.type === 'demo' || next.p.locked)) setSide(false);
  }
  const execute = (action) => task(() => sync(action));
  const nativeInstagram = !hasAccounts && window.webkit?.messageHandlers?.openInstagram;
  const openInstagram = nativeInstagram
    ? () =>
        task(async () => {
          if (!(await nativeInstagram.postMessage(null)))
            throw Error('无法打开 Instagram，请从「渠道」菜单重试。');
        })
    : null;
  function resumeInstagram() {
    if (!instagramBlocked(p)) return;
    task(async () => {
      const latest = await request('/api/studio', {
        project: p.id,
        rev: db.rev,
        type: 'chat',
        text: '继续',
      });
      setDB(latest);
      if (latest.plan?.next?.platform === 'Instagram') show('plan');
    });
  }
  function sendMessage(value) {
    if (hasAccounts && looksLikeLogin(value)) {
      setText('');
      setError('登录信息和验证码仅在账号管理中填写，请勿发送到研究对话。');
      return;
    }
    if (!p) return submit();
    if ((instagramBlocked(p) || db.plan?.next?.platform === 'Instagram') && looksLikeLogin(value)) {
      setText('');
      setError(authWarning);
      return;
    }
    execute({ type: 'chat', text: value });
  }
  useEffect(() => {
    task(() => sync());
  }, []);
  useEffect(()=>{
    if(!db?.sync)return;
    let closed=false;
    async function check(){
      try{
        const s=await request('/api/studio/sync');
        if(closed)return;
        setConnection(s);
        if(s.rev!==db.rev&&!inFlight.current&&!panel&&!planning&&!bundle&&!text&&!accounts.view){
          const latest=await request('/api/studio?id='+(p?.id||''));
          if(!closed&&!inFlight.current)setDB(prev=>prev.rev!==db.rev?prev:!prev.p?{...latest,p:null,plan:null,brief:''}:latest);
        }
      }catch{if(!closed)setConnection({mode:'offline',rev:db.rev})}
    }
    const timer=setInterval(check,2200);
    return ()=>{closed=true;clearInterval(timer)};
  },[db,p,panel,planning,bundle,text,accounts.view]);
  const inferred = infer(text);
  const options = { ...defaults,...(window.startrail?.openMirror?{route:'mobile'}:{}), ...inferred, ...manual };
  options.extra = options.extra.filter((k) => k !== options.kind);
  const edit = (values) => {
    setManual((m) => ({ ...m, ...values }));
    setConfirmed({});
    setError('');
  };
  const mismatch = [];
  if (
    inferred.kind &&
    manual.kind &&
    manual.kind !== inferred.kind &&
    !options.extra.includes(inferred.kind)
  )
    mismatch.push(['kind', '调研类型', inferred.kind, manual.kind]);
  if (inferred.quantity && manual.quantity && inferred.quantity !== manual.quantity)
    mismatch.push(['quantity', '调研数量', inferred.quantity, manual.quantity]);
  if (inferred.period && manual.period && inferred.period !== manual.period)
    mismatch.push(['period', '时间范围', inferred.period, manual.period]);
  if (
    (inferred.market || inferred.scope) &&
    (manual.market || manual.scope) &&
    (inferred.market || inferred.scope) !== (manual.market || manual.scope)
  )
    mismatch.push([
      'market',
      '目标市场',
      inferred.market || inferred.scope,
      manual.market || manual.scope,
    ]);
  const conflicts = mismatch.filter(([key, , v, m]) => confirmed[key] !== JSON.stringify([v, m]));
  function submit() {
    if (busy) return;
    if (conflicts.length) {
      setError('右侧要求与所选条件不同，请在更多条件下方确认。');
      return;
    }
    try {
      resolveOptions(options);
    } catch (e) {
      setError(e.message);
      return;
    }
    execute({ type: 'new', text: text.trim(), options });
  }
  async function savePreset(type, name) {
    let saved = false;
    await task(async () => {
      const next = await request('/api/studio', { type, name, options, rev: db.rev });
      setDB((d) => ({ ...d, rev: next.rev, presets: next.presets }));
      saved = true;
    });
    return saved;
  }
  const choices = conflicts.map(([key, title, auto, manualValue]) => (
    <div className="row wrap" key={key}>
      <span>{title}以哪项为准？</span>
      <Button
        size="sm"
        variant="secondary"
        onPress={() => {
          setError('');
          setConfirmed({ ...confirmed, [key]: JSON.stringify([auto, manualValue]) });
        }}
      >
        保留 {manualValue}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onPress={() => {
          const updated = { ...manual };
          delete updated[key];
          if (key === 'market') delete updated.scope;
          if (key === 'period') delete updated.days;
          setManual(updated);
          setError('');
        }}
      >
        采用 {auto}
      </Button>
    </div>
  ));
  function start() {
    accounts.close();
    setDB({ ...db, p: null, brief: '', plan: null });
    close();
    setManual({});
    setConfirmed({});
    setText('');
    setSide(true);
  }
  function review(version, approved = false) {
    task(async () => {
      if (!approved) {
        setResult(null);
        show('delivery', version);
      }
      setResult(
        await request(
          approved
            ? '/api/studio/deliver'
            : '/api/studio/delivery?project=' + p.id + '&version=' + version,
          approved ? { project: p.id, version, rev: db.rev, approved: true } : undefined,
        ),
      );
    });
  }
  if (!db)
    return (
      <div className="empty">
        {error ? <Button onPress={() => execute()}>{error} · 重试</Button> : <Spinner />}
      </div>
    );
  const link=connection?.rev>=db.rev?connection:db.sync;
  const statusText=link?.conflicts?(confirmSync===link.rev?'确认保留全部副本':'同步冲突 · 保留两版'):link?.mode==='offline'?'已存本机 · 离线重连中':link?.mode==='capacity'?'本机已保存 · 同步超限':link?.mode==='incompatible'?'本机已保存 · 需更新服务':link?.mode==='connecting'?'本机可用 · 连接中':link?.count?'本机已保存 · 待同步':link?.rev!==db.rev?'有新版本 · 刷新':'已同步';
  const assistantVisible = !p || side || !!accounts.view;
  const name = panel?.name,
    t = panel?.item;
  const titles = {
    projects: '研究项目',
    memory: '团队记忆',
    plan: '检索单与导入',
    delivery: '飞书交付',
    evidence: t?.id + '　' + t?.name,
  };
  return (
    <div className={'workspace' + (assistantVisible ? ' withChat' : '')}>
      <nav>
        <svg className="mark" viewBox="0 0 40 40" aria-label="星迹">
          <ellipse
            cx="20"
            cy="20"
            rx="21"
            ry="8"
            transform="rotate(-40 20 20)"
            stroke="currentColor"
            strokeWidth="1.7"
            fill="none"
          />
          <path d="M20 1Q20 20 38 20Q20 20 20 39Q20 20 2 20Q20 20 20 1" fill="currentColor" />
        </svg>
        <IconButton id="new" variant="primary" label="新建研究" onPress={start} isDisabled={busy}>
          <Plus />
        </IconButton>
        <IconButton
          label="研究项目"
          className={accounts.view ? '' : 'current'}
          onPress={() => show('projects')}
        >
          <FolderOpen />
        </IconButton>
        <IconButton label="团队记忆" onPress={() => show('memory')}>
          <Database />
        </IconButton>
        {hasAccounts && (
          <IconButton
            label="账号管理"
            aria-pressed={!!accounts.view}
            className={accounts.view ? 'current' : ''}
            onPress={() => (accounts.view ? accounts.close() : openAccount())}
          >
            <KeyRound />
          </IconButton>
        )}
        {openInstagram && (
          <IconButton label="Instagram 账号与验证" isDisabled={busy} onPress={openInstagram}>
            <KeyRound />
          </IconButton>
        )}
        <IconButton label="切换明暗" id="theme" onPress={() => setDark(!dark)}>
          {dark ? <Sun /> : <Moon />}
        </IconButton>
      </nav>
      <main>
        <header className="crumb">
          <strong>星迹</strong>
          {link && <button className="syncStatus" title="研究先保存在本机。点击同步，冲突时将本机修改另存为副本。" disabled={busy} onClick={()=>task(async()=>{
            if(link.conflicts&&confirmSync!==link.rev)return setConfirmSync(link.rev);
            setConfirmSync(null);
            const s=await request('/api/studio/sync',{resolve:!!link.conflicts,rev:link.rev});
            setConnection(s);
            if(s.rev!==db.rev)await sync(null,p?.id);
          })}>{statusText}</button>}
          <ChevronRight />
          <Button size="sm" variant="ghost" onPress={() => show('projects')}>
            研究项目
          </Button>
          <ChevronRight />
          <span>{!p ? '新建研究' : p.frames ? '构图设计' : primary(p)}</span>
          {p?.demo && (
            <Chip size="sm" variant="soft">
              示例 · 模拟数据
            </Chip>
          )}
          {!assistantVisible && (
            <IconButton label="展开助手" onPress={() => setSide(true)}>
              <PanelRightOpen />
            </IconButton>
          )}
        </header>
        {error && !panel && (
          <div role="alert">
            {error}
            <Button
              size="sm"
              variant="ghost"
              onPress={() =>
                !p && !error.includes('刷新') ? setError('') : task(() => sync(null, p?.id))
              }
            >
              {!p && !error.includes('刷新') ? '知道了' : '刷新'}
            </Button>
          </div>
        )}
        {p ? (
          <Board
            key={p.id + String(p.locked)}
            {...{ db, busy, execute, show, suggest, review, n, ready }}
          />
        ) : (
          <Start
            {...{ db, execute, options, edit, savePreset, text, busy }}
            conflicts={choices}
            applyPreset={(o) => {
              setManual({...o,...(window.startrail?.openMirror?{route:'mobile'}:{})});
              setConfirmed({});
              setError('');
            }}
          />
        )}
      </main>
      {accounts.view ? (
        <AccountCenter
          {...{ accounts, db, n }}
          suspended={!!panel}
          showPlan={() => {
            accounts.close();
            setSide(true);
            show('plan');
          }}
        />
      ) : (
        assistantVisible && (
          <Assistant
            openAccount={hasAccounts ? openAccount : null}
            {...{ openInstagram, resumeInstagram }}
            verifyVideo={verifyVideo}
            replan={replan}
            planning={planning}
            stopPlan={() => planning?.abort()}
            {...{ db, n, ready, busy, text, setText, show, suggest }}
            send={sendMessage}
            collapse={() => setSide(false)}
          />
        )
      )}
      {panel && (
        <Panel title={titles[name]} close={close} busy={busy} error={error}>
          {name === 'projects' && (
            <>
              <div className="row wrap">
                <Button size="sm" onPress={start}>
                  <Plus />
                  新建研究
                </Button>
                {db.frames && (
                  <Button
                    size="sm"
                    data-frames
                    variant="secondary"
                    onPress={() => execute({ type: 'demo', frames: true })}
                  >
                    本地设计示例
                  </Button>
                )}
                <Button
                  size="sm"
                  data-demo
                  variant="secondary"
                  onPress={() => execute({ type: 'demo' })}
                >
                  美妆示例
                </Button>
              </div>
              {db.projects.map((q) => (
                <Button
                  key={q.id}
                  className="project"
                  variant={q.id === p?.id ? 'secondary' : 'ghost'}
                  onPress={() => task(() => sync(null, q.id))}
                >
                  <FolderOpen />
                  {q.demo ? '示例 · ' : ''}
                  {q.prompt}
                </Button>
              ))}
            </>
          )}
          {name === 'evidence' && (
            <Evidence
              suggest={(s) => {
                close();
                suggest(s);
              }}
              db={db}
              t={t}
              busy={busy}
              save={(file) =>
                task(async () => {
                  await saveCover(p, t, file);
                  await sync(null, p.id);
                })
              }
            />
          )}
          {name === 'delivery' && (
            <Delivery busy={busy} result={result} approve={() => review(t, true)} />
          )}
          {(name === 'plan' || name === 'memory') && (
            <Transfer
              cancelHandoff={cancelHandoff}
              launchPlatform={launchPlatform}
              receiptDraft={receiptDraft}
              setReceiptDraft={setReceiptDraft}
              interrupted={interrupted}
              openAccount={hasAccounts ? openAccount : null}
              openInstagram={openInstagram}
              key={db.plan?.next?.ticket || name}
              memory={name === 'memory'}
              brief={db.brief}
              plan={db.plan}
              pasteResult={(value) =>
                task(async () => {
                  const action=await parseHandoff(value,db.plan.next);
                  const b=action.batch;
                  if(job.route==='mobile' && job.platform==='小红书' && b.pending && b.status==='lead' && !b.url && typeof b.reason==='string'){
                    const title=b.reason.split('｜').slice(0,-2).join('｜');
                    const share=await window.startrail?.matchShare?.(job.ticket,title).catch(()=>null);
                    if(share){ b.url=share; delete b.pending; }
                  }
                  await sync(action);
                })
              }
              busy={busy}
              bundle={bundle}
              files={(files) => task(async () => sync(await importFiles(files, name === 'memory')))}
              exportMemory={() =>
                task(async () =>
                  setBundle(
                    JSON.stringify(
                      (await request('/api/studio', { type: 'memory.export' })).memory,
                      null,
                      2,
                    ),
                  ),
                )
              }
            />
          )}
        </Panel>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
