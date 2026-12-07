import { Bus, MapPin, Navigation, Radio, Star, TrainFront } from 'lucide-react';

export type SidebarTab = 'plan' | 'routes' | 'stops' | 'trains' | 'realtime' | 'favorites';

interface SidebarTabsProps {
  activeTab: SidebarTab | 'settings';
  rtTotalVehicles: number;
  favoritesCount: number;
  onSelectTab: (tab: SidebarTab) => void;
}

export function SidebarTabs({
  activeTab,
  rtTotalVehicles,
  favoritesCount,
  onSelectTab,
}: SidebarTabsProps) {
  const tabs: {
    id: SidebarTab;
    label: string;
    icon: typeof Bus;
    badge?: number;
  }[] = [
    { id: 'plan', label: '規劃', icon: Navigation },
    { id: 'routes', label: '公車', icon: Bus },
    { id: 'stops', label: '站牌', icon: MapPin },
    { id: 'trains', label: '鐵道', icon: TrainFront },
    { id: 'realtime', label: 'GPS', icon: Radio, badge: rtTotalVehicles },
    { id: 'favorites', label: '收藏', icon: Star, badge: favoritesCount || undefined },
  ];

  return (
    <nav className="grid grid-cols-6 bg-white border-b border-slate-200 px-0.5 pt-1.5 gap-0.5 shrink-0">
      {tabs.map((t) => {
        const Icon = t.icon;
        const active = activeTab === t.id;
        return (
          <button
            key={t.id}
            onClick={() => onSelectTab(t.id)}
            className={`flex items-center justify-center gap-0.5 py-2.5 text-[11px] sm:text-xs font-bold border-b-2 transition cursor-pointer ${
              active
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{t.label}</span>
            {t.badge !== undefined && t.badge > 0 && (
              <span
                className={`text-[9px] font-mono-num px-1 py-0.2 rounded-full ${
                  t.id === 'realtime'
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
