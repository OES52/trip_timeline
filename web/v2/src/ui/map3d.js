// Three.js + MapLibre GL v6 Custom Layer:
//  - 일본 주요 3D 건축 랜드마크 (도쿄타워·스카이트리·오사카성·통천각·대도리이·야사카탑·도다이지·대관람차)
//  - 3D 추적 리플레이용 달리는 N700S 신칸센 · 노선색 일본 전철 · 여객기 · 버스 · 도보 비콘
//  - Three.js는 지도가 열릴 때 동적 import('three')로 지연 로드됨 (오프라인 100% 동작)
import { vehicleKindFor, vehicleScaleForZoom } from '../lib/landmarks.js';
import { haversine } from '../lib/geo.js';

function mat(THREE, color, opt = {}) {
  return new THREE.MeshStandardMaterial(Object.assign({
    color,
    roughness: 0.55,
    metalness: 0.15,
  }, opt));
}

function addBox(THREE, group, w, h, d, x, y, z, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

/* ── 3D 일본 랜드마크 프로시저럴 빌더 (단위: 미터, +Y = 위, -Z = 북) ── */

function buildTokyoTower(THREE, night) {
  const g = new THREE.Group();
  const red = mat(THREE, 0xE63E26, { roughness: 0.42, metalness: 0.28, emissive: night ? 0x551205 : 0x000000 });
  const white = mat(THREE, 0xF8F9FA, { roughness: 0.45, emissive: night ? 0x3A2E20 : 0x000000 });
  const glow = mat(THREE, 0xFFD98A, { emissive: night ? 0xFFAE33 : 0x443311, emissiveIntensity: night ? 1.4 : 0.3 });

  // 4각 아치형 다리 기둥
  const legGeo = new THREE.CylinderGeometry(3.5, 8.5, 118, 6);
  [[-22, -22], [22, -22], [-22, 22], [22, 22]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(legGeo, red);
    leg.position.set(lx * 0.72, 56, lz * 0.72);
    leg.rotation.z = lx > 0 ? 0.17 : -0.17;
    leg.rotation.x = lz > 0 ? -0.17 : 0.17;
    g.add(leg);
  });
  // 하단 풋타운 건물
  addBox(THREE, g, 54, 18, 54, 0, 9, 0, white);
  // 적/백 교차 본체 단
  const segs = [
    [115, 152, 17, 13, white],
    [152, 200, 13, 9, red],
    [200, 244, 9, 6.2, white],
    [244, 282, 6.2, 3.8, red],
    [282, 333, 3.2, 0.8, white],
  ];
  segs.forEach(([y0, y1, r0, r1, m]) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, 4), m);
    mesh.position.y = (y0 + y1) / 2;
    mesh.rotation.y = Math.PI / 4;
    g.add(mesh);
  });
  // 메인 데크 (150m) & 탑 데크 (250m)
  addBox(THREE, g, 34, 14, 34, 0, 148, 0, glow);
  addBox(THREE, g, 38, 3, 38, 0, 156, 0, red);
  addBox(THREE, g, 18, 11, 18, 0, 248, 0, glow);
  // 첨탑 비콘
  const tip = new THREE.Mesh(new THREE.SphereGeometry(3.2, 10, 10), glow);
  tip.position.y = 334;
  g.add(tip);
  return g;
}

function buildSkytree(THREE, night) {
  const g = new THREE.Group();
  const body = mat(THREE, 0xDCE8F4, { roughness: 0.35, metalness: 0.4, emissive: night ? 0x102544 : 0x000000 });
  const ring = mat(THREE, 0x62C8FF, { emissive: night ? 0x2AB8FF : 0x0A3555, emissiveIntensity: night ? 1.5 : 0.4 });
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(7, 36, 480, 12), body);
  spire.position.y = 240;
  g.add(spire);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 7, 154, 8), body);
  ant.position.y = 557;
  g.add(ant);
  // 덴보 데크(350m) & 회랑(450m)
  const d1 = new THREE.Mesh(new THREE.CylinderGeometry(28, 24, 24, 16), ring);
  d1.position.y = 350;
  g.add(d1);
  const d2 = new THREE.Mesh(new THREE.CylinderGeometry(19, 17, 16, 16), ring);
  d2.position.y = 450;
  g.add(d2);
  return g;
}

