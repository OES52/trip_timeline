// 철도 운행정보 (지연·운행 중지): Yahoo!路線情報 운행정보 페이지를 읽어서 일정 노선에 맞춤
//  공식 API가 아니라 사람이 보는 페이지를 읽음 → 구조가 바뀌면 빈 결과(노선을 못 찾음)가 되고 화면엔 아무것도 안 뜸
//  목록: /diainfo/area/6(근기) /diainfo/area/4(간토) = 노선마다 상태 한 줄 / 상세: /diainfo/<id> = 전문 + 게재 시각
//  신칸센은 지역 목록에 없어서 상세 페이지만 봄
//  여기는 순수 함수 + 캐시(trainStore). 실제 가져오기(fetch)는 server.mjs가 넘겨줌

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
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return n <= 0x10FFFF ? String.fromCodePoint(n) : m;   // 깨진 엔티티는 그대로 (RangeError로 갱신 전체가 실패하지 않게)
      }
      return ENT[e.toLowerCase()] != null ? ENT[e.toLowerCase()] : m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** 지역 목록 페이지 → [{ id: "321/0", name, status, short }] (같은 노선이 표 여러 곳에 나와도 하나) */
export function parseList(html) {
  const out = new Map();
  const rows = String(html || '').match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g) || [];   // <tr class="…"> 같은 속성이 붙어도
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
 *  조각을 맞출 때 'JR' 접두어를 떼므로, 회사가 JR이 아닌 걸 알면(jr === false) JR 노선은 빼고 찾음
 *  (구글이 한큐 구간을 '京都線'으로 주면 ＪＲ京都線이 아니라 阪急京都線)
 * @param list 그 지역 목록 (parseList)
 * @param jr 운영 회사가 JR인지 (jrOf). 모르면 undefined
 */
export function matchLine(list, jline, from, to, jr) {
  const ids = new Set();
  const stations = [station(from), station(to)].filter(Boolean);
  const pool = jr === false ? list.filter(l => !JR_NAME.test(l.name)) : list;
  for (const part of jParts(jline)) {
    let c = pool.filter(l => yParts(l.name).includes(part));
    if (!c.length) c = pool.filter(l => strip(l.name).includes(part));
    if (c.length > 1 && stations.length) {
      const near = c.filter(l => stations.some(st => bracket(l.name).includes(st)));
      if (near.length) c = near;
    }
    c.forEach(l => ids.add(l.id));
  }
  return [...ids];
}

const JR_NAME = /^(ＪＲ|JR)/;
// 구글(한국어) 운영 회사 이름: "서일본여객철도"·"동일본여객철도"·"Central Japan Railway"·"JR West" 등
const JR_AG = /JR|ＪＲ|여객\s*철도|Japan\s*Railway|旅客鉄道/i;
/** 단계의 운영 회사(ag)가 JR인지. 회사 이름이 없으면 undefined (예전 캐시) */
export const jrOf = ag => (ag ? JR_AG.test(String(ag)) : undefined);

/** 경도로 지역 (이 여행은 근기·간토만) */
export const areaOf = lng => (lng != null && Number(lng) >= 137.5 ? 'kanto' : 'kansai');

/**
 * 일정 데이터의 구간마다 탈 노선 id
 * @param data 일정 데이터 (segments, steps.jline·jfrom·jto·fromLL·ag)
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
        add(s.date, key, i, matchLine(lists[areaOf(ll && ll[1])] || [], st.jline, st.jfrom, st.jto, jrOf(st.ag)));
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

/** 일본 날짜 (YYYY-MM-DD), addDays일 뒤 */
export const jstDate = (ms, addDays) => new Date(ms + 9 * 3600000 + (addDays || 0) * 86400000).toISOString().slice(0, 10);
/** 상세를 받는 날짜 범위: 어제~내일 (일본 날짜) */
export const nearDates = ms => [-1, 0, 1].map(a => jstDate(ms, a));

/**
 * 상세 페이지를 받을 노선 (최대 max개): 목록에 없는 신칸센 먼저, 다음에 목록에서 이상 있는 것
 *  신칸센은 상세가 없으면 상태를 아예 모르므로 한도에 잘리지 않게 앞에 둠 (SHINKANSEN 6개 < max)
 */
export function detailIds(near, all, max = 10) {
  const ids = [...near];
  const missing = ids.filter(id => !all.has(id));
  const bad = ids.filter(id => all.has(id) && classify(all.get(id).status).level !== 'ok');
  return [...missing, ...bad].slice(0, max);
}

const listIndex = lists => new Map([...lists.kansai, ...lists.kanto].map(l => [l.id, l]));
const nearIds = (tl, ms) => {
  const ids = new Set();
  nearDates(ms).forEach(d => (tl.byDate[d] || []).forEach(id => ids.add(id)));
  return ids;
};

