import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderTree,
  Globe,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutTemplate,
  Link2,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  MessageCircle,
  MessageSquare,
  Package,
  Rocket,
  Search,
  SearchCheck,
  Shield,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { smoothScrollToTop } from '../../lib/smoothScroll';
import { ScrollToTopButton } from '../../components/ScrollToTopButton';
import { ThemeToggleButton } from '../../components/ThemeToggleButton';
import type { UserRole } from '../../types/cms';

export type AdminSection =
  | 'dashboard'
  | 'reviews'
  | 'blog'
  | 'blog-categories'
  | 'authors'
  | 'products'
  | 'categories'
  | 'media'
  | 'homepage'
  | 'landing-pages'
  | 'seo'
  | 'affiliate'
  | 'ads'
  | 'comments'
  | 'analytics'
  | 'newsletter'
  | 'messages'
  | 'settings'
  | 'users';

export type AdminNavGroupId = 'overview' | 'content' | 'growth' | 'audience' | 'site';

export interface AdminNavItem {
  id: AdminSection;
  label: string;
  group: AdminNavGroupId;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

export interface AdminNavGroup {
  id: AdminNavGroupId;
  label: string;
}

export const ADMIN_NAV_GROUPS: AdminNavGroup[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'growth', label: 'Growth & Campaigns' },
  { id: 'content', label: 'Content' },
  { id: 'audience', label: 'Audience' },
  { id: 'site', label: 'Site & Team' },
];

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'overview', icon: LayoutDashboard, roles: ['super_admin', 'editor', 'author'] },
  { id: 'analytics', label: 'Analytics', group: 'overview', icon: BarChart3, roles: ['super_admin', 'editor'] },

  { id: 'landing-pages', label: 'Landing Pages', group: 'growth', icon: Rocket, roles: ['super_admin', 'editor'] },
  { id: 'affiliate', label: 'Affiliate Links', group: 'growth', icon: Link2, roles: ['super_admin', 'editor'] },
  { id: 'ads', label: 'Advertising', group: 'growth', icon: Megaphone, roles: ['super_admin', 'editor'] },
  { id: 'seo', label: 'SEO & Tags', group: 'growth', icon: SearchCheck, roles: ['super_admin', 'editor'] },

  { id: 'reviews', label: 'Product Reviews', group: 'content', icon: FileText, roles: ['super_admin', 'editor', 'author'] },
  { id: 'blog', label: 'Blog Articles', group: 'content', icon: BookOpen, roles: ['super_admin', 'editor', 'author'] },
  { id: 'products', label: 'Products', group: 'content', icon: Package, roles: ['super_admin', 'editor'] },
  { id: 'categories', label: 'Categories', group: 'content', icon: FolderTree, roles: ['super_admin', 'editor'] },
  { id: 'blog-categories', label: 'Blog Categories', group: 'content', icon: Tag, roles: ['super_admin', 'editor'] },
  { id: 'authors', label: 'Authors', group: 'content', icon: Users, roles: ['super_admin', 'editor'] },
  { id: 'media', label: 'Media Library', group: 'content', icon: ImageIcon, roles: ['super_admin', 'editor', 'author'] },

  { id: 'comments', label: 'Comments', group: 'audience', icon: MessageCircle, roles: ['super_admin', 'editor'] },
  { id: 'newsletter', label: 'Newsletter', group: 'audience', icon: Mail, roles: ['super_admin'] },
  { id: 'messages', label: 'Contact Messages', group: 'audience', icon: MessageSquare, roles: ['super_admin'] },

  { id: 'homepage', label: 'Homepage Editor', group: 'site', icon: LayoutTemplate, roles: ['super_admin'] },
  { id: 'settings', label: 'Website Settings', group: 'site', icon: Globe, roles: ['super_admin'] },
  { id: 'users', label: 'Users & Roles', group: 'site', icon: Shield, roles: ['super_admin'] },
];

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  editor: 'Editor',
  author: 'Author',
};

const NAV_GROUPS_STORAGE_KEY = 'slp_admin_nav_groups_v1';

interface AdminShellProps {
  activeSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  navBadges?: Partial<Record<AdminSection, number>>;
  onOpenSearch?: () => void;
  children: React.ReactNode;
}