function buildOsakaCastle(THREE, night) {
  const g = new THREE.Group();
  const stone = mat(THREE, 0x8A8478, { roughness: 0.85 });
  const wall = mat(THREE, 0xFAF6EC, { roughness: 0.5, emissive: night ? 0x30291D : 0x000000 });
  const roof = mat(THREE, 0x2F7E68, { roughness: 0.45, metalness: 0.25, emissive: night ? 0x0B2D24 : 0x000000 });
  const gold = mat(THREE, 0xE8B93C, { roughness: 0.28, metalness: 0.72, emissive: night ? 0x664400 : 0x000000 });

  // 이시가키(돌 성벽 기초)
  const base = new THREE.Mesh(new THREE.CylinderGeometry(26, 36, 18, 4), stone);
  base.position.y = 9;
  base.rotation.y = Math.PI / 4;
  g.add(base);

  // 5층 천수각
  const tiers = [
    [18, 30, 11],
    [29, 24, 9.5],
    [38.5, 19, 8.5],
    [47, 14.5, 7.5],
    [54.5, 11, 7],
  ];
  tiers.forEach(([y, w, h], idx) => {
    addBox(THREE, g, w, h, w, 0, y + h / 2, 0, idx === 4 ? gold : wall);
    const rf = new THREE.Mesh(new THREE.ConeGeometry(w * 0.92, 4.6, 4), roof);
    rf.position.y = y + h + 1.8;
    rf.rotation.y = Math.PI / 4;
    g.add(rf);
  });
  // 황금 샤치호코 장식
  addBox(THREE, g, 7.5, 2.8, 2.2, 0, 66.5, 0, gold);
  return g;
}

function buildTsutenkaku(THREE, night) {
  const g = new THREE.Group();
  const steel = mat(THREE, 0xB8C2CE, { roughness: 0.4, metalness: 0.45 });
  const neon = mat(THREE, 0x1F75FE, { emissive: night ? 0x288BFF : 0x0D3B80, emissiveIntensity: night ? 1.5 : 0.4 });
  const warm = mat(THREE, 0xFFAE33, { emissive: night ? 0xFF9800 : 0x442200, emissiveIntensity: night ? 1.3 : 0.3 });

  addBox(THREE, g, 24, 16, 24, 0, 8, 0, steel);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 12, 62, 4), steel);
  shaft.position.y = 47;
  shaft.rotation.y = Math.PI / 4;
  g.add(shaft);
  addBox(THREE, g, 20, 14, 20, 0, 84, 0, neon);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 8, 16, 8), warm);
  cap.position.y = 99;
  g.add(cap);
  return g;
}

function buildTorii(THREE, night) {
  const g = new THREE.Group();
  const verm = mat(THREE, 0xD9381E, { roughness: 0.45, emissive: night ? 0x4A1006 : 0x000000 });
  const black = mat(THREE, 0x1A1E24, { roughness: 0.7 });

  // 기둥 2개 + 검정 밑받침
  [-12, 12].forEach(x => {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 3, 6, 12), black);
    base.position.set(x, 3, 0);
    g.add(base);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.3, 28, 12), verm);
    col.position.set(x, 18, 0);
    g.add(col);
  });
  // 누키(하단 가로보) & 가사기(상단 지붕보)
  addBox(THREE, g, 34, 2.6, 2.4, 0, 25, 0, verm);
  addBox(THREE, g, 38, 3.2, 4.0, 0, 32.5, 0, verm);
  addBox(THREE, g, 41, 1.8, 4.6, 0, 34.8, 0, black);
  // 중앙 편액
  addBox(THREE, g, 4.2, 5.6, 1.4, 0, 29, 0, black);
  return g;
}

