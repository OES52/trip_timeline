// 철도 운행정보 (지연·운행 중지): Yahoo!路線情報 운행정보 페이지를 읽어서 일정 노선에 맞춤
//  공식 API가 아니라 사람이 보는 페이지를 읽음 → 구조가 바뀌면 빈 결과(노선을 못 찾음)가 되고 화면엔 아무것도 안 뜸
//  목록: /diainfo/area/6(근기) /diainfo/area/4(간토) = 노선마다 상태 한 줄 / 상세: /diainfo/<id> = 전문 + 게재 시각
//  신칸센은 지역 목록에 없어서 상세 페이지만 봄
//  여기는 순수 함수만 (가져오기·캐시는 server.mjs)

export const BASE = 'https://transit.yahoo.co.jp';
export const AREAS = { kansai: '6', kanto: '4' };
export const SHINKANSEN = { 東北新幹線: '1/0', 上越新幹線: '3/0', 山形新幹線: '5/0', 秋田新幹線: '6/0', 東海道新幹線: '7/0', 山陽新幹線: '8/0' };

// 시트에 시간만 적은 수동 구간(특급·신칸센): 요약의 "모양: …"(구글 한국어 노선 이름)으로 노선을 짐작
export const MANUAL = [
  { re: /도카이도\s*신칸센/, lines: ['東海道新幹線'] },
  { re: /산요\s*신칸센/, lines: ['山陽新幹線'] },
  { re: /도호쿠\s*신칸센/, lines: ['東北新幹線'] },
  { re: /난카이/, area: 'kansai', lines: ['南海空港線', '南海本線'] },
  { re: /스카이\s*라이너|게이세이|케이세이/, area: 'kanto', lines: ['成田スカイアクセス線', '京成本線'] },
  { re: /요코하마선/, area: 'kanto', lines: ['横浜線'] },
];

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function text(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
      return ENT[e.toLowerCase()] != null ? ENT[e.toLowerCase()] : m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** 지역 목록 페이지 → [{ id: "321/0", name, status, short }] (같은 노선이 표 여러 곳에 나와도 하나) */
export function parseList(html) {
  const out = new Map();
  const rows = String(html || '').match(/<tr>[\s\S]*?<\/tr>/g) || [];
  for (const r of rows) {
    const tds = r.match(/<td[^>]*>[\s\S]*?<\/td>/g);
    if (!tds || tds.length < 2) continue;
    const m = tds[0].match(/href="\/diainfo\/(\d+)\/(\d+)"/);
    if (!m) continue;
    const id = m[1] + '/' + m[2];
    if (out.has(id)) continue;
    out.set(id, { id, name: text(tds[0]), status: text(tds[1]), short: tds[2] ? text(tds[2]) : '' });
  }
  return [...out.values()];
}

/** 노선 상세 페이지 → { name, status, text, posted } (형식이 다르면 null) */
export function parseDetail(html) {
  const s = String(html || '');
  const i = s.indexOf('id="mdServiceStatus"');
  if (i < 0) return null;
  const blk = s.slice(i, i + 4000);
  const dt = blk.match(/<dt>([\s\S]*?)<\/dt>/);
  const p = blk.match(/<dd[^>]*>\s*<p>([\s\S]*?)<\/p>/);
  if (!dt) return null;
  let body = p ? p[1] : '';
  let posted = '';
  const sp = body.match(/<span>([\s\S]*?)<\/span>\s*$/);
  if (sp) { posted = text(sp[1]).replace(/^[（(]|[）)]$/g, ''); body = body.slice(0, sp.index); }
  const h1 = s.match(/<h1 class="title">([\s\S]*?)<\/h1>/);
  return { name: h1 ? text(h1[1]) : '', status: text(dt[1]), text: text(body), posted };
}

/**
 * 상태 글자 → 수준·한국어
 *  stop: 운행 중지·운휴 / delay: 지연·혼란·운행 상황 / info: 운행 재개·계획(공사 등) / ok: 평상
 */
export function classify(status) {
  const s = String(status || '');
  if (!s || /平常/.test(s)) return { level: 'ok', ko: '정상' };
  if (/見合わせ/.test(s)) return { level: 'stop', ko: '운행 중지' };
  if (/一部運休/.test(s)) return { level: 'stop', ko: '일부 운휴' };
  if (/運休/.test(s)) return { level: 'stop', ko: '운휴' };
  if (/遅延|遅れ/.test(s)) return { level: 'delay', ko: '지연' };
  if (/乱れ/.test(s)) return { level: 'delay', ko: '시간 흐트러짐' };
  if (/再開/.test(s)) return { level: 'info', ko: '운행 재개' };
  if (/計画/.test(s)) return { level: 'info', ko: '운행 계획' };
  if (/状況/.test(s)) return { level: 'delay', ko: '운행 상황' };
  return { level: 'delay', ko: s };
}

const PREFIX = /^(大阪メトロ|東京メトロ|都営|ＪＲ|JR)/;
const strip = s => String(s || '').replace(/\[[^\]]*\]|［[^］]*］|\([^)]*\)|（[^）]*）/g, '').replace(/\s+/g, '');
/** Yahoo 노선 이름의 조각: "大阪メトロ御堂筋線" → ["御堂筋線"], "京阪本線・中之島線" → ["京阪本線","中之島線"] */
export function yParts(name) {
  return strip(name).replace(PREFIX, '').split(/[・／/]/).filter(Boolean);
}
/** 구글 일본어 노선 이름의 조각: "京阪本線・鴨東線" → ["京阪本線","鴨東線"] */
export function jParts(jline) {
  return strip(jline).replace(PREFIX, '').split(/[・／/]/).filter(Boolean);
}
const bracket = name => (String(name || '').match(/\[([^\]]*)\]/) || [])[1] || '';
const station = s => String(s || '').replace(/駅$/, '');

