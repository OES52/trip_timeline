// JAPAN 2026 Wrapped 9:16(1080×1920) 인스타그램 스토리용 PNG 카드 생성·공유
import { YEN, WON } from '../lib/money.js';
import { fmtDur } from '../lib/time.js';
import { onColor } from '../lib/colors.js';
import { passportMrz, wrapStampName } from '../lib/passport.js';
import { drawStamp } from './passportImage.js';
import { SHOP } from './receiptImage.js';

const SANS = '"LINE Seed KR", "Pretendard JP Variable", "Apple SD Gothic Neo", sans-serif';
const NUM = '"Barlow Semi Condensed", "LINE Seed KR", sans-serif';
const MONO = '"IBM Plex Mono", "Galmuri11", ui-monospace, monospace';

const SLIDE_NAMES = ['표지', '발자국', '최애노선', '소비DNA', '여권도장'];

function rrect(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
}

function trimText(g, text, maxW) {
  const s = String(text || '');
  if (g.measureText(s).width <= maxW) return s;
  let out = s;
  while (out.length > 1 && g.measureText(out + '…').width > maxW) out = out.slice(0, -1);
  return out + '…';
}

function drawHeader(g, w, idx, light) {
  const P = 40;
  g.fillStyle = light ? 'rgba(42, 38, 32, 0.56)' : 'rgba(255, 255, 255, 0.62)';
  g.font = '700 13px ' + MONO;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillText(w.preview ? 'JAPAN 2026 · PREVIEW' : 'JAPAN 2026 · WRAPPED', P, 58);

  g.textAlign = 'right';
  g.fillText('0' + (idx + 1) + ' / 05', 540 - P, 58);

  // 상단 5칸 진행 막대
  const gap = 8;
  const bw = (540 - P * 2 - gap * 4) / 5;
  for (let i = 0; i < 5; i++) {
    rrect(g, P + i * (bw + gap), 30, bw, 4, 2);
    g.fillStyle = i <= idx
      ? (light ? '#2A2620' : '#F3C74D')
      : (light ? 'rgba(42, 38, 32, 0.16)' : 'rgba(255, 255, 255, 0.2)');
    g.fill();
  }
}

function drawFooter(g, w, light) {
  const P = 40;
  g.strokeStyle = light ? 'rgba(42, 38, 32, 0.18)' : 'rgba(255, 255, 255, 0.18)';
  g.lineWidth = 1;
  g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(P, 902); g.lineTo(540 - P, 902); g.stroke();
  g.setLineDash([]);

  g.fillStyle = light ? 'rgba(42, 38, 32, 0.65)' : 'rgba(255, 255, 255, 0.65)';
  g.font = '500 12px ' + MONO;
  g.textAlign = 'left';
  g.fillText(SHOP + ' · ' + w.userId, P, 928);
  g.textAlign = 'right';
  g.fillText(w.dateRange || 'JAPAN 2026', 540 - P, 928);
}

