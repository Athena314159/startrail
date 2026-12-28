// Parse an explicitly supplied share only. A match is a lead, not proof of authorship.
const unsafe = /[\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const linkLike = /(?:[a-z][a-z\d+.-]*:\/\/|\/\/|www\.|(?:[\w-]+\.)+[a-z]{2,}\b)/iu;
const shareUrl =
  /^https?:\/\/((?:www\.)?xhslink\.com\/[ao]\/[A-Za-z0-9_-]{3,128}|(?:www\.)?xiaohongshu\.com\/explore\/[a-f\d]{24})\/?(?:[?#][A-Za-z0-9._~%+&=,#:-]*)?$/;
const compact = (s) => s.normalize('NFC').trim().replace(/\s+/gu, ' ');

function matchesTitle(prefix, title) {
  const line = compact(prefix);
  if (line === title || line === '【' + title + '】') return true;
  // The iOS template can include the author and the app name in the same brackets.
  if (!line.startsWith('【' + title + ' - ') || !line.endsWith('】')) return false;
  return /^[^|【】]{1,80} \| 小红书(?: - 你的生活兴趣社区)?$/u.test(
    line.slice(title.length + 4, -1),
  );
}

export function extractXhsShare(text, expectedTitle) {
  if (
    typeof text !== 'string' ||
    typeof expectedTitle !== 'string' ||
    text.length > 8192 ||
    expectedTitle.length > 180 ||
    unsafe.test(text) ||
    unsafe.test(expectedTitle)
  )
    return null;
  const title = compact(expectedTitle);
  if (!title || title === '待核') return null;
  const tokens = text.trim().split(/\s+/u);
  const index = tokens.findIndex((s) => shareUrl.test(s));
  if (index < 1) return null;
  const prefix = tokens.slice(0, index).join(' ');
  const suffix = tokens.slice(index + 1).join(' ');
  if (!matchesTitle(prefix, title) || linkLike.test((prefix + ' ' + suffix).normalize('NFKC')))
    return null;
  const url = tokens[index];
  if (/%(?:25|2f|3a|5c)/i.test(url) || linkLike.test(url.replace(/^https?:\/\/[^?#]+/, '')))
    return null;
  return 'https://' + shareUrl.exec(url)[1];
}

export function changedXhsShare(before, after, expectedTitle) {
  if (typeof before !== 'string' || typeof after !== 'string' || before.trim() === after.trim())
    return null;
  return extractXhsShare(after, expectedTitle);
}
