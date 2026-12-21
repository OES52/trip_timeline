// 현지 쇼핑용 초경량 즉석 엔↔원 계산기 (면세 ÷1.1 + 더치페이)
//  기록>돈 탭(접힌 기본)과 포켓 역무원 퀵 독(펼친 기본)이 같이 씀
import { useState } from 'preact/hooks';
import { ocrOpen } from '../data/store.js';
import { YEN, WON, convertMoney } from '../lib/money.js';
import { haptic } from '../lib/fx.js';
import { Icon } from './Icon.jsx';
import { RollingNum } from './RollingNum.jsx';

export function YenCalc({ rate, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [val, setVal] = useState(0);
  const [dir, setDir] = useState('jpy2krw');
  const [taxFree, setTaxFree] = useState(false);
  const [split, setSplit] = useState(1);

  const effRate = Number(rate) > 0 ? Number(rate) : 9;
  const res = convertMoney(val, effRate, { dir, taxFree, split });
  const steps = dir === 'jpy2krw' ? [100, 500, 1000, 5000] : [1000, 5000, 10000, 50000];
  const add = n => { haptic('tap'); setVal(v => v + n); };

  return (
    <section class={'ycalc' + (open ? ' is-open' : '')} aria-label="엔화 원화 즉석 환율 계산기">
      <button type="button" class="ycalc-head" aria-expanded={open} onClick={() => { haptic('tap'); setOpen(o => !o); }}>
        <Icon name="calc" />
        <span><b>즉석 환율 계산기</b><small class="mono">¥1 = ₩{effRate}</small></span>
        <Icon name="down" class="ycalc-caret" />
      </button>
      {open && (
        <div class="ycalc-body">
          <div class="ycalc-inrow">
            <button type="button" class="ycalc-dir mono" onClick={() => { haptic('tap'); setDir(d => (d === 'jpy2krw' ? 'krw2jpy' : 'jpy2krw')); setVal(0); }}
              aria-label="환산 방향 바꾸기">
              {dir === 'jpy2krw' ? '¥ → ₩' : '₩ → ¥'}
            </button>
            <label class="ycalc-field">
              <span class="flabel">{dir === 'jpy2krw' ? '엔화 금액' : '원화 금액'}</span>
              <input type="text" inputmode="numeric" pattern="[0-9]*" placeholder={dir === 'jpy2krw' ? '예: 1500' : '예: 20000'}
                value={val ? String(val) : ''}
                onInput={e => { const d = e.currentTarget.value.replace(/[^\d]/g, ''); setVal(d ? Number(d) : 0); }} />
            </label>
            <button type="button" class="ycalc-scan" onClick={() => {
              haptic('tap');
              ocrOpen.value = { onPick: yen => { setDir('jpy2krw'); setVal(yen); setOpen(true); } };
            }} aria-label="가격표·영수증 숫자를 카메라로 스캔" data-tip="카메라로 스캔" data-tip-end>
              <Icon name="scan" />
            </button>
            {val > 0 && (
              <button type="button" class="ycalc-clr" onClick={() => { haptic('tap'); setVal(0); }} aria-label="금액 지우기" data-tip="금액 지우기" data-tip-end>
                <Icon name="close" />
              </button>
            )}
          </div>

          <div class="ycalc-chips">
            {steps.map(n => (
              <button type="button" key={n} class="chip" onClick={() => add(n)}>
                +{dir === 'jpy2krw' ? n.toLocaleString('en-US') : (n / 1000) + '천'}
              </button>
            ))}
          </div>

          <div class="ycalc-opts">
            <button type="button" class="chip" aria-pressed={taxFree} onClick={() => { haptic('tap'); setTaxFree(x => !x); }}>
              면세 10% (÷1.1)
            </button>
            {[1, 2, 3, 4].map(n => (
              <button type="button" key={n} class="chip" aria-pressed={split === n} onClick={() => { haptic('tap'); setSplit(n); }}>
                {n === 1 ? '1인' : '÷' + n}
              </button>
            ))}
          </div>

          <div class="ycalc-out" role="status">
            <p class="ycalc-res">
              <b class="num">
                <RollingNum
                  value={dir === 'jpy2krw' ? (split > 1 ? res.perKrw : res.krw) : (split > 1 ? res.perJpy : res.jpy)}
                  prefix={dir === 'jpy2krw' ? '₩' : '¥'} />
              </b>
              <span class="num">
                {split > 1
                  ? '1인당 (' + (dir === 'jpy2krw' ? YEN(res.perJpy) : WON(res.perKrw)) + ')'
                  : (dir === 'jpy2krw' ? YEN(res.jpy) : WON(res.krw))}
              </span>
            </p>
            {taxFree && res.saved > 0 && (
              <p class="ycalc-save">면세 적용 · {dir === 'jpy2krw' ? YEN(res.saved) : WON(res.saved)} 절약</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
