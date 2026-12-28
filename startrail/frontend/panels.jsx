import { Vision } from './vision.jsx';
import { policy } from '../src/core/research-types.js';
import { Document } from './document.jsx';
import { useEffect, useRef, useState } from 'react';
import { Button, Chip, Modal, Spinner, Card } from '@heroui/react';
import {
  Copy as CopyIcon,
  Check,
  ImagePlus,
  ArrowUpRight,
  Upload,
  FileText,
  RotateCcw,
  ExternalLink,
} from 'lucide-react';
import { draft, audit } from '../src/ui/reports.js';
import { source } from './api.js';

export function Panel({ title, children, close, busy, error }) {
  return (
    <Modal
      isOpen
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <Modal.Backdrop isDismissable={!busy}>
        <Modal.Container size="lg" scroll="inside">
          <Modal.Dialog>
            <Modal.CloseTrigger isDisabled={busy} />
            <Modal.Header>
              <Modal.Heading>{title}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="dialogBody">
              {error && <p role="alert">{error}</p>}
              {children}
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function FilePicker({
  children,
  onFiles,
  accept,
  multiple = false,
  disabled = false,
  ...attributes
}) {
  const ref = useRef(null);
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        isDisabled={disabled}
        onPress={() => ref.current.click()}
      >
        {children}
      </Button>
      <input
        ref={ref}
        hidden
        type="file"
        {...attributes}
        multiple={multiple}
        accept={accept}
        onChange={(e) => {
          const files = Array.from(e.target.files);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

function Copy({ text, handoff, launchPlatform, disabled = false, secondary=false }) {
  const desktop = window.startrail;
  const skydive = window.webkit?.messageHandlers?.openSkydive;
  const [status, setStatus] = useState('');
  const [launching, setLaunching] = useState(false);
  async function copy() {
    if (handoff && desktop) {
      setLaunching(true);
      setStatus('正在检查 ' + handoff);
      try {
        const outcome = await launchPlatform();
        setStatus(
          outcome === 'occupied' ? '已有检索单等待核对' : outcome === 'blocked'
            ? '未发送，请核对账号'
            : outcome
              ? '已复制，粘贴后发送'
              : '已复制，请手动打开 Skydive',
        );
      } catch {
        setStatus('未完成，请重新检查');
      } finally {
        setLaunching(false);
        setTimeout(() => setStatus(''), 3500);
      }
      return;
    }
    const el = document.createElement('textarea');
    el.value = text;
    el.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
    const active = document.activeElement;
    (active.closest('[role="dialog"]') || document.body).appendChild(el);
    el.select();
    try {
      if (!document.execCommand('copy')) {
        setStatus('请手动复制');
        return;
      }
      setStatus('已复制');
      if (handoff && skydive) {
        try {
          setLaunching(true);
          const active = await skydive.postMessage(null);
          setStatus(active ? '已复制，粘贴后发送' : '请手动打开 Skydive');
        } catch {
          setStatus('请手动打开 Skydive');
        } finally {
          setLaunching(false);
        }
      }
    } finally {
      el.remove();
      active.focus();
      setTimeout(() => setStatus(''), 2000);
    }
  }
  return (
    <Button
      size="sm"
      variant={handoff && !secondary ? 'primary' : 'secondary'}
      isDisabled={disabled || launching}
      onPress={copy}
    >
      {status === '已复制' ? <Check /> : <CopyIcon />}
      {status ||
        (handoff ? secondary ? '复制并手动发送' : (desktop || skydive ? '复制并打开 Skydive' : '复制给 Skydive') : '复制内容')}
    </Button>
  );
}

export function Evidence({ db, t, save, busy, suggest }) {
  const src = source(db, t);
  return (
    <>
      {src && <img src={src} className="fullImage" alt={t.name} />}
      {db.desktop && (
        <div className="row wrap">
          <FilePicker
            data-cover={t.id}
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onFiles={(files) => save(files[0])}
          >
            <ImagePlus />
            选择本地图
          </FilePicker>
          {db.covers?.includes(t.id) && (
            <Button
              data-reset={t.id}
              size="sm"
              variant="ghost"
              isDisabled={busy}
              onPress={() => save(null)}
            >
              <RotateCcw />
              恢复原图
            </Button>
          )}
          <small>只换本机封面，保留原始证据</small>
        </div>
      )}
      <div>
        <h3>
          {t.posts.length} 篇帖子 · {t.authors} 位原创作者 · {t.works} 件作品
        </h3>
        <small>
          {db.p.demo
            ? '演示项目使用模拟证据。'
            : t.ready
              ? '符合证据门槛。'
              : '需要' + policy(db.p).rule + '，全部核验。'}
          在对话中输入「移除 {t.posts[0].id}」或「代表图 {t.posts[0].id}」。
        </small>
      </div>
      {db.desktop && <Vision db={db} t={t} picker={FilePicker} suggest={suggest} />}
      {!db.p.locked && t.posts.length > 1 && (
        <small>
          发现不同款式时，在右侧输入「拆分 {t.id} {t.posts[0].id} 为
          新样本名」。可同时填写多个证据编号。
        </small>
      )}
      <div className="evidence">
        {t.posts.map((e) => (
          <div key={e.id}>
            <span className="row wrap">
              <code>{e.id}</code>
              {e.platform} · {e.market}
              <small>{e.date}</small>
              <Chip size="sm" variant="soft" color={e.excluded ? 'danger' : 'default'}>
                {e.excluded ? '已剔除' : e.repost ? '转载' : '原创'}
              </Chip>
              {e.url && (
                <a target="_blank" rel="noopener noreferrer" href={e.url}>
                  查看原帖 <ArrowUpRight />
                </a>
              )}
            </span>
            {Object.entries(e.findings || {}).map(([key, note]) => (
              <p key={key}>
                {key} · {note}
              </p>
            ))}
            <small>
              {e.author}　{e.signal || '热度未知'} · {e.checked ? '已标记核图' : '待核图'}
            </small>
            {!e.excluded && !db.p.locked && t.state !== '已移除' && (
              <Button
                size="sm"
                variant="ghost"
                isDisabled={busy}
                onPress={() => suggest((e.checked ? '撤销核图 ' : '已核图 ') + e.id)}
              >
                {e.checked ? '填入撤销核图指令' : '核对全部原图后，填入核图指令'}
              </Button>
            )}
            <section className="row wrap">
              {e.images.map((url, i) => (
                <a target="_blank" rel="noopener noreferrer" key={i} href={url}>
                  <img loading="lazy" alt="查看原图" src={url} />
                </a>
              ))}
            </section>
          </div>
        ))}
      </div>
    </>
  );
}

export function Report({ p, tab, version, setVersion, review }) {
  const [raw, setRaw] = useState(false);
  const v = p.versions[version],
    issues = audit(p, v),
    text = draft(p, v, tab, version);
  return (
    <section className="stack">
      <div className="row wrap">
        {p.versions.map((_, i) => (
          <Button
            size="sm"
            variant={version === i ? 'primary' : 'secondary'}
            key={i}
            onPress={() => setVersion(i)}
          >
            v{i + 1}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onPress={() => setRaw(!raw)}>
          {raw ? '阅读预览' : 'Markdown'}
        </Button>
        <Copy text={text} />
        {!issues.length && p.locked && version === p.versions.length - 1 && (
          <Button size="sm" onPress={review}>
            <FileText />
            核对飞书交付
          </Button>
        )}
      </div>
      {issues.length > 0 && <small>{issues.join(' ')}</small>}
      <Card className="document">{raw ? <pre>{text}</pre> : <Document text={text} />}</Card>
    </section>
  );
}
export function Delivery({ result, approve, busy }) {
  if (!result) return busy ? <Spinner /> : null;
  const status = { pending: '待发布', failed: '失败', uncertain: '待核对', published: '已发布' };
  const retry = result.documents.some(
    (d) => d.status === 'pending' || d.status === 'failed' || (d.status === 'uncertain' && d.url),
  );
  return (
    <>
      {result.documents.map((d) => (
        <div key={d.title}>
          <strong>
            {d.title} · {status[d.status]}
          </strong>
          <p>{d.error || d.warning}</p>
          {d.url && (
            <a href={d.url} target="_blank" rel="noopener noreferrer">
              查看文档
              <ExternalLink />
            </a>
          )}
        </div>
      ))}
      {!result.configured
        ? '未检测到飞书 CLI'
        : retry && (
            <>
              <p>确认后将两份草稿和证据链接写入个人飞书空间。已成功的文档会跳过。</p>
              <Button isDisabled={busy} onPress={approve}>
                确认交付两份文档
              </Button>
            </>
          )}
    </>
  );
}
const deliveryStates = {
  blocked:'请将星迹窗口置于前台，并核对当前检索单。未发送。',
  permission:'星迹没有辅助功能权限，未发送。可用下方复制交接。',
  missing:'本机发送组件不可用，未发送。',
  mirror:'请先连接并显示 iPhone 镜像，未发送。',
  instance:'未找到唯一可验证的 Skydive 实例，未发送。',
  draft:'Skydive 已有输入内容，已保留，未发送。',
  focus:'无法核对目标输入框，未发送。',
  busy:'无法确认 Skydive 空闲，未发送。',
  occupied:'已有检索单等待核对。',
  submitted:'已尝试提交，等待本轮回执。请勿重发。',
  uncertain:'未确认投递结果，保留占用，未重发。'
};
export function Transfer({
  openAccount,
  launchPlatform,
  cancelHandoff,
  receiptDraft: value,
  setReceiptDraft: setValue,
  interrupted,
  openInstagram,
  memory,
  brief,
  busy,
  files,
  exportMemory,
  bundle,
  plan,
  pasteResult,
}) {
  const mobile=!memory&&plan?.next?.route==='mobile';
  const [verified,confirm]=useState(false);
  const [hint,note]=useState('请打开手机镜像，进入目标 App 的公开搜索页。');
  const direct=mobile && plan.next.platform==='小红书' && !!window.startrail?.sendMobile;
  const [preflight,setPreflight]=useState('');
  const diagnostic=typeof preflight==='string' && preflight.startsWith('test-');
  useEffect(()=>{
    if(!direct || !window.startrail?.preflightMobile)return;
    let cancelled=false;
    window.startrail.preflightMobile().then(status=>{
      if(!cancelled)setPreflight(status||'blocked');
    }).catch(()=>{if(!cancelled)setPreflight('missing')});
    return ()=>{cancelled=true};
  },[direct]);
  const monitor=!memory && window.startrail?.executionStatus;
  const [held,setHeld]=useState(null);
  const [unavailable,setUnavailable]=useState(false);
  const [stopped,setStopped]=useState(null);
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    if(!monitor)return;
    let closed=false,timer;
    async function read(){
      try{
        const current=await monitor();
        if(!closed){setHeld(current);setUnavailable(current===false);}
      }catch{if(!closed)setUnavailable(true);}
      if(!closed)timer=setTimeout(read,3000);
    }
    read();
    return ()=>{closed=true;clearTimeout(timer);};
  },[monitor,revision]);
  return memory ? (
    <>
      <p>以 JSON 交换包含样本名称与市场的项目偏好，不包含图片和对话。</p>
      <div className="row wrap">
        <Button size="sm" onPress={exportMemory} isDisabled={busy}>
          查看导出 JSON
        </Button>
        <FilePicker accept=".json" disabled={busy} onFiles={files}>
          <Upload />
          导入记忆
        </FilePicker>
        {bundle && <Copy text={bundle} />}
      </div>
      {bundle && <pre>{bundle}</pre>}
    </>
  ) : (
    <>
      {direct && value.trim() && <small role="status">{value.trim().startsWith('星迹-'+plan.next.ticket+' ')?'本轮票号匹配，标题、作者和证据仍待核对。':'尚未确认本轮票号，请核对再导入。'}</small>}
      {unavailable && <p role="alert">无法核对本机交接状态，已暂停新交接。</p>}
      {held && <section className="handoffState">
        <p role="status">{held.platform} · {held.route==='mobile'?'手机 App':'电脑网页'} · {held.ticket===plan.next.ticket?'本轮':'另一轮'} {held.ticket}</p>
        <small>{held.overdue?'已等待超过两分钟，未自动重发。':'已有检索单待核对。'}星迹无法确认 Skydive 是否仍在执行。{held.ticket===plan.next.ticket?'导入有效回执后自动解除占用。':'请先核对原任务。'}</small>
        <details>
          <summary>检索单未发送或任务已停止</summary>
          <label className="row"><input type="checkbox" checked={stopped===held.attempt}
            onChange={e=>setStopped(e.target.checked?held.attempt:null)}/>已确认该任务未发送或已在 Skydive 停止</label>
          <Button size="sm" variant="secondary" isDisabled={busy || unavailable || !!value.trim() || stopped!==held.attempt}
            onPress={async()=>{await cancelHandoff(held);setStopped(null);refresh(v=>v+1);}}>
            解除占用，不重发
          </Button>
        </details>
      </section>}
      {mobile && <>
        <h3>手机 App · {plan.next.platform}</h3>
        {direct && preflight && <small role="status">发送预检 · {diagnostic?'仅测试回传，不操作手机 · '+preflight:preflight==='ready'?'已识别镜像窗口和空闲输入框':deliveryStates[preflight]||'未通过，未发送'}</small>}
        <div className="row wrap"><Button size="sm" variant="secondary" onPress={async()=>{
          confirm(false);setPreflight('');
          const state=await window.startrail?.openMirror?.().catch(()=>null);
          note(state==='opened'?'已请求打开 iPhone 镜像。请核对画面与账号。':'请手动打开可操作的镜像窗口，连接后再确认。');
        }}>打开手机镜像</Button><small role="status">{hint}</small></div>
        <label className="row"><input type="checkbox" checked={verified} onChange={e=>confirm(e.target.checked)}/>我已确认镜像中的{plan.next.platform}可操作，已隐藏私人通知</label>
        <small>输入失败时检索单会引导 Skydive 尝试拼音联想并核对关键词。如需验证，请先在 Skydive 中停止当前任务。</small>
      </>}
      {direct?<small>单次发送仅查一篇。请先打开空闲的 Skydive。导入待核文字时，若剪贴板有变化，星迹会在本机匹配同标题的小红书分享链接。请勿复制其他内容。</small>:<p>
        在 Skydive
        粘贴并发送检索单，保持此窗口打开。它可以把原帖、待核线索或受阻原因填回下方。请核对回传内容。
      </p>}
      <small>
        可使用订阅和已有点数。星迹不购买点数、不调整充值设置。需要中止时请在 Skydive 停止任务。
      </small>
      <div className="row wrap">
        {openAccount && !mobile && (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={busy || !!value}
            onPress={() => openAccount(plan.next.platform)}
          >
            {plan.next.platform} 账号与验证
          </Button>
        )}
        {plan.next.platform === 'Instagram' && openInstagram && (
          <Button size="sm" variant="secondary" isDisabled={busy} onPress={openInstagram}>
            打开 Instagram 账号
          </Button>
        )}
        {direct && <Button size="sm" variant="primary"
          isDisabled={(!diagnostic && !verified) || busy || unavailable || !!held || !!value.trim()}
          onPress={async()=>{
            setPreflight('');
            const status=await launchPlatform(true);
            refresh(x=>x+1);
            confirm(false);
            note(deliveryStates[status] || '未确认发送，请核对本轮状态。');
          }}>{diagnostic?'测试本机回传':'发送到 Skydive'}</Button>}
        <Copy
          secondary={direct}
          text={brief}
          handoff={plan.next.platform}
          launchPlatform={async()=>{
            if(mobile&&!verified)return 'blocked';
            const result=await launchPlatform();
            refresh(v=>v+1);
            if(mobile){
              confirm(false);
              note(result==='blocked'?'请核对镜像后重试。':result==='occupied'?'本机已有交接。':'已复制检索单，尚未确认发送。');
            }
            return result;
          }}
          disabled={busy || unavailable || !!held || !!value.trim() || (mobile && (!verified || !window.startrail?.handoffMobile))}
        />
        <FilePicker
          id="upload"
          multiple
          accept=".json,.jpg,.jpeg,.png,.webp"
          disabled={busy}
          onFiles={files}
        >
          <Upload />
          导入结果
        </FilePicker>
      </div>
      {openAccount && !mobile && (
        <small>
          星迹只负责检索单排队。请在平台专用窗口调研，下方仅填写检索结果。
          {value.trim() && '已有回执，请先核对或清空后再发送。'}
        </small>
      )}
      {plan.next.platform === 'Instagram' && openInstagram && (
        <small>
          请使用星迹的 Instagram 窗口。需验证时先停止
          Skydive，在官网完成验证后重新发送本轮检索单。切勿将密码或验证码填入下方。
        </small>
      )}
      <small role="status">
        {plan.next?.market} · {plan.next?.platform}　还缺 {plan.remaining} 个样本　已查{' '}
        {plan.rounds} 轮
      </small>
      {!!plan.sources?.length && (
        <details>
          <summary>历史参考 · {plan.sources.length} 篇，不计入本轮</summary>
          {plan.sources.map((item) => (
            <p key={item.url}>
              <a href={item.url} target="_blank" rel="noopener noreferrer">
                {item.trend} · {item.date} ↗
              </a>
            </p>
          ))}
        </details>
      )}
      {!!plan.rounds && (
        <small>
          {plan.next?.reason} · {plan.next?.query}
        </small>
      )}
      <textarea id="brief" readOnly value={brief} rows={6} aria-label="检索单" />
      {interrupted && (
        <small role="alert">
          平台操作中断。已保留回执，请先核对。若 Skydive 仍在操作，请在其中点 Stop。
        </small>
      )}
      <label htmlFor="batch-result">本轮结果</label>
      <textarea
        id="batch-result"
        readOnly={busy}
        rows={4}
        placeholder={'等待星迹-' + plan.next.ticket + ' 回执或本轮 JSON'}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button onPress={() => pasteResult(value)} isDisabled={busy || !value.trim()}>
        核对并导入本轮结果
      </Button>
    </>
  );
}
