// 프록시(api)와 화면(web/v2)의 지출 키 약속이 서로 맞는지. 이미지 빌드는 각자 폴더만 복사하므로 둘을 같이 읽는 시험은 여기에 둠
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownSpendKey } from '../../api/spend.mjs';
import { mySpend } from '../../web/v2/src/lib/mySpend.js';

const users = [{ id: 'A', canEdit: true }, { id: 'B' }];

test('서버가 정한 칸에 저장하면 앱에서 그 사람에게만 그 칸으로 보임', () => {
  for (const u of ['A', 'B']) {
    const saved = { [ownSpendKey(users, u, 'd#7')]: { amount: 1 } };
    for (const w of ['A', 'B']) assert.deepEqual(Object.keys(mySpend(saved, users, w)), w === u ? ['d#7'] : []);
  }
});
