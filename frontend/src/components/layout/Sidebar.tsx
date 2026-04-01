import { useState } from 'react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAppStore } from '@/store/useAppStore';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard, Server, Layers, Activity, Box, Container, Database, Monitor,
  GitBranch, Workflow, Timer, Globe, Network, Shield, Lock, HardDrive, Package,
  Archive, FileText, Users, BarChart3, Ruler, UserCheck, Zap, Code2, Bell,
  Anchor, Ship, CloudCog, Rocket, Trash2, Plus, AlertTriangle, Terminal, Clock,
  ChevronDown, ChevronRight, type LucideIcon
} from 'lucide-react';

interface SidebarProps {
  collapsed: boolean;
}

interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  search?: string;
}

interface SidebarSection {
  title: string;
  items: NavItem[];
  collapsible?: boolean;
}

const sections: SidebarSection[] = [
  {
    title: 'CLUSTER',
    items: [
      { label: 'Cluster Overview', path: '/cluster', icon: LayoutDashboard },
      { label: 'Namespaces', path: '/namespaces', icon: Layers },
      { label: 'Events', path: '/events', icon: Activity },
      { label: 'Nodes', path: '/nodes', icon: Server },
    ],
  },
  {
    title: 'WORKLOADS',
    collapsible: true,
    items: [
      { label: 'Pods', path: '/pods', icon: Box },
      { label: 'Deployments', path: '/workloads', icon: Container, search: '?tab=deployments' },
      { label: 'StatefulSets', path: '/workloads', icon: Database, search: '?tab=statefulsets' },
      { label: 'DaemonSets', path: '/workloads', icon: Monitor, search: '?tab=daemonsets' },
      { label: 'ReplicaSets', path: '/workloads', icon: GitBranch, search: '?tab=replicasets' },
      { label: 'Jobs', path: '/workloads', icon: Workflow, search: '?tab=jobs' },
      { label: 'CronJobs', path: '/workloads', icon: Timer, search: '?tab=cronjobs' },
    ],
  },
  {
    title: 'DISCOVERY & NETWORK',
    collapsible: true,
    items: [
      { label: 'Services', path: '/services', icon: Globe },
      { label: 'Ingresses', path: '/services', icon: Network, search: '?tab=ingresses' },
      { label: 'Network Policies', path: '/services', icon: Shield, search: '?tab=networkpolicies' },
    ],
  },
  {
    title: 'ISTIO',
    collapsible: true,
    items: [
      { label: 'Virtual Services', path: '/istio', icon: Globe, search: '?tab=virtualservices' },
      { label: 'Destination Rules', path: '/istio', icon: Network, search: '?tab=destinationrules' },
      { label: 'Peer Auth', path: '/istio', icon: Shield, search: '?tab=peerauth' },
      { label: 'Authz Policies', path: '/istio', icon: Lock, search: '?tab=authzpolicies' },
    ],
  },
  {
    title: 'STORAGE',
    collapsible: true,
    items: [
      { label: 'Persistent Volumes', path: '/storage', icon: HardDrive, search: '?tab=pvs' },
      { label: 'Volume Claims', path: '/storage', icon: Package, search: '?tab=pvcs' },
      { label: 'Storage Classes', path: '/storage', icon: Archive, search: '?tab=storageclasses' },
    ],
  },
  {
    title: 'CONFIGURATION',
    collapsible: true,
    items: [
      { label: 'ConfigMaps', path: '/config', icon: FileText, search: '?tab=configmaps' },
      { label: 'Secrets', path: '/config', icon: Lock, search: '?tab=secrets' },
      { label: 'Resource Quotas', path: '/config', icon: BarChart3, search: '?tab=resourcequotas' },
      { label: 'Limit Ranges', path: '/config', icon: Ruler, search: '?tab=limitranges' },
      { label: 'Service Accounts', path: '/config', icon: UserCheck, search: '?tab=serviceaccounts' },
      { label: 'RBAC', path: '/rbac', icon: Users },
    ],
  },
  {
    title: 'KYMA',
    collapsible: true,
    items: [
      { label: 'API Rules', path: '/kyma', icon: Zap, search: '?tab=apirules' },
      { label: 'Functions', path: '/kyma', icon: Code2, search: '?tab=functions' },
      { label: 'Subscriptions', path: '/kyma', icon: Bell, search: '?tab=subscriptions' },
    ],
  },
  {
    title: 'HELM',
    collapsible: true,
    items: [
      { label: 'Charts', path: '/helm', icon: Anchor, search: '?tab=charts' },
      { label: 'Releases', path: '/helm', icon: Ship, search: '?tab=releases' },
    ],
  },
  {
    title: 'TERRAFORM',
    collapsible: true,
    items: [
      { label: 'Plan', path: '/terraform', icon: CloudCog, search: '?action=plan' },
      { label: 'Apply', path: '/terraform', icon: Rocket, search: '?action=apply' },
      { label: 'Destroy', path: '/terraform', icon: Trash2, search: '?action=destroy' },
    ],
  },
  {
    title: 'LIFECYCLE',
    collapsible: true,
    items: [
      { label: 'Create Cluster', path: '/lifecycle', icon: Plus, search: '?action=create' },
      { label: 'Delete All', path: '/lifecycle', icon: AlertTriangle, search: '?action=delete' },
    ],
  },
  {
    title: 'OBSERVE',
    collapsible: true,
    items: [
      { label: 'Metrics', path: '/observe', icon: BarChart3, search: '?tab=metrics' },
      { label: 'Log Follow', path: '/observe', icon: Clock, search: '?tab=logs' },
    ],
  },
];

