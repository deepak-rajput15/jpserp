import { useEffect, useState } from 'react';
import { DEPARTMENT_LABELS, formatRoleTier, hasModuleAccess, hasPermission } from '@jps/shared';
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
  FileText,
  Settings,
  Ticket,
  UserCircle,
  BarChart3,
} from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken, type SessionUser } from './lib/api';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { MasterCatalogView } from './components/MasterCatalogView';
import { PartiesView } from './components/PartiesView';
import { StaffRbacView } from './components/StaffRbacView';
import { InwardOutwardView } from './components/InwardOutwardView';
import { StockReportsView } from './components/StockReportsView';
import { ProductionView } from './components/ProductionView';
import { PurchaseOrdersView } from './components/PurchaseOrdersView';
import { CompanySettingsView } from './components/CompanySettingsView';
import { BagsDispatchView } from './components/BagsDispatchView';
import { TicketsView } from './components/TicketsView';
import { MyProfileView } from './components/MyProfileView';
import { NotificationBell } from './components/NotificationBell';
import { UserAvatar } from './components/erp/UserAvatar';

type ActiveTab =
  | 'dashboard'
  | 'masters'
  | 'parties'
  | 'staff'
  | 'inventory'
  | 'reports'
  | 'production'
  | 'dispatch'
  | 'po'
  | 'tickets'
  | 'profile'
  | 'settings';

const TAB_TITLES: Record<ActiveTab, { title: string; subtitle: string }> = {
  dashboard: { title: 'Factory Overview', subtitle: '21 KEY Modules, Live Charts & Current Stock Summary' },
  masters: { title: 'Master Products Catalog', subtitle: 'Raw Materials, WIP & Finished Goods (KEY 1–21)' },
  parties: { title: 'Vendors, Customers & Liners', subtitle: 'Party Directory, Liner Specs & Vendor Rates' },
  po: { title: 'Purchase Orders (PO)', subtitle: 'Department PO Requisition, Admin OK/Amend, Purchase Release & GRN Sync' },
  inventory: { title: 'Inward / Outward & Roll Ledger', subtitle: 'GRN Receiving, Roll/Lot Dept Issue & Live Closing Stock' },
  reports: { title: 'Stock Reports (Daily / Monthly / Yearly)', subtitle: 'Opening Stock, Period Inward/Outward, Closing Balance & Excel Export' },
  production: { title: 'Looms, Lamination & Wastage', subtitle: 'Extrusion, PP/Film/Paper Lamination, Party KP Jobwork & Yield %' },
  dispatch: { title: 'Finishing, Bags & Dispatch', subtitle: 'Cutting, Stitching, Bale Packing, Delivery Challans & Liner Buffer' },
  tickets: { title: 'Support Tickets & Workflow Alerts', subtitle: 'Department Issues, PO Approvals & Production Stock Alerts' },
  profile: { title: 'My Profile & Team Directory', subtitle: 'Maintain personal details, upload profile photo & browse colleagues' },
  staff: { title: 'Staff & Role Permissions', subtitle: 'Department Access, Module Permissions & Rate Control' },
  settings: { title: 'Company Profile & PO Settings', subtitle: 'Buyer Bill-To / Ship-To Address, GSTIN & Default PO Terms' },
};

function isTabAllowed(tab: ActiveTab, user: SessionUser): boolean {
  switch (tab) {
    case 'dashboard':
      return hasModuleAccess(user, 'OVERVIEW');
    case 'masters':
    case 'parties':
      return hasModuleAccess(user, 'MASTERS');
    case 'po':
      return hasModuleAccess(user, 'PROCUREMENT');
    case 'inventory':
      return hasModuleAccess(user, 'STORE');
    case 'reports':
      return hasPermission(user, 'INVENTORY_READ') && (hasModuleAccess(user, 'STORE') || hasModuleAccess(user, 'OVERVIEW'));
    case 'production':
      return hasModuleAccess(user, 'PRODUCTION');
    case 'dispatch':
      return hasModuleAccess(user, 'DISPATCH');
    case 'tickets':
    case 'profile':
      return true;
    case 'staff':
      return hasPermission(user, 'STAFF_VIEW_DEPT');
    case 'settings':
      return hasModuleAccess(user, 'ADMIN');
    default:
      return false;
  }
}

