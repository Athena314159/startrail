import test from 'node:test';
import assert from 'node:assert/strict';
import { changedXhsShare, extractXhsShare } from '../desktop/electron/xhs-proof.mjs';

const title = '通勤｜精简底妆';
const short = 'https://xhslink.com/o/Abc_123';
const post = 'https://www.xiaohongshu.com/explore/abcd1234abcd1234abcd1234';

test('小红书分享只保留标题一致的安全链接，丢弃查询与片段', () => {
  assert.equal(extractXhsShare(title + '\n' + short + '?token=test#part', title), short);
  assert.equal(
    extractXhsShare(
      '【' +
        title +
        ' - 示例作者 | 小红书 - 你的生活兴趣社区】 http://xhslink.com/a/12345 复制后打开小红书',
      title,
    ),
    'https://xhslink.com/a/12345',
  );
  assert.equal(extractXhsShare('【' + title + '】 ' + post + '/?xsec_token=example', title), post);
});

test('标题必须匹配正文中的完整标题，不能来自链接或其他字段', () => {
  for (const text of [
    short,
    short + '?' + title,
    '旧' + title + ' ' + short,
    title + '续篇 ' + short,
    '【其他 - ' + title + ' | 小红书】 ' + short,
  ])
    assert.equal(extractXhsShare(text, title), null);
  for (const bad of [null, 123, '', '  ', '待核', '通勤'])
    assert.equal(extractXhsShare(title + ' ' + short, bad), null);
});

test('拒绝混淆域名、非笔记地址、额外链接、隐形字符与嵌套跳转', () => {
  for (const bad of [
    short + ' ' + short,
    short + ' ' + post,
    short + ' https://example.com',
    short + ' www.example.org',
    short + ' //example.net',
    short + ' https：／／example.net',
    short + '?next=https%3A%2F%2Fevil.net',
    short + '?next=https://evil.net',
    short.replace('.com', '.com.evil.net'),
    short.replace('.com', '.com:443'),
    short.replace('.com', '.com@evil.net'),
    short.replace('.com', '．com'),
    short.replace('/o/', '/user/'),
    short.replace('/o/', '/o/../o/'),
    short.replace('xhs', 'x\u200bhs'),
    post + '/detail',
    post.slice(0, -1),
  ])
    assert.equal(extractXhsShare(title + ' ' + bad, title), null, bad);
});

test('同一份或无基线的分享不进入任务', () => {
  const text = title + ' ' + short;
  assert.equal(changedXhsShare(text, text, title), null);
  assert.equal(changedXhsShare(' ' + text, text, title), null);
  assert.equal(changedXhsShare(undefined, text, title), null);
  assert.equal(changedXhsShare('', text, title), short);
});