/* ── Slide 0: Cover ── */
function drawCover(g, w) {
  const P = 40;
  const bg = g.createLinearGradient(0, 0, 540, 960);
  bg.addColorStop(0, '#223B61');
  bg.addColorStop(0.55, '#172945');
  bg.addColorStop(1, '#0D1829');
  g.fillStyle = bg;
  g.fillRect(0, 0, 540, 960);

  // 기요셰 로제트 장식
  g.save();
  g.strokeStyle = 'rgba(227, 181, 74, 0.16)';
  g.lineWidth = 1.3;
  for (let r = 46; r <= 240; r += 28) {
    g.beginPath(); g.arc(460, 260, r, 0, Math.PI * 2); g.stroke();
  }
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    g.beginPath(); g.arc(460 + Math.cos(a) * 68, 260 + Math.sin(a) * 68, 68, 0, Math.PI * 2); g.stroke();
  }
  g.restore();

  drawHeader(g, w, 0, false);

  // 여권 금박 배지
  rrect(g, P, 108, 178, 32, 16);
  g.fillStyle = 'rgba(227, 181, 74, 0.16)';
  g.fill();
  g.strokeStyle = 'rgba(227, 181, 74, 0.55)';
  g.lineWidth = 1.2;
  g.stroke();
  g.fillStyle = '#E3B54A';
  g.font = '700 13px ' + MONO;
  g.textAlign = 'left';
  g.fillText('TRAVEL RECAP · 旅の記録', P + 14, 129);

  // 대타이틀
  g.fillStyle = '#FFFFFF';
  g.font = '700 84px ' + NUM;
  g.fillText('JAPAN', P, 232);
  g.fillStyle = '#E3B54A';
  g.fillText('2026', P, 306);

  g.fillStyle = '#FFFFFF';
  g.font = '700 28px ' + SANS;
  g.fillText(w.userId + '의 여행 결산', P, 366);
  g.fillStyle = 'rgba(255, 255, 255, 0.74)';
  g.font = '500 18px ' + SANS;
  g.fillText(w.dateRange + ' · ' + w.nights + '박 ' + w.days + '일', P, 398);

  // 도시 코드 리본
  let cx = P;
  let cy = 444;
  w.cities.slice(0, 6).forEach(c => {
    const label = c.code + ' ' + c.name;
    g.font = '700 15px ' + SANS;
    const tw = g.measureText(label).width + 28;
    if (cx + tw > 540 - P) { cx = P; cy += 44; }
    rrect(g, cx, cy, tw, 34, 17);
    g.fillStyle = 'rgba(255, 255, 255, 0.1)';
    g.fill();
    g.strokeStyle = c.color || '#E3B54A';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = c.color || '#E3B54A';
    g.beginPath(); g.arc(cx + 14, cy + 17, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#FFFFFF';
    g.textAlign = 'left';
    g.fillText(label, cx + 24, cy + 22);
    cx += tw + 10;
  });

  // 핵심 수치 3칸 카드
  const stats = [
    { k: '일정 장소', v: String(w.totalStops) + '곳' },
    { k: '걸은 거리', v: w.walkKm > 0 ? w.walkKm.toFixed(1) + 'km' : '-' },
    { k: '여권 도장', v: w.stampsGot + '/' + w.stampsTotal },
  ];
  const cardY = 602;
  const cw = (540 - P * 2 - 20) / 3;
  stats.forEach((st, i) => {
    const x = P + i * (cw + 10);
    rrect(g, x, cardY, cw, 118, 12);
    g.fillStyle = 'rgba(255, 255, 255, 0.08)';
    g.fill();
    g.strokeStyle = 'rgba(227, 181, 74, 0.3)';
    g.lineWidth = 1;
    g.stroke();

    g.fillStyle = 'rgba(255, 255, 255, 0.72)';
    g.font = '700 13px ' + SANS;
    g.textAlign = 'center';
    g.fillText(st.k, x + cw / 2, cardY + 36);

    g.fillStyle = '#FFFFFF';
    g.font = '700 32px ' + NUM;
    g.fillText(st.v, x + cw / 2, cardY + 86);
  });

  // MRZ 코드
  const [m1, m2] = passportMrz(w.userId, w.dates, w.stampsGot, w.stampsTotal);
  g.fillStyle = 'rgba(227, 181, 74, 0.65)';
  g.font = '500 13px ' + MONO;
  g.textAlign = 'left';
  g.fillText(m1, P, 834);
  g.fillText(m2, P, 856);

  drawFooter(g, w, false);
}

