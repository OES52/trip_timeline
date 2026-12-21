// node --test api/trains.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseList, parseDetail, classify, matchLine, tripLines, yParts, text, detailIds, trainStore } from './trains.mjs';

// Yahoo!路線情報 지역 목록 표와 같은 모양 (2026-12 기준)
const row = (id, name, st, d) => `<tr><td><a href="/diainfo/${id}">${name}</a></td><td>${st}</td><td>${d}</td></tr>`;
const KANSAI = '<div class="elmTblLstLine trouble"><table><tbody><tr><th>路線</th><th>状況</th><th>詳細</th></tr>' +
  row('321/0', '大阪メトロ御堂筋線', '<span class="icnAlert"></span><span class="colTrouble">運転見合わせ</span>', '10:02頃、なんば駅で...') +
  '</tbody></table></div><div class="elmTblLstLine"><table><tbody><tr><th>路線</th><th>状況</th><th>詳細</th></tr>' +
  row('321/0', '大阪メトロ御堂筋線', '運転見合わせ', '10:02頃、なんば駅で...') +
  row('279/0', '奈良線', '平常運転', '事故・遅延情報はありません') +
  row('285/0', '近鉄奈良線', '平常運転', '事故・遅延情報はありません') +
  row('300/0', '京阪本線・中之島線', '平常運転', '事故・遅延情報はありません') +
  row('339/0', '南海本線', '平常運転', '事故・遅延情報はありません') +
  row('340/0', '南海空港線', '平常運転', '事故・遅延情報はありません') +
  row('328/0', '神戸市営西神・山手線・北神線', '平常運転', '事故・遅延情報はありません') +
  '</tbody></table></div>';
const KANTO = '<table><tbody>' +
  row('21/0', '山手線', '平常運転', '事故・遅延情報はありません') +
  row('22/0', '京浜東北根岸線', '列車遅延', '07:10頃、...') +
  row('58/0', '常磐線(各停)', '列車遅延', '06:51頃、...') +
  row('57/0', '常磐線(快速)[品川～取手]', '平常運転', '事故・遅延情報はありません') +
  row('59/59', '常磐線[品川～水戸]', '平常運転', '事故・遅延情報はありません') +
  row('59/60', '常磐線[水戸～いわき]', '平常運転', '事故・遅延情報はありません') +
  row('134/0', '東京メトロ日比谷線', '平常運転', '事故・遅延情報はありません') +
  row('128/0', '都営浅草線', '平常運転', '事故・遅延情報はありません') +
  row('110/0', '小田急江ノ島線', '平常運転', '事故・遅延情報はありません') +
  row('148/0', '江ノ島電鉄線', '平常運転', '事故・遅延情報はありません') +
  row('31/0', '横浜線', '平常運転', '事故・遅延情報はありません') +
  '</tbody></table>';
const lists = { kansai: parseList(KANSAI), kanto: parseList(KANTO) };

test('parseList: 표 여러 곳에 나온 노선은 하나, 상태 글자만', () => {
  assert.equal(lists.kansai.length, 7);
  assert.deepEqual(lists.kansai[0], { id: '321/0', name: '大阪メトロ御堂筋線', status: '運転見合わせ', short: '10:02頃、なんば駅で...' });
  assert.equal(lists.kanto.find(l => l.id === '59/60').name, '常磐線[水戸～いわき]');
  assert.deepEqual(parseList('<html>바뀐 페이지</html>'), []);
});

test('parseDetail: 상태·전문·게재 시각, 형식이 다르면 null', () => {
  const html = '<h1 class="title">東海道新幹線</h1><span class="subText">12月21日 9時6分更新</span>' +
    '<div id="mdServiceStatus"><dl><dt><span class="icnAlertLarge"></span>列車遅延</dt><dd class="trouble"><p>山陽新幹線内で発生した信号関係故障の影響で、一部列車に遅れが出ています。<span>（12月21日 8時45分掲載）</span></p></dd></dl></div>';
  assert.deepEqual(parseDetail(html), {
    name: '東海道新幹線', status: '列車遅延', text: '山陽新幹線内で発生した信号関係故障の影響で、一部列車に遅れが出ています。', posted: '12月21日 8時45分掲載',
  });
  const normal = '<div id="mdServiceStatus"><dl><dt><span class="icnNormalLarge"></span>平常運転</dt><dd class="normal"><p>現在､事故･遅延に関する情報はありません。</p></dd></dl></div>';
  assert.equal(parseDetail(normal).status, '平常運転');
  assert.equal(parseDetail(normal).posted, '');
  assert.equal(parseDetail('<html></html>'), null);
});