export function AdminShell({
  activeSection,
  onSelectSection,
  navBadges,
  onOpenSearch,
  children,
}: AdminShellProps) {
  const { authReady, isAuthorizedTeamMember, cmsUser, role, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<AdminNavGroupId, boolean>>(() => {
    const defaults: Record<AdminNavGroupId, boolean> = {
      overview: true,
      growth: true,
      content: true,
      audience: false,
      site: false,
    };
    if (typeof window === 'undefined') return defaults;
    try {
      const saved = window.localStorage.getItem(NAV_GROUPS_STORAGE_KEY);
      if (!saved) return defaults;
      const parsed = JSON.parse(saved) as Partial<Record<AdminNavGroupId, boolean>>;
      return { ...defaults, ...parsed };
    } catch {
      return defaults;
    }
  });

  const visibleItems = useMemo(
    () => (role ? ADMIN_NAV_ITEMS.filter((item) => item.roles.includes(role)) : []),
    [role]
  );

  const activeItem =
    ADMIN_NAV_ITEMS.find((item) => item.id === activeSection) || visibleItems[0];

  const groupedSections = useMemo(() => {
    return ADMIN_NAV_GROUPS.map((group) => {
      const items = visibleItems.filter((item) => item.group === group.id);
      const badgeTotal = items.reduce((sum, item) => sum + (navBadges?.[item.id] ?? 0), 0);
      return { ...group, items, badgeTotal };
    }).filter((g) => g.items.length > 0);
  }, [visibleItems, navBadges]);

  const activeGroup = groupedSections.find((g) =>
    g.items.some((item) => item.id === activeSection)
  );
  const hasSiblingTabs = Boolean(activeGroup && activeGroup.items.length > 1);
  const headerRef = useRef<HTMLElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState<number>(hasSiblingTabs ? 104 : 64);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.ceil(el.getBoundingClientRect().height);
      if (next > 0) setHeaderHeight(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasSiblingTabs, activeSection, authReady, isAuthorizedTeamMember]);

  // Ensure the active group is always expanded when navigating directly to a route.
  useEffect(() => {
    if (!activeItem) return;
    setOpenGroups((prev) => {
      if (prev[activeItem.group]) return prev;
      return { ...prev, [activeItem.group]: true };
    });
  }, [activeItem]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FFFDFC] flex items-center justify-center text-sm text-[#7B736C]">
        Verifying editorial session...
      </div>
    );
  }

  if (!isAuthorizedTeamMember || !cmsUser || !role) {
    return <Navigate to="/admin/login" replace />;
  }

  const toggleGroup = (groupId: AdminNavGroupId) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        window.localStorage.setItem(NAV_GROUPS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleSelect = (section: AdminSection) => {
    onSelectSection(section);
    setMobileOpen(false);
    smoothScrollToTop();
  };

  const renderNavContent = (isMobileDrawer: boolean) => {
    const showLabels = isMobileDrawer || !collapsed;
    return (
      <>
        <div className="h-16 px-4 border-b border-[#EFE8E1] flex items-center justify-between shrink-0">
          {showLabels && (
            <span className="font-serif text-xl font-semibold text-[#34312F] truncate">
              SoftLifePicks
            </span>
          )}
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="p-2 rounded-lg text-[#6B645E] hover:bg-[#F8F4F0] ml-auto cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="p-2 rounded-lg text-[#6B645E] hover:bg-[#F8F4F0] ml-auto cursor-pointer"
            >
              {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        <nav
          className="flex-1 p-3 space-y-2.5 overflow-y-auto overscroll-contain scroll-smooth"
          aria-label="Admin navigation"
        >
          {groupedSections.map((group) => {
            const isExpanded = !showLabels || openGroups[group.id];
            return (
              <div key={group.id} className="space-y-0.5">
                {showLabels ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={isExpanded}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C7F74] hover:text-[#34312F] cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span>{group.label}</span>
                      {group.badgeTotal > 0 && !isExpanded && (
                        <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[#A56572] text-white text-[9px] font-semibold tabular-nums">
                          {group.badgeTotal > 99 ? '99+' : group.badgeTotal}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                        isExpanded ? 'rotate-0' : '-rotate-90'
                      }`}
                    />
                  </button>
                ) : (
                  <div className="h-px bg-[#EFE8E1] mx-2 my-1.5" />
                )}

                {isExpanded && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = activeSection === item.id;
                      const badgeCount = navBadges?.[item.id] ?? 0;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelect(item.id)}
                          title={!showLabels ? item.label : undefined}
                          className={`relative w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-[#F4E8E5] text-[#34312F] font-medium'
                              : 'text-[#5E5751] hover:bg-[#F8F4F0] hover:text-[#34312F]'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              active ? 'text-[#A56572]' : 'text-[#8C715B]'
                            }`}
                          />
                          {showLabels && <span className="truncate flex-1 text-left">{item.label}</span>}
                          {badgeCount > 0 && showLabels && (
                            <span className="ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#A56572] text-white text-[10px] font-semibold tabular-nums">
                              {badgeCount > 99 ? '99+' : badgeCount}
                            </span>
                          )}
                          {badgeCount > 0 && !showLabels && (
                            <span
                              className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-[#A56572]"
                              aria-label={`${badgeCount} pending`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#EFE8E1] space-y-1">
          <Link
            to="/blog"
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-[#5E5751] hover:bg-[#F8F4F0] hover:text-[#34312F] whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4 shrink-0 text-[#8C715B]" />
            {showLabels && <span>View Live Blog</span>}
          </Link>
          <Link
            to="/"
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-[#5E5751] hover:bg-[#F8F4F0] hover:text-[#34312F] whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4 shrink-0 text-[#8C715B]" />
            {showLabels && <span>View Website</span>}
          </Link>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-[#5E5751] hover:bg-[#F4E8E5]/70 hover:text-[#34312F] whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0 text-[#8C715B]" />
            {showLabels && <span>Logout</span>}
          </button>
        </div>
      </>
    );
  };

  return (
    <div
      className="min-h-screen bg-[#FAF7F4] text-[#34312F] flex"
      style={{ '--admin-sticky-top': `${headerHeight}px` } as React.CSSProperties}
    >
      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation menu"
        >
          <div
            className="fixed inset-0 bg-[#1F1A17]/45 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full bg-white border-r border-[#EAE1D8] flex flex-col shadow-xl">
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Desktop Collapsible Sticky Sidebar */}
      <aside
        className={`hidden md:flex sticky top-0 h-screen bg-white border-r border-[#EAE1D8] flex-col shrink-0 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          ref={headerRef}
          className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#EAE1D8] shrink-0"
        >
          <div className="h-16 px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="md:hidden p-2 -ml-1 rounded-lg text-[#5E5751] hover:bg-[#F8F4F0] cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="text-sm text-[#7B736C] flex items-center gap-2 truncate">
                <span className="hidden sm:inline">{activeGroup?.label || 'Admin'}</span>
                <span aria-hidden="true" className="hidden sm:inline">/</span>
                <span className="text-[#34312F] font-medium truncate">{activeItem?.label}</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 sm:gap-3 text-xs text-[#5E5751] shrink-0">
              {onOpenSearch && (
                <button
                  type="button"
                  onClick={onOpenSearch}
                  aria-label="Quick search admin"
                  className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg border border-[#EAE1D8] bg-[#FAF7F4] text-[#6B645E] hover:border-[#C9A98F] hover:text-[#34312F] cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Search…</span>
                  <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium bg-white border border-[#E5DBD1] rounded text-[#8C715B]">
                    ⌘K
                  </kbd>
                </button>
              )}
              <span className="hidden lg:inline font-medium text-[#34312F]">{cmsUser.displayName}</span>
              <span aria-hidden="true" className="hidden lg:inline">·</span>
              <span className="hidden sm:inline text-[#8C715B]">{ROLE_LABELS[role]}</span>
              <ThemeToggleButton />
            </div>
          </div>

          {/* Cleaner Grouped Sibling Tab Strip */}
          {activeGroup && activeGroup.items.length > 1 && (
            <div className="px-4 sm:px-6 border-t border-[#F4EEE7] flex items-center gap-1 overflow-x-auto no-scrollbar">
              {activeGroup.items.map((item) => {
                const active = activeSection === item.id;
                const badgeCount = navBadges?.[item.id] ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`relative inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                      active
                        ? 'border-[#A56572] text-[#34312F]'
                        : 'border-transparent text-[#7B736C] hover:text-[#34312F]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {badgeCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-[#A56572] text-white text-[9px] font-semibold tabular-nums">
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 overflow-x-clip">
          <div key={activeSection} className="page-transition">
            {children}
          </div>
        </main>
      </div>
      <ScrollToTopButton />
    </div>
  );
}