function buildPagoda(THREE, night) {
  const g = new THREE.Group();
  const wood = mat(THREE, 0x6B452A, { roughness: 0.72, emissive: night ? 0x261509 : 0x000000 });
  const roof = mat(THREE, 0x353B42, { roughness: 0.65 });
  const gold = mat(THREE, 0xE3B54A, { roughness: 0.3, metalness: 0.7 });

  for (let i = 0; i < 5; i++) {
    const w = 16 - i * 1.6;
    const y = i * 8.5;
    addBox(THREE, g, w * 0.72, 6.2, w * 0.72, 0, y + 3.1, 0, wood);
    const rf = new THREE.Mesh(new THREE.ConeGeometry(w * 0.88, 3.6, 4), roof);
    rf.position.y = y + 7.2;
    rf.rotation.y = Math.PI / 4;
    g.add(rf);
  }
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.1, 12, 8), gold);
  spire.position.y = 48.5;
  g.add(spire);
  return g;
}

function buildTemple(THREE, night) {
  const g = new THREE.Group();
  const wall = mat(THREE, 0xEFE7D6, { roughness: 0.6, emissive: night ? 0x2A2319 : 0x000000 });
  const wood = mat(THREE, 0x6A3A22, { roughness: 0.7 });
  const roof = mat(THREE, 0x2E343B, { roughness: 0.65 });
  const gold = mat(THREE, 0xE8B93C, { roughness: 0.3, metalness: 0.75 });

  addBox(THREE, g, 52, 22, 42, 0, 11, 0, wall);
  addBox(THREE, g, 54, 4, 44, 0, 22, 0, wood);
  const rf1 = new THREE.Mesh(new THREE.ConeGeometry(40, 18, 4), roof);
  rf1.position.y = 33;
  rf1.rotation.y = Math.PI / 4;
  rf1.scale.set(1.15, 1, 0.92);
  g.add(rf1);
  // 용마루 황금 시비(치미)
  addBox(THREE, g, 24, 3.5, 4, 0, 42, 0, gold);
  return g;
}

function buildFerris(THREE, night) {
  const g = new THREE.Group();
  const leg = mat(THREE, 0xD8E0EA, { roughness: 0.4, metalness: 0.45 });
  const neon = mat(THREE, 0x39E6B0, { emissive: night ? 0x28FFBE : 0x0F5542, emissiveIntensity: night ? 1.4 : 0.45 });
  const hubMat = mat(THREE, 0xFF5FA2, { emissive: night ? 0xFF3E90 : 0x551030, emissiveIntensity: night ? 1.5 : 0.4 });

  // 지지대 다리
  [-14, 14].forEach(x => {
    const l = new THREE.Mesh(new THREE.CylinderGeometry(2, 3.2, 62, 6), leg);
    l.position.set(x * 0.65, 29, 0);
    l.rotation.z = x > 0 ? 0.24 : -0.24;
    g.add(l);
  });
  // 회전 바퀴 그룹 (userData.spin에 등록해 렌더 루프에서 천천히 회전)
  const wheel = new THREE.Group();
  wheel.position.y = 58;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(44, 2.2, 10, 32), neon);
  wheel.add(rim);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(26, 1.2, 8, 24), leg);
  wheel.add(inner);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 6, 16), hubMat);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 8; i++) {
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 88, 4), leg);
    sp.rotation.z = (i * Math.PI) / 8;
    wheel.add(sp);
  }
  g.add(wheel);
  g.userData.spin = wheel;
  return g;
}

function buildLandmarkMesh(THREE, kind, night) {
  if (kind === 'tower') return buildTokyoTower(THREE, night);
  if (kind === 'skytree') return buildSkytree(THREE, night);
  if (kind === 'castle') return buildOsakaCastle(THREE, night);
  if (kind === 'tsutenkaku') return buildTsutenkaku(THREE, night);
  if (kind === 'torii') return buildTorii(THREE, night);
  if (kind === 'pagoda') return buildPagoda(THREE, night);
  if (kind === 'temple') return buildTemple(THREE, night);
  return buildFerris(THREE, night);
}

/* ── 3D 리플레이 탈것 빌더 (앞머리 = -Z 방향) ── */

