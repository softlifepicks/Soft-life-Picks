import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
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

export interface AdminNavItem {
  id: AdminSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['super_admin', 'editor', 'author'] },
  { id: 'reviews', label: 'Product Reviews', icon: FileText, roles: ['super_admin', 'editor', 'author'] },
  { id: 'blog', label: 'Blog Articles', icon: BookOpen, roles: ['super_admin', 'editor', 'author'] },
  { id: 'blog-categories', label: 'Blog Categories', icon: Tag, roles: ['super_admin', 'editor'] },
  { id: 'authors', label: 'Authors', icon: Users, roles: ['super_admin', 'editor'] },
  { id: 'products', label: 'Products', icon: Package, roles: ['super_admin', 'editor'] },
  { id: 'categories', label: 'Categories', icon: FolderTree, roles: ['super_admin', 'editor'] },
  { id: 'media', label: 'Media Library', icon: ImageIcon, roles: ['super_admin', 'editor', 'author'] },
  { id: 'homepage', label: 'Homepage Editor', icon: LayoutTemplate, roles: ['super_admin'] },
  { id: 'landing-pages', label: 'Landing Pages', icon: Rocket, roles: ['super_admin', 'editor'] },
  { id: 'seo', label: 'SEO Settings', icon: SearchCheck, roles: ['super_admin', 'editor'] },
  { id: 'affiliate', label: 'Affiliate Links', icon: Link2, roles: ['super_admin', 'editor'] },
  { id: 'ads', label: 'Advertising', icon: Megaphone, roles: ['super_admin', 'editor'] },
  { id: 'comments', label: 'Comments', icon: MessageCircle, roles: ['super_admin', 'editor'] },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, roles: ['super_admin', 'editor'] },
  { id: 'newsletter', label: 'Newsletter', icon: Mail, roles: ['super_admin'] },
  { id: 'messages', label: 'Contact Messages', icon: MessageSquare, roles: ['super_admin'] },
  { id: 'settings', label: 'Website Settings', icon: Globe, roles: ['super_admin'] },
  { id: 'users', label: 'Users & Roles', icon: Shield, roles: ['super_admin'] },
];

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  editor: 'Editor',
  author: 'Author',
};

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

  const visibleItems = ADMIN_NAV_ITEMS.filter((item) => item.roles.includes(role));
  const activeItem = ADMIN_NAV_ITEMS.find((item) => item.id === activeSection) || visibleItems[0];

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
          className="flex-1 p-3 space-y-1 overflow-y-auto overscroll-contain scroll-smooth"
          aria-label="Admin navigation"
        >
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const badgeCount = navBadges?.[item.id] ?? 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                title={!showLabels ? item.label : undefined}
                className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap cursor-pointer ${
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
                    className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#A56572]"
                    aria-label={`${badgeCount} pending`}
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#EFE8E1] space-y-1">
          <Link
            to="/blog"
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#5E5751] hover:bg-[#F8F4F0] hover:text-[#34312F] whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4 shrink-0 text-[#8C715B]" />
            {showLabels && <span>View Live Blog</span>}
          </Link>
          <Link
            to="/"
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#5E5751] hover:bg-[#F8F4F0] hover:text-[#34312F] whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4 shrink-0 text-[#8C715B]" />
            {showLabels && <span>View Website</span>}
          </Link>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#5E5751] hover:bg-[#F4E8E5]/70 hover:text-[#34312F] whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0 text-[#8C715B]" />
            {showLabels && <span>Logout</span>}
          </button>
        </div>
      </>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAF7F4] text-[#34312F] flex">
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
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-[#EAE1D8] px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0">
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
              <span className="hidden sm:inline">Admin CMS</span>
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
