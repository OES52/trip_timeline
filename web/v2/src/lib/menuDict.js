// 일본어 메뉴판(가로·세로쓰기) OCR 텍스트 정제 + 115+ 현지 음식 사전 해설·알레르기 분석 (순수 로직)
import { normalizeOcrText, parseYenCandidates } from './priceOcr.js';

const CJK_CHAR = '[\u3040-\u30FF\u3400-\u9FFF\u30FC]';
const CJK_GAP_RE = new RegExp('(' + CJK_CHAR + ')\\s+(?=' + CJK_CHAR + ')', 'g');
const KANA_BAR_RE = /([\u30A0-\u30FF\u3040-\u309F])\s*[|｜丨│┃]\s*(?=[\u30A0-\u30FF\u3040-\u309F])/g;
const HAS_JPN_RE = /[\u3040-\u30FF\u4E00-\u9FFF]/;

/**
 * 일본어 OCR 한 줄 정제:
 *  - 전각 숫자/기호 정규화
 *  - 세로쓰기 장음(ー)이 | / ｜ / 丨 로 잘못 읽힌 경우 복원 (ラ|メン → ラーメン)
 *  - 한자·가나 사이 불필요한 공백 제거 (焼 き 鳥 → 焼き鳥)
 */
export function cleanJpnLine(raw) {
  let s = normalizeOcrText(raw).trim();
  s = s.replace(KANA_BAR_RE, '$1ー');
  // 2회 적용해 3글자 이상 연속 공백까지 완전히 붙임
  s = s.replace(CJK_GAP_RE, '$1').replace(CJK_GAP_RE, '$1');
  return s.replace(/\s{2,}/g, ' ').trim();
}

