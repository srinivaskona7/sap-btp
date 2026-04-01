import { Routes, Route, Navigate } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { ClusterOverview } from './pages/ClusterOverview';
import { NamespacesPage } from './pages/NamespacesPage';
import { PodsPage } from './pages/PodsPage';
import { WorkloadsPage } from './pages/WorkloadsPage';
import { ServicesPage } from './pages/ServicesPage';
import { StoragePage } from './pages/StoragePage';
import { ConfigPage } from './pages/ConfigPage';
import { IstioPage } from './pages/IstioPage';
import { KymaPage } from './pages/KymaPage';
import { HelmPage } from './pages/HelmPage';
import { TerminalPage } from './pages/TerminalPage';
import { YamlApplyPage } from './pages/YamlApplyPage';
import { ExecPodPage } from './pages/ExecPodPage';
import { RbacPage } from './pages/RbacPage';
import { EventsPage } from './pages/EventsPage';
import { NodesPage } from './pages/NodesPage';
import { TerraformPage } from './pages/TerraformPage';
import { LifecyclePage } from './pages/LifecyclePage';
import { ObservePage } from './pages/ObservePage';
import { LoginPage } from './pages/LoginPage';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<AppLayout />}>
        <Route index element={<Navigate to="/cluster" replace />} />
        <Route path="cluster" element={<ClusterOverview />} />
        <Route path="namespaces" element={<NamespacesPage />} />
        <Route path="events" element={<EventsPage />} />
        <Route path="nodes" element={<NodesPage />} />
        <Route path="pods" element={<PodsPage />} />
        <Route path="workloads" element={<WorkloadsPage />} />
        <Route path="services" element={<ServicesPage />} />
        <Route path="storage" element={<StoragePage />} />
        <Route path="config" element={<ConfigPage />} />
        <Route path="istio" element={<IstioPage />} />
        <Route path="kyma" element={<KymaPage />} />
        <Route path="helm" element={<HelmPage />} />
        <Route path="rbac" element={<RbacPage />} />
        <Route path="terminal" element={<TerminalPage />} />
        <Route path="yaml" element={<YamlApplyPage />} />
        <Route path="exec" element={<ExecPodPage />} />
        <Route path="terraform" element={<TerraformPage />} />
        <Route path="lifecycle" element={<LifecyclePage />} />
        <Route path="observe" element={<ObservePage />} />
      </Route>
    </Routes>
  );
}
