import { policy } from './research-types.js';

// Only request missing evidence. A missing visual check needs human attention,
// not another copy of the same post.
export function evidenceGaps(p) {
  const rule = policy(p);
  return p.trends
    .filter((t) => t.state === '潜在')
    .flatMap((t) => {
      const visible = t.posts.filter((e) => !e.excluded);
      if (!visible.length) return [];
      const missing = [];
      const authors = Math.max(0, rule.authors - t.authors);
      const works = Math.max(0, rule.authors - t.works);
      if (authors) missing.push(authors + ' 位原创作者');
      if (works) missing.push(works + ' 件独立作品');
      if (rule.signal && !visible.some((e) => !e.repost && e.signal)) missing.push('可核实的热度');
      return [
        {
          id: t.id,
          name: t.name,
          markets: [...new Set(visible.map((e) => e.market))],
          missing,
          unchecked: visible.filter((e) => !e.checked).map((e) => e.id),
          shortfall: Math.max(authors, works),
        },
      ];
    })
    .sort((a, b) => a.shortfall - b.shortfall || a.missing.length - b.missing.length);
}

export function decide(p, status, next, gaps, remaining) {
  if (status === 'demo') return { action: 'demo' };
  if (status === 'quota' || status === 'paused') return { action: 'wait', reason: status };
  if (status === 'locked') return { action: 'draft' };
  if (status === 'complete') {
    const extra = p.trends.filter((t) => t.state === '入选').length - p.goal;
    return extra ? { action: 'reduce', extra } : { action: 'confirm' };
  }
  if (!next) return { action: 'review', reason: 'exhausted' };
  const targets = gaps
    .filter((g) => g.markets.includes(next.market) && g.missing.length)
    .slice(0, Math.min(remaining, 3));
  return { action: 'assist', targets, reason: next.reason };
}
