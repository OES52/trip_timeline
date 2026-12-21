// 가격표·영수증 숫자 & 일본어 가로·세로 메뉴판 풀 OCR 스캐너 (tesseract.js eng / jpn / jpn_vert 지연 로드)
import { useEffect, useRef, useState } from 'preact/hooks';
import { view, ocrOpen, openDialog, showToast } from '../data/store.js';
import { canRecord } from '../data/records.js';
import { parseYenCandidates } from '../lib/priceOcr.js';
import { parseMenuText } from '../lib/menuDict.js';
import { YEN, WON, convertMoney } from '../lib/money.js';
import { haptic, speakJa } from '../lib/fx.js';
import { Sheet } from './Sheet.jsx';
import { Icon } from './Icon.jsx';
import { RollingNum } from './RollingNum.jsx';

const MODES = [
  { id: 'price', label: '가격·영수증', hint: '빠른 숫자 인식 (약 4MB)' },
  { id: 'menu-h', label: '메뉴 가로', hint: '일본어 가로 메뉴판 + 음식 해설 (jpn)' },
  { id: 'menu-v', label: '메뉴 세로', hint: '이자카야 세로 메뉴판 + 음식 해설 (jpn_vert)' },
];

// 모드별 tesseract 워커를 세션 동안 캐시해 재스캔 속도 향상
const workerCache = {};
let progressCb = null;

async function getOcrWorker(mode) {
  if (!workerCache[mode]) {
    workerCache[mode] = (async () => {
      const { createWorker } = await import('tesseract.js');
      const lang = mode === 'menu-v' ? 'jpn_vert' : mode === 'menu-h' ? 'jpn' : 'eng';
      const w = await createWorker(lang, 1, {
        logger: m => {
          if (progressCb && m && typeof m.progress === 'number') progressCb(m);
        },
      });
      if (mode === 'price') {
        await w.setParameters({
          tessedit_char_whitelist: '0123456789,¥￥.$JPYTotalTOTALSubtotalSUBTOTAL:-/ ',
        });
      } else if (mode === 'menu-v') {
        // PSM 5 = SINGLE_BLOCK_VERT_TEXT (세로쓰기 메뉴판 최적화)
        await w.setParameters({ tessedit_pageseg_mode: '5' });
      }
      return w;
    })().catch(err => {
      delete workerCache[mode];
      throw err;
    });
  }
  return workerCache[mode];
}