function SidebarSectionGroup({ section, collapsed }: { section: SidebarSection; collapsed: boolean }) {
  const [open, setOpen] = useState(!section.collapsible);
  const [searchParams] = useSearchParams();

  if (collapsed) {
    return (
      <div className="py-1">
        {section.items.map((item) => (
          <NavLink
            key={item.label}
            to={item.path + (item.search || '')}
            className={({ isActive }) => cn(
              'flex items-center justify-center h-8 w-8 mx-auto rounded-md transition-colors',
              isActive ? 'bg-accent/15 text-accent-hover' : 'text-kyma-subtle hover:text-kyma-text hover:bg-white/5'
            )}
            title={item.label}
          >
            <item.icon size={16} />
          </NavLink>
        ))}
      </div>
    );
  }

  return (
    <div className="mb-1">
      <button
        onClick={() => section.collapsible && setOpen((p) => !p)}
        className="w-full flex items-center gap-1 px-3 py-1.5 text-[10px] font-bold text-kyma-subtle uppercase tracking-widest hover:text-kyma-muted"
      >
        {section.collapsible && (open ? <ChevronDown size={10} /> : <ChevronRight size={10} />)}
        {section.title}
      </button>
      {open &&
        section.items.map((item) => {
          const fullPath = item.path + (item.search || '');
          return (
            <NavLink
              key={item.label}
              to={fullPath}
              className={({ isActive }) => {
                const tabMatch = item.search
                  ? searchParams.toString() === new URLSearchParams(item.search.slice(1)).toString() && isActive
                  : isActive;
                return cn(
                  'flex items-center gap-2.5 px-3 py-1.5 text-[13px] transition-all mx-1 rounded-md',
                  tabMatch
                    ? 'bg-accent/10 text-accent-hover border-l-2 border-accent font-medium'
                    : 'text-kyma-muted hover:text-kyma-text hover:bg-white/[0.04] border-l-2 border-transparent'
                );
              }}
            >
              <item.icon size={14} className="shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
    </div>
  );
}

export function Sidebar({ collapsed }: SidebarProps) {
  const { activeNamespace, setNamespace } = useAppStore();
  const { data: nsData } = useQuery({ queryKey: ['namespaces'], queryFn: api.namespaces, staleTime: 60000 });
  const namespaces = nsData?.items || nsData?.namespaces || [];

  return (
    <aside
      className={cn(
        'bg-sidebar border-r border-accent/[0.12] flex flex-col shrink-0 transition-all duration-200 overflow-hidden',
        collapsed ? 'w-14' : 'w-60'
      )}
    >
      {!collapsed && (
        <div className="px-3 py-2 border-b border-accent/[0.12]">
          <select
            value={activeNamespace}
            onChange={(e) => setNamespace(e.target.value)}
            className="w-full h-7 px-2 text-xs bg-background border border-accent/[0.2] rounded text-kyma-text focus:outline-none focus:border-accent/50"
          >
            <option value="-all-">All Namespaces</option>
            {namespaces.map((ns: { name?: string; metadata?: { name: string } }) => {
              const name = ns.metadata?.name || ns.name || String(ns);
              return <option key={name} value={name}>{name}</option>;
            })}
          </select>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto py-2">
        {sections.map((section) => (
          <SidebarSectionGroup key={section.title} section={section} collapsed={collapsed} />
        ))}
      </nav>

      <div className="border-t border-accent/[0.12] p-2">
        <NavLink
          to="/terminal"
          className={({ isActive }) => cn(
            'flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors',
            isActive ? 'bg-accent/10 text-accent-hover' : 'text-kyma-muted hover:text-kyma-text hover:bg-white/[0.04]'
          )}
        >
          <Terminal size={16} />
          {!collapsed && <span>Terminal</span>}
        </NavLink>
      </div>
    </aside>
  );
}
