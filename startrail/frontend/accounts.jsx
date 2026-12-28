import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Spinner } from '@heroui/react';
import { ArrowLeft, KeyRound, X } from 'lucide-react';
import { channels } from '../src/core/research-options.js';
import { waitingFor } from '../src/core/studio-scheduler.js';

const bridge = window.startrail;
export const hasAccounts = !!bridge?.accounts;

export function pendingAccounts(p) {
  return hasAccounts && p && p.options?.route!=='mobile' ? channels.filter((platform) => waitingFor(p, platform)) : [];
}

// Only a fresh connection event can release a checkpoint. A cached "connected"
// row on startup or a delayed response for another project is not sufficient.
export function useAccounts(p, busy, resume) {
  const [directory, setDirectory] = useState({});
  const [view, setView] = useState(null);
  const [verified, setVerified] = useState([]);
  const current = useRef(p);
  useLayoutEffect(() => {
    current.current = p;
  }, [p]);
  useEffect(() => {
    if (!hasAccounts) return;
    const unsubscribe = bridge.onAccount((account) => {
      const { platform, status } = account;
      if (!channels.includes(platform)) return;
      setDirectory((rows) => ({ ...rows, [platform]: account }));
      if (account.snapshot || current.current?.options?.route==="mobile") return;
      const project = current.current;
      setVerified((queue) => {
        const rest = queue.filter((q) => q.platform !== platform);
        return ['connected', 'confirmed'].includes(status) &&
          project &&
          waitingFor(project, platform)
          ? [...rest, { platform, project: project.id }]
          : rest;
      });
    });
    bridge
      .accounts()
      .then((list) => {
        setDirectory((rows) => ({
          ...Object.fromEntries(list.map((a) => [a.platform, a])),
          ...rows,
        }));
      })
      .catch(() => setDirectory((rows) => ({ failed: true, ...rows })));
    return unsubscribe;
  }, []);
  useEffect(() => {
    if (busy || !verified.length) return;
    const [next] = verified;
    setVerified((queue) => queue.filter((q) => q !== next));
    if (p?.id === next.project && waitingFor(p, next.platform)) resume(next.platform);
  }, [verified, busy, p, resume]);
  const open = (platform, mode = 'manage') => setView({ platform, mode });
  const close = () => setView(null);
  return { directory, view, open, close };
}

const labels = {
  connected: '已连接',
  login: '待登录',
  challenge: '待验证',
  error: '连接失败',
  unchecked: '未检查',
  checking: '正在检查',
  confirmed: '已手动确认',
  unknown: '状态待确认',
};

// The desktop process owns both the sign-in form and the platform page. Never
// place password or verification inputs in React or the research API.
function AccountView({ platform, mode }) {
  const slot = useRef(null);
  const [state, setState] = useState('loading');
  useLayoutEffect(() => {
    const element = slot.current;
    let active = false;
    let generation = 0;
    function hide() {
      generation++;
      if (active) bridge.hide();
      active = false;
    }
    function layout() {
      const rect = element.getBoundingClientRect();
      const x = Math.ceil(rect.left),
        y = Math.ceil(rect.top);
      const width = Math.floor(rect.right) - x,
        height = Math.floor(rect.bottom) - y;
      if (
        width < 300 ||
        height < 340 ||
        x < 0 ||
        y < 0 ||
        x + width > innerWidth ||
        y + height > innerHeight
      ) {
        hide();
        setState('small');
        return;
      }
      const bounds = { x, y, width, height };
      if (active) {
        bridge.resize(bounds);
        return;
      }
      active = true;
      const attempt = ++generation;
      setState('loading');
      bridge
        .present(platform, mode, bounds)
        .catch(() => false)
        .then((ok) => {
          if (generation !== attempt) return;
          if (!ok) hide();
          setState(ok ? 'ready' : 'error');
        });
    }
    const observer = new ResizeObserver(layout);
    observer.observe(element);
    window.addEventListener('resize', layout);
    layout();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', layout);
      hide();
    };
  }, [platform, mode]);
  return (
    <div className="accountView" ref={slot} role="status">
      {state === 'loading' && <Spinner aria-label="正在打开平台窗口" />}
      {state === 'small' && '请放大窗口以显示登录页面'}
      {state === 'error' && '无法打开平台窗口，请返回账号管理重试'}
    </div>
  );
}