/** 화면에 줄 노선 하나: 목록 줄(l)과 상세(d) 중 있는 것으로 */
export function lineInfo(id, l, d) {
  const status = d ? d.status : l.status;
  const c = classify(status);
  return {
    id, name: (l && l.name) || d.name, status, level: c.level, ko: c.ko,
    text: d ? d.text : c.level === 'ok' ? '' : l.short, posted: d ? d.posted : '', url: detailUrl(id),
  };
}

/**
 * 운행정보 캐시 (3분). 페이지 가져오기·일정·로그는 server.mjs가 넘겨줌 (여기서 직접 네트워크를 쓰지 않음)
 * @param fetchPage 경로("/diainfo/…") → HTML
 * @param getData () → { data: 일정 데이터, v: 일정 버전 }
 * @returns { get: () → { at, age, lines, seg, err } (못 받았으면 throw), refresh: () → 받는 중인 Promise }
 */
export function trainStore({ fetchPage, getData, log = () => {}, now = Date.now, ttl = 180000 }) {
  const st = { at: 0, lists: null, lines: null, seg: null, dataV: '', inflight: null, err: '', failAt: 0 };
  function refresh() {
    if (st.inflight) return st.inflight;
    st.inflight = (async () => {
      try {
        // 일정은 시작할 때 것으로 맞추고 그 버전을 기록. 받는 동안 일정이 바뀌면 get()이 버전이 다른 걸 보고 다시 맞춤
        const { data, v } = getData();
        const [kansai, kanto] = await Promise.all([fetchPage('/diainfo/area/' + AREAS.kansai), fetchPage('/diainfo/area/' + AREAS.kanto)]);
        const lists = { kansai: parseList(kansai), kanto: parseList(kanto) };
        if (!lists.kansai.length && !lists.kanto.length) throw new Error('운행정보 페이지 형식이 바뀜 (노선 목록 없음)');
        const tl = tripLines(data, lists);
        const all = listIndex(lists);
        const details = new Map();
        await Promise.all(detailIds(nearIds(tl, now()), all).map(async id => {
          try { const d = parseDetail(await fetchPage('/diainfo/' + id)); if (d) details.set(id, d); }
          catch (e) { log('운행정보 상세 실패', id, e.message); }
        }));
        const lines = {};
        const ids = new Set();
        Object.values(tl.byDate).forEach(set => set.forEach(id => ids.add(id)));
        for (const id of ids) {
          const l = all.get(id), d = details.get(id);
          if (!l && !d) continue;   // 목록에 없는 신칸센은 그날 근처에만 받음
          lines[id] = lineInfo(id, l, d);
        }
        Object.assign(st, { at: now(), lists, lines, seg: tl.seg, dataV: v, err: '', failAt: 0 });
        const bad = Object.values(lines).filter(x => x.level !== 'ok').map(x => x.name + ' ' + x.status);
        log('운행정보 갱신', Object.keys(lines).length + '개 노선', bad.length ? '이상: ' + bad.join(', ') : '이상 없음');
      } catch (e) {
        st.err = e.message;
        st.failAt = now();
        log('운행정보 실패', e.message);
      } finally {
        st.inflight = null;
      }
    })();
    return st.inflight;
  }
  async function get() {
    const age = now() - st.at;
    if (age > ttl && now() - st.failAt > 60000) {
      const p = refresh();
      if (!st.lines || age > 5 * ttl) await p;   // 너무 오래된 저장본은 새로 받은 뒤에 줌
    }
    if (!st.lines) throw new Error(st.err || '운행정보를 못 받음');
    const { data, v } = getData();
    if (st.dataV !== v) {
      // 일정이 바뀜: 노선을 다시 맞추고, 새로 탈 노선은 받아 둔 목록의 상태로 바로 넣음.
      // 어제~내일 새 노선 중 상세가 필요한 게(목록에 없는 신칸센·이상 있는 노선) 있으면 새로 받음 (기다리지 않음)
      const tl = tripLines(data, st.lists);
      const all = listIndex(st.lists);
      const fresh = new Set();
      Object.values(tl.byDate).forEach(set => set.forEach(id => { if (!st.lines[id]) fresh.add(id); }));
      const lines = Object.assign({}, st.lines);
      fresh.forEach(id => { const l = all.get(id); if (l) lines[id] = lineInfo(id, l, null); });
      Object.assign(st, { seg: tl.seg, lines, dataV: v });
      const near = nearIds(tl, now());
      if (detailIds(new Set([...fresh].filter(id => near.has(id))), all).length) refresh();
    }
    // age: 받은 지 몇 ms. 화면은 기기 시계(미리보기 시각일 수도) 대신 이걸로 오래됐는지 봄
    return { at: st.at, age: now() - st.at, lines: st.lines, seg: st.seg, err: st.err };
  }
  return { get, refresh };
}
