// 운행정보 알림 (지연·운행 중지): 오늘 화면 다음 이동, 타임라인 이동 줄
//  노선 배지 + 한국어 상태 + 일본어 원문 + 원문(Yahoo!路線情報)·번역 링크. 정상인 노선·오래된 정보는 안 보임
import { trainInfo } from '../data/trains.js';
import { nowMs } from '../data/store.js';
import { segTrains, translateUrl } from '../lib/trains.js';
import { onColor } from '../lib/colors.js';
import { Icon } from './Icon.jsx';

/**
 * @param live 바뀌면 화면 낭독기가 읽어 줄지 (오늘 화면 다음 이동 한 곳만. 타임라인 줄마다 켜면 같은 지연을 여러 번 읽음)
 */
export function TrainAlerts({ seg, live }) {
  const list = segTrains(trainInfo.value, seg, nowMs.value);
  if (!list.length) return null;
  return (
    <div class="ti-list" role={live ? 'status' : 'group'} aria-label="운행정보">
      {list.map(a => (
        <div class={'ti is-' + a.level} key={a.id}>
          <p class="ti-h">
            <Icon name="warn" />
            <span class="line" style={a.color ? { '--lc': a.color, '--lt': onColor(a.color) } : undefined}>{a.line}</span>
            <b>{a.ko}</b>
            {a.line !== a.name && <span class="ja">{a.name}</span>}
          </p>
          {a.text && <p class="ti-t" lang="ja">{a.text}{a.posted && <span class="ti-p"> ({a.posted})</span>}</p>}
          <p class="ti-a">
            <a class="btn btn-quiet btn-sm" href={a.url} target="_blank" rel="noopener"><Icon name="globe" />원문 보기</a>
            {a.text && <a class="btn btn-quiet btn-sm" href={translateUrl(a.text)} target="_blank" rel="noopener">번역</a>}
          </p>
        </div>
      ))}
    </div>
  );
}