/* ── Slide 1: Footsteps & Movement ── */
function drawFootsteps(g, w) {
  const P = 40;
  const bg = g.createLinearGradient(0, 0, 540, 960);
  bg.addColorStop(0, '#0F4432');
  bg.addColorStop(0.55, '#0B2F23');
  bg.addColorStop(1, '#071C15');
  g.fillStyle = bg;
  g.fillRect(0, 0, 540, 960);

  // 등고선 패턴
  g.save();
  g.strokeStyle = 'rgba(93, 255, 154, 0.1)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.ellipse(420, 210, 120 + i * 42, 80 + i * 32, -0.3, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  drawHeader(g, w, 1, false);

  g.fillStyle = '#6BFFB0';
  g.font = '700 14px ' + MONO;
  g.textAlign = 'left';
  g.fillText('FOOTSTEPS & DISTANCE · 발자국 기록', P, 126);

  g.fillStyle = '#FFFFFF';
  g.font = '700 28px ' + SANS;
  g.fillText(w.preview ? '예정된 도보 여정' : '두 발로 누빈 일본', P, 174);

  // 메인 거리 숫자
  g.fillStyle = '#6BFFB0';
  g.font = '700 112px ' + NUM;
  g.fillText(w.walkKm > 0 ? w.walkKm.toFixed(1) : '0.0', P, 326);
  const numW = g.measureText(w.walkKm > 0 ? w.walkKm.toFixed(1) : '0.0').width;
  g.fillStyle = 'rgba(255, 255, 255, 0.85)';
  g.font = '700 36px ' + NUM;
  g.fillText('km', P + numW + 10, 322);

  // 재미있는 비교 배지
  rrect(g, P, 360, 460, 54, 12);
  g.fillStyle = 'rgba(107, 255, 176, 0.14)';
  g.fill();
  g.strokeStyle = 'rgba(107, 255, 176, 0.42)';
  g.lineWidth = 1.2;
  g.stroke();
  g.fillStyle = '#E8FFF2';
  g.font = '700 18px ' + SANS;
  g.fillText('≈ ' + trimText(g, w.walkCompare, 420), P + 18, 394);

  // 상세 카드 2개
  const boxes = [
    {
      label: '가장 많이 걸은 날',
      big: w.maxWalkDay ? w.maxWalkDay.km.toFixed(1) + ' km' : '-',
      sub: w.maxWalkDay ? w.maxWalkDay.label + (w.maxWalkDay.city ? ' · ' + w.maxWalkDay.city : '') : '도보 데이터 없음',
    },
    {
      label: '총 이동 시간 · 최장 구간',
      big: w.transitMin > 0 ? fmtDur(w.transitMin) : '-',
      sub: w.longestLeg ? trimText(g, w.longestLeg.from + ' → ' + w.longestLeg.to + ' (' + fmtDur(w.longestLeg.min) + ')', 420) : '이동 구간 없음',
    },
  ];
  boxes.forEach((b, i) => {
    const y = 468 + i * 168;
    rrect(g, P, y, 460, 144, 14);
    g.fillStyle = 'rgba(255, 255, 255, 0.08)';
    g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    g.lineWidth = 1;
    g.stroke();

    g.fillStyle = 'rgba(255, 255, 255, 0.68)';
    g.font = '700 14px ' + SANS;
    g.fillText(b.label, P + 22, y + 36);

    g.fillStyle = '#FFFFFF';
    g.font = '700 42px ' + NUM;
    g.fillText(b.big, P + 22, y + 88);

    g.fillStyle = 'rgba(255, 255, 255, 0.78)';
    g.font = '500 15px ' + SANS;
    g.fillText(b.sub, P + 22, y + 122);
  });

  drawFooter(g, w, false);
}

