import { Vision } from './vision.jsx';
import { policy } from '../src/core/research-types.js';
import { Document } from './document.jsx';
import { useRef, useState } from 'react';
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
      <Button variant="secondary" size="sm" isDisabled={disabled} onPress={() => ref.current.click()}>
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

function Copy({ text }) {
  const [status, setStatus] = useState('');
  function copy() {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
    const active = document.activeElement;
    (active.closest('[role="dialog"]') || document.body).appendChild(el);
    el.select();
    try {
      setStatus(document.execCommand('copy') ? '已复制' : '请手动复制');
    } finally {
      el.remove();
      active.focus();
      setTimeout(() => setStatus(''), 2000);
    }
  }
  return (
    <Button size="sm" variant="secondary" onPress={copy}>
      {status === '已复制' ? <Check /> : <CopyIcon />}
      {status || '复制内容'}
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
          发现不同款式时，在右侧输入「拆分 {t.id} {t.posts[0].id} 为 新样本名」。可同时填写多个证据编号。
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
export function Transfer({ memory, brief, busy, files, exportMemory, bundle, plan, pasteResult }) {
  const [value, setValue] = useState('');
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
      <p>
        需本机协助。星迹无法监测 Skydive 余额，订阅用完可能继续消耗点数。无法确认仅使用订阅时，请勿启动
        Skydive。
      </p>
      <p>
        将本轮检索单交给本机 Skydive，回填结果或导入文件。未达标时这里会显示下一轮。若额度耗尽，请停止
        Skydive，关闭此窗口并在右侧输入「额度用尽」。
      </p>
      <div className="row wrap">
        <Copy text={brief} />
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
      <small role="status">
        {plan.next?.market} · {plan.next?.platform}　还缺 {plan.remaining} 个样本　已查 {plan.rounds} 轮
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
      <label htmlFor="batch-result">本轮结果</label>
      <textarea
        id="batch-result"
        rows={4}
        placeholder="粘贴包含 jobId 和 query 的 JSON"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button onPress={() => pasteResult(value)} isDisabled={busy || !value.trim()}>
        核对并导入本轮结果
      </Button>
    </>
  );
}
