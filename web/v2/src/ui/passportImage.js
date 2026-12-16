// 여권 도장판 PNG 카드 저장: 표지(기요셰·MRZ) + 모은 도장(도시 모티프·금박)을 캔버스에 그려 공유/저장
import { INK, hashNum, wrapStampName, stampLineWidth, passportMrz } from '../lib/passport.js';
import { cityMeta, cityColor } from '../lib/colors.js';
import { dayCity } from '../lib/trip.js';
import { dayLabel, md } from '../lib/time.js';
import { SHOP } from './receiptImage.js';

const SANS = '"LINE Seed KR", "Pretendard JP Variable", "Apple SD Gothic Neo", sans-serif';
const MONO = '"IBM Plex Mono", "Galmuri11", ui-monospace, monospace';

function drawPolygon(g, pts) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.closePath();
  g.stroke();
}

function drawMotif(g, motif, c) {
  g.save();
  g.strokeStyle = c;
  g.fillStyle = c;
  g.globalAlpha = 0.16;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (motif === 'torii') {
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(-40, -32); g.quadraticCurveTo(0, -40, 40, -32); g.stroke();
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(-32, -18); g.lineTo(32, -18); g.stroke();
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(-22, -30); g.lineTo(-26, 40); g.moveTo(22, -30); g.lineTo(26, 40); g.stroke();
  } else if (motif === 'castle') {
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-20, -26); g.lineTo(0, -42); g.lineTo(20, -26);
    g.moveTo(-32, -6); g.lineTo(-16, -20); g.lineTo(16, -20); g.lineTo(32, -6);
    g.moveTo(-42, 16); g.lineTo(-24, 0); g.lineTo(24, 0); g.lineTo(42, 16);
    g.moveTo(-36, 16); g.lineTo(-40, 40); g.lineTo(40, 40); g.lineTo(36, 16);
    g.stroke();
  } else if (motif === 'pagoda') {
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(0, -48); g.lineTo(0, -34);
    [-26, -8, 10, 28].forEach((y, i) => { const w = 18 + i * 7; g.moveTo(-w, y); g.quadraticCurveTo(0, y - 8, w, y); });
    g.moveTo(-14, -26); g.lineTo(-22, 40); g.moveTo(14, -26); g.lineTo(22, 40);
    g.stroke();
  } else if (motif === 'tower') {
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, -48); g.lineTo(0, -32);
    g.moveTo(-4, -32); g.lineTo(-24, 40); g.moveTo(4, -32); g.lineTo(24, 40);
    g.moveTo(-16, -2); g.lineTo(16, -2); g.moveTo(-22, 18); g.lineTo(22, 18);
    g.stroke();
  } else if (motif === 'wave') {
    g.lineWidth = 3.5;
    g.beginPath(); g.arc(0, -16, 14, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    for (let x = -36; x <= 36; x += 24) g.arc(x, 28, 12, Math.PI, 0);
    g.stroke();
  } else {
    g.lineWidth = 3.5;
    g.beginPath(); g.moveTo(-16, -34); g.lineTo(-28, 38); g.moveTo(16, -34); g.lineTo(28, 38); g.stroke();
  }
  g.restore();
}

