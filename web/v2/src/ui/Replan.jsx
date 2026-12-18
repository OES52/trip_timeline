// 남은 일정 다시 계산 (도착 기록 기준). 오늘 화면과 일정 화면의 타임라인 위에 붙음
//  - 권함: 마지막 기록이 계획과 REPLAN_MIN분 넘게 어긋남 → 일정 수정 권한이 있는 사용자에게 버튼 (오늘만)
//    뒤 장소의 "예상" 시각은 기록하자마자 화면이 바로 보여 주고(고정 시각에서 흡수), 버튼은 대중교통 시간표까지 서버가 맞춤
//  - 적용 중: 서버가 다시 계산한 시각으로 보이는 중 → 누구에게나 한 줄 (원래 시각은 타임라인에 줄 그어 표시)
//    권한이 있으면 "원래 계획으로"
import { view, tn } from '../data/store.js';
import { editing, canEdit, replanDay, revertReplan, replanKey } from '../data/edit.js';
import { replanCue, replanAnchor, pname, dayPoints } from '../lib/trip.js';
import { fmtHM } from '../lib/time.js';
import { Icon } from './Icon.jsx';

export function ReplanBar({ date }) {
  const v = view.value;
  if (!v) return null;
  const live = v.live ? v.live[date] : null;
  const edit = canEdit();
  const cue = edit && date === tn.value.date ? replanCue(v, date) : null;
  const busy = !!(editing.value && editing.value.key === replanKey(date));
  if (!live && !cue && !busy) return null;
  const lp = live ? dayPoints(v, date).find(p => p.order === live.order) : null;
  const cueName = cue ? pname(v, cue.p) : '';
  const late = cue && cue.delay > 0;
  return (
    <section class={'replan' + (cue ? ' is-cue' : ' is-live')} aria-label="남은 일정 다시 계산">
      {cue && (
        <>
          <p class="replan-t">
            <Icon name="clock" />
            <span>
              <b>{cueName}</b> {cue.dep ? '종료' : '도착'} <span class="num">{cue.at}</span>,{' '}
              <b class={late ? 'note-late' : 'note-ok'}>{live ? '새 계획' : '계획'}보다 {Math.abs(cue.delay)}분 {late ? '늦음' : '빠름'}</b>
            </span>
          </p>
          <p class="replan-s">뒤 일정은 예상 시각으로 표시 중. 다시 계산하면 대중교통 시간표까지 맞춰서 일행 모두에게 보임 (일정 시트는 그대로)</p>
          <button type="button" class="btn btn-plate btn-sm replan-go" disabled={!!editing.value}
            onClick={() => replanDay(date, replanAnchor(v, cue.p), cueName)}>
            <Icon name="reload" />이 시각 기준으로 남은 일정 다시 계산
          </button>
        </>
      )}
      {live && (
        <div class="replan-live">
          <p class="replan-t">
            <Icon name="train" />
            <span>
              실시간 일정 적용 중: <b>{lp ? pname(v, lp) : live.order + '번'}</b>{' '}
              {live.depart ? '종료' : '도착'} <span class="num">{fmtHM(live.depart || live.arrive)}</span> 기준
            </span>
          </p>
          <p class="replan-s">
            {live.by} 계산 <span class="num">{String(live.at || '').slice(11)}</span>, 원래 계획 시각은 줄 그어 표시
          </p>
          {edit && live.errors && live.errors.length > 0 && (
            <p class="replan-s note-late">확인 필요: {live.errors[0]}{live.errors.length > 1 ? ' 외 ' + (live.errors.length - 1) + '건' : ''}</p>
          )}
          {edit && (
            <button type="button" class="btn btn-quiet btn-sm" disabled={!!editing.value} onClick={() => revertReplan(date)}>
              원래 계획으로
            </button>
          )}
        </div>
      )}
      {busy && <p class="adj-busy" role="status"><Icon name="hourglass" />남은 일정 다시 계산 중. 대중교통 시간표 조회라 10~30초 걸림</p>}
    </section>
  );
}