/** 일본 현지 메뉴·이자카야·간사이/교토 명물·카페·음료·주문표기 사전 */
export const MENU_DICT = [
  // ── 라멘 · 면류 ──
  { ja: '豚骨ラーメン', aliases: ['とんこつラーメン', '豚骨らーめん', 'とんこつ'], ko: '돈코츠 라멘', desc: '돼지 뼈를 진하게 고아낸 뽀얗고 구수한 국물 라멘', cat: '면류', allergens: ['돼지고기', '밀'] },
  { ja: '醤油ラーメン', aliases: ['しょうゆラーメン', '醤油らーめん', '中華そば', '支那そば'], ko: '쇼유(간장) 라멘', desc: '깔끔하고 깊은 감칠맛의 일본 기본 간장 국물 라멘', cat: '면류', allergens: ['밀', '돼지고기'] },
  { ja: '味噌ラーメン', aliases: ['みそラーメン', '味噌らーめん'], ko: '미소(된장) 라멘', desc: '진하고 고소한 일본식 된장 베이스 라멘', cat: '면류', allergens: ['밀', '돼지고기'] },
  { ja: '塩ラーメン', aliases: ['しおラーメン', '塩らーめん'], ko: '시오(소금) 라멘', desc: '맑고 담백하게 깔끔한 소금 육수 라멘', cat: '면류', allergens: ['밀'] },
  { ja: 'つけ麺', aliases: ['つけめん', 'ツケメン'], ko: '츠케멘', desc: '쫄깃한 면을 진한 소스 국물에 찍어 먹는 라멘', cat: '면류', allergens: ['밀', '돼지고기'] },
  { ja: 'まぜそば', aliases: ['油そば', 'あぶらそば'], ko: '마제소바 / 아부라소바', desc: '국물 없이 특제 양념·기름·토핑을 비벼 먹는 면', cat: '면류', allergens: ['밀', '계란'] },
  { ja: '担々麺', aliases: ['担担麺', 'たんたんめん'], ko: '탄탄멘', desc: '고소한 참깨 페이스트와 매콤한 라유가 어우러진 면', cat: '면류', allergens: ['밀', '돼지고기'] },
  { ja: 'ラーメン', aliases: ['らーめん', '拉麺'], ko: '라멘', desc: '일본식 중화 면 요리', cat: '면류', allergens: ['밀'] },
  { ja: 'チャーシュー', aliases: ['焼豚', '叉焼'], ko: '차슈(돼지고기 수육)', desc: '간장 양념에 부드럽게 조린 돼지고기 토핑', cat: '면류', allergens: ['돼지고기'] },
  { ja: '煮玉子', aliases: ['味玉', '味付け玉子', '半熟玉子'], ko: '아지타마(반숙 맛달걀)', desc: '간장 양념에 절인 촉촉한 반숙 달걀 토핑', cat: '면류', allergens: ['계란'] },
  { ja: '替え玉', aliases: ['替玉', 'かえだま'], ko: '카에다마(면 추가)', desc: '남은 라멘 국물에 삶은 면만 추가 주문', cat: '면류', allergens: ['밀'] },
  { ja: 'ざるそば', aliases: ['ざる蕎麦', 'もりそば'], ko: '자루소바(냉메밀)', desc: '차가운 메밀면을 쯔유 장국에 찍어 먹는 요리', cat: '면류', allergens: ['메밀'] },
  { ja: 'きつねうどん', aliases: ['きつね'], ko: '키츠네 우동', desc: '달콤하게 조린 유부가 올라간 오사카 대표 우동', cat: '면류', allergens: ['밀'] },
  { ja: '天ぷらうどん', aliases: ['天ぷらそば', '天そば'], ko: '텐푸라 우동/소바', desc: '바삭한 새우·채소 튀김을 올린 따뜻한 면', cat: '면류', allergens: ['밀', '갑각류'] },
  { ja: 'うどん', aliases: ['饂飩'], ko: '우동', desc: '굵고 쫄깃한 일본식 밀가루 면 요리', cat: '면류', allergens: ['밀'] },
  { ja: 'そば', aliases: ['蕎麦', 'ソバ'], ko: '소바(메밀국수)', desc: '향긋한 메밀면 요리 (따뜻한 온소바/차가운 냉소바)', cat: '면류', allergens: ['메밀'] },
  { ja: '焼きそば', aliases: ['やきそば', 'ヤキソバ'], ko: '야키소바', desc: '달짝지근한 우스터 소스에 볶은 철판 볶음면', cat: '면류', allergens: ['밀', '돼지고기'] },

  // ── 밥 · 돈부리 · 정식 ──
  { ja: 'カツ丼', aliases: ['かつ丼', 'ロースカツ丼'], ko: '카츠동(돈까스 덮밥)', desc: '바삭한 돈까스에 달콤짭짤한 달걀물을 얹은 덮밥', cat: '밥·돈부리', allergens: ['돼지고기', '계란', '밀'] },
  { ja: '牛丼', aliases: ['ぎゅうどん'], ko: '규동(소고기 덮밥)', desc: '얇게 썬 소고기와 양파를 간장 양념에 조린 덮밥', cat: '밥·돈부리', allergens: ['소고기'] },
  { ja: '親子丼', aliases: ['おやこどん'], ko: '오야코동(닭고기 달걀 덮밥)', desc: '부드러운 닭고기와 촉촉한 반숙 달걀 덮밥', cat: '밥·돈부리', allergens: ['닭고기', '계란'] },
  { ja: '天丼', aliases: ['てんどん'], ko: '텐동(튀김 덮밥)', desc: '새우·채소 튀김에 달콤한 간장 소스를 뿌린 덮밥', cat: '밥·돈부리', allergens: ['갑각류', '밀'] },
  { ja: '海鮮丼', aliases: ['かいせんどん'], ko: '카이센동(해산물 덮밥)', desc: '제철 신선한 사시미를 듬뿍 올린 해산물 덮밥', cat: '밥·돈부리', allergens: ['생선', '갑각류'] },
  { ja: 'うな重', aliases: ['うな丼', '鰻重', 'ひつまぶし', 'うなぎ'], ko: '우나주 / 장어덮밥', desc: '숯불에 구워 달콤한 타레를 바른 민물장어 요리', cat: '밥·돈부리', allergens: ['생선'] },
  { ja: 'とんかつ', aliases: ['トンカツ', '豚カツ', 'ロースカツ', 'ヒレカツ'], ko: '돈까스(로스/히레)', desc: '등심(로스) 또는 안심(히레) 바삭한 돼지고기 커틀릿', cat: '밥·돈부리', allergens: ['돼지고기', '밀', '계란'] },
  { ja: 'オムライス', aliases: ['おむらいす'], ko: '오므라이스', desc: '폭신한 일본식 달걀 오믈렛을 얹은 볶음밥', cat: '밥·돈부리', allergens: ['계란', '유제품'] },
  { ja: 'カレー', aliases: ['カレーライス', 'カツカレー'], ko: '일본식 카레', desc: '진하고 부드러운 풍미의 일본 카레라이스', cat: '밥·돈부리', allergens: ['밀'] },
  { ja: 'チャーハン', aliases: ['炒飯', '焼き飯'], ko: '차항(볶음밥)', desc: '고슬고슬하게 볶은 중화풍 달걀·차슈 볶음밥', cat: '밥·돈부리', allergens: ['계란', '돼지고기'] },
  { ja: 'お茶漬け', aliases: ['茶漬け'], ko: '오차즈케', desc: '밥에 따뜻한 녹차/육수와 명란·연어 등을 얹어 먹는 마무리 식사', cat: '밥·돈부리', allergens: [] },
  { ja: 'おにぎり', aliases: ['おむすび'], ko: '오니기리(주먹밥)', desc: '연어·매실·참치마요 등 속재료를 넣은 삼각 주먹밥', cat: '밥·돈부리', allergens: [] },
  { ja: '定食', aliases: ['ていしょく'], ko: '정식(세트 한상)', desc: '메인 요리 + 밥 + 된장국 + 반찬 구성 세트', cat: '밥·돈부리', allergens: [] },
  { ja: 'ハンバーグ', aliases: ['はんばーぐ'], ko: '함바그 스테이크', desc: '육즙 가득한 일본식 다진 고기 스테이크', cat: '밥·돈부리', allergens: ['소고기', '돼지고기', '계란'] },

  // ── 스시 · 회 · 해산물 ──
  { ja: '刺身', aliases: ['お造り', 'お刺身', '造り', '盛り合わせ'], ko: '사시미(모둠 회)', desc: '신선한 제철 생선회 (盛り合わせ는 모둠)', cat: '스시·해산물', allergens: ['생선'] },
  { ja: '大トロ', aliases: ['中トロ', 'トロ'], ko: '참치 뱃살(오토로/주토로)', desc: '입에서 살살 녹는 최고급 기름진 참치 뱃살', cat: '스시·해산물', allergens: ['생선'] },
  { ja: 'マグロ', aliases: ['まぐろ', '鮪', '赤身'], ko: '마구로(참치)', desc: '담백하고 고소한 일본 스시 대표 참치', cat: '스시·해산물', allergens: ['생선'] },
  { ja: 'サーモン', aliases: ['さーもん', '鮭'], ko: '연어', desc: '부드럽고 고소한 생연어 스시/사시미', cat: '스시·해산물', allergens: ['생선'] },
  { ja: '海老', aliases: ['えび', 'エビ', '甘えび', '車海老'], ko: '새우(에비)', desc: '탱글탱글한 단새우 또는 찐새우', cat: '스시·해산물', allergens: ['갑각류'] },
  { ja: 'いくら', aliases: ['イクラ'], ko: '이쿠라(연어알)', desc: '톡톡 터지는 간장 절임 연어알', cat: '스시·해산물', allergens: ['생선'] },
  { ja: 'うに', aliases: ['ウニ', '雲丹'], ko: '우니(성게알)', desc: '진하고 크리미한 바다 풍미의 성게알', cat: '스시·해산물', allergens: ['갑각류'] },
  { ja: 'ほたて', aliases: ['ホタテ', '帆立'], ko: '호타테(가리비 관자)', desc: '달큰하고 부드러운 가리비 관자', cat: '스시·해산물', allergens: ['갑각류'] },
  { ja: 'いか', aliases: ['イカ', '烏賊'], ko: '이카(오징어)', desc: '쫄깃하고 달콤한 오징어 회/구이', cat: '스시·해산물', allergens: ['생선'] },
  { ja: 'たこ', aliases: ['タコ', '蛸'], ko: '타코(문어)', desc: '탱글한 식감의 삶은 문어', cat: '스시·해산물', allergens: ['생선'] },
  { ja: '穴子', aliases: ['あなご', 'アナゴ'], ko: '아나고(붕장어)', desc: '부드럽게 조려 달콤한 소스를 바른 바다장어', cat: '스시·해산물', allergens: ['생선'] },
  { ja: '鯛', aliases: ['たい', '真鯛'], ko: '도미(타이)', desc: '은은한 단맛과 찰진 식감의 흰살 생선', cat: '스시·해산물', allergens: ['생선'] },
  { ja: 'さば', aliases: ['サバ', '鯖', 'しめ鯖'], ko: '고등어(시메사바)', desc: '식초에 살짝 절이거나 구운 고소한 고등어', cat: '스시·해산물', allergens: ['생선'] },
  { ja: '寿司', aliases: ['すし', '鮨', 'にぎり', '握り'], ko: '스시(초밥)', desc: '초밥 (握り는 손으로 쥔 니기리 초밥)', cat: '스시·해산물', allergens: ['생선'] },

  // ── 이자카야 · 야키토리 · 야키니쿠 ──
  { ja: '焼き鳥', aliases: ['やきとり', '焼鳥'], ko: '야키토리(닭꼬치)', desc: '숯불에 구워 소금(塩) 또는 양념(タレ)으로 먹는 닭꼬치', cat: '이자카야·구이', allergens: ['닭고기'] },
  { ja: 'ねぎま', aliases: ['ネギマ', 'ねぎ間'], ko: '네기마(대파 닭꼬치)', desc: '닭다리살과 달큰한 대파를 번갈아 끼운 대표 꼬치', cat: '이자카야·구이', allergens: ['닭고기'] },
  { ja: 'つくね', aliases: ['ツクネ'], ko: '츠쿠네(닭 완자 꼬치)', desc: '다진 닭고기 완자 꼬치 (노른자 찍어 먹으면 별미)', cat: '이자카야·구이', allergens: ['닭고기', '계란'] },
  { ja: 'もも', aliases: ['モモ', '鶏もも'], ko: '모모(닭다리살)', desc: '육즙 많고 부드러운 닭다리 정육 꼬치', cat: '이자카야·구이', allergens: ['닭고기'] },
  { ja: 'かわ', aliases: ['皮', '鶏皮', 'とり皮'], ko: '카와(닭껍질 꼬치)', desc: '겉은 바삭하고 속은 쫄깃고소한 닭껍질 구이', cat: '이자카야·구이', allergens: ['닭고기'] },
  { ja: '砂肝', aliases: ['ずり', 'すなぎも'], ko: '스나기모(닭똥집)', desc: '오독오독 씹는 맛이 일품인 닭 근위 꼬치', cat: '이자카야·구이', allergens: ['닭고기'] },
  { ja: 'ぼんじり', aliases: ['ボンジリ'], ko: '본지리(닭꼬리살)', desc: '기름지고 고소한 풍미가 강한 인기 특수부위', cat: '이자카야·구이', allergens: ['닭고기'] },
  { ja: 'レバー', aliases: ['ればー'], ko: '레바(간 꼬치)', desc: '크리미하고 진한 풍미의 닭/돼지 간 구이', cat: '이자카야·구이', allergens: ['닭고기'] },
  { ja: '手羽先', aliases: ['てばさき'], ko: '테바사키(닭날개 구이/튀김)', desc: '짭조름하고 바삭한 맥주 도둑 닭날개', cat: '이자카야·구이', allergens: ['닭고기'] },
  { ja: '唐揚げ', aliases: ['からあげ', 'から揚げ', '鶏唐'], ko: '가라아게(일본식 닭튀김)', desc: '간장·생강 밑간을 해 바삭하게 튀긴 순살 치킨', cat: '이자카야·구이', allergens: ['닭고기', '밀'] },
  { ja: '餃子', aliases: ['ぎょうざ', 'ギョーザ', '焼餃子'], ko: '교자(군만두)', desc: '한쪽 면을 바삭하게 구워낸 일본식 군만두', cat: '이자카야·구이', allergens: ['돼지고기', '밀'] },
  { ja: '枝豆', aliases: ['えだまめ'], ko: '에다마메(삶은 풋콩)', desc: '소금 간을 해 까먹는 이자카야 기본 맥주 안주', cat: '이자카야·구이', allergens: [] },
  { ja: '冷奴', aliases: ['ひややっこ'], ko: '히야얏코(차가운 연두부)', desc: '파·생강·가쓰오부시와 간장을 얹은 시원한 생두부', cat: '이자카야·구이', allergens: [] },
  { ja: 'だし巻き', aliases: ['出し巻き', '玉子焼き', '卵焼き'], ko: '다시마키(육수 계란말이)', desc: '가쓰오 육수를 듬뿍 넣어 폭신촉촉하게 만 계란말이', cat: '이자카야·구이', allergens: ['계란'] },
  { ja: 'もつ煮', aliases: ['もつ煮込み', 'モツ煮', 'どて煮'], ko: '모츠니코미(곱창 조림)', desc: '부드러운 곱창과 무를 된장에 푹 끓인 이자카야 인기 안주', cat: '이자카야·구이', allergens: ['돼지고기', '소고기'] },
  { ja: 'おでん', aliases: ['オデン', '御田'], ko: '오뎅(일본식 어묵탕)', desc: '맑은 다시 국물에 무·곤약·달걀·어묵을 푹 익힌 요리', cat: '이자카야·구이', allergens: ['생선', '계란'] },
  { ja: 'ポテトサラダ', aliases: ['ポテサラ'], ko: '포테이토 샐러드', desc: '고소하고 크리미한 이자카야 대표 감자 샐러드', cat: '이자카야·구이', allergens: ['계란'] },
  { ja: 'カルビ', aliases: ['かるび'], ko: '카루비(소갈비살)', desc: '마블링이 풍부하고 고소한 야키니쿠 인기 부위', cat: '이자카야·구이', allergens: ['소고기'] },
  { ja: 'ハラミ', aliases: ['はらみ'], ko: '하라미(안창살)', desc: '육향이 진하고 부드러운 소 안창살', cat: '이자카야·구이', allergens: ['소고기'] },
  { ja: '牛タン', aliases: ['タン塩', '上タン', 'タン'], ko: '규탄(우설 소금구이)', desc: '레몬즙과 곁들이는 쫄깃담백한 소 혀 구이', cat: '이자카야·구이', allergens: ['소고기'] },
  { ja: 'ホルモン', aliases: ['ほるもん'], ko: '호르몬(대창·곱창 구이)', desc: '고소한 기름이 팡 터지는 일본식 내장 구이', cat: '이자카야·구이', allergens: ['소고기', '돼지고기'] },
  { ja: 'すき焼き', aliases: ['すきやき'], ko: '스키야키', desc: '달콤한 간장 소스에 소고기·채소를 자작하게 익혀 날달걀에 찍어 먹는 전골', cat: '이자카야·구이', allergens: ['소고기', '계란'] },
  { ja: 'しゃぶしゃぶ', aliases: ['シャブシャブ'], ko: '샤브샤브', desc: '얇은 고기를 다시마 육수에 살짝 데쳐 폰즈/참깨 소스에 먹는 요리', cat: '이자카야·구이', allergens: ['소고기', '돼지고기'] },
  { ja: '焼肉', aliases: ['やきにく'], ko: '야키니쿠(일본식 고기구이)', desc: '화로에 직접 구워 타레 소스에 찍어 먹는 고기 요리', cat: '이자카야·구이', allergens: ['소고기'] },
  { ja: '天ぷら', aliases: ['てんぷら', '天婦羅'], ko: '텐푸라(일본식 튀김)', desc: '얇고 바삭한 튀김옷의 새우·채소 튀김', cat: '이자카야·구이', allergens: ['갑각류', '밀'] },

  // ── 오사카 · 간사이 명물 ──
  { ja: 'たこ焼き', aliases: ['たこやき', 'タコ焼き', 'タコヤキ'], ko: '타코야키', desc: '문어를 넣고 겉바속촉으로 구워낸 오사카 명물', cat: '간사이 명물', allergens: ['밀', '계란', '생선'] },
  { ja: 'お好み焼き', aliases: ['おこのみやき', 'モダン焼き'], ko: '오코노미야키', desc: '양배추·돼지고기·해산물을 철판에 구워 소스·마요를 뿌린 부침개', cat: '간사이 명물', allergens: ['밀', '계란', '돼지고기'] },
  { ja: '串カツ', aliases: ['串かつ', 'くしかつ', '串揚げ'], ko: '쿠시카츠(꼬치 튀김)', desc: '고기·채소·치즈를 꼬치에 꽂아 튀긴 오사카 신세카이 명물 (소스 두 번 찍기 금지!)', cat: '간사이 명물', allergens: ['밀', '돼지고기'] },
  { ja: 'ねぎ焼き', aliases: ['ネギ焼き'], ko: '네기야키(파 오코노미야키)', desc: '쪽파를 듬뿍 넣고 간장·레몬으로 깔끔하게 먹는 오사카 별미', cat: '간사이 명물', allergens: ['밀', '계란'] },
  { ja: '肉吸い', aliases: ['にくすい'], ko: '니쿠스이(고기 우동국)', desc: '우동 면을 빼고 소고기·두부·반숙을 듬뿍 넣은 오사카 해장 명물', cat: '간사이 명물', allergens: ['소고기'] },
  { ja: 'どて焼き', aliases: ['どてやき'], ko: '도테야키(소힘줄 된장조림)', desc: '소힘줄을 달콤한 백된장에 부드럽게 조린 오사카 술안주', cat: '간사이 명물', allergens: ['소고기'] },
  { ja: '明石焼き', aliases: ['あかしやき'], ko: '아카시야키', desc: '달걀 함량이 높은 폭신한 타코야키를 따뜻한 다시 국물에 적셔 먹는 간사이 별미', cat: '간사이 명물', allergens: ['계란', '밀'] },

  // ── 교토 · 카페 · 디저트 ──
  { ja: '抹茶', aliases: ['まっちゃ', '宇治抹茶'], ko: '말차(우지 말차)', desc: '교토 우지산 진하고 쌉싸름한 고급 녹차 풍미', cat: '카페·디저트', allergens: [] },
  { ja: 'ほうじ茶', aliases: ['焙じ茶'], ko: '호지차(덖은 녹차)', desc: '고소하고 구수하게 로스팅해 카페인이 적은 차', cat: '카페·디저트', allergens: [] },
  { ja: 'わらび餅', aliases: ['わらびもち', '蕨餅'], ko: '와라비모치', desc: '입에서 쫀득하게 녹아내리는 콩고물·흑설탕 떡 디저트', cat: '카페·디저트', allergens: [] },
  { ja: 'みたらし団子', aliases: ['団子', 'だんご'], ko: '당고(경단 꼬치)', desc: '달콤짭짤한 간장 글레이즈(미타라시)를 바른 구운 떡 꼬치', cat: '카페·디저트', allergens: [] },
  { ja: 'たい焼き', aliases: ['たいやき', '鯛焼き'], ko: '타이야키(도미빵)', desc: '팥·커스터드 등이 든 바삭한 일본식 붕어빵', cat: '카페·디저트', allergens: ['밀', '계란'] },
  { ja: 'どら焼き', aliases: ['どらやき'], ko: '도라야키', desc: '폭신한 팬케이크 사이에 달콤한 팥앙금을 끼운 화과자', cat: '카페·디저트', allergens: ['밀', '계란'] },
  { ja: 'ぜんざい', aliases: ['お汁粉', 'しるこ'], ko: '젠자이(단팥죽)', desc: '구운 떡이 들어간 달콤따뜻한 일본식 단팥죽', cat: '카페·디저트', allergens: [] },
  { ja: 'あんみつ', aliases: ['クリームあんみつ'], ko: '안미츠', desc: '한천 젤리·팥·과일·아이스크림에 흑밀을 뿌린 전통 디저트', cat: '카페·디저트', allergens: ['유제품'] },
  { ja: 'かき氷', aliases: ['カキ氷'], ko: '카키고오리(일본식 빙수)', desc: '눈꽃처럼 곱게 간 얼음에 말차·과일 시럽을 올린 빙수', cat: '카페·디저트', allergens: [] },
  { ja: 'パフェ', aliases: ['抹茶パフェ'], ko: '파르페', desc: '아이스크림·과일·생크림·떡을 층층이 쌓은 디저트', cat: '카페·디저트', allergens: ['유제품'] },
  { ja: 'プリン', aliases: ['カスタードプリン'], ko: '푸딩', desc: '쌉쌀한 카라멜 시럽이 어우러진 일본 킷사텐/편의점 스타일 푸딩', cat: '카페·디저트', allergens: ['계란', '유제품'] },
  { ja: 'ソフトクリーム', aliases: ['ソフト'], ko: '소프트아이스크림', desc: '진한 우유 또는 말차 소프트아이스크림', cat: '카페·디저트', allergens: ['유제품'] },
  { ja: 'カフェラテ', aliases: ['ラテ', 'カフェオレ'], ko: '카페라떼', desc: '에스프레소와 부드러운 우유', cat: '카페·디저트', allergens: ['유제품'] },
  { ja: 'コーヒー', aliases: ['珈琲', 'ブレンド', 'ドリップ'], ko: '커피(드립/블렌드)', desc: '일본 킷사텐/카페 기본 원두커피', cat: '카페·디저트', allergens: [] },

  // ── 음료 · 주류 ──
  { ja: '生ビール', aliases: ['生中', '生小', 'ビール'], ko: '나마비루(생맥주)', desc: '시원한 생맥주 (生中=중간잔, 生小=작은잔)', cat: '음료·주류', allergens: ['주류'] },
  { ja: '瓶ビール', aliases: ['びんビール'], ko: '병맥주', desc: '아사히·기린·삿포로 등 병맥주', cat: '음료·주류', allergens: ['주류'] },
  { ja: 'ハイボール', aliases: ['角ハイ', 'メガハイ'], ko: '하이볼', desc: '위스키+탄산수 (メガ는 대용량 메가 사이즈)', cat: '음료·주류', allergens: ['주류'] },
  { ja: 'レモンサワー', aliases: ['生レモンサワー', 'サワー'], ko: '레몬 사와', desc: '상큼한 레몬즙이 들어간 일본식 탄산 칵테일', cat: '음료·주류', allergens: ['주류'] },
  { ja: '梅酒', aliases: ['うめしゅ'], ko: '우메슈(매실주)', desc: '달콤상큼한 일본 매실주 (온더락/소다와리 선택 가능)', cat: '음료·주류', allergens: ['주류'] },
  { ja: '日本酒', aliases: ['地酒', '冷酒', '熱燗', '純米'], ko: '니혼슈(사케)', desc: '일본 전통 청주 (冷酒=차갑게, 熱燗=따뜻하게)', cat: '음료·주류', allergens: ['주류'] },
  { ja: '焼酎', aliases: ['芋焼酎', '麦焼酎'], ko: '쇼추(일본 소주)', desc: '고구마(芋) 또는 보리(麦) 증류주', cat: '음료·주류', allergens: ['주류'] },
  { ja: 'ウーロン茶', aliases: ['烏龍茶'], ko: '우롱차', desc: '느끼함을 잡아주는 깔끔한 무가당 차 (소프트드링크)', cat: '음료·주류', allergens: [] },
  { ja: '緑茶', aliases: ['お茶', '冷茶'], ko: '녹차', desc: '깔끔한 일본 녹차', cat: '음료·주류', allergens: [] },
  { ja: 'カルピス', aliases: ['かるぴす'], ko: '칼피스', desc: '밀키스/요구르트와 비슷한 새콤달콤 음료', cat: '음료·주류', allergens: ['유제품'] },
  { ja: 'コーラ', aliases: ['コカコーラ'], ko: '콜라', desc: '시원한 콜라', cat: '음료·주류', allergens: [] },
  { ja: 'ソフトドリンク', aliases: ['ノンアルコール'], ko: '무알코올/소프트드링크', desc: '술이 들어있지 않은 일반 음료', cat: '음료·주류', allergens: [] },

  // ── 주문 필수 표기 · 옵션 ──
  { ja: '飲み放題', aliases: ['のみほうだい'], ko: '노미호다이(음료 무제한)', desc: '정해진 시간(보통 90~120분) 동안 술·음료 무제한', cat: '주문 표기', allergens: [] },
  { ja: '食べ放題', aliases: ['たべほうだい'], ko: '타베호다이(음식 무한리필)', desc: '정해진 시간 동안 메뉴 무한리필', cat: '주문 표기', allergens: [] },
  { ja: 'お通し', aliases: ['突き出し', '席料'], ko: '오토시(기본안주·자릿세)', desc: '이자카야 착석 시 인당 자동 부과되는 기본 안주 요금(보통 300~500엔)', cat: '주문 표기', allergens: [] },
  { ja: 'おすすめ', aliases: ['お薦め', '名物', '人気'], ko: '가게 추천 / 명물', desc: '사장님 추천 또는 가게 간판 인기 메뉴', cat: '주문 표기', allergens: [] },
  { ja: '限定', aliases: ['数量限定', '期間限定'], ko: '한정 메뉴', desc: '수량 한정 또는 계절 한정 스페셜 메뉴', cat: '주문 표기', allergens: [] },
  { ja: '大盛', aliases: ['大盛り', 'おおもり'], ko: '오오모리(곱빼기)', desc: '밥이나 면 양을 크게 추가', cat: '주문 표기', allergens: [] },
  { ja: '並盛', aliases: ['並', '普通'], ko: '나미모리(보통 사이즈)', desc: '기본 정량 사이즈', cat: '주문 표기', allergens: [] },
  { ja: '特盛', aliases: ['メガ', '特大'], ko: '토쿠모리(특대 사이즈)', desc: '곱빼기보다 더 큰 초대형 사이즈', cat: '주문 표기', allergens: [] },
  { ja: '税込', aliases: ['税込み', '内税'], ko: '세금 포함가', desc: '소비세(10%)가 이미 포함된 최종 결제 금액', cat: '주문 표기', allergens: [] },
  { ja: '税抜', aliases: ['税別', '本体'], ko: '세금 별도가', desc: '표시 가격에 소비세 10%(포장 8%)가 추가됨', cat: '주문 표기', allergens: [] },
  { ja: '辛口', aliases: ['激辛', 'ピリ辛'], ko: '매운맛', desc: 'ピリ辛=살짝 매콤, 辛口=매운맛, 激辛=아주 매움', cat: '주문 표기', allergens: [] },
  { ja: 'タレ', aliases: ['たれ'], ko: '타레(간장 양념)', desc: '달콤짭짤한 간장 글레이즈 양념 선택', cat: '주문 표기', allergens: [] },
  { ja: '塩', aliases: ['しお'], ko: '시오(소금 구이)', desc: '재료 본연의 맛을 살리는 깔끔한 소금 간 선택', cat: '주문 표기', allergens: [] },
  { ja: 'ランチ', aliases: ['ランチセット'], ko: '런치(점심 특선)', desc: '점심 시간대 가성비 할인 세트 메뉴', cat: '주문 표기', allergens: [] },
];