/** 사진을 최대 1400px 그레이스케일 + 자동 대비 보정 캔버스로 변환 */
async function preprocessImage(file, isMenu) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const el = new Image();
      el.onload = () => res(el);
      el.onerror = () => rej(new Error('사진을 읽지 못함'));
      el.src = url;
    });
    const maxDim = isMenu ? 1440 : 1280;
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
      // 한자 획이 뭉개지지 않게 메뉴 모드는 살짝 부드러운 대비, 가격표는 강하게
      const lowMul = isMenu ? 0.92 : 0.85;
      const hiMul = isMenu ? 1.08 : 1.15;
      v = v < 128 ? v * lowMul : Math.min(255, 128 + (v - 128) * hiMul);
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
  const lastFileRef = useRef(null);

  const [mode, setMode] = useState('price');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [pct, setPct] = useState(0);
  const [cands, setCands] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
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
      lastFileRef.current = null;
      setBusy(false);
      setStatus('');
      setPct(0);
      setCands([]);
      setMenuItems([]);
      setPicked(0);
      setTaxFree(false);
      setRawText('');
      setErr('');
    } else {
      setMode(req.mode || 'price');
    }
    return () => { progressCb = null; };
  }, [req]);

  if (!req || !v) return null;

  const close = () => { ocrOpen.value = null; };
  const isMenu = mode !== 'price';
  const curModeInfo = MODES.find(m => m.id === mode) || MODES[0];
  const rate = Number(v.rate) > 0 ? Number(v.rate) : 9;
  const conv = convertMoney(picked, rate, { dir: 'jpy2krw', taxFree, split: 1 });
  const effYen = taxFree ? conv.jpy : picked;

  const runScan = async (file, activeMode = mode) => {
    if (!file) return;
    lastFileRef.current = file;
    const menuMode = activeMode !== 'price';
    haptic('tap');
    setErr('');
    setCands([]);
    setMenuItems([]);
    setPicked(0);
    setRawText('');
    setBusy(true);
    setStatus('사진 대비 보정 중');
    setPct(10);
    clearPreview();

    try {
      const { canvas, previewUrl } = await preprocessImage(file, menuMode);
      setPreview(previewUrl);
      setStatus(menuMode ? '일본어 OCR 모델 불러오는 중 (처음 1회 ~10MB)' : 'OCR 엔진 불러오는 중');
      setPct(20);
      progressCb = m => {
        const p = Math.round((m.progress || 0) * 100);
        if (m.status === 'recognizing text') {
          setStatus(activeMode === 'menu-v' ? '세로 메뉴판 일본어 읽는 중' : menuMode ? '일본어 메뉴판 읽는 중' : '가격 숫자 읽는 중');
          setPct(Math.max(45, Math.min(98, 45 + Math.round(p * 0.53))));
        } else {
          setStatus(menuMode ? '일본어 사전 데이터 받는 중 (이후 오프라인 캐시)' : 'OCR 엔진 준비 중');
          setPct(Math.max(20, Math.min(44, 20 + Math.round(p * 0.24))));
        }
      };
      const worker = await getOcrWorker(activeMode);
      const { data } = await worker.recognize(canvas);
      progressCb = null;
      const text = (data && data.text) || '';
      setRawText(text.trim());

      if (menuMode) {
        const parsed = parseMenuText(text);
        setMenuItems(parsed.items);
        setCands(parsed.allPrices);
        if (parsed.allPrices.length) setPicked(parsed.allPrices[0].amount);
        if (parsed.items.length || parsed.allPrices.length) {
          haptic('stamp');
        } else {
          setErr('일본어 메뉴를 읽지 못함. 가로/세로 방향을 바꾸거나 글자가 크게 나오게 다시 찍어보기');
        }
      } else {
        const found = parseYenCandidates(text);
        setCands(found);
        if (found.length) {
          setPicked(found[0].amount);
          haptic('stamp');
        } else {
          setErr('가격 숫자를 찾지 못함. 가격표가 크게 나오게 다시 찍거나 아래에 직접 입력');
        }
      }
      setPct(100);
    } catch (e) {
      progressCb = null;
      haptic('error');
      setErr((e && e.message) || '스캔 중 오류가 남. 온라인 상태에서 처음 1회 모델을 받은 뒤 오프라인에서도 쓸 수 있음');
    } finally {
      setBusy(false);
      setStatus('');
    }
  };

  const switchMode = next => {
    if (next === mode || busy) return;
    haptic('tap');
    setMode(next);
    if (lastFileRef.current) runScan(lastFileRef.current, next);
  };

  const onFile = e => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (f) runScan(f, mode);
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
    <Sheet title="가격·일본어 메뉴 스캐너" onClose={close}>
      <div class="ocr">
        <div class="ocr-modes" role="group" aria-label="스캔 모드">
          {MODES.map(m => (
            <button type="button" key={m.id} aria-pressed={mode === m.id} disabled={busy}
              onClick={() => switchMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        <p class="sheet-lead ocr-hint">{curModeInfo.hint}</p>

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
            <img src={preview} alt="스캔한 사진" />
            {busy && <i class="ocr-laser" aria-hidden="true" />}
          </div>
        )}

        {busy && (
          <div class="ocr-prog" role="status">
            <div class="ocr-prog-top">
              <span>{status || '분석 중'}</span>
              <b class="num">{pct}%</b>
            </div>
            <div class="off-bar"><i style={{ transform: 'scaleX(' + Math.min(1, Math.max(0, pct / 100)) + ')' }} /></div>
          </div>
        )}

        {err && <p class="ocr-err" role="alert">{err}</p>}

        {/* 일본어 메뉴 해설 카드 목록 */}
        {isMenu && menuItems.length > 0 && !busy && (
          <div class="ocr-menus">
            <p class="ocr-h">메뉴 해설 ({menuItems.filter(x => x.matched).length}건 해설 · 총 {menuItems.length}줄)</p>
            <ul class="ocr-menu-list">
              {menuItems.map((it, idx) => (
                <li key={idx} class={'ocr-mcard' + (it.matched ? ' is-hit' : '')}>
                  <div class="ocr-mcard-top">
                    <span class="ocr-mcat">{it.cat}</span>
                    <span class="ocr-mja" lang="ja">{it.ja}</span>
                    {it.price != null && (
                      <button type="button" class="ocr-mprice num" onClick={() => { haptic('tap'); setPicked(it.price); }}
                        aria-label={YEN(it.price) + ' 환산 선택'}>
                        {YEN(it.price)}
                      </button>
                    )}
                  </div>
                  {it.ko && <b class="ocr-mko">{it.ko}</b>}
                  <p class="ocr-mdesc">{it.desc}</p>
                  {it.allergens.length > 0 && (
                    <div class="ocr-maller" aria-label="재료·주의 성분">
                      {it.allergens.map(a => <span key={a}>{a}</span>)}
                    </div>
                  )}
                  <div class="ocr-macts">
                    <button type="button" class="btn btn-plate btn-sm" onClick={() => { haptic('tap'); speakJa(it.orderJa); }}>
                      <Icon name="speaker" />주문 발음
                    </button>
                    <a class="btn btn-quiet btn-sm"
                      href={'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(it.ja + ' 料理')}
                      target="_blank" rel="noopener">
                      <Icon name="out" />음식 사진
                    </a>
                    <a class="btn btn-quiet btn-sm"
                      href={'https://translate.google.com/?sl=ja&tl=ko&text=' + encodeURIComponent(it.ja)}
                      target="_blank" rel="noopener">
                      번역
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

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

        {(picked > 0 || (preview && !isMenu)) && !busy && (
          <div class="ocr-res">
            <div class="ocr-edit">
              <label class="ycalc-field">
                <span class="flabel">금액 (엔, 고칠 수 있음)</span>
                <input type="text" inputmode="numeric" pattern="[0-9]*" placeholder="예: 1200"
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
