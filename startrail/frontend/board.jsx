import { useMemo, useState } from 'react';
import { Button, Card, Chip, ProgressBar, Tabs, ListBox, Select } from '@heroui/react';
import {
  CalendarDays,
  Globe2,
  GalleryHorizontalEnd,
  Grid2X2,
  Grid3X3,
  Layers3,
  MapPin,
  X,
  ArrowUpRight,
  ImageOff,
  SlidersHorizontal,
  Images,
} from 'lucide-react';
import { findSimilar } from '../src/ui/similarity.js';
import { source } from './api.js';
import { Report } from './panels.jsx';

const categories = ['入选', '潜在', '备选', '已移除'];
const palettes = [
  '#aecfe6 #718dad #293949',
  '#ffc398 #db7965 #812f2a',
  '#e8a7ae #b33958 #63152d',
  '#dedde0 #898996 #413b48',
  '#e8c19f #b88569 #674638',
  '#eceaa4 #b8c464 #64793a',
  '#f9eed6 #d5bea3 #9f8690',
  '#f3b2b9 #91506a #4c3340',
  '#ffbf96 #f36c50 #ae3832',
];

function Artwork({ src, t, beauty }) {
  const [failed, setFailed] = useState(false);
  if (src && !failed)
    return <img loading="lazy" src={src} alt={t.name} onError={() => setFailed(true)} />;
  if (beauty && !src)
    return (
      <span className="swatch">
        {palettes[Number(t.id.slice(2)) - 1].split(' ').map((c) => (
          <i key={c} style={{ background: c }} />
        ))}
      </span>
    );
  return (
    <span className="missing">
      <ImageOff />
      暂无预览
    </span>
  );
}
function Tile({ t, db, inspect, remove, busy }) {
  const posts = t.posts.filter((e) => !e.excluded);
  const src = source(db, t);
  return (
    <Card className="tile">
      <button className="preview" type="button" data-open={t.id} onClick={() => inspect(t)}>
        <span className="media">
          <Artwork src={src} key={src} t={t} beauty={db.p.demo && !db.p.frames} />
          <span className="photoID">{t.id}</span>
        </span>
        <span className="caption">
          <strong>{t.name}</strong>
          <span className="meta">
            <Layers3 />
            {posts.length} 篇原帖
          </span>
        </span>
        <span className="meta location">
          <MapPin />
          {[...new Set(posts.map((e) => e.market))].join(' / ') || '范围外'}
          <i /> {t.authors} 位作者
        </span>
      </button>
      {!db.p.locked && t.state !== '已移除' && (
        <Button
          className="remove"
          isIconOnly
          size="sm"
          variant="ghost"
          isDisabled={busy}
          aria-label={'移除 ' + t.id}
          data-remove={t.id}
          onPress={() => remove(t.id)}
        >
          <X />
        </Button>
      )}
    </Card>
  );
}

