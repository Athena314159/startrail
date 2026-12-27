// Authentication input belongs only to the native window, never to a research turn.
export const instagramBlocked = (p) =>
  p?.paused && p.pauseReason === 'blocked' && p.blocked?.platform === 'Instagram';
export function looksLikeLogin(text) {
  const s = String(text || '')
    .normalize('NFKC')
    .trim();
  return (
    /^(?:[0-9][\s-]*){4,10}$/.test(s) ||
    /(?:验证码|校验码|动态码|密码|口令|verification code|password|\botp\b)\s*(?:为|是|[:=])\s*\S/i.test(
      s,
    ) ||
    /(?:验证码|校验码|动态码|\botp\b)\s*\d{4,10}/i.test(s)
  );
}
export const authWarning = '请在 Instagram 官方页面填写登录信息或验证码。研究对话不接收这些内容。';
