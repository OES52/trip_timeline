import test from 'node:test';
import assert from 'node:assert/strict';
import { deadlines, deadlineLines, deadlineCue, isUrgent } from './deadline.js';

const brief = memo => deadlines(memo).map(d => [d.m, d.word]);

test('deadlines: 메모에 실제로 적는 말', () => {
  assert.deepEqual(brief('13시 50분 넘기면 못들어감'), [[830, '입장 마감']]);
  assert.deepEqual(brief('들어가면 다키노야 먼저 (16시 전 마감. 못 먹으면 패스)'), [[960, '마감']]);
  assert.deepEqual(brief('18시 30분 배 / 20분까지 도착'), [[1100, '도착 마감']]);
  assert.deepEqual(brief('19시 15분 예약'), [[1155, '예약']]);
  assert.deepEqual(brief('1200 + 100 / 11:00 오픈, 14시 전 도착 필요'), [[840, '도착 마감']]);
  assert.deepEqual(brief('14시 50분 전에 가야함'), [[890, '도착 마감']]);
  assert.deepEqual(brief('아리마기념 15:40 발주 (나카야마 11R)'), [[940, '발주']]);
  assert.deepEqual(brief('이세탄: 아자리모치 (보통 20시 마감 → 쇼핑 먼저)'), [[1200, '마감']]);
});

test('deadlines: 전부터 알아듣던 말, 시각 순', () => {
  assert.deepEqual(brief('L.O. 19:45, 15시 전까지 입장'), [[900, '입장 마감'], [1185, '주문 마감']]);
  assert.deepEqual(brief('최종 입장 16:30'), [[990, '입장 마감']]);
  assert.deepEqual(brief('17:00까지'), [[1020, '마감']]);
});

test('deadlines: 마감이 아닌 시각은 안 잡음', () => {
  for (const t of [
    '', null, '그냥 메모', '7시 15분 비행기 에어서울', '10시 5분 / 10시 36분', '08시에 루쿠아 예약',
    '고자부네 당일 매표소 선착순 (10:00 첫 배, 대기 길면 패스)', '12시 컵라면 만들기 (표 뽑기)',
    '[노선:신칸센] 07:00 출발 → 신요코하마 09:08 도착. 2인 28,780엔', '이동하면서 긴테쓰 9시1분/9시31분 조정하기',
    '08:30~15:00, 17:00~20:00 (15~17시 브레이크, 면 떨어지면 마감) / 17:00 오픈 줄 서기 / 12/29 연말 휴무 확인 필수',
    '12/24~1/11 판매처는 같은 건물 1층', '6:25에 사무소 여는지 미확인 / 일출 6:51쯤', '1시간 전 도착', '30분 전까지 도착',
    '10:00 예약 오픈', '12:30 출발 비행기', '20분까지 대기', '99:99까지',
  ]) assert.deepEqual(brief(t), [], String(t));
});

test('deadlines: 메모 가운데 그 말이 든 부분만 같이 보여줌', () => {
  assert.equal(deadlines('1200 + 100 / 11:00 오픈, 14시 전 도착 필요')[0].note, '11:00 오픈, 14시 전 도착 필요');
  assert.equal(deadlines('18시 30분 배 / 20분까지 도착')[0].note, '18시 30분 배 / 20분까지 도착');   // 몇 시인지가 앞에 있음
  assert.equal(deadlines('[노선:!버스] 15시 전까지 입장\n줄 길면 패스')[0].note, '15시 전까지 입장');
});

const p = (memo, arrive = '13:20') => ({ memo, arrive });

test('deadlineLines: 도착 예정과 비교해 여유, 못 맞추면 늦음', () => {
  const memo = '13시 50분 넘기면 못들어감';
  const one = (arr, o) => { const [l] = deadlineLines(p(memo), Object.assign({ arr }, o)); return [l.m, l.text, l.late]; };
  assert.deepEqual(one(800), [830, '30분 여유', false]);
  assert.deepEqual(one(830), [830, '여유 없음', false]);
  assert.deepEqual(one(842), [830, '12분 늦음', true]);
  assert.deepEqual(one(805, { done: true }), [830, '25분 전에 도착함', false]);
  assert.deepEqual(one(830, { done: true }), [830, '딱 맞춰 도착함', false]);
  assert.deepEqual(one(840, { done: true }), [830, '10분 늦게 도착함', true]);
  assert.deepEqual(one(800, { past: true }), [830, '', false]);   // 지났는데 도착 기록이 없으면 아는 게 없음
  assert.deepEqual(deadlineLines(p(memo), { arr: null }), []);
});