export function AccountCenter({ accounts, db, n, suspended, showPlan }) {
  const { directory, view, open, close } = accounts;
  const { platform, mode } = view;
  const account = directory[platform];
  const [notice, setNotice] = useState('');
  useEffect(() => setNotice(''), [platform, account?.status]);
  const state = account?.status;
  const pending = pendingAccounts(db.p);
  const next = db.plan?.next;
  return (
    <aside className="accountCenter" aria-label="账号管理">
      <header className="row">
        {platform ? (
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="返回账号列表"
            onPress={() => open()}
          >
            <ArrowLeft />
          </Button>
        ) : (
          <KeyRound className="accent" />
        )}
        <strong>账号管理</strong>
        {platform && (
          <small role="status">
            {directory[platform]?.httpError
              ? '访问失败 · HTTP ' + directory[platform].httpError
              : account?.expired
                ? '登录已失效'
                : labels[state] || '未检查'}
          </small>
        )}
        <Button isIconOnly variant="ghost" aria-label="关闭账号管理" onPress={close}>
          <X />
        </Button>
      </header>
      {!platform ? (
        <div className="accountList">
          <p>登录会话仅保存在本机。选择平台检查账号状态。</p>
          {directory.failed && <small role="alert">无法读取账号状态，请打开对应平台核对。</small>}
          {channels.map((name) => {
            const account = directory[name];
            const verify = pending.includes(name) || account?.status === 'challenge';
            const manage = account?.saved || ['confirmed', 'connected'].includes(account?.status);
            const failed = db.p?.unavailable?.includes(name) || account?.status === 'error';
            const action = failed ? '重试' : verify ? '验证' : manage ? '管理' : '连接';
            return (
              <div className="accountRow" key={name}>
                <strong>{name}</strong>
                <small className={verify ? 'accent' : ''}>
                  {failed
                    ? '访问失败'
                    : account?.expired
                      ? '登录已失效'
                      : verify
                        ? '待验证'
                        : labels[account?.status] || '未检查'}
                </small>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={action + ' ' + name}
                  onPress={() => open(name, verify ? 'browse' : 'manage')}
                >
                  {action}
                </Button>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <div
            className="accountHint"
            hidden={
              !pending.includes(platform) &&
              !account?.canConfirm &&
              !['login', 'challenge', 'error'].includes(state)
            }
          >
            {pending.includes(platform) && (
              <div className="row">
                <strong>
                  {platform} {db.p?.unavailable?.includes(platform) ? '访问失败' : '等待验证'}
                </strong>
                <small>
                  已入选 {n} / {db.p.goal}
                </small>
              </div>
            )}
            {['login', 'challenge'].includes(state) && (
              <small role="status">
                {state === 'challenge' ? '请在官网完成验证。' : '请在官网登录。'}若 Skydive
                正在操作桌面，请先在其中点 Stop。
              </small>
            )}
            {state === 'error' && <small>官网加载失败，请检查网络后重新加载。</small>}
            {account?.canConfirm && (
              <div className="row wrap">
                <small>{notice || '请先核对官网的账号头像'}</small>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={async () => {
                    const sent = await bridge.confirmAccount(platform).catch(() => false);
                    setNotice(sent ? '正在核对当前页面…' : '请等官网加载完成后重试');
                  }}
                >
                  我已登录
                </Button>
              </div>
            )}
          </div>
          {!suspended && <AccountView {...view} />}
          {pending.includes(platform) && (
            <div className="accountFooter">
              <small>确认后恢复排队，保留原检索位置。</small>
              {next && (
                <Button size="sm" variant="secondary" onPress={showPlan}>
                  查看 {next.platform} 检索单
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </aside>
  );
}

export function PendingAccounts({ db, open }) {
  if(db.p?.options?.route==='mobile'){
    const names=channels.filter(name=>waitingFor(db.p,name));
    if(!names.length)return null;
    return <section className="pendingAccounts"><strong>手机端待恢复</strong>{names.map(name=><p key={name}>{name} · {db.p.mobileFailures?.[name] || '检索中断'}。已保留进度，恢复后输入「重试 {name}」。</p>)}</section>
  }
  const pending = pendingAccounts(db.p);
  if (!pending.length) return null;
  return (
    <section className="pendingAccounts">
      <strong>待恢复的平台</strong>
      <p>已保留检索位置。若验证后未自动恢复，可输入「重试 {pending[0]}」。</p>
      <div className="row wrap">
        {pending.map((name) => (
          <Button key={name} size="sm" variant="secondary" onPress={() => open(name, 'browse')}>
            <KeyRound />
            {db.p.unavailable?.includes(name) ? '重试' : '验证'} {name}
          </Button>
        ))}
      </div>
    </section>
  );
}
