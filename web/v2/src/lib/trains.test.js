import test from 'node:test';
import assert from 'node:assert/strict';
import { segTrains, wantsTrains, translateUrl, TRAIN_STALE_MS } from './trains.js';

const AT = Date.parse('2026-12-25T02:00:00Z');
const info = {
  at: AT,
  lines: {
    '321/0': { id: '321/0', name: '大阪メトロ御堂筋線', status: '列車遅延', level: 'delay', ko: '지연', text: '混雑の影響で遅れが出ています。', posted: '12月25日 10時58分掲載', url: 'u1' },
    '300/0': { id: '300/0', name: '京阪本線・中之島線', status: '運転見合わせ', level: 'stop', ko: '운행 중지', text: '人身事故の影響で…', posted: '', url: 'u2' },
    '7/0': { id: '7/0', name: '東海道新幹線', status: '平常運転', level: 'ok', ko: '정상', text: '', posted: '', url: 'u3' },
    '340/0': { id: '340/0', name: '南海空港線', status: '運転計画', level: 'info', ko: '운행 계획', text: '工事のため…', posted: '', url: 'u4' },
  },
  seg: {
    '2026-12-25>4': [{ i: 1, ids: ['321/0'] }, { i: 2, ids: ['300/0'] }],
    '2026-12-25>3': [{ i: -1, ids: ['340/0'] }],
    '2026-12-28>2': [{ i: -1, ids: ['7/0'] }],
  },
};
const seg4 = {
  date: '2026-12-25', fromOrder: 4, mode: '대중교통',
  steps: [{ t: 'walk' }, { t: 'transit', line: '미도스지선', color: '#dd2f18' }, { t: 'transit', line: '게이한 본선', color: '#ed3c2d' }],
};

test('segTrains: 이상 있는 노선만, 심한 순서, 단계의 한국어 노선 이름·색', () => {
  const r = segTrains(info, seg4, AT + 60000);
  assert.deepEqual(r.map(x => [x.id, x.line, x.color, x.ko]), [
    ['300/0', '게이한 본선', '#ed3c2d', '운행 중지'],
    ['321/0', '미도스지선', '#dd2f18', '지연'],
  ]);
});

test('segTrains: 수동 구간은 일본어 이름, 정상은 안 보임', () => {
  assert.deepEqual(segTrains(info, { date: '2026-12-25', fromOrder: 3, steps: [] }, AT).map(x => x.line), ['南海空港線']);
  assert.deepEqual(segTrains(info, { date: '2026-12-28', fromOrder: 2, steps: [] }, AT), []);
});

test('segTrains: 받은 기기 시각(got)·서버에서 지난 시간(age) 기준으로 오래됐는지 (기기 시계·미리보기와 무관)', () => {
  const preview = Object.assign({}, info, { at: AT - 4 * 864e5, got: AT, age: 2 * 60000 });
  assert.equal(segTrains(preview, seg4, AT + 60000).length, 2);
  assert.deepEqual(segTrains(preview, seg4, AT + TRAIN_STALE_MS - 2 * 60000 + 1), []);
});

test('segTrains: 오래된 정보·없는 정보는 안 보임', () => {
  assert.deepEqual(segTrains(info, seg4, AT + TRAIN_STALE_MS + 1), []);
  assert.deepEqual(segTrains(null, seg4, AT), []);
  assert.deepEqual(segTrains(info, { date: '2026-12-26', fromOrder: 1 }, AT), []);
});

test('wantsTrains: 그날 대중교통·수동 구간이 있을 때만 (택시로 바꾼 곳 빼고)', () => {
  const v = { segments: [
    { date: '2026-12-25', mode: '도보' },
    { date: '2026-12-26', mode: '대중교통', taxi: { on: true } },
    { date: '2026-12-27', mode: '대중교통' },
  ] };
  assert.equal(wantsTrains(v, '2026-12-25'), false);
  assert.equal(wantsTrains(v, '2026-12-26'), false);
  assert.equal(wantsTrains(v, '2026-12-27'), true);
  assert.equal(wantsTrains(null, '2026-12-27'), false);
});

test('translateUrl: 일→한 구글 번역', () => {
  assert.equal(translateUrl('遅れ'), 'https://translate.google.com/?sl=ja&tl=ko&op=translate&text=%E9%81%85%E3%82%8C');
});
