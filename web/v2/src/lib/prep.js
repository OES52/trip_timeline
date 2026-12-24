// 지도·사진 미리 받기를 돌리고 멈추는 부분 (무엇을 어디에 저장할지는 data/offline.js)
const AT_ONCE = 4;       // 동시에 받는 수
const TELL_EVERY = 5;    // 이만큼 받을 때마다 화면에 알림

/**
 * 한 번에 하나만 도는 미리 받기
 * @param {(x: {done:number, total:number, fail:number, stop:boolean}|null) => void} show 진행 상황을 화면에 알림. 끝나면 null
 */
export function makePrep(show) {
  let now = null;   // 도는 동안의 진행 상황. 화면에는 복사본을 보내고 멈추기는 여기에 표시함
  const tell = () => show(Object.assign({}, now));
  return {
    busy: () => !!now,
    stop() { if (now) { now.stop = true; tell(); } },
    /**
     * @param list 받을 것 목록을 만드는 함수
     * @param take 하나 받기. 못 받았으면 false
     * @returns { stopped, fail }. 이미 돌고 있으면 null
     */
    async run(list, take) {
      if (now) return null;
      const st = now = { done: 0, total: 0, fail: 0, stop: false };
      try {
        const jobs = await list();
        st.total = jobs.length;
        tell();
        let i = 0;
        const worker = async () => {
          while (i < jobs.length && !st.stop) {
            const j = jobs[i++];
            try { if (!(await take(j))) st.fail++; } catch (e) { st.fail++; }
            st.done++;
            if (st.done % TELL_EVERY === 0 || st.done === st.total) tell();
          }
        };
        await Promise.all(Array.from({ length: AT_ONCE }, worker));
        return { stopped: st.done < st.total, fail: st.fail };
      } finally {
        now = null;
        show(null);
      }
    },
  };
}

/** 브라우저 저장소 하나를 비움. caches.delete로 통째로 지우면 앱이 열려 있는 동안 폰 공간이 안 비어서 하나씩 지움 */
export async function emptyBox(c) {
  await Promise.all((await c.keys()).map(k => c.delete(k)));
}
