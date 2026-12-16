"""글꼴을 '자주 쓰는 글자(core)'와 '나머지(ext)' 두 파일로 나눔 → src/fonts/*.woff2 + src/styles/fonts-subset.css
  core: 영문·숫자·기호 + KS X 1001 한글 2,350자(+사이 빈칸 2자 이하는 채움) [+ 전광판용 가나·앱에 쓰인 한자]
  ext : 나머지 전부. CSS에서 unicode-range가 없는 뒤 순위 글꼴이라, core에 없는 글자가 화면에 나올 때만 받음
  서비스 워커는 core만 미리 저장 (vite.config.js) → 오프라인 준비 용량이 줄고, 드문 글자는 처음 볼 때 받아서 저장
쓰기: python -m pip install fonttools brotli && python scripts/subset-fonts.py
"""
import pathlib, re
from fontTools.ttLib import TTFont
from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
NM = ROOT / 'node_modules'
OUT = ROOT / 'src' / 'fonts'
CSS = ROOT / 'src' / 'styles' / 'fonts-subset.css'

FONTS = [
    # (family, weight, source, 출력 이름, 가나·한자 포함?)
    ('LINE Seed KR', 400, NM / '@kfonts/line-seed-sans-kr/LINESeedKR-Rg.woff2', 'LINESeedKR-Rg', False),
    ('LINE Seed KR', 700, NM / '@kfonts/line-seed-sans-kr/LINESeedKR-Bd.woff2', 'LINESeedKR-Bd', False),
    ('Galmuri11', 400, NM / 'galmuri/dist/Galmuri11.woff2', 'Galmuri11', True),
]

BASE = [(0x20, 0x7E), (0xA0, 0xFF), (0x2010, 0x205E), (0x20A9, 0x20A9), (0x20AC, 0x20AC), (0x2190, 0x21FF),
        (0x2460, 0x24FF), (0x25A0, 0x25FF), (0x2600, 0x26FF), (0x3000, 0x303F), (0x3130, 0x318F),
        (0xFF01, 0xFF60), (0xFFE0, 0xFFE6)]


def ks_hangul(gap=2):
    ks = [c for c in range(0xAC00, 0xD7A4) if len(chr(c).encode('euc-kr')) == 2]
    out, s, p = [], ks[0], ks[0]
    for c in ks[1:]:
        if c - p - 1 <= gap:
            p = c
            continue
        out.append((s, p))
        s = p = c
    out.append((s, p))
    return out


def used_kanji():
    found = set()
    for f in (ROOT / 'src').rglob('*'):
        if f.suffix in ('.js', '.jsx') and f.is_file():
            found.update(ord(ch) for ch in re.findall(r'[一-鿿]', f.read_text(encoding='utf-8')))
    return [(c, c) for c in sorted(found)]


def cps_of(ranges):
    return {c for a, b in ranges for c in range(a, b + 1)}


def merge(cps):
    cps = sorted(cps)
    out = []
    for c in cps:
        if out and c == out[-1][1] + 1:
            out[-1][1] = c
        else:
            out.append([c, c])
    return out


def urange(ranges):
    return ', '.join('U+%X' % a if a == b else 'U+%X-%X' % (a, b) for a, b in ranges)


def write(src, cps, dst):
    font = TTFont(src)
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    opts.name_IDs = ['*']
    opts.notdef_outline = True
    sub = subset.Subsetter(opts)
    sub.populate(unicodes=sorted(cps))
    sub.subset(font)
    font.flavor = 'woff2'
    font.save(dst)


css = ['/* 자동 생성: scripts/subset-fonts.py. 직접 고치지 말 것',
       ' *  같은 글꼴을 ext(뒤 순위, 범위 없음) → core(앞 순위, 범위 있음) 순서로 선언: core에 있는 글자는 core만,',
       ' *  없는 글자만 ext를 받음 (브라우저는 나중에 선언된 @font-face부터 찾음) */']
OUT.mkdir(parents=True, exist_ok=True)
for fam, wt, src, name, cjk in FONTS:
    have = set(TTFont(src).getBestCmap().keys())
    ranges = BASE + ks_hangul() + ([(0x3040, 0x30FF), (0x31F0, 0x31FF)] + used_kanji() if cjk else [])
    core = cps_of(ranges) & have
    ext = have - core
    write(src, core, OUT / (name + '-core.woff2'))
    write(src, ext, OUT / (name + '-ext.woff2'))
    print('%-16s core %5d자 %7d B | ext %5d자 %7d B | 원본 %7d B' % (
        name, len(core), (OUT / (name + '-core.woff2')).stat().st_size,
        len(ext), (OUT / (name + '-ext.woff2')).stat().st_size, src.stat().st_size))
    for part, extra in (('ext', ''), ('core', '\n  unicode-range: ' + urange(merge(core)) + ';')):
        css.append('@font-face {\n  font-family: "%s";\n  font-weight: %d;\n  font-display: swap;\n  src: url("../fonts/%s-%s.woff2") format("woff2");%s\n}'
                   % (fam, wt, name, part, extra))
CSS.write_text('\n'.join(css) + '\n', encoding='utf-8')
print('wrote', CSS)