// 긴 표기부터 매칭되도록 (키워드, 사전항목) 인덱스 사전 구축
const SEARCH_INDEX = [];
MENU_DICT.forEach(entry => {
  [entry.ja].concat(entry.aliases || []).forEach(term => {
    SEARCH_INDEX.push({ term, entry });
  });
});
SEARCH_INDEX.sort((a, b) => b.term.length - a.term.length);

/** 한 줄에서 일치하는 일본어 음식 사전 항목 모두 추출 (겹치지 않게 긴 단어 우선) */
export function matchMenuTerms(cleanLine) {
  const matched = [];
  const usedEntries = new Set();
  let mask = String(cleanLine || '');

  for (const { term, entry } of SEARCH_INDEX) {
    if (usedEntries.has(entry) || term.length < 1) continue;
    const idx = mask.indexOf(term);
    if (idx === -1) continue;
    usedEntries.add(entry);
    matched.push(entry);
    // 이미 매칭된 구간은 공백으로 마스킹해 짧은 하위 문자열 중복 매칭 방지 (예: 豚骨ラーメン 매칭 후 ラーメン 중복 방지)
    mask = mask.slice(0, idx) + ' '.repeat(term.length) + mask.slice(idx + term.length);
  }
  return matched;
}

/**
 * 일본어 메뉴판 OCR 전체 텍스트 → 해설 카드 목록 + 가격 후보 추출
 * @param rawText tesseract.js 인식 결과
 */
