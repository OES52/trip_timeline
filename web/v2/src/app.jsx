import { view, user, sync, route, tn, effect } from './data/store.js';
import { dayPoints } from './lib/trip.js';
import { setSunPlace } from './lib/theme.js';
import { TabBar, FirstWho, Booting, LoadError, Locked } from './ui/Shell.jsx';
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

// 해 지면 어둡게: 오늘 일정 첫 장소(없으면 첫날) 기준으로 일출·일몰을 계산
effect(() => {
  const v = view.value;
  if (!v || !v.dates.length) return;
  const d = v.dates.includes(tn.value.date) ? tn.value.date : v.dates[0];
  const p = dayPoints(v, d).find(x => x.lat != null && x.lng != null);
  if (p) setSunPlace(p.lat, p.lng);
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
      <TabBar />
      <Dialogs />
      <BookingSheet />
      <ShowCard />
      <ArriveAsk />
      <StampFx />
      <Toast />
    </div>
  );
}
