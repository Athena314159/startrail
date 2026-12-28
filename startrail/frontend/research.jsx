import { types, typeNames } from '../src/core/research-types.js';
import { useState } from 'react';
import { Button, Input } from '@heroui/react';
import { Bookmark, ChevronDown, SlidersHorizontal, Trash2, Plus, X, Smartphone, Monitor } from 'lucide-react';
import {
  defaults,
  scopeOf,
  marketPresets,
  channels,
  scenes,
  languages,
  dateRange,
  ymd,
  artCount,
} from '../src/core/research-options.js';

export function Choices({ label, values, value, onChange }) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {values.map((v) => (
        <Button
          key={v}
          size="sm"
          aria-pressed={value === v}
          variant={value === v ? 'primary' : 'secondary'}
          onPress={() => onChange(v)}
        >
          {v}
        </Button>
      ))}
    </div>
  );
}
export function ExtraTasks({kind,extra,edit}){
  const remaining=typeNames.filter(k=>k!==kind&&!extra.includes(k));
  return <div className="row wrap extrasLine">
    {extra.length>0 && <small>附加任务</small>}
    {extra.map(k=><Button key={k} size="sm" variant="secondary" aria-label={'移除附加任务'+k} onPress={()=>edit({extra:extra.filter(x=>x!==k)})}>{k}<X/></Button>)}
    {remaining.length>0 && <label className="addTask"><Plus/>添加任务
      <select value="" aria-label="添加任务" onChange={e=>{if(e.target.value)edit({extra:[...extra,e.target.value]})}}>
        <option disabled value="">附加任务 · 不另计数量</option>
        {remaining.map(k=><option key={k}>{k}</option>)}
      </select>
    </label>}
  </div>
}
export function Start({
  db,
  busy,
  execute,
  options: o,
  edit,
  savePreset,
  applyPreset,
  text,
  conflicts,
}) {
  const [saving, setSaving] = useState(false);
  const [preset, setPreset] = useState('');
  const [name, setName] = useState('');
  const markets = scopeOf(o);
  const [from, to] = dateRange(o);
  const custom = markets.filter((m) => !marketPresets.全球.includes(m));
  const field = (key, label, placeholder, props = {}) => (
    <Input
      aria-label={label}
      fullWidth
      placeholder={placeholder}
      value={o[key]}
      onChange={(e) => edit({ [key]: e.target.value })}
      {...props}
    />
  );
  const production = artCount(text);
  return (
    <article className="setup">
      <div className="sheet">
        <header className="newHead">
          <h1>新建研究</h1>
          <div className="row">
            {db.presets?.length > 0 && (
              <>
                <select
                  aria-label="加载预设"
                  value={preset}
                  onChange={(e) => {
                    const entry = db.presets.find((r) => r.name === e.target.value);
                    if (entry) {
                      setPreset(entry.name);
                      applyPreset(entry.options);
                    }
                  }}
                >
                  <option value="" disabled>
                    我的预设
                  </option>
                  {db.presets.map((x) => (
                    <option key={x.name}>{x.name}</option>
                  ))}
                </select>
                {preset && (
                  <Button
                    size="sm"
                    isIconOnly
                    variant="ghost"
                    aria-label="删除预设"
                    onPress={async () => {
                      if (await savePreset('preset.delete', preset)) setPreset('');
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </>
            )}
            <Button variant="ghost" size="sm" onPress={() => setSaving(!saving)}>
              <Bookmark />
              保存预设
            </Button>
          </div>
        </header>
        {saving && (
          <div className="row">
            <Input
              fullWidth
              aria-label="预设名称"
              maxLength={60}
              value={name}
              placeholder="给这组条件起个名字"
              onChange={(e) => setName(e.target.value)}
            />
            <Button
              isDisabled={!name.trim() || busy}
              onPress={async () => {
                if (await savePreset('preset.save', name.trim())) {
                  setPreset(name.trim());
                  setSaving(false);
                  setName('');
                }
              }}
            >
              保存
            </Button>
          </div>
        )}
        {window.startrail?.openMirror && <section>
          <h3>检索方式</h3>
          <div className="row wrap">
            <div className="routes" role="group" aria-label="检索方式">
              <button aria-pressed={o.route==='mobile'} onClick={()=>edit({route:'mobile'})}><Smartphone/>手机 App</button>
              <button aria-pressed={o.route!=='mobile'} onClick={()=>edit({route:'web'})}><Monitor/>电脑网页</button>
            </div>
            <small>{o.route==='mobile'?'开始后确认手机镜像 · 不自动切换网页':'使用星迹的平台官网窗口'}</small>
          </div>
        </section>}
        <section>
          <h3>调研方向</h3>
          {field('direction', '调研方向', '例如，日系通勤眼妆、拼图排版、夏季饮品包装…', {
            maxLength: 100,
            id: 'direction',
          })}
        </section>
        <section>
          <h3>调研类型</h3>
          <Choices
            label="主类型"
            values={typeNames}
            value={o.kind}
            onChange={(kind) => edit({ kind, extra: o.extra.filter((k) => k !== kind) })}
          />
          <ExtraTasks kind={o.kind} extra={o.extra} edit={edit}/>
        </section>
        <section>
          <h3>目标市场</h3>
          <div className="scopeRow">
            <Choices
              label="目标市场"
              values={Object.keys(marketPresets)}
              value={o.market.trim() ? '' : o.scope}
              onChange={(scope) => edit({ scope, market: '' })}
            />
            {field('market', '自填目标市场', '自填市场，如日本、泰国…', { id: 'customMarket' })}
          </div>
          <small>
            检索顺序　{markets.join(' → ') || '请填写市场'}
            {custom.length > 0 ? '　' + custom.join('、') + ' 使用通用策略' : ''}
          </small>
        </section>
        <section>
          <h3>时间范围</h3>
          <Choices
            label="时间范围"
            values={['本月', '近7天', '近30天', '近N天', '自定义']}
            value={o.period}
            onChange={(period) => edit({ period })}
          />
          {o.period === '近N天' && (
            <div className="row">
              {field('days', '最近天数', '填写天数', { type: 'number', min: 1, max: 3650 })}天
            </div>
          )}
          {o.period === '自定义' ? (
            <div className="row">
              {field('from', '开始日期', '', { type: 'date', max: ymd(new Date()) })} 至{' '}
              {field('to', '结束日期', '', { type: 'date', max: ymd(new Date()) })}
            </div>
          ) : (
            <small>{from && from + ' 至 ' + to}</small>
          )}
        </section>
        <section>
          <h3>调研数量</h3>
          <div className="row wrap">
            {field('quantity', '调研数量', '填写数量', {
              type: 'number',
              id: 'quantity',
              min: 1,
              step: 1,
            })}
            <small>
              按独立{types[o.kind].unit}计数，每个需{types[o.kind].rule}
            </small>
          </div>
          {production && <small>美术制作 {production} 款，单独记录</small>}
        </section>
        <details className="extras">
          <summary>
            <SlidersHorizontal />
            更多条件
            <small>
              {o.platforms.length ? o.platforms.length + ' 个平台' : '平台自动'} ·{' '}
              {o.fresh ? '只看全新' : '允许回潮'}
            </small>
            <ChevronDown />
          </summary>
          <section>
            <h3>社媒平台</h3>
            <div className="choices">
              {channels.map((c) => (
                <Button
                  key={c}
                  size="sm"
                  variant={o.platforms.includes(c) ? 'primary' : 'secondary'}
                  aria-pressed={o.platforms.includes(c)}
                  onPress={() =>
                    edit({
                      platforms: o.platforms.includes(c)
                        ? o.platforms.filter((v) => v !== c)
                        : [...o.platforms, c],
                    })
                  }
                >
                  {c}
                </Button>
              ))}
            </div>
            <small>不选时按市场自动排序。选中后只检索指定平台。</small>
          </section>
          <div className="row wrap">
            {[
              [scenes, 'scene', '使用场景'],
              [languages, 'language', '检索语言'],
            ].map(([list, k, title]) => (
              <label key={k}>
                {title}{' '}
                <select value={o[k]} onChange={(e) => edit({ [k]: e.target.value })}>
                  {list.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <Choices
            label="历史同款"
            values={['允许回潮', '只看全新']}
            value={o.fresh ? '只看全新' : '允许回潮'}
            onChange={(v) => edit({ fresh: v === '只看全新' })}
          />
        </details>
        {conflicts}
        <footer>
          <div className="row">
            {db.frames && (
              <Button
                size="sm"
                variant="ghost"
                data-frames
                onPress={() => execute({ type: 'demo', frames: true })}
              >
                设计示例
              </Button>
            )}
            <Button size="sm" variant="ghost" data-demo onPress={() => execute({ type: 'demo' })}>
              美妆示例
            </Button>
          </div>
        </footer>
      </div>
    </article>
  );
}
