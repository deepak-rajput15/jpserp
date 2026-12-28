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
  Sparkles,
  Layers,
} from 'lucide-react';
import { apiFetch, getStoredToken, setStoredToken, type SessionUser } from './lib/api';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { MasterCatalogView } from './components/MasterCatalogView';
import { PartiesView } from './components/PartiesView';
import { StaffRbacView } from './components/StaffRbacView';
import { InwardOutwardView } from './components/InwardOutwardView';
import { StockReportsView } from './components/StockReportsView';
import { WipPlannerView } from './components/WipPlannerView';
import { ProductionView } from './components/ProductionView';
import { PurchaseOrdersView } from './components/PurchaseOrdersView';
import { CustomerOrdersView } from './components/CustomerOrdersView';
import { CompanySettingsView } from './components/CompanySettingsView';
import { BagsDispatchView } from './components/BagsDispatchView';
import { TicketsView } from './components/TicketsView';
import { MyProfileView } from './components/MyProfileView';
import { NotificationBell } from './components/NotificationBell';
import { UserAvatar } from './components/erp/UserAvatar';
import { FloatingAiVoiceWidget } from './components/erp/FloatingAiVoiceWidget';
import { SiriOrbIcon } from './components/erp/SiriOrbIcon';

type ActiveTab =
  | 'dashboard'
  | 'masters'
  | 'parties'
  | 'staff'
  | 'inventory'
  | 'reports'
  | 'wipPlanner'
  | 'production'
  | 'dispatch'
  | 'po'
  | 'customerOrders'
  | 'tickets'
  | 'profile'
  | 'settings';

const TAB_TITLES: Record<ActiveTab, { title: string; subtitle: string }> = {
  dashboard: { title: 'Factory Overview', subtitle: '21 KEY Modules, Live Charts & Current Stock Summary' },
  masters: { title: 'Master Products Catalog', subtitle: 'Raw Materials, WIP & Finished Goods (KEY 1–21)' },
  parties: { title: 'Vendors, Customers & Liners', subtitle: 'Party Directory, Liner Specs & Vendor Rates' },
  po: { title: 'Purchase Orders (PO)', subtitle: 'Department PO Requisition, Admin OK/Amend, Purchase Release & GRN Sync' },
  customerOrders: {
    title: 'Customer Orders (AI PO)',
    subtitle: 'AI PDF / Photo Customer PO Intake, New Customer Onboarding & Human Verification',
  },
  inventory: { title: 'Inward / Outward & Roll Ledger', subtitle: 'GRN Receiving, Roll/Lot Dept Issue & Live Closing Stock' },
  reports: { title: 'Stock Reports (Daily / Monthly / Yearly)', subtitle: 'Opening Stock, Period Inward/Outward, Closing Balance & Excel Export' },
  wipPlanner: {
    title: 'WIP & FG Material Planner',
    subtitle: 'NEW WIP Cascade, FABRIC CONSOLIDATE, BOPP Order Sheet & Customer PO Linked Capacity',
  },
  production: { title: 'Looms, Lamination & Wastage', subtitle: 'Extrusion, PP/Film/Paper Lamination, Party KP Jobwork & Yield %' },
  dispatch: { title: 'Finishing, Bags & Dispatch', subtitle: 'Cutting, Stitching, Bale Packing, Delivery Challans & Liner Buffer' },
  tickets: { title: 'Support Tickets & Workflow Alerts', subtitle: 'Department Issues, PO Approvals & Production Stock Alerts' },
  profile: { title: 'My Profile & Team Directory', subtitle: 'Maintain personal details, upload profile photo & browse colleagues' },
  staff: { title: 'Staff & Role Permissions', subtitle: 'Department Access, Module Permissions & Rate Control' },
  settings: { title: 'Company Profile & PO Settings', subtitle: 'Buyer Bill-To / Ship-To Address, GSTIN & Default PO Terms' },
};

