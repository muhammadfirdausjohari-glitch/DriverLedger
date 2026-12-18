// Small dependency-free SVG charts (no external library). Tap a bar or point to read its value.
const W = 340, L = 46, R = 8, T = 8, B = 22;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nice = m => { if (!(m > 0)) return 0; const p = 10 ** Math.floor(Math.log10(m)), f = m / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
const empty = '<div class="empty">No data in this period.</div>';
const legend = series => series.length > 1 ? `<div class="legend">${series.map((s, i) => `<span><i class="c${i}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
function frame(vals, axis, H) {
  let mx = nice(Math.max(0, ...vals)), mn = -nice(Math.max(0, -Math.min(0, ...vals)));
  if (mx === 0 && mn === 0) mx = 1;
  const ih = H - T - B, y = v => T + ih * (mx - v) / (mx - mn), ticks = [...new Set([mx, 0, mn])];
  return { y, ih, grid: ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text x="${L - 4}" y="${(y(t) + 3).toFixed(1)}" text-anchor="end">${esc(axis(t))}</text>`).join('') };
}
const xl = (labels, x, H) => { const step = Math.ceil(labels.length / 6); return labels.map((l, i) => i % step ? '' : `<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`).join(''); };
const wrap = (series, H, body) => `<div class="chart">${legend(series)}<svg viewBox="0 0 ${W} ${H}" role="img">${body}</svg><div class="cap">Tap a bar or point for details</div></div>`;
export function barChart({ labels, series, fmt = String, axis = String, height = 190 }) {
  if (!labels.length) return empty;
  const n = labels.length, H = height, f = frame(series.flatMap(s => s.values.map(v => v ?? 0)), axis, H), iw = W - L - R, gw = iw / n, bw = Math.max(2, Math.min(26, gw * .8 / series.length)), y0 = f.y(0);
  let body = f.grid;
  labels.forEach((l, i) => {
    const tip = esc(`${l}: ` + series.map(s => `${s.name} ${fmt(s.values[i])}`).join(', ')), x0 = L + gw * i + (gw - bw * series.length) / 2;
    body += `<rect class="hit" data-tip="${tip}" x="${(L + gw * i).toFixed(1)}" y="${T}" width="${gw.toFixed(1)}" height="${f.ih}"/>`;
    series.forEach((s, j) => { const yy = f.y(s.values[i] ?? 0); body += `<rect class="b c${j}" data-tip="${tip}" x="${(x0 + bw * j).toFixed(1)}" y="${Math.min(yy, y0).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, Math.abs(yy - y0)).toFixed(1)}" rx="2"/>`; });
  });
  return wrap(series, H, body + xl(labels, i => L + gw * i + gw / 2, H));
}
export function lineChart({ labels, series, fmt = String, axis = String, height = 190 }) {
  if (!labels.length) return empty;
  const n = labels.length, H = height, f = frame(series.flatMap(s => s.values.filter(v => v != null)), axis, H), x = i => n === 1 ? (L + W - R) / 2 : L + (W - L - R) * i / (n - 1);
  let body = f.grid;
  series.forEach((s, j) => {
    let d = '', pts = '';
    s.values.forEach((v, i) => { if (v == null) return; const prev = i > 0 && s.values[i - 1] != null; d += `${prev ? 'L' : 'M'}${x(i).toFixed(1)} ${f.y(v).toFixed(1)}`;
      pts += `<circle class="hit" data-tip="${esc(labels[i] + ': ' + s.name + ' ' + fmt(v))}" cx="${x(i).toFixed(1)}" cy="${f.y(v).toFixed(1)}" r="11"/><circle class="c${j}" cx="${x(i).toFixed(1)}" cy="${f.y(v).toFixed(1)}" r="3"/>`; });
    body += `<path class="l c${j}" d="${d}"/>${pts}`;
  });
  return wrap(series, H, body + xl(labels, x, H));
}
// Horizontal bars as HTML rows: [{label, value, sub}]
export function hbars(rows, fmt = String) {
  const mx = Math.max(0, ...rows.map(r => r.value));
  return rows.length ? rows.map(r => `<div class="bar"><span>${esc(r.label)}</span><span>${esc(fmt(r.value))}${r.sub ? ', ' + esc(r.sub) : ''}</span><i style="width:${mx > 0 ? Math.max(0, r.value) / mx * 100 : 0}%"></i></div>`).join('') : empty;
}