function buildShinkansen(THREE, night) {
  const g = new THREE.Group();
  const white = mat(THREE, 0xF8FAFC, { roughness: 0.25, metalness: 0.35 });
  const blue = mat(THREE, 0x005BAC, { roughness: 0.3, metalness: 0.35 });
  const glass = mat(THREE, 0x162438, { roughness: 0.15, metalness: 0.65, emissive: night ? 0xFFE299 : 0x000000, emissiveIntensity: night ? 0.65 : 0 });
  const head = mat(THREE, 0xFFF2B2, { emissive: 0xFFDF70, emissiveIntensity: 1.6 });

  // 선두차 유선형 N700S 노즈 (-Z 전방)
  const nose = new THREE.Mesh(new THREE.ConeGeometry(2.15, 11.5, 16), white);
  nose.rotation.x = -Math.PI / 2;
  nose.scale.set(1.0, 1.0, 0.74);
  nose.position.set(0, 2.3, -17.5);
  g.add(nose);

  // 선두 운전실 창 & LED 헤드라이트
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.1, 3.6), glass);
  cab.position.set(0, 3.3, -13.2);
  g.add(cab);
  [-1.05, 1.05].forEach(hx => {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), head);
    lamp.position.set(hx, 2.0, -18.8);
    g.add(lamp);
  });

  // 3량 편성 객차 (선두 + 중간 + 후미)
  [-6.5, 7.5, 21.5].forEach((cz, idx) => {
    const len = idx === 0 ? 12.5 : 12.6;
    addBox(THREE, g, 3.5, 3.7, len, 0, 2.4, cz, white);
    // JR 도카이 상징 더블 코발트 블루 스트라이프
    addBox(THREE, g, 3.62, 0.55, len + 0.05, 0, 1.65, cz, blue);
    addBox(THREE, g, 3.62, 0.25, len + 0.05, 0, 1.12, cz, blue);
    // 객실 창문 띠
    addBox(THREE, g, 3.58, 0.95, len - 1.4, 0, 2.95, cz, glass);
  });

  // 후미 유선형 테일
  const tail = new THREE.Mesh(new THREE.ConeGeometry(2.1, 8.5, 16), white);
  tail.rotation.x = Math.PI / 2;
  tail.scale.set(1.0, 1.0, 0.74);
  tail.position.set(0, 2.3, 31.8);
  g.add(tail);
  return g;
}

function buildCommuterTrain(THREE, night) {
  const g = new THREE.Group();
  const body = mat(THREE, 0xE6ECF2, { roughness: 0.35, metalness: 0.45 });
  const stripe = mat(THREE, 0x2B62D9, { roughness: 0.35, metalness: 0.25 });
  const glass = mat(THREE, 0x1A2433, { roughness: 0.2, metalness: 0.55, emissive: night ? 0xFFE299 : 0x000000, emissiveIntensity: night ? 0.65 : 0 });
  const head = mat(THREE, 0xFFF0A6, { emissive: 0xFFD966, emissiveIntensity: 1.5 });

  [-5.5, 8.5].forEach(cz => {
    addBox(THREE, g, 3.4, 3.8, 12.4, 0, 2.4, cz, body);
    addBox(THREE, g, 3.54, 0.85, 12.46, 0, 1.55, cz, stripe);
    addBox(THREE, g, 3.48, 1.05, 10.6, 0, 2.95, cz, glass);
  });
  addBox(THREE, g, 3.5, 1.1, 0.3, 0, 2.95, -11.75, glass);
  [-1.0, 1.0].forEach(hx => {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), head);
    l.position.set(hx, 1.7, -11.8);
    g.add(l);
  });
  g.userData.tintMat = stripe;
  return g;
}

function buildPlane(THREE) {
  const g = new THREE.Group();
  const white = mat(THREE, 0xFFFFFF, { roughness: 0.28, metalness: 0.35 });
  const tailMat = mat(THREE, 0xD93025, { roughness: 0.35 });
  const wingMat = mat(THREE, 0xDDE5EF, { roughness: 0.35, metalness: 0.4 });

  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.5, 22, 12), white);
  fuse.rotation.x = Math.PI / 2;
  fuse.position.y = 4;
  g.add(fuse);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.7, 5, 12), white);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 4, -13.5);
  g.add(nose);
  // 주날개 + 꼬리날개 + 수직미익
  addBox(THREE, g, 24, 0.55, 4.4, 0, 3.8, -1.5, wingMat);
  addBox(THREE, g, 9.5, 0.45, 2.4, 0, 4.2, 9.8, wingMat);
  addBox(THREE, g, 0.65, 5.2, 4.2, 0, 7.0, 9.6, tailMat);
  // 트윈 엔진
  [-5.5, 5.5].forEach(ex => {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.85, 3.4, 10), wingMat);
    eng.rotation.x = Math.PI / 2;
    eng.position.set(ex, 2.8, -2.5);
    g.add(eng);
  });
  return g;
}

