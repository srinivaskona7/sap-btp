import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export function useClusterStatus() {
  return useQuery({
    queryKey: ['cluster-status'],
    queryFn: api.clusterStatus,
    refetchInterval: 30000,
    retry: 1,
  });
}

export function useNamespaces() {
  return useQuery({
    queryKey: ['namespaces'],
    queryFn: api.namespaces,
    staleTime: 60000,
  });
}

export function useNodes() {
  return useQuery({
    queryKey: ['nodes'],
    queryFn: api.nodes,
    refetchInterval: 30000,
  });
}

export function usePods(namespace: string) {
  return useQuery({
    queryKey: ['pods', namespace],
    queryFn: () => api.pods(namespace),
    refetchInterval: 15000,
    enabled: !!namespace,
  });
}

export function useDeployments(namespace: string) {
  return useQuery({
    queryKey: ['deployments', namespace],
    queryFn: () => api.deployments(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useStatefulSets(namespace: string) {
  return useQuery({
    queryKey: ['statefulsets', namespace],
    queryFn: () => api.statefulsets(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useDaemonSets(namespace: string) {
  return useQuery({
    queryKey: ['daemonsets', namespace],
    queryFn: () => api.daemonsets(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useReplicaSets(namespace: string) {
  return useQuery({
    queryKey: ['replicasets', namespace],
    queryFn: () => api.replicasets(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useJobs(namespace: string) {
  return useQuery({
    queryKey: ['jobs', namespace],
    queryFn: () => api.jobs(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useCronJobs(namespace: string) {
  return useQuery({
    queryKey: ['cronjobs', namespace],
    queryFn: () => api.cronjobs(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useServices(namespace: string) {
  return useQuery({
    queryKey: ['services', namespace],
    queryFn: () => api.services(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useIngresses(namespace: string) {
  return useQuery({
    queryKey: ['ingresses', namespace],
    queryFn: () => api.ingresses(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useNetworkPolicies(namespace: string) {
  return useQuery({
    queryKey: ['networkpolicies', namespace],
    queryFn: () => api.networkpolicies(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useConfigMaps(namespace: string) {
  return useQuery({
    queryKey: ['configmaps', namespace],
    queryFn: () => api.configmaps(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useSecrets(namespace: string) {
  return useQuery({
    queryKey: ['secrets', namespace],
    queryFn: () => api.secrets(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useServiceAccounts(namespace: string) {
  return useQuery({
    queryKey: ['serviceaccounts', namespace],
    queryFn: () => api.serviceaccounts(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useResourceQuotas(namespace: string) {
  return useQuery({
    queryKey: ['resourcequotas', namespace],
    queryFn: () => api.resourcequotas(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useLimitRanges(namespace: string) {
  return useQuery({
    queryKey: ['limitranges', namespace],
    queryFn: () => api.limitranges(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useHPA(namespace: string) {
  return useQuery({
    queryKey: ['hpa', namespace],
    queryFn: () => api.hpa(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function usePVCs(namespace: string) {
  return useQuery({
    queryKey: ['pvcs', namespace],
    queryFn: () => api.pvcs(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function usePVs() {
  return useQuery({
    queryKey: ['pvs'],
    queryFn: api.pvs,
    refetchInterval: 30000,
  });
}

export function useClusterRoles() {
  return useQuery({
    queryKey: ['clusterroles'],
    queryFn: api.clusterroles,
    refetchInterval: 60000,
  });
}

export function useClusterRoleBindings() {
  return useQuery({
    queryKey: ['clusterrolebindings'],
    queryFn: api.clusterrolebindings,
    refetchInterval: 60000,
  });
}

export function useEvents(namespace: string) {
  return useQuery({
    queryKey: ['events', namespace],
    queryFn: () => api.events(namespace),
    refetchInterval: 15000,
    enabled: !!namespace,
  });
}

export function useHelmCharts() {
  return useQuery({
    queryKey: ['helm-charts'],
    queryFn: api.helmCharts,
    staleTime: 120000,
  });
}

export function useHelmReleases(namespace: string) {
  return useQuery({
    queryKey: ['helm-releases', namespace],
    queryFn: () => api.helmReleases(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useIstioVirtualServices(namespace: string) {
  return useQuery({
    queryKey: ['istio-vs', namespace],
    queryFn: () => api.istioVs(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useIstioDestinationRules(namespace: string) {
  return useQuery({
    queryKey: ['istio-dr', namespace],
    queryFn: () => api.istioDr(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useIstioPeerAuth(namespace: string) {
  return useQuery({
    queryKey: ['istio-pa', namespace],
    queryFn: () => api.istioPa(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useIstioAuthzPolicies(namespace: string) {
  return useQuery({
    queryKey: ['istio-ap', namespace],
    queryFn: () => api.istioAp(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useKymaApiRules(namespace: string) {
  return useQuery({
    queryKey: ['kyma-apirules', namespace],
    queryFn: () => api.kymaApiRules(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useKymaSubscriptions(namespace: string) {
  return useQuery({
    queryKey: ['kyma-subscriptions', namespace],
    queryFn: () => api.kymaSubscriptions(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useKymaFunctions(namespace: string) {
  return useQuery({
    queryKey: ['kyma-functions', namespace],
    queryFn: () => api.kymaFunctions(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}

export function useNamespaceOverview(namespace: string) {
  return useQuery({
    queryKey: ['namespace-overview', namespace],
    queryFn: () => api.namespaceOverview(namespace),
    refetchInterval: 30000,
    enabled: !!namespace,
  });
}
