import { view, user, userId, sync, route, day, tn, effect, ops } from './data/store.js';
import { failed } from './data/records.js';
import { myTodos, badgeCount } from './lib/extras.js';
import { dayPoints, dayCity } from './lib/trip.js';
import { setSunPlace, setCityAccent } from './lib/theme.js';
import { TabBar, SettingsHost, FirstWho, Booting, LoadError, Locked } from './ui/Shell.jsx';
import { Today } from './screens/Today.jsx';
import { Plan } from './screens/Plan.jsx';
import { Routes } from './screens/Routes.jsx';
import { Places } from './screens/Places.jsx';
import { Records } from './screens/Records.jsx';
import { StampFx } from './ui/StampFx.jsx';
import { Toast } from './ui/Toast.jsx';
import { Dialogs } from './ui/Dialogs.jsx';
import { ArriveAsk } from './ui/ArriveAsk.jsx';
import { BookingSheet, ShowCard } from './ui/Extras.jsx';
import { MiniBoard, PocketHub } from './ui/PocketDock.jsx';
import { WrappedModal } from './ui/Wrapped.jsx';
import { CompassHud } from './ui/CompassHud.jsx';
import { PriceScanner } from './ui/PriceScanner.jsx';

// 해 지면 어둡게 + T1 도시 컬러 자동 싱크
//  일정·경로 탭에서는 지금 보는 날짜의 도시색을, 나머지 탭은 오늘(없으면 첫날) 도시색을 반영
effect(() => {
  const v = view.value;
  if (!v || !v.dates.length) return;
  const r = route.value;
  const baseDay = v.dates.includes(tn.value.date) ? tn.value.date : v.dates[0];
  const d = (r.tab === 'plan' || r.tab === 'routes') && day.value ? day.value : baseDay;
  const p = dayPoints(v, d).find(x => x.lat != null && x.lng != null);
  if (p) setSunPlace(p.lat, p.lng);
  setCityAccent(dayCity(v, d).color || '');
});

// 홈 화면 아이콘 배지 (설치한 앱에서만 보임): 안 보낸 기록 + 못 보낸 기록 + 오늘까지 할 일
const canBadge = typeof navigator !== 'undefined' && 'setAppBadge' in navigator;
let lastBadge = -1;
effect(() => {
  const v = view.value;
  const n = badgeCount({
    pending: ops.value.length,
    failed: failed.value.length,
    todos: v ? myTodos(v, userId.value || '') : [],
    today: tn.value.date,
  });
  if (!canBadge || n === lastBadge) return;
  lastBadge = n;
  (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => { /* 지원 안 하거나 권한 없음 */ });
});

const SCREENS = { today: Today, plan: Plan, routes: Routes, places: Places, records: Records };

export function App() {
  const s = sync.value;
  if (!view.value) {
    if (s.kind === 'locked') return <Locked />;
    if (s.kind === 'error') return <LoadError />;
    return <Booting />;
  }
  if (!user.value) return <FirstWho />;
  const Screen = SCREENS[route.value.tab] || Today;
  return (
    <div class="app" data-tab={route.value.tab}>
      <Screen />
      <MiniBoard />
      <TabBar />
      <PocketHub />
      <SettingsHost />
      <WrappedModal />
      <CompassHud />
      <Dialogs />
      <PriceScanner />
      <BookingSheet />
      <ShowCard />
      <ArriveAsk />
      <StampFx />
      <Toast />
    </div>
  );
}