/**
 * 탑승 단계 하나(일본어 노선 이름)에 맞는 Yahoo 노선 id들
 *  1. 조각이 똑같은 노선 → 없으면 이름에 조각이 들어 있는 노선
 *  2. 후보가 여럿이면 [구간] 표시에 탄 역·내린 역이 있는 노선만 (常磐線[品川～取手] 등)
 * @param list 그 지역 목록 (parseList)
 */
export function matchLine(list, jline, from, to) {
  const ids = new Set();
  const stations = [station(from), station(to)].filter(Boolean);
  for (const part of jParts(jline)) {
    let c = list.filter(l => yParts(l.name).includes(part));
    if (!c.length) c = list.filter(l => strip(l.name).includes(part));
    if (c.length > 1 && stations.length) {
      const near = c.filter(l => stations.some(st => bracket(l.name).includes(st)));
      if (near.length) c = near;
    }
    c.forEach(l => ids.add(l.id));
  }
  return [...ids];
}

/** 경도로 지역 (이 여행은 근기·간토만) */
export const areaOf = lng => (lng != null && Number(lng) >= 137.5 ? 'kanto' : 'kansai');

/**
 * 일정 데이터의 구간마다 탈 노선 id
 * @param data 일정 데이터 (segments, steps.jline·jfrom·jto·fromLL)
 * @param lists { kansai: [...], kanto: [...] }
 * @returns { seg: { "날짜>출발순서": [{ i: 단계 번호(수동 구간은 -1), ids }] }, byDate: { 날짜: Set(id) } }
 */
export function tripLines(data, lists) {
  const seg = {}, byDate = {};
  const add = (date, key, i, ids) => {
    if (!ids.length) return;
    (seg[key] = seg[key] || []).push({ i, ids });
    const set = byDate[date] = byDate[date] || new Set();
    ids.forEach(id => set.add(id));
  };
  const byName = (area, names) => {
    const ids = [];
    for (const n of names) {
      if (SHINKANSEN[n]) { ids.push(SHINKANSEN[n]); continue; }
      const l = (lists[area] || []).find(x => yParts(x.name).join('・') === yParts(n).join('・'));
      if (l) ids.push(l.id);
    }
    return ids;
  };
  for (const s of (data && data.segments) || []) {
    const key = s.date + '>' + s.fromOrder;
    if (s.taxi && s.taxi.on) continue;
    const steps = Array.isArray(s.steps) ? s.steps : [];
    if (steps.length) {
      steps.forEach((st, i) => {
        if (st.t !== 'transit' || !st.jline) return;
        const sk = Object.keys(SHINKANSEN).find(n => st.jline.indexOf(n) !== -1);
        if (sk) return add(s.date, key, i, [SHINKANSEN[sk]]);
        const ll = st.fromLL || st.toLL;
        add(s.date, key, i, matchLine(lists[areaOf(ll && ll[1])] || [], st.jline, st.jfrom, st.jto));
      });
    } else if (s.mode === '수동') {
      const shape = String(s.summary || '').split('모양:')[1] || '';
      const rule = shape && MANUAL.find(r => r.re.test(shape));
      if (rule) add(s.date, key, -1, byName(rule.area || 'kansai', rule.lines));
    }
  }
  return { seg, byDate };
}

export const detailUrl = id => BASE + '/diainfo/' + id;
