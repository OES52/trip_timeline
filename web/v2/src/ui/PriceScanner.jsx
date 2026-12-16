// 가격표·영수증 숫자 스캐너 (tesseract.js 지연 로드): 카메라/앨범 사진 → 전처리 → 엔화 후보 즉시 추출
import { useEffect, useRef, useState } from 'preact/hooks';
import { view, ocrOpen, openDialog, showToast } from '../data/store.js';
import { canRecord } from '../data/records.js';
import { parseYenCandidates } from '../lib/priceOcr.js';
import { YEN, WON, convertMoney } from '../lib/money.js';
import { haptic } from '../lib/fx.js';
import { Sheet } from './Sheet.jsx';
import { Icon } from './Icon.jsx';
import { RollingNum } from './RollingNum.jsx';

// 세션 동안 tesseract 워커를 한 번만 초기화해 재스캔 속도를 높임
let workerPromise = null;
let progressCb = null;

async function getOcrWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const w = await createWorker('eng', 1, {
        logger: m => {
          if (progressCb && m && typeof m.progress === 'number') {
            progressCb(m);
          }
        },
      });
      await w.setParameters({
        tessedit_char_whitelist: '0123456789,¥￥.$JPYTotalTOTALSubtotalSUBTOTAL:-/ ',
      });
      return w;
    })().catch(err => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

/** 사진을 최대 1280px 그레이스케일 + 자동 대비 보정 캔버스로 변환해 숫자 인식률 향상 */
async function preprocessImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const el = new Image();
      el.onload = () => res(el);
      el.onerror = () => rej(new Error('사진을 읽지 못함'));
      el.src = url;
    });
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);

    const id = ctx.getImageData(0, 0, w, h);
    const d = id.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      hist[lum] += 1;
    }
    const total = w * h;
    let lo = 0, hi = 255, acc = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * 0.04) { lo = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= total * 0.04) { hi = i; break; } }
    const span = Math.max(24, hi - lo);
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let v = ((lum - lo) / span) * 255;
      // 약한 S-커브로 영수증 잉크 대비 강조
      v = v < 128 ? v * 0.85 : Math.min(255, 128 + (v - 128) * 1.15);
      const out = Math.max(0, Math.min(255, Math.round(v)));
      d[i] = out; d[i + 1] = out; d[i + 2] = out;
    }
    ctx.putImageData(id, 0, 0);
    return { canvas, previewUrl: url };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export function PriceScanner() {
  const req = ocrOpen.value;
  const v = view.value;
  const camRef = useRef(null);
  const albumRef = useRef(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [pct, setPct] = useState(0);
  const [cands, setCands] = useState([]);
  const [picked, setPicked] = useState(0);
  const [taxFree, setTaxFree] = useState(false);
  const [rawText, setRawText] = useState('');
  const [err, setErr] = useState('');

  const clearPreview = () => {
    setPreview(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  };

  useEffect(() => {
    if (!req) {
      clearPreview();
      setBusy(false);
      setStatus('');
      setPct(0);
      setCands([]);
      setPicked(0);
      setTaxFree(false);
      setRawText('');
      setErr('');
    }
    return () => { progressCb = null; };
  }, [req]);

  if (!req || !v) return null;

  const close = () => { ocrOpen.value = null; };
  const rate = Number(v.rate) > 0 ? Number(v.rate) : 9;
  const conv = convertMoney(picked, rate, { dir: 'jpy2krw', taxFree, split: 1 });
  const effYen = taxFree ? conv.jpy : picked;

  const runScan = async file => {
    if (!file) return;
    haptic('tap');
    setErr('');
    setCands([]);
    setPicked(0);
    setRawText('');
    setBusy(true);
    setStatus('사진 대비 보정 중');
    setPct(12);
    clearPreview();

    try {
      const { canvas, previewUrl } = await preprocessImage(file);
      setPreview(previewUrl);
      setStatus('OCR 엔진 불러오는 중');
      setPct(24);
      progressCb = m => {
        const p = Math.round((m.progress || 0) * 100);
        if (m.status === 'recognizing text') {
          setStatus('가격 숫자 읽는 중');
          setPct(Math.max(40, Math.min(98, 40 + Math.round(p * 0.58))));
        } else {
          setStatus('OCR 엔진 준비 중');
          setPct(Math.max(24, Math.min(40, 24 + Math.round(p * 0.16))));
        }
      };
      const worker = await getOcrWorker();
      const { data } = await worker.recognize(canvas);
      progressCb = null;
      const text = (data && data.text) || '';
      setRawText(text.trim());
      const found = parseYenCandidates(text);
      setCands(found);
      if (found.length) {
        setPicked(found[0].amount);
        haptic('stamp');
      } else {
        setErr('가격 숫자를 찾지 못함. 가격표가 크게 나오게 다시 찍거나 아래에 직접 입력');
      }
      setPct(100);
    } catch (e) {
      progressCb = null;
      haptic('error');
      setErr((e && e.message) || '스캔 중 오류가 남. 온라인 상태에서 처음 1회 엔진을 받은 뒤 오프라인에서도 쓸 수 있음');
    } finally {
      setBusy(false);
      setStatus('');
    }
  };

  const onFile = e => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (f) runScan(f);
  };

  const applyPick = () => {
    if (!(effYen > 0)) return;
    haptic('tap');
    const cb = req.onPick;
    const tKey = req.targetKey;
    close();
    if (typeof cb === 'function') {
      cb(effYen);
    } else if (tKey && canRecord()) {
      openDialog({ kind: 'spend', key: tKey, prefillYen: effYen });
    }
  };

  const copyResult = async () => {
    if (!(effYen > 0)) return;
    haptic('tap');
    try {
      await navigator.clipboard.writeText(YEN(effYen) + ' (≈ ' + WON(conv.krw) + ')');
      showToast('스캔 금액 복사함');
    } catch (e) {
      showToast('복사 못 함');
    }
  };

  return (
    <Sheet title="가격표·영수증 스캐너" onClose={close}>
      <div class="ocr">
        <p class="sheet-lead">가격표나 영수증 숫자를 찍으면 엔화를 읽어 바로 원화 환산·지출 입력까지 연결함</p>

        <input ref={camRef} type="file" accept="image/*" capture="environment" class="sr" onChange={onFile} />
        <input ref={albumRef} type="file" accept="image/*" class="sr" onChange={onFile} />

        <div class="ocr-pickers">
          <button type="button" class="btn btn-exit" disabled={busy} onClick={() => camRef.current && camRef.current.click()}>
            <Icon name="camera" />카메라로 찍기
          </button>
          <button type="button" class="btn btn-plate" disabled={busy} onClick={() => albumRef.current && albumRef.current.click()}>
            <Icon name="scan" />앨범에서 고르기
          </button>
        </div>

        {preview && (
          <div class={'ocr-preview' + (busy ? ' is-scanning' : '')}>
            <img src={preview} alt="스캔한 가격표 사진" />
            {busy && <i class="ocr-laser" aria-hidden="true" />}
          </div>
        )}

        {busy && (
          <div class="ocr-prog" role="status">
            <div class="ocr-prog-top">
              <span>{status || '분석 중'}</span>
              <b class="num">{pct}%</b>
            </div>
            <div class="off-bar"><i style={{ width: pct + '%' }} /></div>
          </div>
        )}

        {err && <p class="ocr-err" role="alert">{err}</p>}

        {cands.length > 0 && (
          <div class="ocr-cands">
            <p class="ocr-h">찾은 엔화 후보 (눌러서 선택)</p>
            <div class="ocr-chips" role="group" aria-label="인식된 금액 후보">
              {cands.map(c => (
                <button type="button" key={c.amount} class="chip" aria-pressed={picked === c.amount}
                  onClick={() => { haptic('tap'); setPicked(c.amount); }}>
                  <b class="num">{YEN(c.amount)}</b>
                  <small>{c.tag}</small>
                </button>
              ))}
            </div>
          </div>
        )}

        {(picked > 0 || preview) && !busy && (
          <div class="ocr-res">
            <div class="ocr-edit">
              <label class="ycalc-field">
                <span class="sr">인식 금액 직접 수정 (엔)</span>
                <input type="text" inputmode="numeric" pattern="[0-9]*" placeholder="엔화 직접 수정"
                  value={picked ? String(picked) : ''}
                  onInput={e => { const d = e.currentTarget.value.replace(/[^\d]/g, ''); setPicked(d ? Number(d) : 0); }} />
              </label>
              <button type="button" class="chip" aria-pressed={taxFree} onClick={() => { haptic('tap'); setTaxFree(x => !x); }}>
                면세 ÷1.1
              </button>
            </div>

            {picked > 0 && (
              <div class="ycalc-out" role="status">
                <p class="ycalc-res">
                  <b class="num"><RollingNum value={conv.krw} prefix="₩" /></b>
                  <span class="num"><RollingNum value={effYen} prefix="¥" /> · ¥1 = ₩{rate}</span>
                </p>
                {taxFree && conv.saved > 0 && (
                  <p class="ycalc-save">면세 적용 · {YEN(conv.saved)} 절약</p>
                )}
              </div>
            )}

            {picked > 0 && (
              <div class="ocr-acts">
                {(typeof req.onPick === 'function' || (req.targetKey && canRecord())) && (
                  <button type="button" class="btn btn-exit" onClick={applyPick}>
                    <Icon name="check" />
                    {typeof req.onPick === 'function' ? YEN(effYen) + ' 적용하기' : YEN(effYen) + ' 지출 기록'}
                  </button>
                )}
                <button type="button" class="btn btn-plate" onClick={copyResult}>
                  <Icon name="copy" />복사
                </button>
              </div>
            )}
          </div>
        )}

        {rawText && !busy && (
          <details class="ocr-raw">
            <summary>인식된 원문 보기</summary>
            <pre class="mono">{rawText}</pre>
          </details>
        )}
      </div>
    </Sheet>
  );
}