/* ── Slide 2: Top Transit Lines ── */
function drawTopLines(g, w) {
  const P = 40;
  const bg = g.createLinearGradient(0, 0, 0, 960);
  bg.addColorStop(0, '#161B26');
  bg.addColorStop(1, '#0B0E14');
  g.fillStyle = bg;
  g.fillRect(0, 0, 540, 960);

  // 배경 레일 라인
  g.save();
  g.strokeStyle = 'rgba(255, 196, 61, 0.12)';
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(468, 0); g.lineTo(468, 960); g.stroke();
  for (let y = 120; y < 860; y += 90) {
    g.fillStyle = '#0B0E14';
    g.beginPath(); g.arc(468, y, 9, 0, Math.PI * 2); g.fill();
    g.stroke();
  }
  g.restore();

  drawHeader(g, w, 2, false);

  g.fillStyle = '#F5C451';
  g.font = '700 14px ' + MONO;
  g.textAlign = 'left';
  g.fillText('TOP RAILWAY LINES · 최애 노선', P, 126);

  g.fillStyle = '#FFFFFF';
  g.font = '700 32px ' + SANS;
  g.fillText('가장 많이 탄 노선 TOP 3', P, 176);

  const lines = w.topLines;
  if (lines.length) {
    lines.forEach((ln, i) => {
      const y = 232 + i * 156;
      const col = ln.color || '#2B62D9';
      rrect(g, P, y, 460, 134, 14);
      g.fillStyle = 'rgba(255, 255, 255, 0.06)';
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      g.lineWidth = 1;
      g.stroke();

      // 왼쪽 노선 컬러 띠
      rrect(g, P, y, 12, 134, 6);
      g.fillStyle = col;
      g.fill();

      // 순위 뱃지
      rrect(g, P + 28, y + 22, 46, 30, 6);
      g.fillStyle = col;
      g.fill();
      g.fillStyle = onColor(col);
      g.font = '700 15px ' + MONO;
      g.textAlign = 'center';
      g.fillText('#' + (i + 1), P + 51, y + 42);

      // 노선명
      g.fillStyle = '#FFFFFF';
      g.font = '700 24px ' + SANS;
      g.textAlign = 'left';
      g.fillText(trimText(g, ln.line, 330), P + 88, y + 45);

      // 승차 횟수 · 시간
      g.fillStyle = '#F5C451';
      g.font = '700 36px ' + NUM;
      g.fillText(ln.count + '회 탑승', P + 28, y + 106);

      g.fillStyle = 'rgba(255, 255, 255, 0.72)';
      g.font = '500 16px ' + SANS;
      g.textAlign = 'right';
      const detail = [ln.min > 0 ? fmtDur(ln.min) : '', ln.stops > 0 ? ln.stops + '정거장' : ''].filter(Boolean).join(' · ');
      g.fillText(detail || '정기 운행', P + 436, y + 104);
      g.textAlign = 'left';
    });
  } else {
    rrect(g, P, 252, 460, 140, 14);
    g.fillStyle = 'rgba(255, 255, 255, 0.06)';
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.72)';
    g.font = '500 18px ' + SANS;
    g.fillText('대중교통 노선 데이터가 아직 없음', P + 24, 330);
  }

  // 하단 LED 요약 2칸
  const ledY = 724;
  const hw = (460 - 14) / 2;
  [
    { k: '총 승차 횟수', v: w.totalRides + '회' },
    { k: '총 환승 횟수', v: w.totalTransfers + '회' },
  ].forEach((x, i) => {
    const bx = P + i * (hw + 14);
    rrect(g, bx, ledY, hw, 114, 12);
    g.fillStyle = '#07090D';
    g.fill();
    g.strokeStyle = 'rgba(245, 196, 81, 0.35)';
    g.lineWidth = 1.2;
    g.stroke();

    g.fillStyle = 'rgba(255, 255, 255, 0.65)';
    g.font = '700 13px ' + SANS;
    g.fillText(x.k, bx + 20, ledY + 34);

    g.fillStyle = '#F5C451';
    g.font = '700 42px ' + NUM;
    g.fillText(x.v, bx + 20, ledY + 88);
  });

  drawFooter(g, w, false);
}