export function parseMenuText(rawText) {
  const lines = String(rawText || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map(cleanJpnLine)
    .filter(s => s.length >= 2);

  const items = [];
  const seenKey = new Set();
  const allPrices = parseYenCandidates(rawText);

  lines.forEach(line => {
    const hits = matchMenuTerms(line);
    const linePrices = parseYenCandidates(line);
    const price = linePrices[0] ? linePrices[0].amount : null;
    const jpOnly = line.replace(/[0-9,¥￥.\-/:()（）円]+/g, '').trim();

    if (hits.length > 0) {
      const main = hits.find(h => h.cat !== '주문 표기') || hits[0];
      const mods = hits.filter(h => h !== main);
      const key = main.ja + ':' + (price || '') + ':' + mods.map(m => m.ja).join(',');
      if (seenKey.has(key)) return;
      seenKey.add(key);

      const allergens = Array.from(new Set(hits.flatMap(h => h.allergens || [])));
      const speakText = jpOnly.length >= 2 && jpOnly.length <= 18 ? jpOnly : main.ja;
      items.push({
        matched: true,
        raw: line,
        ja: jpOnly || main.ja,
        ko: main.ko + (mods.length ? ' · ' + mods.map(m => m.ko).join(', ') : ''),
        desc: main.desc,
        cat: main.cat,
        allergens,
        price,
        orderJa: speakText + 'を一つお願いします',
      });
    } else if (HAS_JPN_RE.test(jpOnly) && jpOnly.length >= 2 && jpOnly.length <= 28) {
      // 사전에 없는 희귀 지역 메뉴도 가격·발음·구글 번역 연결용으로 남김
      const key = 'u:' + jpOnly;
      if (seenKey.has(key)) return;
      seenKey.add(key);
      items.push({
        matched: false,
        raw: line,
        ja: jpOnly,
        ko: '',
        desc: '사전에 없는 메뉴 · 아래 버튼으로 사진/번역 바로 확인',
        cat: '인식된 메뉴',
        allergens: [],
        price,
        orderJa: jpOnly + 'を一つお願いします',
      });
    }
  });

  // 사전 해설이 매칭된 항목 우선, 그 안에서 가격 있는 항목 우선
  items.sort((a, b) => (b.matched ? 1 : 0) - (a.matched ? 1 : 0) || (b.price ? 1 : 0) - (a.price ? 1 : 0));

  return {
    items: items.slice(0, 24),
    matchedCount: items.filter(x => x.matched).length,
    allPrices,
  };
}