// Set to false after client demo to re-enable Production, Dispatch, Helpdesk & Admin
const DEMO_ONLY_MASTERS_AND_PROCUREMENT = false;
const DEMO_ENABLED_TABS = new Set<ActiveTab>(['dashboard', 'masters', 'parties', 'po', 'customerOrders', 'inventory', 'reports']);

function isTabEnabledForDemo(tab: ActiveTab): boolean {
  return !DEMO_ONLY_MASTERS_AND_PROCUREMENT || DEMO_ENABLED_TABS.has(tab);
}

function isTabAllowed(tab: ActiveTab, user: SessionUser): boolean {
  if (!isTabEnabledForDemo(tab)) return false;
  switch (tab) {
    case 'dashboard':
      return hasModuleAccess(user, 'OVERVIEW');
    case 'masters':
    case 'parties':
      return hasModuleAccess(user, 'MASTERS');
    case 'po':
      return hasModuleAccess(user, 'PROCUREMENT');
    case 'customerOrders':
      return (
        hasPermission(user, 'CUSTOMER_PO_READ') &&
        (hasModuleAccess(user, 'DISPATCH') ||
          hasModuleAccess(user, 'PROCUREMENT') ||
          hasModuleAccess(user, 'OVERVIEW') ||
          hasModuleAccess(user, 'MASTERS'))
      );
    case 'inventory':
      return hasModuleAccess(user, 'STORE');
    case 'reports':
      return hasPermission(user, 'INVENTORY_READ') && (hasModuleAccess(user, 'STORE') || hasModuleAccess(user, 'OVERVIEW'));
    case 'wipPlanner':
      return hasModuleAccess(user, 'OVERVIEW') || hasModuleAccess(user, 'PRODUCTION') || hasModuleAccess(user, 'DISPATCH');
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
  if (DEMO_ONLY_MASTERS_AND_PROCUREMENT) {
    if (hasModuleAccess(user, 'OVERVIEW')) return 'dashboard';
    if (hasModuleAccess(user, 'MASTERS')) return 'masters';
    if (hasModuleAccess(user, 'PROCUREMENT')) return 'po';
    if (hasModuleAccess(user, 'DISPATCH')) return 'customerOrders';
    if (hasModuleAccess(user, 'STORE')) return 'inventory';
    return 'masters';
  }
  if (hasModuleAccess(user, 'OVERVIEW')) return 'dashboard';
  if (hasModuleAccess(user, 'STORE')) return 'inventory';
  if (hasModuleAccess(user, 'PRODUCTION')) return 'production';
  if (hasModuleAccess(user, 'DISPATCH')) return 'dispatch';
  if (hasModuleAccess(user, 'PROCUREMENT')) return 'po';
  if (hasModuleAccess(user, 'MASTERS')) return 'masters';
  if (hasPermission(user, 'STAFF_VIEW_DEPT')) return 'staff';
  return 'settings';
}

const TAB_PATHS: Record<ActiveTab, string> = {
  dashboard: '/overview',
  masters: '/master-products',
  parties: '/vendors-parties',
  po: '/purchase-orders',
  customerOrders: '/customer-orders',
  inventory: '/inward-outward',
  reports: '/stock-reports',
  wipPlanner: '/wip-planner',
  production: '/production',
  dispatch: '/dispatch',
  tickets: '/tickets',
  profile: '/profile',
  staff: '/staff',
  settings: '/company-settings',
};

const PATH_TO_TAB: Record<string, ActiveTab> = Object.entries(TAB_PATHS).reduce(
  (acc, [tabKey, path]) => {
    acc[path] = tabKey as ActiveTab;
    return acc;
  },
  {
    '/masters': 'masters',
    '/parties': 'parties',
    '/po': 'po',
    '/orders': 'customerOrders',
    '/inventory': 'inventory',
    '/reports': 'reports',
  } as Record<string, ActiveTab>
);

const LAST_TAB_STORAGE_KEY = 'jps_erp_last_tab';

function parseTabFromLocation(): ActiveTab | null {
  if (typeof window === 'undefined') return null;
  const rawPath = window.location.pathname.replace(/\/+$/, '').toLowerCase() || '/';
  if (PATH_TO_TAB[rawPath]) return PATH_TO_TAB[rawPath];
  const hashPath = window.location.hash.replace(/^#/, '').replace(/\/+$/, '').toLowerCase();
  if (hashPath && PATH_TO_TAB[hashPath]) return PATH_TO_TAB[hashPath];
  return null;
}

function getStoredTab(): ActiveTab | null {
  try {
    const v = localStorage.getItem(LAST_TAB_STORAGE_KEY);
    if (v && v in TAB_PATHS) return v as ActiveTab;
  } catch {
    // ignore storage errors
  }
  return null;
}

function syncBrowserUrl(targetTab: ActiveTab, replace = false) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_TAB_STORAGE_KEY, targetTab);
  } catch {
    // ignore storage errors
  }
  const targetPath = TAB_PATHS[targetTab] || '/';
  const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
  if (currentPath === targetPath && !window.location.hash) return;
  if (replace) {
    window.history.replaceState({ tab: targetTab }, '', targetPath);
  } else {
    window.history.pushState({ tab: targetTab }, '', targetPath);
  }
}