/* ── Slide 3: Spending & Money DNA ── */
function drawMoneyDna(g, w) {
  const P = 40;
  const bg = g.createLinearGradient(0, 0, 0, 960);
  bg.addColorStop(0, '#F8F3E6');
  bg.addColorStop(1, '#EBE2CC');
  g.fillStyle = bg;
  g.fillRect(0, 0, 540, 960);

  drawHeader(g, w, 3, true);

  g.fillStyle = '#8C5B12';
  g.font = '700 14px ' + MONO;
  g.textAlign = 'left';
  g.fillText(w.isPlanAmount ? 'ESTIMATED BUDGET · 예상 경비 DNA' : 'SPENDING DNA · 소비 영수증', P, 126);

  // 성향 도장 뱃지
  g.fillStyle = '#2A2620';
  g.font = '700 40px ' + SANS;
  g.fillText(w.dna.title, P, 184);
  g.fillStyle = '#6B6253';
  g.font = '500 17px ' + SANS;
  g.fillText(w.dna.sub, P, 218);

  // 영수증 메인 금액 박스
  rrect(g, P, 258, 460, 172, 14);
  g.fillStyle = '#FFFDF8';
  g.fill();
  g.strokeStyle = 'rgba(42, 38, 32, 0.16)';
  g.lineWidth = 1.5;
  g.stroke();

  g.fillStyle = '#6B6253';
  g.font = '700 14px ' + SANS;
  g.fillText(w.isPlanAmount ? '예상 합계 (1인 · 교통비 포함)' : '총 지출 합계 (1인 · 교통비 포함)', P + 24, 296);

  g.fillStyle = '#1B2536';
  g.font = '700 66px ' + NUM;
  g.fillText(YEN(w.totalYen), P + 24, 368);

  if (w.totalWon > 0) {
    g.fillStyle = '#6B6253';
    g.font = '700 20px ' + NUM;
    g.fillText('≈ ' + WON(w.totalWon) + '  (¥1 = ₩' + w.rate + ')', P + 24, 408);
  }

  // 영수증 領収 도장
  g.save();
  g.translate(432, 336);
  g.rotate(-0.2);
  g.strokeStyle = 'rgba(200, 55, 45, 0.72)';
  g.fillStyle = 'rgba(200, 55, 45, 0.72)';
  g.lineWidth = 3;
  g.beginPath(); g.arc(0, 0, 34, 0, Math.PI * 2); g.stroke();
  g.font = '700 18px ' + SANS;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(w.isPlanAmount ? '予定' : '領収', 0, 1);
  g.restore();

  // 카테고리 스택 바 + 범례
  const cats = w.categories.items.slice(0, 5);
  const catY = 472;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#2A2620';
  g.font = '700 16px ' + SANS;
  g.fillText('항목별 비중', P, catY);

  if (cats.length && w.categories.total > 0) {
    let bx = P;
    const barW = 460;
    cats.forEach(c => {
      const segW = Math.max(12, Math.round((c.amount / w.categories.total) * barW));
      rrect(g, bx, catY + 18, Math.min(segW - 3, P + barW - bx), 18, 5);
      g.fillStyle = c.color;
      g.fill();
      bx += segW;
    });

    cats.forEach((c, i) => {
      const ry = catY + 68 + i * 44;
      g.fillStyle = c.color;
      rrect(g, P, ry - 12, 14, 14, 4);
      g.fill();

      g.fillStyle = '#2A2620';
      g.font = '700 17px ' + SANS;
      g.fillText(c.label, P + 24, ry);

      g.fillStyle = '#6B6253';
      g.font = '700 17px ' + NUM;
      g.textAlign = 'right';
      g.fillText(YEN(c.amount) + '  (' + c.pct + '%)', 540 - P, ry);
      g.textAlign = 'left';
    });
  }

  // 최고 지출일
  if (w.topSpendDay) {
    rrect(g, P, 764, 460, 96, 12);
    g.fillStyle = 'rgba(42, 38, 32, 0.06)';
    g.fill();
    g.fillStyle = '#6B6253';
    g.font = '700 13px ' + SANS;
    g.fillText(w.isPlanAmount ? '가장 큰 예산이 잡힌 날' : '가장 많이 쓴 날', P + 20, 796);
    g.fillStyle = '#1B2536';
    g.font = '700 24px ' + SANS;
    g.fillText(w.topSpendDay.label + (w.topSpendDay.city ? ' · ' + w.topSpendDay.city : ''), P + 20, 834);
    g.textAlign = 'right';
    g.font = '700 28px ' + NUM;
    g.fillText(YEN(w.topSpendDay.sum), 540 - P - 20, 834);
    g.textAlign = 'left';
  }

  drawFooter(g, w, true);
}

