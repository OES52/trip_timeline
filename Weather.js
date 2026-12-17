/* ───────────────────────── 날씨 ───────────────────────── */
/* Weather.gs  */
// 날짜별 날씨 (Open-Meteo, 키 필요 없음, 최대 16일 앞까지). 그날 다니는 도시마다 따로 받음
//  - 한국(경도 130 서쪽, 첫날·마지막 날 인천)은 뺌
//  - 기온·날씨 아이콘: 그날 가장 오래 머무는 도시 (장소마다 출발 - 도착을 도시별로 더함)
//  - 비·눈 확률: 도시마다, 그 도시에 있는 시간대의 시간별 강수확률 중 가장 높은 값
//      시간대 = 그 도시에 이어서 있는 구간마다 첫 도착 ~ 마지막 출발 (아침에 떠났다 밤에 돌아오면 두 구간)
//      그날 일정이 그 도시에서 끝나면 마지막 구간은 밤 12시까지
//      비/눈 구분: 그 시간에 눈이 내리는 예보(snowfall > 0)거나 눈 날씨 코드거나 기온 1°C 이하면 눈, 아니면 비
//  결과 weather[date] = { code, min, max, pop, city, cities: [{ city, code, min, max, rain, snow }] }
//    code·min·max·city = 가장 오래 머무는 도시 / pop = 도시들 중 가장 높은 비·눈 확률 (예전 화면 호환)
//    cities = 다니는 순서. 도시 이름은 장소 시트 "도시" 열

const WX_KR_LNG = 130;                      // 이보다 서쪽은 한국으로 봄 (이번 여행 일본 쪽은 전부 135° 동쪽)
const WX_SNOW_CODES = [71, 73, 75, 77, 85, 86];
const WX_SNOW_TEMP = 1;                     // 이 기온(°C) 이하에서 내리면 눈으로 봄

function getWeather_(points, places) {
  const cache = CacheService.getScriptCache();
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), CONFIG.TRIP_TZ, 'yyyy-MM-dd');
  const limit = Utilities.formatDate(new Date(Date.now() + 15 * 86400000), CONFIG.TRIP_TZ, 'yyyy-MM-dd');
  const days = weatherPlan_(points, places).filter(d => d.date >= today && d.date <= limit);

  // (날짜, 도시)마다 하나. 3시간 캐시에 없는 것만 요청 한 번으로 모아서 받음 (여러 곳·여러 날)
  //  Apps Script는 구글 공용 IP로 나가서 Open-Meteo 무료 한도에 잘 걸림 → 요청 수를 줄이고, 실패하면 한 번 더,
  //  그래도 안 되면 마지막으로 받은 값(스크립트 속성 wx2s|날짜|도시)을 씀
  const all = [];
  days.forEach(d => d.cities.forEach(c => {
    c.key = 'wx2|' + d.date + '|' + c.lat.toFixed(2) + '|' + c.lng.toFixed(2);
    c.keep = 'wx2s|' + d.date + '|' + c.city;
    all.push({ date: d.date, c: c });
  }));
  if (!all.length) return {};
  const hits = cache.getAll(all.map(j => j.c.key)) || {};
  const jobs = all.filter(j => {
    if (!hits[j.c.key]) return true;
    j.c.api = JSON.parse(hits[j.c.key]);
    return false;
  });
  if (jobs.length) {
    const got = weatherFetch_(jobs);
    const put = {}, keep = {};
    jobs.forEach((j, i) => {
      if (!got[i]) return;
      j.c.api = got[i];
      put[j.c.key] = keep[j.c.keep] = JSON.stringify(got[i]);
    });
    if (Object.keys(put).length) cache.putAll(put, 3 * 3600);
    try {
      const saved = props.getProperties();
      jobs.forEach(j => {
        if (j.c.api || !saved[j.c.keep]) return;
        j.c.api = JSON.parse(saved[j.c.keep]);   // 못 받은 곳: 마지막으로 받은 값
      });
      Object.keys(saved).forEach(k => { if (k.indexOf('wx2s|') === 0 && k.slice(5, 15) < today) props.deleteProperty(k); });   // 지난 날짜
      if (Object.keys(keep).length) props.setProperties(keep);
    } catch (e) {
      // 속성 저장이 안 돼도 날씨는 그대로
    }
  }

  const out = {};
  days.forEach(d => {
    const w = weatherDay_(d);
    if (w) out[d.date] = w;
  });
  return out;
}

