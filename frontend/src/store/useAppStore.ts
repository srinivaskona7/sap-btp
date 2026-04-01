import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AppState {
  activeNamespace: string;
  setNamespace: (ns: string) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      activeNamespace: '-all-',
      setNamespace: (activeNamespace) => set({ activeNamespace }),
      sidebarCollapsed: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    }),
    { name: 'kyma-manager-store' }
  )
);
