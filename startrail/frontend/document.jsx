// Render just the headings, links and tables emitted by reports.js. Never interpret imported HTML.
const plain = (s) => s.replace(/\\([\\*_\x60[\]!~#])/g, '$1');
function inline(text) {
  const result = [];
  let offset = 0;
  for (const m of text.matchAll(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g)) {
    result.push(plain(text.slice(offset, m.index)));
    result.push(
      <a key={m.index} href={m[2]} target="_blank" rel="noopener noreferrer">
        {plain(m[1])}
      </a>,
    );
    offset = m.index + m[0].length;
  }
  result.push(plain(text.slice(offset)));
  return result;
}

export function Document({ text }) {
  const lines = text.split('\n'),
    blocks = [];
  const cells = (line) =>
    line
      .slice(1, -1)
      .split('|')
      .map((s) => s.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (line.startsWith('|') && lines[i + 1]?.startsWith('|---')) {
      const head = cells(line),
        rows = [];
      i++;
      while (lines[i + 1]?.startsWith('|')) rows.push(cells(lines[++i]));
      blocks.push(
        <div key={i} className="matrix">
          <table>
            <thead>
              <tr>
                {head.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {row.map((value, c) => (
                    <td key={c}>{inline(value)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (line.startsWith('# ')) blocks.push(<h2 key={i}>{plain(line.slice(2))}</h2>);
    else if (line.startsWith('## ')) blocks.push(<h3 key={i}>{plain(line.slice(3))}</h3>);
    else if (line.startsWith('### ')) blocks.push(<strong key={i}>{plain(line.slice(4))}</strong>);
    else blocks.push(<p key={i}>{inline(line.replace(/^- /, '• '))}</p>);
  }
  return <section className="paper">{blocks}</section>;
}
