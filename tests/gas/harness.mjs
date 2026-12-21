// Apps Script 파일(루트 .js)의 순수 함수를 node에서 시험하는 틀
//  vm 컨텍스트 하나에 Config.js와 주어진 파일을 차례로 실행. 최상위 function 선언만 바깥(ctx)에서 보임
import vm from 'node:vm';
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url);

export function loadGas(files) {
  const ctx = { Maps: { DirectionFinder: { Mode: {} } }, console };
  vm.createContext(ctx);
  ['Config.js'].concat(files).forEach(f => {
    vm.runInContext(fs.readFileSync(new URL(f, ROOT), 'utf8'), ctx, { filename: f });
  });
  return ctx;
}