function getLandingTab(user: SessionUser): ActiveTab {
  if (hasModuleAccess(user, 'OVERVIEW')) return 'dashboard';
  if (hasModuleAccess(user, 'STORE')) return 'inventory';
  if (hasModuleAccess(user, 'PRODUCTION')) return 'production';
  if (hasModuleAccess(user, 'DISPATCH')) return 'dispatch';
  if (hasModuleAccess(user, 'PROCUREMENT')) return 'po';
  if (hasModuleAccess(user, 'MASTERS')) return 'masters';
  if (hasPermission(user, 'STAFF_VIEW_DEPT')) return 'staff';
  return 'settings';
}

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<ActiveTab>('dashboard');
  const [catShortcut, setCatShortcut] = useState<string | undefined>(undefined);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [alertRefreshKey, setAlertRefreshKey] = useState(0);

  useEffect(() => {
    const tok = getStoredToken();
    if (!tok) {
      setBooting(false);
      return;
    }
    apiFetch<SessionUser>('/api/v1/auth/me')
      .then((u) => {
        setUser(u);
        setTab(getLandingTab(u));
      })
      .catch(() => setStoredToken(null))
      .finally(() => setBooting(false));
  }, []);

  function handleLoginSuccess(u: SessionUser) {
    setUser(u);
    setTab(getLandingTab(u));
  }

  function logout() {
    setStoredToken(null);
    setUser(null);
  }

  function navigateTo(nextTab: ActiveTab, categoryCode?: string) {
    if (user && !isTabAllowed(nextTab, user)) return;
    if (categoryCode !== undefined) setCatShortcut(categoryCode);
    setTab(nextTab);
    setAlertRefreshKey((k) => k + 1);
    setMobileMenuOpen(false);
  }

  function handleNotificationNavigate(targetTab: string) {
    if (!user) return;
    const candidate = targetTab as ActiveTab;
    if (isTabAllowed(candidate, user)) {
      navigateTo(candidate);
      return;
    }
    if ((candidate === 'production' || candidate === 'dispatch') && hasModuleAccess(user, 'STORE')) {
      navigateTo('inventory');
      return;
    }
    navigateTo('tickets');
  }

  if (booting) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Loading JPS ERP...</div>;
  }

  if (!user) {
    return <LoginView onSuccess={handleLoginSuccess} />;
  }

  const canSeeOverview = hasModuleAccess(user, 'OVERVIEW');
  const canSeeMasters = hasModuleAccess(user, 'MASTERS');
  const canSeeProcurement = hasModuleAccess(user, 'PROCUREMENT');
  const canSeeStore = hasModuleAccess(user, 'STORE');
  const canSeeReports =
    hasPermission(user, 'INVENTORY_READ') &&
    (hasModuleAccess(user, 'STORE') || hasModuleAccess(user, 'OVERVIEW'));
  const canSeeProduction = hasModuleAccess(user, 'PRODUCTION');
  const canSeeDispatch = hasModuleAccess(user, 'DISPATCH');
  const canSeeAdmin = hasModuleAccess(user, 'ADMIN');
  const canSeeStaff = hasPermission(user, 'STAFF_VIEW_DEPT');

  const activeTab: ActiveTab = isTabAllowed(tab, user) ? tab : getLandingTab(user);

  const masterNavItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
  }> = [
    { id: 'masters', label: 'Master Products', icon: Package, visible: canSeeMasters },
    { id: 'parties', label: 'Vendors & Parties', icon: Building2, visible: canSeeMasters },
  ];

  const adminNavItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
  }> = [
    { id: 'staff', label: 'Staff & RBAC', icon: ShieldCheck, visible: canSeeStaff },
    { id: 'settings', label: 'Company Profile', icon: Settings, visible: canSeeAdmin },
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

      {/* Navigation — Factory Standard Flow: Overview → Masters → Procurement → Store → Production → Dispatch → Admin */}
      <div className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
        {canSeeOverview && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Dashboard
              </div>
            )}
            <button
              onClick={() => navigateTo('dashboard')}
              title="Factory Overview"
              className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'dashboard'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              {(!sidebarCollapsed || isMobile) && <span className="truncate">Overview</span>}
            </button>
          </div>
        )}

        {masterNavItems.some((i) => i.visible) && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                1. Master Data
              </div>
            )}
            {masterNavItems
              .filter((i) => i.visible)
              .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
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
        )}

        {/* 2. Procurement (Buying / Purchase Orders BEFORE Store GRN) */}
        {canSeeProcurement && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                2. Procurement
              </div>
            )}
            <button
              onClick={() => navigateTo('po')}
              title="Purchase Orders"
              className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'po'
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
        )}

        {/* 3. Store & Warehouse */}
        {(canSeeStore || canSeeReports) && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                3. Store &amp; Inventory
              </div>
            )}
            {canSeeStore && (
              <button
                onClick={() => navigateTo('inventory')}
                title="Inward / Outward"
                className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  activeTab === 'inventory'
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
            )}
            {canSeeReports && (
              <button
                onClick={() => navigateTo('reports')}
                title="Stock Reports (Daily / Monthly / Yearly)"
                className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  activeTab === 'reports'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <BarChart3 className="w-4 h-4 shrink-0" />
                  {(!sidebarCollapsed || isMobile) && <span className="truncate">Stock Reports</span>}
                </span>
                {(!sidebarCollapsed || isMobile) && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                    D/M/Y
                  </span>
                )}
              </button>
            )}
          </div>
        )}

        {/* 4. Production */}
        {canSeeProduction && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                4. Production
              </div>
            )}
            <button
              onClick={() => navigateTo('production')}
              title="Looms & Lamination"
              className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'production'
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
        )}

        {/* 5. Finishing & Dispatch */}
        {canSeeDispatch && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                5. Finishing &amp; Dispatch
              </div>
            )}
            <button
              onClick={() => navigateTo('dispatch')}
              title="Bags & Dispatch"
              className={`w-full flex items-center justify-between px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'dispatch'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Truck className="w-4 h-4 shrink-0" />
                {(!sidebarCollapsed || isMobile) && <span className="truncate">Bags &amp; Dispatch</span>}
              </span>
              {(!sidebarCollapsed || isMobile) && (
                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                  LIVE
                </span>
              )}
            </button>
          </div>
        )}

        {/* Helpdesk & Support Tickets */}
        <div className="space-y-1">
          {(!sidebarCollapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Helpdesk &amp; Alerts
            </div>
          )}
          <button
            onClick={() => navigateTo('tickets')}
            title="Tickets & Alerts"
            className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              activeTab === 'tickets'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Ticket className="w-4 h-4 shrink-0" />
            {(!sidebarCollapsed || isMobile) && <span className="truncate">Tickets &amp; Alerts</span>}
          </button>
          <button
            onClick={() => navigateTo('profile')}
            title="My Profile & Team"
            className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              activeTab === 'profile'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <UserCircle className="w-4 h-4 shrink-0" />
            {(!sidebarCollapsed || isMobile) && <span className="truncate">My Profile &amp; Team</span>}
          </button>
        </div>

        {/* Administration & Settings */}
        {adminNavItems.some((i) => i.visible) && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Administration
              </div>
            )}
            {adminNavItems
              .filter((i) => i.visible)
              .map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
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
        )}
      </div>

      {/* Bottom User Role Card */}
      <div className="p-3 border-t border-slate-800 shrink-0">
        {!sidebarCollapsed || isMobile ? (
          <button
            type="button"
            onClick={() => navigateTo('profile')}
            title="Open My Profile & Team Directory"
            className="w-full text-left p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-800 transition-colors flex items-center gap-2.5 cursor-pointer"
          >
            <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size="sm" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-white truncate">{user.name}</span>
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border shrink-0 ${tierColor}`}>
                  {formatRoleTier(user.tier)}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {user.empCode} • {DEPARTMENT_LABELS[user.departmentCode] || user.departmentCode}
              </div>
            </div>
          </button>
        ) : (
          <div className="flex justify-center">
            <UserAvatar
              name={user.name}
              avatarUrl={user.avatarUrl}
              size="sm"
              title={`${user.name} — Click to open Profile`}
              onClick={() => navigateTo('profile')}
            />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="h-screen overflow-hidden flex bg-slate-50">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 h-screen transition-all duration-200 ${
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

      {/* Main Column: Fixed Top Header + Scroll-Safe Content */}
      <div className="flex-1 min-w-0 flex flex-col h-screen overflow-hidden">
        <header className="bg-white border-b border-slate-200 shrink-0 z-30 h-14 px-4 flex items-center justify-between gap-4">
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
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">{TAB_TITLES[activeTab].title}</h1>
              <p className="text-[11px] text-slate-500 hidden sm:block truncate">{TAB_TITLES[activeTab].subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <NotificationBell
              refreshTrigger={alertRefreshKey}
              onNavigateTarget={handleNotificationNavigate}
              onOpenTickets={() => navigateTo('tickets')}
            />
            <UserAvatar
              name={user.name}
              avatarUrl={user.avatarUrl}
              size="sm"
              title={`${user.name} — My Profile & Team`}
              onClick={() => navigateTo('profile')}
              className="ring-1 ring-slate-200"
            />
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

        <main className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-2.5 sm:py-3">
          <div className="max-w-7xl w-full h-full min-h-0 mx-auto flex flex-col">
            {activeTab === 'dashboard' && canSeeOverview && (
              <DashboardView
                onOpenCategory={(code) => {
                  setCatShortcut(code);
                  navigateTo('masters');
                }}
              />
            )}
            {activeTab === 'masters' && canSeeMasters && <MasterCatalogView user={user} initialCategoryCode={catShortcut} />}
            {activeTab === 'parties' && canSeeMasters && <PartiesView user={user} />}
            {activeTab === 'po' && canSeeProcurement && <PurchaseOrdersView user={user} onOpenCompanySettings={() => navigateTo('settings')} />}
            {activeTab === 'inventory' && canSeeStore && <InwardOutwardView user={user} />}
            {activeTab === 'reports' && canSeeReports && <StockReportsView user={user} />}
            {activeTab === 'production' && canSeeProduction && <ProductionView user={user} />}
            {activeTab === 'dispatch' && canSeeDispatch && <BagsDispatchView user={user} />}
            {activeTab === 'tickets' && (
              <TicketsView user={user} onAlertsChanged={() => setAlertRefreshKey((k) => k + 1)} />
            )}
            {activeTab === 'profile' && <MyProfileView user={user} onUserUpdated={setUser} />}
            {activeTab === 'staff' && canSeeStaff && <StaffRbacView user={user} />}
            {activeTab === 'settings' && canSeeAdmin && <CompanySettingsView user={user} />}
          </div>
        </main>
      </div>
    </div>
  );
}
export default App;
