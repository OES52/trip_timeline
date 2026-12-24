// 시트에서 일정 전체를 새로 받기. 한 번 받는 데 6~7초라 그 사이에 기록이 들어갈 수 있음
//  받기 시작한 뒤에 기록이 끝났으면 그 내용은 기록 전 것일 수 있음 → 버리고 다시 받음

/**
 * @param read  시트에서 받기 (Promise)
 * @param has   지금 쓰고 있는 내용이 있는지. 없으면 늦은 내용이라도 씀
 * @param take  받은 내용을 씀
 * @param wait  여러 번 알림이 와도 모아서 한 번 받게 기다리는 시간(ms)
 * @returns {{ refresh:(reason?:string)=>Promise<void>, soon:(reason?:string)=>void, wrote:(reason?:string)=>void }}
 */
export function createRefresher({ read, has, take, wait = 1500, onError = () => {} }) {
  let inflight = null, timer = null, writes = 0;

  /** 지금 받기. 이미 받는 중이면 그것을 같이 기다림 */
  function refresh(reason) {
    if (inflight) return inflight;
    const at = writes;
    inflight = (async () => {
      try {
        const got = await read(reason);
        if (at === writes || !has()) take(got);
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  /** 조금 뒤 받기 (시트가 바뀌었을 때). 받는 중인 것은 바뀌기 전 내용일 수 있어서 끝난 뒤 새로 받음 */
  function soon(reason) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (inflight) await inflight.catch(() => null);
      refresh(reason).catch(onError);
    }, wait);
  }

  /** 기록이 끝나 쓰고 있는 내용을 직접 고친 뒤에 부름 */
  function wrote(reason) {
    writes++;
    soon(reason);
  }

  return { refresh, soon, wrote };
}