function buildBus(THREE) {
  const g = new THREE.Group();
  const body = mat(THREE, 0xE2731B, { roughness: 0.35, metalness: 0.25 });
  const roof = mat(THREE, 0xFFFFFF, { roughness: 0.4 });
  const glass = mat(THREE, 0x1A2536, { roughness: 0.2, metalness: 0.6 });
  addBox(THREE, g, 3.2, 3.4, 9.2, 0, 2.1, 0, body);
  addBox(THREE, g, 3.1, 0.5, 8.8, 0, 3.95, 0, roof);
  addBox(THREE, g, 3.28, 1.15, 7.6, 0, 2.7, -0.3, glass);
  g.userData.tintMat = body;
  return g;
}

function buildWalker(THREE) {
  const g = new THREE.Group();
  const pin = mat(THREE, 0x13945F, { roughness: 0.25, metalness: 0.3, emissive: 0x0B4F33, emissiveIntensity: 0.5 });
  const oct = new THREE.Mesh(new THREE.OctahedronGeometry(2.6, 0), pin);
  oct.position.y = 5.2;
  g.add(oct);
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3.4, 20), pin);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.4;
  g.add(ring);
  g.userData.tintMat = pin;
  g.userData.bob = oct;
  return g;
}

/**
 * MapLibre GL v6 Custom Layer 생성기 (Three.js 지연 로드)
 * @param ml maplibre-gl 모듈
 * @param opts { landmarks: object[], dark: boolean }
 */