/** 여러 (날짜, 도시)를 요청 한 번에. 실패하면 1.5초 뒤 한 번 더. 결과는 jobs 순서대로 slim 또는 null */
function weatherFetch_(jobs) {
  const dates = jobs.map(j => j.date).sort();
  const url = 'https://api.open-meteo.com/v1/forecast' +
    '?latitude=' + jobs.map(j => j.c.lat.toFixed(4)).join(',') +
    '&longitude=' + jobs.map(j => j.c.lng.toFixed(4)).join(',') +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
    '&hourly=precipitation_probability,snowfall,temperature_2m,weather_code' +
    '&timezone=Asia%2FTokyo&start_date=' + dates[0] + '&end_date=' + dates[dates.length - 1];
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) Utilities.sleep(1500);
    try {
      const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      if (r.getResponseCode() !== 200) continue;
      let list = JSON.parse(r.getContentText());
      if (!Array.isArray(list)) list = [list];   // 한 곳만 물으면 배열이 아니라 객체 하나
      return jobs.map((j, i) => weatherSlim_(list[i], j.date));
    } catch (e) {
      // 다시 해 봄
    }
  }
  return jobs.map(() => null);
}

/** Open-Meteo 응답 한 곳에서 그날 것만, 쓰는 것만 (캐시 크기 줄이기). 그날이 없으면 null */
function weatherSlim_(j, date) {
  const d = j && j.daily;
  if (!d || !d.time) return null;
  const k = date ? d.time.indexOf(date) : 0;
  if (k < 0) return null;
  const h = j.hourly || {};
  const h0 = h.time ? h.time.indexOf(d.time[k] + 'T00:00') : k * 24;
  const cut = a => (a && h0 >= 0 && a.length >= h0 + 24 ? a.slice(h0, h0 + 24) : null);
  return {
    code: d.weather_code[k], max: d.temperature_2m_max[k], min: d.temperature_2m_min[k], pop: d.precipitation_probability_max[k],
    h: { pop: cut(h.precipitation_probability), snow: cut(h.snowfall), temp: cut(h.temperature_2m), code: cut(h.weather_code) },
  };
}

/** "13:05" · "4:00" → 분. "익일 1:30"·"+1 1:30"·"25:30"은 자정 넘김. 못 읽으면 null */
function weatherMin_(s) {
  const m = String(s == null ? '' : s).match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  let v = Number(m[1]) * 60 + Number(m[2]);
  if (/익일|\+1/.test(String(s)) && v < 1440) v += 1440;
  return v;
}

/**
 * 날짜별로 다니는 도시 정리 (순수 함수: 시트·네트워크 안 씀)
 * @return [{ date, main, cities: [{ city, lat, lng, runs: [[from, to], ...], stay }] }]
 *   runs = 그 도시에 이어서 있는 구간들 (분, 자정부터. 모르는 끝은 null)
 */