test('classify: 운행 중지·지연·안내·정상', () => {
  assert.equal(classify('平常運転').level, 'ok');
  assert.deepEqual(classify('運転見合わせ'), { level: 'stop', ko: '운행 중지' });
  assert.equal(classify('一部運休').level, 'stop');
  assert.deepEqual(classify('列車遅延'), { level: 'delay', ko: '지연' });
  assert.equal(classify('ダイヤ乱れ').level, 'delay');
  assert.equal(classify('運転状況').level, 'delay');
  assert.equal(classify('運転再開').level, 'info');
  assert.equal(classify('運転計画').level, 'info');
});

test('text: 태그·엔티티 정리', () => {
  assert.equal(text('京阪本線<!-- -->・<b>中之島線</b> &amp; &#12354;'), '京阪本線・中之島線 & あ');
  assert.deepEqual(yParts('大阪メトロ御堂筋線'), ['御堂筋線']);
  assert.deepEqual(yParts('常磐線(快速)[品川～取手]'), ['常磐線']);
});

test('matchLine: 같은 조각 먼저, 없으면 이름에 들어 있는 것, 여럿이면 [구간]의 역으로', () => {
  assert.deepEqual(matchLine(lists.kansai, '御堂筋線', 'なんば駅', '淀屋橋駅'), ['321/0']);
  assert.deepEqual(matchLine(lists.kansai, '京阪本線・鴨東線'), ['300/0']);
  assert.deepEqual(matchLine(lists.kansai, '近鉄奈良線'), ['285/0']);   // JR 奈良線과 안 섞임
  assert.deepEqual(matchLine(lists.kanto, '山手線'), ['21/0']);
  assert.deepEqual(matchLine(lists.kansai, '山手線'), ['328/0']);       // 지역 목록이 다르면 다른 노선 (지역은 tripLines가 고름)
  assert.deepEqual(matchLine(lists.kanto, '根岸線'), ['22/0']);
  assert.deepEqual(matchLine(lists.kanto, '江ノ島線'), ['110/0']);
  assert.deepEqual(matchLine(lists.kanto, '浅草線'), ['128/0']);
  assert.deepEqual(matchLine(lists.kanto, '常磐線', '上野駅', '品川駅'), ['57/0', '59/59']);
  assert.deepEqual(matchLine(lists.kanto, '市バス２０６'), []);
});

test('tripLines: 단계마다 지역 골라 맞춤, 수동 구간은 모양 이름으로, 택시로 바꾼 구간은 뺌', () => {
  const data = {
    segments: [
      { date: '2026-12-25', fromOrder: 3, mode: '수동', steps: [], summary: '수동 입력 55분 · 모양: 난카이 특급 난카이 전기 철도' },
      { date: '2026-12-25', fromOrder: 4, mode: '대중교통', steps: [
        { t: 'walk', min: 6 },
        { t: 'transit', jline: '御堂筋線', jfrom: 'なんば駅', jto: '淀屋橋駅', fromLL: [34.66, 135.50] },
        { t: 'transit', jline: '京阪本線・鴨東線', fromLL: [34.69, 135.50] },
      ] },
      { date: '2026-12-28', fromOrder: 2, mode: '수동', steps: [], summary: '수동 입력 128분 · 모양: 도카이도 신칸센 Central Japan Railway' },
      { date: '2026-12-28', fromOrder: 3, mode: '수동', steps: [], summary: '수동 입력 26분 · 모양: 요코하마선 동일본여객철도' },
      { date: '2026-12-28', fromOrder: 10, mode: '대중교통', steps: [{ t: 'transit', jline: '山手線', fromLL: [35.69, 139.77] }] },
      { date: '2026-12-29', fromOrder: 1, mode: '대중교통', taxi: { on: true }, steps: [{ t: 'transit', jline: '日比谷線', fromLL: [35.73, 139.79] }] },
      { date: '2026-12-25', fromOrder: 1, mode: '수동', steps: [], summary: '수동 입력 20분 · 모양: 공항철도 수도권전철 공항철도' },
    ],
  };
  const r = tripLines(data, lists);
  assert.deepEqual(r.seg['2026-12-25>3'], [{ i: -1, ids: ['340/0', '339/0'] }]);
  assert.deepEqual(r.seg['2026-12-25>4'], [{ i: 1, ids: ['321/0'] }, { i: 2, ids: ['300/0'] }]);
  assert.deepEqual(r.seg['2026-12-28>2'], [{ i: -1, ids: ['7/0'] }]);
  assert.deepEqual(r.seg['2026-12-28>3'], [{ i: -1, ids: ['31/0'] }]);
  assert.deepEqual(r.seg['2026-12-28>10'], [{ i: 0, ids: ['21/0'] }]);   // 도쿄 山手線 (고베 노선 아님)
  assert.equal(r.seg['2026-12-29>1'], undefined);
  assert.equal(r.seg['2026-12-25>1'], undefined);
  assert.deepEqual([...r.byDate['2026-12-25']].sort(), ['300/0', '321/0', '339/0', '340/0']);
});

