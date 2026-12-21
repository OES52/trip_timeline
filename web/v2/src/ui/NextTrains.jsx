// 지금 기준 다음 대중교통 차량 목록 ("4분 뒤 · 14:52", "12분 뒤 · 15:00" …)
//  오늘 화면(NextUp)과 일정 화면(대중교통 이동 줄 펼침)에서 함께 씀
import { useEffect, useState } from 'preact/hooks';
import { nowMs } from '../data/store.js';
import { pos } from '../data/location.js';
import { fetchDepartures } from '../data/api.js';
import { fmtDur } from '../lib/time.js';
import { lineColor, onColor } from '../lib/colors.js';
import { Icon } from './Icon.jsx';
import { vehicleIcon } from './icons.js';

export function NextTrains({ date, order, useGps }) {
  const [st, setSt] = useState({ busy: false, data: null, loadedAt: 0, err: '' });

  useEffect(() => {
    setSt({ busy: false, data: null, loadedAt: 0, err: '' });
  }, [date, order]);

  const load = async fresh => {
    setSt(prev => ({ ...prev, busy: true, err: '' }));
    try {
      const coords = useGps && pos.value ? { lat: pos.value.lat, lng: pos.value.lng } : null;
      const data = await fetchDepartures(date, order, coords, fresh);
      setSt({ busy: false, data, loadedAt: nowMs.value, err: '' });
    } catch (e) {
      const raw = String((e && e.message) || e || '조회 실패');
      const msg = /nextDepartures/.test(raw)
        ? 'Apps Script 업데이트(clasp push) 후 사용할 수 있음'
        : raw;
      setSt(prev => ({ ...prev, busy: false, err: msg }));
    }
  };

  if (!st.data && !st.err) {
    return (
      <div class="nt">
        <button type="button" class="btn btn-plate btn-sm" disabled={st.busy} onClick={() => load(false)}>
          <Icon name={st.busy ? 'hourglass' : 'train'} />
          {st.busy ? '차량 시각 찾는 중…' : '차량 시각 보기'}
        </button>
      </div>
    );
  }

  // 서버 응답 시각(data.at) + 조회 뒤 흐른 시간을 써서 기기 시계 오차나 ?now= 미리보기에도 정확히 카운트다운
  const curMs = st.data ? (st.data.at || Date.now()) + Math.max(0, nowMs.value - st.loadedAt) : nowMs.value;
  const items = st.data && Array.isArray(st.data.items) ? st.data.items : [];
  const srcText = st.data
    ? (st.data.origin === 'gps' ? '내 위치 기준' : '출발지 기준') + (st.data.toVia ? ' · ' + st.data.toVia + ' 방면' : '') + ' · 시간표'
    : '';

  return (
    <div class="nt is-open" aria-live="polite">
      <div class="nt-top">
        <span class="nt-title">다음 차량{srcText && <small> · {srcText}</small>}</span>
        <button type="button" class="nt-ref" disabled={st.busy} onClick={() => load(true)} aria-label="다음 차량 새로고침" data-tip="새로고침" data-tip-end>
          <Icon name={st.busy ? 'hourglass' : 'reload'} />
        </button>
      </div>
      {st.err && <p class="nt-msg note-late">{st.err}</p>}
      {!st.err && items.length === 0 && (
        <p class="nt-msg">지금 시간대에 조회되는 차량이 없음 (운행 종료·심야 또는 도보 구간)</p>
      )}
      {items.length > 0 && (
        <ul class="nt-list">
          {items.map((it, i) => {
            const inMin = Math.round((it.depMs - curMs) / 60000);
            const leaveIn = Math.round((it.depMs - (it.walkMin || 0) * 60000 - curMs) / 60000);
            const col = it.color || lineColor(it.line + ' ' + (it.full || '')) || '';
            const tight = it.walkMin > 0 && leaveIn < 0 && inMin >= 0;
            const gone = inMin < 0;
            return (
              <li key={i} class={'nt-row' + (gone ? ' is-gone' : '')}>
                <span class="nt-when">
                  <b class={'nt-in num' + (tight ? ' note-late' : '')}>
                    {gone ? '출발함' : inMin === 0 ? '곧 출발' : fmtDur(inMin) + ' 뒤'}
                  </b>
                  <span class="nt-dep num">{it.dep}</span>
                </span>
                <span class="nt-body">
                  <span class="nt-line">
                    <Icon name={vehicleIcon(it.vehicle, it.line)} />
                    <span class="line" style={col ? { '--lc': col, '--lt': onColor(col) } : undefined}>{it.line}</span>
                    {it.head && <span class="nt-head">{it.head} 방면</span>}
                  </span>
                  <span class="nt-sub">
                    {it.station && <span>{it.station}</span>}
                    {it.walkMin > 0 && (
                      tight
                        ? <em class="note-late"> · 역까지 도보 {it.walkMin}분 (빠듯함)</em>
                        : <span> · 도보 {it.walkMin}분</span>
                    )}
                    {it.arr && <span class="num"> → {it.arr} 도착</span>}
                    {it.transfers > 0 && <span> · 환승 {it.transfers}회</span>}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