function Market({ markets, market, setMarket }) {
  return (
    <Select
      className="market"
      value={market}
      onChange={(v) => setMarket(v || '全部市场')}
      aria-label="筛选市场"
    >
      <Select.Trigger>
        <SlidersHorizontal size={15} />
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {['全部市场', ...markets].map((m) => (
            <ListBox.Item key={m} id={m} textValue={m}>
              {m}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

export function Board({ db, busy, execute, show, suggest, review, n, ready }) {
  const p = db.p;
  const [tab, setTab] = useState(p.locked ? '竞品调研' : '入选');
  const [version, setVersion] = useState(Math.max(0, p.versions.length - 1));
  const [filter, setFilter] = useState('全部市场');
  const market = p.markets.includes(filter) ? filter : '全部市场';
  const [dense, setDense] = useState(false);
  const isGrid = categories.includes(tab);
  const pairs = useMemo(() => findSimilar(p.trends), [p.trends]);
  const rows = p.trends.filter(
    (t) =>
      t.state === tab &&
      (market === '全部市场' || t.posts.some((e) => e.market === market && !e.excluded)),
  );
  const names = [...categories, ...(p.versions.length ? ['竞品调研', '美术 PRD'] : [])];
  const state = p.paused
    ? '暂停中'
    : p.locked
      ? '已确认'
      : ready
        ? '待确认'
        : n > p.goal
          ? '超额'
          : '筛选中';
  return (
    <>
      <div className="pageTitle">
        <div>
          <div className="row wrap">
            <h1>{p.frames ? '电影感构图' : p.track + '趋势研究'}</h1>
            <Chip size="sm" variant="soft" color={p.locked ? 'success' : 'accent'}>
              {state}
            </Chip>
          </div>
          <div className="meta details">
            <CalendarDays />
            {p.start} — {p.end}
            <i />
            <Globe2 />
            {p.markets.join('、')}
          </div>
        </div>
        <div className="goal">
          <div id="progress">
            <strong>
              {n} / {p.goal}
            </strong>
            <small>趋势入选</small>
          </div>
          <ProgressBar aria-label="入选进度" value={Math.min(n, p.goal)} maxValue={p.goal} size="sm">
            <ProgressBar.Track>
              <ProgressBar.Fill />
            </ProgressBar.Track>
          </ProgressBar>
        </div>
      </div>
      <div className="boardTools">
        <Tabs aria-label="工作区" selectedKey={tab} onSelectionChange={setTab}>
          <Tabs.ListContainer>
            <Tabs.List aria-label="工作区">
              {names.map((k) => (
                <Tabs.Tab key={k} id={k} data-tab={k}>
                  {k}
                  {categories.includes(k) && (
                    <span className="count">{p.trends.filter((t) => t.state === k).length}</span>
                  )}
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
        {isGrid && (
          <div className="row">
            <Market {...{ markets: p.markets, market, setMarket: setFilter }} />
            <Button
              isIconOnly
              variant="secondary"
              aria-label="切换网格密度"
              onPress={() => setDense(!dense)}
            >
              {dense ? <Grid2X2 /> : <Grid3X3 />}
            </Button>
          </div>
        )}
      </div>
      <article key={tab} className="scrollBoard">
        {isGrid ? (
          <>
            {pairs.length > 0 && (
              <details>
                <summary>{pairs.length} 组疑似同图，请核对</summary>
                {pairs.map((x) => (
                  <Button
                    key={x.left + x.right}
                    variant="ghost"
                    onPress={() => suggest('合并 ' + x.right + ' 到 ' + x.left)}
                  >
                    {x.left} 和 {x.right}
                  </Button>
                ))}
              </details>
            )}
            <div className={'gallery' + (dense ? ' dense' : '')}>
              {rows.map((t) => (
                <Tile
                  key={t.id}
                  t={t}
                  db={db}
                  busy={busy}
                  inspect={(t) => show('evidence', t)}
                  remove={(id) => execute({ type: 'remove', id })}
                />
              ))}
            </div>
            {!rows.length && (
              <div className="empty">
                <GalleryHorizontalEnd />
                <h2>暂无{tab}趋势</h2>
                {market !== '全部市场' ? (
                  <Button variant="secondary" onPress={() => setFilter('全部市场')}>
                    清除市场筛选
                  </Button>
                ) : db.brief ? (
                  <Button onPress={() => show('plan')}>查看检索单并导入结果</Button>
                ) : (
                  <p>切换分类查看已有样本</p>
                )}
              </div>
            )}
          </>
        ) : (
          <Report {...{ p, tab, version, setVersion, review: () => review(version) }} />
        )}
      </article>
    </>
  );
}

export function Start({ db, execute, suggest }) {
  return (
    <article className="start">
      <h1>新建研究</h1>
      <p>写下研究目标，或选择一条需求在对话里调整。</p>
      {[
        '本月日本美妆 50 个热点趋势，做竞品调研',
        '近 14 天美国拼图设计 20 个趋势',
        '近 7 天巴西网络热点 10 个趋势',
      ].map((s) => (
        <Button key={s} variant="secondary" onPress={() => suggest(s)}>
          {s}
          <ArrowUpRight />
        </Button>
      ))}
      {db.frames && (
        <button className="sample" data-frames onClick={() => execute({ type: 'demo', frames: true })}>
          <img alt="" src="/frames/2" />
          <span>
            体验本地设计示例 <ArrowUpRight />
          </span>
        </button>
      )}
      <Button variant="ghost" data-demo onPress={() => execute({ type: 'demo' })}>
        <Images />
        体验美妆示例
      </Button>
    </article>
  );
}