export async function createMap3DController(ml, opts = {}) {
  const THREE = await import('three');
  let dark = !!opts.dark;
  let landmarksVisible = true;
  let vehicleState = null;
  let renderer = null;
  let mapInst = null;
  let activeLandmarks = opts.landmarks || [];

  const camera = new THREE.Camera();
  const baseScene = new THREE.Scene();
  const amb = new THREE.AmbientLight(0xffffff, dark ? 0.55 : 0.78);
  const sun = new THREE.DirectionalLight(0xfff8e8, dark ? 0.75 : 1.05);
  sun.position.set(60, 120, 80);
  const rim = new THREE.DirectionalLight(0x9ec5ff, 0.45);
  rim.position.set(-70, 50, -60);
  baseScene.add(amb, sun, rim);

  // 랜드마크 메시 캐시
  const landmarkObjs = new Map();
  const buildAllLandmarks = () => {
    landmarkObjs.forEach(({ mesh }) => {
      baseScene.remove(mesh);
      mesh.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    });
    landmarkObjs.clear();
    activeLandmarks.forEach(lm => {
      const mesh = buildLandmarkMesh(THREE, lm.kind, dark);
      mesh.visible = false;
      baseScene.add(mesh);
      landmarkObjs.set(lm.id, { lm, mesh, mc: ml.MercatorCoordinate.fromLngLat([lm.lng, lm.lat], 0) });
    });
  };
  buildAllLandmarks();

  // 리플레이 3D 탈것 메시 (5종 사전 구축, 활성 1종만 표시)
  const vehicles = {
    shinkansen: buildShinkansen(THREE, dark),
    train: buildCommuterTrain(THREE, dark),
    plane: buildPlane(THREE),
    bus: buildBus(THREE),
    walker: buildWalker(THREE),
  };
  Object.values(vehicles).forEach(v => { v.visible = false; baseScene.add(v); });

  const mvp = new THREE.Matrix4();
  const modelM = new THREE.Matrix4();
  const scaleVec = new THREE.Vector3();
  const rotX = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  const rotY = new THREE.Matrix4();
  const tmpColor = new THREE.Color();

  const renderItem = (mainM, mesh, mc, scaleMeters, bearingDeg) => {
    const s = mc.meterInMercatorCoordinateUnits() * scaleMeters;
    modelM.makeTranslation(mc.x, mc.y, mc.z);
    scaleVec.set(s, -s, s);
    modelM.scale(scaleVec);
    modelM.multiply(rotX);
    if (bearingDeg) {
      rotY.makeRotationY((-bearingDeg * Math.PI) / 180);
      modelM.multiply(rotY);
    }
    camera.projectionMatrix.copy(mainM).multiply(modelM);
    mesh.visible = true;
    renderer.render(baseScene, camera);
    mesh.visible = false;
  };

  const layer = {
    id: 'trip-3d-models',
    type: 'custom',
    renderingMode: '3d',
    onAdd(map, gl) {
      mapInst = map;
      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;
    },
    render(gl, options) {
      if (!renderer || !mapInst) return;
      const rawM = (options && options.defaultProjectionData && options.defaultProjectionData.mainMatrix)
        || (options && options.modelViewProjectionMatrix)
        || options;
      if (!rawM) return;

      const zoom = mapInst.getZoom();
      const center = mapInst.getCenter();
      const nowSec = performance.now() / 1000;
      mvp.fromArray(rawM);

      renderer.resetState();

      // 1) 일본 3D 랜드마크 (줌 10.5 이상일 때 카메라 65km 이내만 렌더)
      let needRepaint = false;
      if (landmarksVisible && zoom >= 10.5) {
        const bounds = mapInst.getBounds();
        const lmZoomBoost = zoom < 13 ? Math.pow(2, (13 - zoom) * 0.55) : 1;
        landmarkObjs.forEach(({ lm, mesh, mc }) => {
          if (haversine([center.lat, center.lng], [lm.lat, lm.lng]) > 65000) return;
          if (mesh.userData.spin && bounds && bounds.contains([lm.lng, lm.lat])) {
            mesh.userData.spin.rotation.z = nowSec * 0.28;
            needRepaint = true;
          }
          renderItem(mvp, mesh, mc, (lm.scale || 1) * lmZoomBoost, 0);
        });
      }

      // 2) 3D 추적 리플레이 탈것 (달리는 N700S 신칸센 · 노선색 전철 · 비행기 등)
      if (vehicleState) {
        const kind = vehicleKindFor(vehicleState.icon);
        const mesh = vehicles[kind] || vehicles.train;
        if (mesh.userData.tintMat && vehicleState.color) {
          try { mesh.userData.tintMat.color.copy(tmpColor.set(vehicleState.color)); } catch (e) { /* 무시 */ }
        }
        if (mesh.userData.bob) {
          mesh.userData.bob.rotation.y = nowSec * 1.8;
          mesh.userData.bob.position.y = 5.2 + Math.sin(nowSec * 3.5) * 0.8;
          needRepaint = true;
        }
        const alt = kind === 'plane' ? 280 : 0;
        const vmc = ml.MercatorCoordinate.fromLngLat([vehicleState.lng, vehicleState.lat], alt);
        const vScale = vehicleScaleForZoom(zoom, kind);
        renderItem(mvp, mesh, vmc, vScale, vehicleState.bearing || 0);
      }

      if (needRepaint && mapInst) mapInst.triggerRepaint();
    },
    onRemove() {
      renderer = null;
      mapInst = null;
    },
  };

  return {
    layer,
    setDark(nextDark) {
      if (dark === !!nextDark) return;
      dark = !!nextDark;
      amb.intensity = dark ? 0.55 : 0.78;
      sun.intensity = dark ? 0.75 : 1.05;
      buildAllLandmarks();
      if (mapInst) mapInst.triggerRepaint();
    },
    setLandmarks(list) {
      activeLandmarks = list || [];
      buildAllLandmarks();
      if (mapInst) mapInst.triggerRepaint();
    },
    setLandmarksVisible(vis) {
      landmarksVisible = !!vis;
      if (mapInst) mapInst.triggerRepaint();
    },
    setVehicle(st) {
      vehicleState = st;
      if (mapInst) mapInst.triggerRepaint();
    },
    dispose() {
      baseScene.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}