/* ── 노선 맞춤: 회사 구분 (JR 접두어) ── */
const SAME_NAME = parseList('<table><tbody>' +
  row('263/0', 'ＪＲ京都線', '平常運転', '事故・遅延情報はありません') +
  row('306/0', '阪急京都線', '運転見合わせ', '人身事故の影響で...') +
  '</tbody></table>');

test('matchLine: 운영 회사가 JR이 아니면 JR 접두어 노선은 뺌 (이름이 같은 사철)', () => {
  assert.deepEqual(matchLine(SAME_NAME, '京都線', '', '', false), ['306/0']);
  assert.deepEqual(matchLine(SAME_NAME, '京都線', '', '', true), ['263/0']);
  assert.deepEqual(matchLine(SAME_NAME, '京都線'), ['263/0']);   // 회사를 모르면 예전대로
});

test('tripLines: 단계의 운영 회사(ag)로 JR·사철 구분', () => {
  const seg = (order, ag) => ({ date: '2026-12-25', fromOrder: order, mode: '대중교통',
    steps: [{ t: 'transit', jline: '京都線', ag, fromLL: [34.70, 135.50] }] });
  const r = tripLines({ segments: [seg(1, '한큐 전철'), seg(2, '서일본여객철도'), seg(3, 'JR West'), seg(4, '')] }, { kansai: SAME_NAME, kanto: [] });
  assert.deepEqual(r.seg['2026-12-25>1'], [{ i: 0, ids: ['306/0'] }]);
  assert.deepEqual(r.seg['2026-12-25>2'], [{ i: 0, ids: ['263/0'] }]);
  assert.deepEqual(r.seg['2026-12-25>3'], [{ i: 0, ids: ['263/0'] }]);
  assert.deepEqual(r.seg['2026-12-25>4'], [{ i: 0, ids: ['263/0'] }]);
});

/* ── 상세 받을 노선 ── */
test('detailIds: 목록에 없는 신칸센은 한도에 안 잘림', () => {
  const many = parseList('<table><tbody>' +
    Array.from({ length: 12 }, (_, k) => row((400 + k) + '/0', '線' + k, '列車遅延', '...')).join('') + '</tbody></table>');
  const all = new Map(many.map(l => [l.id, l]));
  const near = new Set([...many.map(l => l.id), '7/0', '8/0']);
  const r = detailIds(near, all);
  assert.equal(r.length, 10);
  assert.ok(r.includes('7/0') && r.includes('8/0'));
  assert.deepEqual(detailIds(new Set(['21/0']), new Map([['21/0', { id: '21/0', status: '平常運転' }]])), []);
});