/* ── Slide 4: Passport Stamps Finale ── */
function drawStampsFinale(g, w) {
  const P = 40;
  // 상단 네이비 여권 표지 + 하단 크림 여권 내지
  g.fillStyle = '#F5EFDF';
  g.fillRect(0, 0, 540, 960);

  const topH = 344;
  const topGrad = g.createLinearGradient(0, 0, 540, topH);
  topGrad.addColorStop(0, '#233D63');
  topGrad.addColorStop(1, '#152640');
  g.fillStyle = topGrad;
  g.fillRect(0, 0, 540, topH);
  g.fillStyle = '#E3B54A';
  g.fillRect(0, topH - 6, 540, 6);

  drawHeader(g, w, 4, false);

  g.fillStyle = '#E3B54A';
  g.font = '700 14px ' + MONO;
  g.textAlign = 'left';
  g.fillText('PASSPORT FINALE · 여권 도장 결산', P, 122);

  g.fillStyle = '#FFFFFF';
  g.font = '700 32px ' + SANS;
  g.fillText(w.rank, P, 170);

  g.fillStyle = '#E3B54A';
  g.font = '700 72px ' + NUM;
  g.fillText(w.stampPct + '%', P, 258);

  g.fillStyle = 'rgba(255, 255, 255, 0.88)';
  g.font = '700 20px ' + SANS;
  g.textAlign = 'right';
  g.fillText('도장 ' + w.stampsGot + ' / ' + w.stampsTotal, 540 - P, 224);
  if (w.goldCount > 0) {
    g.fillStyle = '#E3B54A';
    g.fillText('★ 금박 ' + w.goldCount + '개', 540 - P, 254);
  }
  g.textAlign = 'left';

  // 진행 막대
  rrect(g, P, 286, 460, 12, 6);
  g.fillStyle = 'rgba(255, 255, 255, 0.18)';
  g.fill();
  if (w.stampPct > 0) {
    rrect(g, P, 286, Math.max(16, (460 * w.stampPct) / 100), 12, 6);
    g.fillStyle = '#E3B54A';
    g.fill();
  }

  // 하단 3×2 도장 쇼케이스
  g.fillStyle = '#6B6253';
  g.font = '700 14px ' + SANS;
  g.fillText(w.stampsGot > 0 ? '대표 수집 도장' : '모을 예정인 대표 도장', P, 388);

  const slots = w.showcase.slice(0, 6);
  const COLS = 3;
  const GAP = 16;
  const cell = Math.floor((540 - P * 2 - GAP * 2) / COLS);
  slots.forEach((s, idx) => {
    const col = idx % COLS;
    const row = Math.floor(idx / COLS);
    const cx = P + col * (cell + GAP) + cell / 2;
    const cy = 416 + row * (cell + GAP + 16) + cell / 2;
    if (s.visits && s.visits.length) {
      drawStamp(g, s, cx, cy, cell * 0.92, s.city);
    } else {
      g.save();
      g.strokeStyle = 'rgba(42, 38, 32, 0.28)';
      g.lineWidth = 1.6;
      g.setLineDash([5, 5]);
      g.beginPath(); g.arc(cx, cy, cell * 0.44, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#6B6253';
      g.font = '700 13px ' + SANS;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const ls = wrapStampName(s.name);
      ls.forEach((l, li) => g.fillText(l, cx, cy + (ls.length > 1 ? (li - 0.5) * 18 : 0)));
      g.restore();
    }
  });

  drawFooter(g, w, true);
}

/**
 * Wrapped 현재 슬라이드를 1080×1920 (9:16) PNG로 생성해 공유 또는 다운로드
 * @param w buildWrapped(v) 결과
 * @param slideIdx 0..4
 */
export async function saveWrappedCard(w, slideIdx) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) { /* 무시 */ }
  const idx = Math.max(0, Math.min(4, Number(slideIdx) || 0));
  const W = 540, H = 960, S = 2; // 1080 × 1920
  const c = document.createElement('canvas');
  c.width = W * S;
  c.height = H * S;
  const g = c.getContext('2d');
  g.scale(S, S);

  if (idx === 0) drawCover(g, w);
  else if (idx === 1) drawFootsteps(g, w);
  else if (idx === 2) drawTopLines(g, w);
  else if (idx === 3) drawMoneyDna(g, w);
  else drawStampsFinale(g, w);

  const name = SHOP + '_결산_' + (idx + 1) + '_' + (SLIDE_NAMES[idx] || 'card') + '.png';
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  if (!blob) throw new Error('결산 카드를 못 만듦');
  const file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'JAPAN 2026 Wrapped · ' + SLIDE_NAMES[idx] });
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