test('deadlineLines: 밤 장소의 "1시까지"는 다음 날 새벽', () => {
  const [l] = deadlineLines(p('1시까지', '22:00'), { arr: 1320 });
  assert.deepEqual([l.m, l.text], [1500, '3시간 여유']);
});

test('deadlineCue: 지금 있는 곳은 남은 시간, 가는 곳은 도착 예상 기준 여유', () => {
  const taki = p('들어가면 다키노야 먼저 (16시 전 마감)', '15:45');
  const cue = (x, o) => { const c = deadlineCue(x, o); return c && [c.m, c.word, c.text, c.late]; };
  assert.deepEqual(cue(taki, { eta: 945 }), [960, '마감', '15분 여유', false]);
  assert.deepEqual(cue(taki, { eta: 965 }), [960, '마감', '5분 늦음', true]);
  assert.deepEqual(cue(taki, { here: true, now: 950, arrived: true }), [960, '마감', '10분 남음', false]);
  assert.equal(cue(taki, { here: true, now: 960, arrived: true }), null);
  const kihei = p('13시 50분 넘기면 못들어감');
  assert.deepEqual(cue(kihei, { here: true, now: 820, arrived: false }), [830, '입장 마감', '10분 남음', false]);
  assert.equal(cue(kihei, { here: true, now: 820, arrived: true }), null);   // 도착했으면 입장 마감은 끝난 일
  assert.equal(cue(p('메모 없음'), { eta: 800 }), null);
  assert.equal(cue(kihei, { eta: null }), null);
});

test('deadlineLines: 도착 기록이 없으면 지금 시각도 따짐', () => {
  const at = (arr, now) => { const [l] = deadlineLines(p('16시 전 마감', '15:45'), { arr, now }); return [l.text, l.late]; };
  assert.deepEqual(at(945, 900), ['15분 여유', false]);
  assert.deepEqual(at(945, 955), ['5분 여유', false]);   // 15:45에 올 예정인데 벌써 15:55
  assert.deepEqual(at(945, 970), ['', false]);           // 마감이 지났는데 왔는지 모름
  assert.deepEqual(at(965, 900), ['5분 늦음', true]);
  assert.equal(deadlineCue(p('16시 전 마감', '15:45'), { eta: 945, now: 970 }), null);
});

test('isUrgent: 여유가 1시간 이하이거나 늦을 때만 선을 보임', () => {
  const at = (arr, o = {}) => isUrgent(deadlineLines(p('20시 마감', '18:05'), Object.assign({ arr }, o))[0], o.past);
  assert.equal(at(1085), false);                 // 1시간 55분 여유
  assert.equal(at(1139), false);
  assert.equal(at(1140), true);                  // 딱 1시간
  assert.equal(at(1210), true);                  // 늦음
  assert.equal(at(1085, { now: 1150 }), true);   // 아직 도착을 안 적었고 이제 50분 남음
  assert.equal(at(1085, { now: 1210 }), false);  // 마감이 지났는데 왔는지 모름
  assert.equal(at(1190, { done: true }), true);
  assert.equal(at(1190, { done: true, past: true }), false);   // 이미 떠난 곳
});

test('deadlineCue: 카드에도 1시간 이하이거나 늦을 때만', () => {
  const x = p('20시 마감', '18:05');
  assert.equal(deadlineCue(x, { eta: 1085, now: 1000 }), null);
  assert.equal(deadlineCue(x, { eta: 1150, now: 1000 }).text, '50분 여유');
  assert.equal(deadlineCue(x, { here: true, now: 1100, arrived: true }), null);
  assert.equal(deadlineCue(x, { here: true, now: 1140, arrived: true }).text, '1시간 남음');
});