function weatherPlan_(points, places) {
  const cityOf = {};
  (places || []).forEach(p => { if (p && p.key) cityOf[p.key] = p.city || ''; });
  const byDate = {};
  points.forEach(p => {
    if (p.lat == null || p.lng == null || p.lat === '' || p.lng === '') return;
    (byDate[p.date] = byDate[p.date] || []).push(p);
  });
  return Object.keys(byDate).sort().map(date => {
    const all = byDate[date].slice().sort((a, b) => Number(a.order) - Number(b.order));
    const cities = [];
    let run = null, runCity = null;
    all.forEach(p => {
      if (Number(p.lng) < WX_KR_LNG) { run = null; runCity = null; return; }   // 한국
      const name = cityOf[p.placeKey] || '';
      let c = cities.find(x => x.city === name);
      if (!c) { c = { city: name, sumLat: 0, sumLng: 0, n: 0, stay: 0, runs: [] }; cities.push(c); }
      c.sumLat += Number(p.lat); c.sumLng += Number(p.lng); c.n++;
      if (!run || runCity !== name) { run = [null, null]; runCity = name; c.runs.push(run); }
      const a = weatherMin_(p.arrive), b = weatherMin_(p.depart);
      if (a != null && b != null && b > a) c.stay += b - a;
      [a, b].forEach(m => {
        if (m == null) return;
        if (run[0] == null || m < run[0]) run[0] = m;
        if (run[1] == null || m > run[1]) run[1] = m;
      });
    });
    // 그날 일정이 일본 도시에서 끝나면(인천으로 돌아가는 날이 아니면) 그 도시에는 밤 12시까지 있음
    const last = all[all.length - 1];
    if (last && Number(last.lng) >= WX_KR_LNG && run) run[1] = Math.max(run[1] == null ? 0 : run[1], 1440);
    const out = cities.map(c => ({ city: c.city, lat: c.sumLat / c.n, lng: c.sumLng / c.n, runs: c.runs, stay: c.stay, n: c.n }));
    let main = out[0];
    out.forEach(c => { if (c.stay > main.stay || (c.stay === main.stay && c.n > main.n)) main = c; });
    return { date: date, main: main ? main.city : '', cities: out };
  }).filter(d => d.cities.length);
}

/**
 * 그 도시에 있는 시간대의 비·눈 확률 (시간별 강수확률 최댓값을 비/눈으로 나눔). 순수 함수
 * @param runs [[from, to], ...] 분. 비었으면 하루 전체
 * @return { rain, snow } (%). 시간별 자료가 없으면 하루 최댓값을 날씨 코드로 비/눈에 넣음
 */
function weatherSplit_(api, runs) {
  const h = api.h || {};
  const pop = h.pop;
  if (!pop || !pop.length) {
    const snowDay = WX_SNOW_CODES.indexOf(api.code) >= 0;
    return { rain: snowDay ? 0 : api.pop, snow: snowDay ? api.pop : 0 };
  }
  const hours = {};
  (runs && runs.length ? runs : [[null, null]]).forEach(r => {
    const from = r[0], to = r[1];
    const h0 = from == null ? 0 : Math.min(23, Math.max(0, Math.floor(from / 60)));
    const h1 = to == null ? 23 : Math.min(23, Math.max(h0, Math.floor((Math.max(to, from == null ? 0 : from + 1) - 1) / 60)));
    for (let i = h0; i <= h1; i++) hours[i] = true;
  });
  let rain = null, snow = null;
  Object.keys(hours).map(Number).forEach(i => {
    const p = pop[i];
    if (p == null) return;
    const snowy = (h.snow && h.snow[i] > 0) ||
      (h.code && WX_SNOW_CODES.indexOf(h.code[i]) >= 0) ||
      (h.temp && h.temp[i] != null && h.temp[i] <= WX_SNOW_TEMP);
    if (snowy) snow = Math.max(snow == null ? 0 : snow, p);
    else rain = Math.max(rain == null ? 0 : rain, p);
  });
  if (rain == null && snow == null) return { rain: api.pop, snow: 0 };
  return { rain: rain == null ? 0 : rain, snow: snow == null ? 0 : snow };
}

/** 하루치 결과 조립 (받은 도시만). 받은 게 없으면 null. 순수 함수 */
function weatherDay_(d) {
  const got = d.cities.filter(c => c.api);
  if (!got.length) return null;
  const list = got.map(c => {
    const s = weatherSplit_(c.api, c.runs);
    return { city: c.city, code: c.api.code, min: c.api.min, max: c.api.max, rain: s.rain, snow: s.snow };
  });
  const main = list.find(c => c.city === d.main) || list[0];
  const pops = [];
  list.forEach(c => { [c.rain, c.snow].forEach(x => { if (x != null) pops.push(x); }); });
  return {
    code: main.code, min: main.min, max: main.max,
    pop: pops.length ? Math.max.apply(null, pops) : null,
    city: main.city,
    cities: list,
  };
}