export function drawStamp(g, s, cx, cy, size, city) {
  const sc = size / 200;
  const n = hashNum(s.key || s.name);
  const angle = ((n % 21) - 10) * Math.PI / 180;
  const meta = cityMeta(city || s.city);
  const sub = s.visits && s.visits[0] ? s.visits[0].date.slice(5).replace('-', '.') : s.date.slice(5).replace('-', '.');

  g.save();
  g.translate(cx, cy);
  g.scale(sc, sc);
  g.rotate(angle);

  let ink = INK[s.type] || INK['기타'];
  if (s.rare) {
    const gr = g.createLinearGradient(-85, -85, 85, 85);
    gr.addColorStop(0, '#7A560F');
    gr.addColorStop(0.35, '#C9961F');
    gr.addColorStop(0.5, '#F3DC8C');
    gr.addColorStop(0.7, '#C9961F');
    gr.addColorStop(1, '#7A560F');
    ink = gr;
  } else {
    g.globalAlpha = 0.9;
  }

  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineWidth = 7.5;
  if (s.type === '식당') {
    g.beginPath();
    if (g.roundRect) g.roundRect(-84, -84, 168, 168, 24); else g.rect(-84, -84, 168, 168);
    g.stroke();
    g.lineWidth = 2;
    g.beginPath();
    if (g.roundRect) g.roundRect(-73, -73, 146, 146, 16); else g.rect(-73, -73, 146, 146);
    g.stroke();
  } else if (s.type === '카페') {
    drawPolygon(g, [[0, -88], [76, -44], [76, 44], [0, 88], [-76, 44], [-76, -44]]);
    g.lineWidth = 2;
    drawPolygon(g, [[0, -76], [66, -38], [66, 38], [0, 76], [-66, 38], [-66, -38]]);
  } else if (s.type === '쇼핑') {
    drawPolygon(g, [[-38, -86], [38, -86], [86, -38], [86, 38], [38, 86], [-38, 86], [-86, 38], [-86, -38]]);
    g.lineWidth = 2;
    drawPolygon(g, [[-33, -75], [33, -75], [75, -33], [75, 33], [33, 75], [-33, 75], [-75, 33], [-75, -33]]);
  } else {
    g.beginPath(); g.arc(0, 0, 86, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 2;
    g.setLineDash([4, 4]);
    g.beginPath(); g.arc(0, 0, 74, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
  }

  drawMotif(g, meta.motif, ink);

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 12px ' + MONO;
  g.fillText(s.rare ? '★ ' + s.rare : meta.en + ' · ' + s.type, 0, -45);

  const lines = wrapStampName(s.name);
  const longest = Math.max(1, ...lines.map(stampLineWidth));
  const fs = lines.length > 1 ? (longest > 6.6 ? 17 : 19) : longest <= 4 ? 28 : longest <= 6 ? 23 : 19;
  g.font = '700 ' + fs + 'px ' + SANS;
  lines.forEach((l, i) => {
    const y = lines.length > 1 ? -4 + i * 24 : 6;
    g.fillText(l, 0, y);
  });

  g.font = '700 13px ' + MONO;
  g.fillText('◆ ' + sub + ' ◆', 0, 56);
  g.restore();
}

/**
 * 여권 도장판 PNG 카드 생성 및 공유/저장
 * @param v buildView()  @param ps passport(v)  @param onlyDate 특정 날짜만 저장 시 yyyy-mm-dd
 */
export async function savePassportImage(v, ps, onlyDate) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) { /* 무시 */ }
  const dayObj = onlyDate ? ps.days.find(d => d.date === onlyDate) : null;
  const list = dayObj ? dayObj.slots : ps.slots.filter(s => s.visits.length);
  const showSlots = list.length ? list : ps.slots.slice(0, 9);

  const W = 540, S = 2.5, P = 28;
  const COLS = 3, GAP = 16;
  const cell = Math.floor((W - P * 2 - GAP * (COLS - 1)) / COLS);
  const rows = Math.max(1, Math.ceil(showSlots.length / COLS));
  const coverH = 188;
  const bodyPad = 24;
  const gridH = rows * cell + (rows - 1) * GAP;
  const footH = 44;
  const H = coverH + bodyPad + gridH + bodyPad + footH;

  const c = document.createElement('canvas');
  c.width = Math.round(W * S);
  c.height = Math.round(H * S);
  const g = c.getContext('2d');
  g.scale(S, S);

  // 바탕 종이
  g.fillStyle = '#F5EFDF';
  g.fillRect(0, 0, W, H);

  // 표지 헤더 (네이비 + 기요셰 로제트)
  g.fillStyle = '#1F3556';
  g.fillRect(0, 0, W, coverH);
  g.save();
  g.beginPath(); g.rect(0, 0, W, coverH); g.clip();
  g.strokeStyle = 'rgba(227, 181, 74, 0.22)';
  g.lineWidth = 1.2;
  for (let r = 24; r <= 120; r += 16) {
    g.beginPath(); g.arc(W - 44, 58, r, 0, Math.PI * 2); g.stroke();
  }
  for (let a = 0; a < 12; a++) {
    const rad = (a * Math.PI) / 6;
    g.beginPath();
    g.arc(W - 44 + Math.cos(rad) * 34, 58 + Math.sin(rad) * 34, 34, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  // 도시색 포인트 띠
  const accent = onlyDate ? (dayCity(v, onlyDate).color || '#E3B54A') : '#E3B54A';
  g.fillStyle = accent;
  g.fillRect(0, coverH - 5, W, 5);

  const userId = (v.user && v.user.id) || 'TRAVELER';
  const titleSub = onlyDate
    ? (v.dates.indexOf(onlyDate) + 1) + '일차 · ' + dayLabel(onlyDate) + (dayCity(v, onlyDate).name ? ' ' + dayCity(v, onlyDate).name : '')
    : md(v.dates[0]) + ' – ' + md(v.dates[v.dates.length - 1]);
  const gotN = dayObj ? dayObj.slots.filter(x => x.visits.length).length : ps.got;
  const totN = dayObj ? dayObj.slots.length : ps.slots.length;
  const goldN = dayObj ? dayObj.slots.filter(x => x.rare).length : ps.gold;

  g.fillStyle = '#E3B54A';
  g.font = '700 12px ' + MONO;
  g.textAlign = 'left';
  g.fillText('TRAVEL PASSPORT · ' + SHOP, P, 36);

  g.fillStyle = '#FFFFFF';
  g.font = '700 28px ' + SANS;
  g.fillText(userId, P, 76);

  g.fillStyle = 'rgba(255,255,255,0.78)';
  g.font = '500 14px ' + SANS;
  g.fillText(titleSub, P, 102);

  g.fillStyle = '#FFFFFF';
  g.font = '700 15px ' + SANS;
  g.fillText('도장 ' + gotN + ' / ' + totN + (goldN ? '   ★ 금박 ' + goldN : ''), P, 130);

  const [m1, m2] = passportMrz(userId, v.dates, gotN, totN);
  g.fillStyle = 'rgba(227, 181, 74, 0.72)';
  g.font = '500 11px ' + MONO;
  g.fillText(m1, P, 156);
  g.fillText(m2, P, 171);

  // 도장 그리드
  showSlots.forEach((s, idx) => {
    const col = idx % COLS;
    const row = Math.floor(idx / COLS);
    const cx = P + col * (cell + GAP) + cell / 2;
    const cy = coverH + bodyPad + row * (cell + GAP) + cell / 2;
    const ct = s.city || dayCity(v, s.date).name;
    if (s.visits && s.visits.length) {
      if (s.rare) {
        const rg = g.createRadialGradient(cx, cy, 8, cx, cy, cell * 0.5);
        rg.addColorStop(0, 'rgba(227, 181, 74, 0.25)');
        rg.addColorStop(1, 'rgba(227, 181, 74, 0)');
        g.fillStyle = rg;
        g.fillRect(cx - cell / 2, cy - cell / 2, cell, cell);
      }
      drawStamp(g, s, cx, cy, cell * 0.9, ct);
    } else {
      g.save();
      g.strokeStyle = 'rgba(42, 38, 32, 0.24)';
      g.lineWidth = 1.5;
      g.setLineDash([5, 5]);
      g.beginPath(); g.arc(cx, cy, cell * 0.44, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#6B6253';
      g.font = '700 12px ' + SANS;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const ls = wrapStampName(s.name);
      ls.forEach((l, li) => g.fillText(l, cx, cy + (ls.length > 1 ? (li - 0.5) * 16 : 0)));
      g.restore();
    }
  });

  // 바닥 줄
  g.strokeStyle = 'rgba(42, 38, 32, 0.18)';
  g.lineWidth = 1;
  g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(P, H - footH); g.lineTo(W - P, H - footH); g.stroke();
  g.setLineDash([]);
  g.fillStyle = '#6B6253';
  g.font = '500 12px ' + MONO;
  g.textAlign = 'center';
  g.fillText('JAPAN 2026 · ' + SHOP + ' PASSPORT', W / 2, H - 16);

  const name = SHOP + '_여권_' + (onlyDate || v.dates[0] || 'stamp') + '.png';
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  if (!blob) throw new Error('여권 그림을 못 만듦');
  const file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: SHOP + ' 여행 여권' });
      return 'shared';
    }
  } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'saved';
}