function resolveInitialTab(user: SessionUser): ActiveTab {
  const fromUrl = parseTabFromLocation();
  if (fromUrl && isTabAllowed(fromUrl, user)) return fromUrl;
  const fromStorage = getStoredTab();
  if (fromStorage && isTabAllowed(fromStorage, user)) return fromStorage;
  return getLandingTab(user);
}

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<ActiveTab>(() => parseTabFromLocation() || getStoredTab() || 'masters');
  const [catShortcut, setCatShortcut] = useState<string | undefined>(undefined);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [alertRefreshKey, setAlertRefreshKey] = useState(0);
  const [voiceAssistantOpen, setVoiceAssistantOpen] = useState(false);

  useEffect(() => {
    const tok = getStoredToken();
    if (!tok) {
      setBooting(false);
      return;
    }
    apiFetch<SessionUser>('/api/v1/auth/me')
      .then((u) => {
        setUser(u);
        const initial = resolveInitialTab(u);
        setTab(initial);
        syncBrowserUrl(initial, true);
      })
      .catch(() => setStoredToken(null))
      .finally(() => setBooting(false));

    const onAuthExpired = () => {
      setStoredToken(null);
      setUser(null);
      setVoiceAssistantOpen(false);
    };
    window.addEventListener('jps-auth-expired', onAuthExpired);
    return () => window.removeEventListener('jps-auth-expired', onAuthExpired);
  }, []);

  useEffect(() => {
    if (!user) return;
    const onPopState = () => {
      const fromUrl = parseTabFromLocation();
      const target = fromUrl && isTabAllowed(fromUrl, user) ? fromUrl : getLandingTab(user);
      setTab(target);
      try {
        localStorage.setItem(LAST_TAB_STORAGE_KEY, target);
      } catch {
        // ignore
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user]);

  useEffect(() => {
    if (!user) {
      document.title = 'JPS Cloud ERP';
      return;
    }
    const active = isTabAllowed(tab, user) ? tab : getLandingTab(user);
    document.title = `${TAB_TITLES[active].title} — JPS Cloud ERP`;
  }, [user, tab]);

  function handleLoginSuccess(u: SessionUser) {
    setUser(u);
    const initial = resolveInitialTab(u);
    setTab(initial);
    syncBrowserUrl(initial, true);
  }

  function logout() {
    setStoredToken(null);
    try {
      localStorage.removeItem(LAST_TAB_STORAGE_KEY);
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/');
    }
    setUser(null);
  }

  function navigateTo(nextTab: ActiveTab, categoryCode?: string) {
    if (user && !isTabAllowed(nextTab, user)) return;
    if (categoryCode !== undefined) setCatShortcut(categoryCode);
    setTab(nextTab);
    syncBrowserUrl(nextTab, false);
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
    if (!DEMO_ONLY_MASTERS_AND_PROCUREMENT && (candidate === 'production' || candidate === 'dispatch') && hasModuleAccess(user, 'STORE')) {
      navigateTo('inventory');
      return;
    }
    if (isTabAllowed('tickets', user)) {
      navigateTo('tickets');
    } else if (isTabAllowed('po', user)) {
      navigateTo('po');
    }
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
  const canSeeCustomerOrders =
    hasPermission(user, 'CUSTOMER_PO_READ') &&
    (hasModuleAccess(user, 'DISPATCH') ||
      hasModuleAccess(user, 'PROCUREMENT') ||
      hasModuleAccess(user, 'OVERVIEW') ||
      hasModuleAccess(user, 'MASTERS'));
  const canSeeStore = hasModuleAccess(user, 'STORE');
  const canSeeReports =
    hasPermission(user, 'INVENTORY_READ') &&
    (hasModuleAccess(user, 'STORE') || hasModuleAccess(user, 'OVERVIEW'));
  const canSeeProduction = hasModuleAccess(user, 'PRODUCTION');
  const canSeeWipPlanner = canSeeOverview || canSeeProduction || hasModuleAccess(user, 'DISPATCH');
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

  const canOpenProfile = isTabAllowed('profile', user);
  const canOpenSettings = isTabAllowed('settings', user);

  const renderSidebarItem = (
    isMobile: boolean,
    opts: {
      id: ActiveTab;
      label: string;
      icon: typeof LayoutDashboard;
      activeBgCls?: string;
      liveBadge?: { text: string; cls: string };
    }
  ) => {
    const Icon = opts.icon;
    const enabled = isTabEnabledForDemo(opts.id);
    const active = activeTab === opts.id && enabled;
    const collapsed = sidebarCollapsed && !isMobile;

    if (!enabled) {
      return (
        <button
          key={opts.id}
          type="button"
          disabled
          aria-disabled="true"
          title={`${opts.label} — Coming Soon`}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium text-slate-500/90 opacity-75 cursor-not-allowed"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Icon className="w-4 h-4 shrink-0 text-slate-500" />
            {!collapsed && <span className="truncate">{opts.label}</span>}
          </span>
          {!collapsed && (
            <span className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700/80 text-slate-400 text-[9px] font-semibold tracking-wide whitespace-nowrap shrink-0">
              Coming Soon
            </span>
          )}
        </button>
      );
    }

    return (
      <button
        key={opts.id}
        type="button"
        onClick={() => navigateTo(opts.id)}
        title={opts.label}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
          active
            ? `${opts.activeBgCls || 'bg-indigo-600'} text-white shadow-sm`
            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">{opts.label}</span>}
        </span>
        {!collapsed && opts.liveBadge && (
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${opts.liveBadge.cls}`}>
            {opts.liveBadge.text}
          </span>
        )}
      </button>
    );
  };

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
            {renderSidebarItem(isMobile, {
              id: 'dashboard',
              label: 'Overview',
              icon: LayoutDashboard,
            })}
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
              .map((item) =>
                renderSidebarItem(isMobile, {
                  id: item.id,
                  label: item.label,
                  icon: item.icon,
                })
              )}
          </div>
        )}

        {/* 2. Procurement & Customer Sales PO */}
        {(canSeeProcurement || canSeeCustomerOrders) && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                2. Procurement &amp; Sales PO
              </div>
            )}
            {canSeeProcurement &&
              renderSidebarItem(isMobile, {
                id: 'po',
                label: 'Purchase Orders',
                icon: FileText,
                activeBgCls: 'bg-sky-600',
                liveBadge: { text: 'LIVE', cls: 'bg-sky-500/20 text-sky-300' },
              })}
            {canSeeCustomerOrders &&
              renderSidebarItem(isMobile, {
                id: 'customerOrders',
                label: 'Customer Orders (AI PO)',
                icon: Sparkles,
                activeBgCls: 'bg-indigo-600',
                liveBadge: { text: 'AI PO', cls: 'bg-indigo-500/25 text-indigo-300' },
              })}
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
            {canSeeStore &&
              renderSidebarItem(isMobile, {
                id: 'inventory',
                label: 'Inward / Outward',
                icon: ArrowDownUp,
                activeBgCls: 'bg-emerald-600',
                liveBadge: { text: 'LIVE', cls: 'bg-emerald-500/20 text-emerald-300' },
              })}
            {canSeeReports &&
              renderSidebarItem(isMobile, {
                id: 'reports',
                label: 'Stock Reports',
                icon: BarChart3,
                activeBgCls: 'bg-emerald-600',
                liveBadge: { text: 'D/M/Y', cls: 'bg-emerald-500/20 text-emerald-300' },
              })}
          </div>
        )}

        {/* 4. Production & WIP Planning */}
        {(canSeeProduction || canSeeWipPlanner) && (
          <div className="space-y-1">
            {(!sidebarCollapsed || isMobile) && (
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                4. Production &amp; WIP
              </div>
            )}
            {canSeeWipPlanner &&
              renderSidebarItem(isMobile, {
                id: 'wipPlanner',
                label: 'WIP & FG Planner',
                icon: Layers,
                activeBgCls: 'bg-indigo-600',
                liveBadge: { text: 'WIP·FG', cls: 'bg-amber-400/20 text-amber-300' },
              })}
            {canSeeProduction &&
              renderSidebarItem(isMobile, {
                id: 'production',
                label: 'Looms & Lamination',
                icon: Factory,
                liveBadge: { text: 'LIVE', cls: 'bg-indigo-500/20 text-indigo-300' },
              })}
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
            {renderSidebarItem(isMobile, {
              id: 'dispatch',
              label: 'Bags & Dispatch',
              icon: Truck,
              activeBgCls: 'bg-rose-600',
              liveBadge: { text: 'LIVE', cls: 'bg-rose-500/20 text-rose-300' },
            })}
          </div>
        )}

        {/* Helpdesk & Support Tickets */}
        <div className="space-y-1">
          {(!sidebarCollapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Helpdesk &amp; Alerts
            </div>
          )}
          {renderSidebarItem(isMobile, {
            id: 'tickets',
            label: 'Tickets & Alerts',
            icon: Ticket,
            activeBgCls: 'bg-amber-600',
          })}
          {renderSidebarItem(isMobile, {
            id: 'profile',
            label: 'My Profile & Team',
            icon: UserCircle,
          })}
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
              .map((item) =>
                renderSidebarItem(isMobile, {
                  id: item.id,
                  label: item.label,
                  icon: item.icon,
                })
              )}
          </div>
        )}
      </div>

      {/* Bottom User Role Card */}
      <div className="p-3 border-t border-slate-800 shrink-0">
        {!sidebarCollapsed || isMobile ? (
          <button
            type="button"
            disabled={!canOpenProfile}
            onClick={canOpenProfile ? () => navigateTo('profile') : undefined}
            title={canOpenProfile ? 'Open My Profile & Team Directory' : user.name}
            className={`w-full text-left p-2.5 rounded-xl bg-slate-800/80 transition-colors flex items-center gap-2.5 ${
              canOpenProfile ? 'hover:bg-slate-800 cursor-pointer' : 'cursor-default'
            }`}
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
              title={canOpenProfile ? `${user.name} — Click to open Profile` : user.name}
              onClick={canOpenProfile ? () => navigateTo('profile') : undefined}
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
            <button
              type="button"
              onClick={() => setVoiceAssistantOpen((v) => !v)}
              title="Toggle Floating AI Voice Assistant"
              className="inline-flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-full bg-slate-950 hover:bg-slate-900 text-white text-xs font-semibold shadow-sm ring-1 ring-white/15 cursor-pointer transition-colors"
            >
              <SiriOrbIcon size={20} />
              <span className="hidden sm:inline">AI Voice</span>
            </button>
            <NotificationBell
              refreshTrigger={alertRefreshKey}
              onNavigateTarget={handleNotificationNavigate}
              onOpenTickets={() => navigateTo('tickets')}
            />
            <UserAvatar
              name={user.name}
              avatarUrl={user.avatarUrl}
              size="sm"
              title={canOpenProfile ? `${user.name} — My Profile & Team` : user.name}
              onClick={canOpenProfile ? () => navigateTo('profile') : undefined}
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
            {!isTabAllowed(activeTab, user) && (
              <div className="m-auto max-w-md bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-2 shadow-2xs">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-700">
                  Client Demo Mode
                </span>
                <h2 className="text-base font-bold text-slate-900">Master Data, Procurement &amp; Store Demo</h2>
                <p className="text-xs text-slate-500">
                  Other modules are marked Coming Soon for this demo. Sign in with Owner / Admin (`OWN001`), Accounts (`MGR002`), or Store (`MGR001`) to view active modules.
                </p>
              </div>
            )}
            {activeTab === 'dashboard' && canSeeOverview && isTabAllowed('dashboard', user) && (
              <DashboardView
                user={user}
                onOpenCategory={(code) => {
                  setCatShortcut(code);
                  navigateTo('masters');
                }}
                onOpenTab={(next) => {
                  if (next in TAB_PATHS) {
                    navigateTo(next as ActiveTab);
                  }
                }}
              />
            )}
            {activeTab === 'masters' && canSeeMasters && <MasterCatalogView user={user} initialCategoryCode={catShortcut} />}
            {activeTab === 'parties' && canSeeMasters && <PartiesView user={user} />}
            {activeTab === 'po' && canSeeProcurement && (
              <PurchaseOrdersView
                user={user}
                onOpenCompanySettings={canOpenSettings ? () => navigateTo('settings') : undefined}
              />
            )}
            {activeTab === 'customerOrders' && canSeeCustomerOrders && isTabAllowed('customerOrders', user) && (
              <CustomerOrdersView user={user} />
            )}
            {activeTab === 'inventory' && canSeeStore && isTabAllowed('inventory', user) && <InwardOutwardView user={user} />}
            {activeTab === 'reports' && canSeeReports && isTabAllowed('reports', user) && <StockReportsView user={user} />}
            {activeTab === 'wipPlanner' && canSeeWipPlanner && isTabAllowed('wipPlanner', user) && (
              <WipPlannerView
                user={user}
                onNavigate={(t, cat) => navigateTo(t, cat)}
              />
            )}
            {activeTab === 'production' && canSeeProduction && isTabAllowed('production', user) && <ProductionView user={user} />}
            {activeTab === 'dispatch' && canSeeDispatch && isTabAllowed('dispatch', user) && <BagsDispatchView user={user} />}
            {activeTab === 'tickets' && isTabAllowed('tickets', user) && (
              <TicketsView user={user} onAlertsChanged={() => setAlertRefreshKey((k) => k + 1)} />
            )}
            {activeTab === 'profile' && isTabAllowed('profile', user) && <MyProfileView user={user} onUserUpdated={setUser} />}
            {activeTab === 'staff' && canSeeStaff && isTabAllowed('staff', user) && <StaffRbacView user={user} />}
            {activeTab === 'settings' && canSeeAdmin && isTabAllowed('settings', user) && <CompanySettingsView user={user} />}
          </div>
        </main>
      </div>

      <FloatingAiVoiceWidget
        user={user}
        open={voiceAssistantOpen}
        onOpenChange={setVoiceAssistantOpen}
        currentTab={activeTab}
        onNavigateTab={(next) => {
          if (next in TAB_PATHS) {
            navigateTo(next as ActiveTab);
          }
        }}
      />
    </div>
  );
}
export default App;