/* ── 캐시 (trainStore): 가짜 가져오기로 ── */
const NOW = Date.parse('2026-12-25T01:00:00Z');   // 일본 12/25 10:00
const TOKAIDO = '<h1 class="title">東海道新幹線</h1><div id="mdServiceStatus"><dl><dt>列車遅延</dt><dd class="trouble"><p>遅れが出ています。<span>（12月25日 9時50分掲載）</span></p></dd></dl></div>';
const PAGES = { '/diainfo/area/6': KANSAI, '/diainfo/area/4': KANTO, '/diainfo/7/0': TOKAIDO };
const manualTokaido = order => ({ date: '2026-12-25', fromOrder: order, mode: '수동', steps: [], summary: '수동 입력 128분 · 모양: 도카이도 신칸센 Central Japan Railway' });
const yamanote = order => ({ date: '2026-12-25', fromOrder: order, mode: '대중교통', steps: [{ t: 'transit', jline: '山手線', fromLL: [35.69, 139.77] }] });
const negishi = order => ({ date: '2026-12-25', fromOrder: order, mode: '대중교통', steps: [{ t: 'transit', jline: '根岸線', fromLL: [35.45, 139.63] }] });
const settle = () => new Promise(r => setTimeout(r, 0));
function fakeStore(getData, hold) {
  const asked = [];
  const store = trainStore({
    getData, now: () => NOW,
    fetchPage: async p => {
      asked.push(p);
      if (hold && hold.path === p) { hold.onHold(); await hold.gate; }
      if (PAGES[p] == null) throw new Error('운행정보 404');
      return PAGES[p];
    },
  });
  return { store, asked };
}

test('trainStore: 받는 도중 일정이 바뀌면 다시 맞춤 (시작할 때 일정 버전으로 기록)', async () => {
  let cur = { v: 'a', data: { segments: [manualTokaido(2)] } };
  let release, reached;
  const atDetail = new Promise(r => { reached = r; });
  const hold = { path: '/diainfo/7/0', gate: new Promise(r => { release = r; }), onHold: () => reached() };
  const { store } = fakeStore(() => cur, hold);
  const p = store.get();
  await atDetail;   // 신칸센 상세를 받는 중에 일정이 바뀜
  cur = { v: 'b', data: { segments: [yamanote(7)] } };
  release();
  const r = await p;
  assert.deepEqual(r.seg['2026-12-25>7'], [{ i: 0, ids: ['21/0'] }]);
  assert.equal(r.seg['2026-12-25>2'], undefined);
});

test('trainStore: 일정이 바뀌어 새로 탈 노선은 목록 상태로 바로 보이고, 이상 있으면 상세를 다시 받음', async () => {
  let cur = { v: 'a', data: { segments: [yamanote(1)] } };
  const { store, asked } = fakeStore(() => cur);
  const r1 = await store.get();
  assert.equal(r1.lines['22/0'], undefined);
  cur = { v: 'b', data: { segments: [yamanote(1), negishi(2)] } };
  const r2 = await store.get();
  assert.deepEqual(r2.seg['2026-12-25>2'], [{ i: 0, ids: ['22/0'] }]);
  assert.equal(r2.lines['22/0'].level, 'delay');
  await settle();   // get()이 스스로 시작한 갱신이 끝날 때까지
  assert.ok(asked.includes('/diainfo/22/0'));
});

test('trainStore: 오늘 신칸센이 새로 들어오면 상세를 받아 둠', async () => {
  let cur = { v: 'a', data: { segments: [yamanote(1)] } };
  const { store } = fakeStore(() => cur);
  await store.get();
  cur = { v: 'b', data: { segments: [yamanote(1), manualTokaido(2)] } };
  await store.get();
  await settle();
  const r = await store.get();
  assert.equal(r.lines['7/0'].level, 'delay');
  assert.equal(r.lines['7/0'].posted, '12月25日 9時50分掲載');
});

/* ── 파서 견고성 ── */
test('parseList: 행(tr)에 속성이 붙어도 읽음', () => {
  const html = '<table><tbody><tr class="trouble"><td><a href="/diainfo/321/0">大阪メトロ御堂筋線</a></td><td>運転見合わせ</td><td>10:02頃...</td></tr>' +
    '<tr data-x="1"><td><a href="/diainfo/21/0">山手線</a></td><td>平常運転</td><td>事故・遅延情報はありません</td></tr></tbody></table>';
  assert.deepEqual(parseList(html).map(l => [l.id, l.status]), [['321/0', '運転見合わせ'], ['21/0', '平常運転']]);
});

test('text: 범위 밖 숫자 엔티티는 그대로 둠 (오류로 갱신 전체가 실패하지 않게)', () => {
  assert.equal(text('a&#99999999;b&#x110000;c'), 'a&#99999999;b&#x110000;c');
  assert.equal(text('&#x41;&#66;'), 'AB');
});
