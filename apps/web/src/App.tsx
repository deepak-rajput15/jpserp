import { useEffect, useState } from 'react';
import { hasPermission } from '@jps/shared';
import {
  LayoutDashboard,
  Package,
  Building2,
  ShieldCheck,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  ArrowDownUp,
  Factory,
  Truck,
  Layers,
  ClipboardPlus,
  FileText,
  Settings,
} from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken, type SessionUser } from './lib/api';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { OnboardingHubView } from './components/OnboardingHubView';
import { MasterCatalogView } from './components/MasterCatalogView';
import { PartiesView } from './components/PartiesView';
import { StaffRbacView } from './components/StaffRbacView';
import { InwardOutwardView } from './components/InwardOutwardView';
import { ProductionView } from './components/ProductionView';
import { PurchaseOrdersView } from './components/PurchaseOrdersView';
import { CompanySettingsView } from './components/CompanySettingsView';

type ActiveTab = 'dashboard' | 'onboarding' | 'masters' | 'parties' | 'staff' | 'inventory' | 'production' | 'po' | 'settings';

const TAB_TITLES: Record<ActiveTab, { title: string; subtitle: string }> = {
  dashboard: { title: 'Factory Overview', subtitle: '21 KEY Modules, Live Charts & Current Stock Summary' },
  onboarding: { title: 'Guided Onboarding Center', subtitle: 'Step-by-step Raw Materials, WIP/FG Products, Parties & 3-Tier Staff' },
  masters: { title: 'Master Products Catalog', subtitle: 'Raw Materials, WIP & Finished Goods (KEY 1–21)' },
  parties: { title: 'Vendors, Customers & Liners', subtitle: 'Party Directory, Liner Specs & Vendor Rates' },
  staff: { title: 'Staff & 3-Tier RBAC', subtitle: 'Department Onboarding, Permissions & Rate Access' },
  inventory: { title: 'Inward / Outward & Roll Ledger', subtitle: 'GRN Receiving, Roll/Lot Dept Issue & Live Closing Stock' },
  production: { title: 'Looms, Lamination & Wastage', subtitle: 'Extrusion, PP/Film/Paper Lamination, Party KP Jobwork & Yield %' },
  po: { title: 'Purchase Orders (PO)', subtitle: 'Department PO Requisition, Tier 1 OK/Amend, Tier 2 Send & GRN Sync' },
  settings: { title: 'Company Profile & PO Settings', subtitle: 'Buyer Bill-To / Ship-To Address, GSTIN & Default PO Terms' },
};

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<ActiveTab>('dashboard');
  const [catShortcut, setCatShortcut] = useState<string | undefined>(undefined);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const tok = getStoredToken();
    if (!tok) {
      setBooting(false);
      return;
    }
    apiFetch<SessionUser>('/api/v1/auth/me')
      .then(setUser)
      .catch(() => setStoredToken(null))
      .finally(() => setBooting(false));
  }, []);

  function logout() {
    setStoredToken(null);
    setUser(null);
  }

  function navigateTo(nextTab: ActiveTab, categoryCode?: string) {
    if (categoryCode !== undefined) setCatShortcut(categoryCode);
    setTab(nextTab);
    setMobileMenuOpen(false);
  }

  if (booting) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading JPS ERP...</div>;
  }

  if (!user) {
    return <LoginView onSuccess={setUser} />;
  }

  const canSeeStaff = hasPermission(user, 'STAFF_VIEW_DEPT');

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
  }> = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, visible: true },
    { id: 'onboarding', label: 'Onboarding Hub', icon: ClipboardPlus, visible: true },
    { id: 'masters', label: 'Master Products', icon: Package, visible: true },
    { id: 'parties', label: 'Vendors & Parties', icon: Building2, visible: true },
    { id: 'staff', label: 'Staff & RBAC', icon: ShieldCheck, visible: canSeeStaff },
    { id: 'settings', label: 'Company Profile', icon: Settings, visible: true },
  ];

  const upcomingItems = [
    { label: 'Bags & Dispatch', icon: Truck, badge: 'Mod 4' },
  ];

  const tierColor =
    user.tier === 'TIER_1'
      ? 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30'
      : user.tier === 'TIER_2'
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
        : 'bg-amber-500/20 text-amber-300 border-amber-400/30';

  const SidebarBody = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-slate-900 text-slate-100 select-none">
      {/* Brand Header */}
      <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-sm shrink-0">
            J
          </div>
          {(!sidebarCollapsed || isMobile) && (
            <div className="min-w-0">
              <div className="font-bold text-sm text-white truncate">JPS Cloud ERP</div>
              <div className="text-[11px] text-slate-400 truncate">Woven Sack Suite</div>
            </div>
          )}
        </div>
        {isMobile && (
          <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-2.5 py-4 space-y-6">
        <div className="space-y-1">
          {(!sidebarCollapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Module 1 — Masters
            </div>
          )}
          {navItems
            .filter((i) => i.visible)
            .map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => navigateTo(item.id)}
                  title={item.label}
                  className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {(!sidebarCollapsed || isMobile) && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
        </div>

        {/* Module 2 — Store & Inventory */}
        <div className="space-y-1">
          {(!sidebarCollapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Module 2 — Store
            </div>
          )}
          <button
            onClick={() => navigateTo('inventory')}
            title="Inward / Outward"
            className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              tab === 'inventory'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <ArrowDownUp className="w-4 h-4 shrink-0" />
              {(!sidebarCollapsed || isMobile) && <span className="truncate">Inward / Outward</span>}
            </span>
            {(!sidebarCollapsed || isMobile) && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                LIVE
              </span>
            )}
          </button>
        </div>

        {/* Module 3 — Production */}
        <div className="space-y-1">
          {(!sidebarCollapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Module 3 — Production
            </div>
          )}
          <button
            onClick={() => navigateTo('production')}
            title="Looms & Lamination"
            className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              tab === 'production'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Factory className="w-4 h-4 shrink-0" />
              {(!sidebarCollapsed || isMobile) && <span className="truncate">Looms &amp; Lamination</span>}
            </span>
            {(!sidebarCollapsed || isMobile) && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px] font-bold">
                LIVE
              </span>
            )}
          </button>
        </div>

        {/* Module 4 — Procurement / PO */}
        <div className="space-y-1">
          {(!sidebarCollapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Module 4 — Procurement
            </div>
          )}
          <button
            onClick={() => navigateTo('po')}
            title="Purchase Orders"
            className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              tab === 'po'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <FileText className="w-4 h-4 shrink-0" />
              {(!sidebarCollapsed || isMobile) && <span className="truncate">Purchase Orders</span>}
            </span>
            {(!sidebarCollapsed || isMobile) && (
              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 text-[10px] font-bold">
                LIVE
              </span>
            )}
          </button>
        </div>

        {/* Quick Catalog Shortcuts */}
        {(!sidebarCollapsed || isMobile) && (
          <div className="space-y-1">
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Quick Stock Jump
            </div>
            <button
              onClick={() => navigateTo('masters', 'UNLAM_FABRIC')}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800"
            >
              <span className="flex items-center gap-2"><Layers className="w-3.5 h-3.5 text-emerald-400" /> Unlam Fabric</span>
              <span className="text-[11px] text-slate-400 font-mono">276</span>
            </button>
            <button
              onClick={() => navigateTo('masters', 'INK')}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800"
            >
              <span className="flex items-center gap-2"><Layers className="w-3.5 h-3.5 text-sky-400" /> Ink Stock</span>
              <span className="text-[11px] text-slate-400 font-mono">83</span>
            </button>
            <button
              onClick={() => navigateTo('masters', 'LINER')}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800"
            >
              <span className="flex items-center gap-2"><Layers className="w-3.5 h-3.5 text-amber-400" /> Party Liners</span>
              <span className="text-[11px] text-slate-400 font-mono">20</span>
            </button>
          </div>
        )}

        {/* Upcoming ERP Modules */}
        <div className="space-y-1">
          {(!sidebarCollapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Next Modules
            </div>
          )}
          {upcomingItems.map((u) => {
            const Icon = u.icon;
            return (
              <div
                key={u.label}
                title={`${u.label} (${u.badge})`}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-slate-500 cursor-not-allowed"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {(!sidebarCollapsed || isMobile) && <span className="truncate">{u.label}</span>}
                </span>
                {(!sidebarCollapsed || isMobile) && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-400 shrink-0">{u.badge}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom User Tier Card */}
      <div className="p-3 border-t border-slate-800 shrink-0">
        {!sidebarCollapsed || isMobile ? (
          <div className="p-2.5 rounded-xl bg-slate-800/80 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white truncate">{user.name}</span>
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${tierColor}`}>
                {user.tier}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {user.empCode} • {user.departmentCode}
            </div>
          </div>
        ) : (
          <div className="text-center text-[10px] font-bold text-indigo-300">{user.tier}</div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        {SidebarBody(false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full shadow-xl">{SidebarBody(true)}</div>
          <div className="flex-1 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Column: Top Header + Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-30 h-14 px-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              title="Open Menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden lg:inline-flex p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">{TAB_TITLES[tab].title}</h1>
              <p className="text-[11px] text-slate-500 hidden sm:block truncate">{TAB_TITLES[tab].subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {tab !== 'onboarding' && (
              <button
                onClick={() => navigateTo('onboarding')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                <ClipboardPlus className="w-3.5 h-3.5" />
                Quick Onboard
              </button>
            )}
            <div className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-100 text-xs">
              <span className="font-semibold text-slate-800">{user.empCode}</span>
              <span className="text-slate-400">•</span>
              <span className="font-medium text-indigo-700">{user.tier}</span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-600">{user.effectiveCanViewRates ? 'Rates On' : 'Rates Masked'}</span>
            </div>
            <button
              onClick={logout}
              title="Sign Out"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex-1">
          {tab === 'dashboard' && (
            <DashboardView
              onOpenCategory={(code) => {
                setCatShortcut(code);
                setTab('masters');
              }}
            />
          )}
          {tab === 'onboarding' && (
            <OnboardingHubView
              user={user}
              onNavigateTab={(nextTab, catCode) => navigateTo(nextTab, catCode)}
            />
          )}
          {tab === 'masters' && <MasterCatalogView user={user} initialCategoryCode={catShortcut} />}
          {tab === 'parties' && <PartiesView user={user} />}
          {tab === 'staff' && canSeeStaff && <StaffRbacView user={user} />}
          {tab === 'inventory' && <InwardOutwardView user={user} />}
          {tab === 'production' && <ProductionView user={user} />}
          {tab === 'po' && <PurchaseOrdersView user={user} onOpenCompanySettings={() => navigateTo('settings')} />}
          {tab === 'settings' && <CompanySettingsView user={user} />}
        </main>
      </div>
    </div>
  );
}
export default App;
