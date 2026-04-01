###############################################################################
# Kyma Module RBAC — ClusterRoles, ClusterRoleBindings & ServiceAccounts
#
# Each Kyma module operator runs in kyma-system and needs its own
# ClusterRole + ClusterRoleBinding so it can manage the resources it owns.
#
# These resources are created AFTER the cluster is provisioned.
# The kyma-system namespace already exists on every Kyma cluster.
#
# Dependency chain (must be installed in this order):
#   istio → api-gateway → eventing
#                       → application-connector
#   btp-operator        (standalone)
#   telemetry           (reads Istio CRDs)
#   keda                (standalone)
#   nats  → eventing
#   serverless          (standalone)
#   docker-registry     (reads Istio VirtualServices)
###############################################################################

###############################################################################
# 1. api-gateway
###############################################################################
resource "kubernetes_service_account" "api_gateway" {
  metadata {
    name      = "api-gateway-controller-manager"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "api_gateway" {
  metadata { name = "api-gateway-manager-role" }

  # Core resources
  rule {
    api_groups = [""]
    resources  = ["configmaps", "deployments", "secrets", "serviceaccounts", "services"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["nodes", "pods"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["admissionregistration.k8s.io"]
    resources  = ["mutatingwebhookconfigurations", "validatingwebhookconfigurations"]
    verbs      = ["get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["deployments"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["autoscaling"]
    resources  = ["horizontalpodautoscalers"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["cert.gardener.cloud"]
    resources  = ["certificates"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["dns.gardener.cloud"]
    resources  = ["dnsentries"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["gateway.kyma-project.io"]
    resources  = ["apirules", "ratelimits"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["gateway.kyma-project.io"]
    resources  = ["apirules/finalizers"]
    verbs      = ["update"]
  }
  rule {
    api_groups = ["gateway.kyma-project.io"]
    resources  = ["apirules/status", "ratelimits/status"]
    verbs      = ["get", "patch", "update"]
  }
  rule {
    api_groups = ["networking.istio.io"]
    resources  = ["envoyfilters", "gateways", "virtualservices"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["oathkeeper.ory.sh"]
    resources  = ["rules"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["apigateways"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["apigateways/finalizers"]
    verbs      = ["update"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["apigateways/status"]
    verbs      = ["get", "patch", "update"]
  }
  rule {
    api_groups = ["policy"]
    resources  = ["poddisruptionbudgets"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["rbac.authorization.k8s.io"]
    resources  = ["clusterrolebindings", "clusterroles", "rolebindings", "roles"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["security.istio.io"]
    resources  = ["authorizationpolicies", "peerauthentications", "requestauthentications"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  # Leader election
  rule {
    api_groups = [""]
    resources  = ["configmaps"]
    verbs      = ["get", "list", "watch", "create", "update", "patch", "delete"]
  }
  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["get", "list", "watch", "create", "update", "patch", "delete"]
  }
  rule {
    api_groups = [""]
    resources  = ["events"]
    verbs      = ["create", "patch"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "api_gateway" {
  metadata { name = "api-gateway-manager-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.api_gateway.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.api_gateway.metadata[0].name
    namespace = kubernetes_service_account.api_gateway.metadata[0].namespace
  }
}

###############################################################################
# 2. istio
###############################################################################
resource "kubernetes_service_account" "istio" {
  metadata {
    name      = "istio-controller-manager"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "istio" {
  metadata { name = "istio-manager-role" }

  rule {
    api_groups = [""]
    resources  = ["configmaps", "endpoints", "events", "namespaces", "pods", "secrets", "serviceaccounts", "services", "services/status"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["nodes", "replicationcontrollers"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["pods/status"]
    verbs      = ["patch", "update"]
  }
  rule {
    api_groups = ["admissionregistration.k8s.io"]
    resources  = ["mutatingwebhookconfigurations", "validatingwebhookconfigurations"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps", "extensions"]
    resources  = ["daemonsets", "deployments", "deployments/finalizers", "replicasets", "statefulsets"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  # All Istio API groups — wildcard needed for Istio's own CRD management
  rule {
    api_groups = ["authentication.istio.io", "config.istio.io", "extensions.istio.io", "install.istio.io", "networking.istio.io", "security.istio.io", "telemetry.istio.io"]
    resources  = ["*"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["authentication.k8s.io"]
    resources  = ["tokenreviews"]
    verbs      = ["create"]
  }
  rule {
    api_groups = ["authorization.k8s.io"]
    resources  = ["subjectaccessreviews"]
    verbs      = ["create"]
  }
  rule {
    api_groups = ["autoscaling"]
    resources  = ["horizontalpodautoscalers"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["create", "get", "patch", "update"]
  }
  rule {
    api_groups = ["discovery.k8s.io"]
    resources  = ["endpointslices"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["gateway.networking.k8s.io"]
    resources  = ["gatewayclasses"]
    verbs      = ["create", "delete", "patch", "update"]
  }
  rule {
    api_groups = ["gateway.networking.k8s.io", "gateway.networking.x-k8s.io", "rbac.istio.io"]
    resources  = ["*"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["k8s.cni.cncf.io"]
    resources  = ["networkattachmentdefinitions"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["networking.k8s.io"]
    resources  = ["ingressclasses", "ingresses"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["networking.k8s.io"]
    resources  = ["ingresses/status"]
    verbs      = ["*"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["istios"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["istios/finalizers"]
    verbs      = ["update"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["istios/status"]
    verbs      = ["get", "patch", "update"]
  }
  rule {
    api_groups = ["policy"]
    resources  = ["poddisruptionbudgets"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["rbac.authorization.k8s.io"]
    resources  = ["clusterrolebindings", "clusterroles", "rolebindings", "roles"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "istio" {
  metadata { name = "istio-manager-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.istio.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.istio.metadata[0].name
    namespace = kubernetes_service_account.istio.metadata[0].namespace
  }
}

###############################################################################
# 3. btp-operator (SAP BTP Service Operator)
#    Prefixed with "sap-btp-operator-" per the kustomize namePrefix convention.
###############################################################################
resource "kubernetes_service_account" "btp_operator" {
  metadata {
    name      = "sap-btp-operator"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "btp_operator" {
  metadata { name = "sap-btp-operator-manager-role" }

  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["create", "get", "list", "update"]
  }
  rule {
    api_groups = [""]
    resources  = ["events", "secrets"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["services.cloud.sap.com"]
    resources  = ["servicebindings", "serviceinstances"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["services.cloud.sap.com"]
    resources  = ["servicebindings/status", "serviceinstances/status"]
    verbs      = ["get", "patch", "update"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "btp_operator" {
  metadata { name = "sap-btp-operator-manager-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.btp_operator.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.btp_operator.metadata[0].name
    namespace = kubernetes_service_account.btp_operator.metadata[0].namespace
  }
}

###############################################################################
# 4. telemetry (telemetry-manager)
###############################################################################
resource "kubernetes_service_account" "telemetry" {
  metadata {
    name      = "telemetry-manager-manager"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "telemetry" {
  metadata { name = "telemetry-manager-manager-role" }

  rule {
    api_groups = [""]
    resources  = ["secrets", "configmaps"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["events"]
    verbs      = ["create", "patch"]
  }
  rule {
    api_groups = ["admissionregistration.k8s.io"]
    resources  = ["mutatingwebhookconfigurations", "validatingwebhookconfigurations"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["get", "list", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["daemonsets", "deployments", "replicasets"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["autoscaling"]
    resources  = ["horizontalpodautoscalers"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["batch"]
    resources  = ["jobs", "cronjobs"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["networking.k8s.io"]
    resources  = ["networkpolicies"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["networking.istio.io"]
    resources  = ["destinationrules"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["telemetries"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["rbac.authorization.k8s.io"]
    resources  = ["clusterrolebindings", "clusterroles", "rolebindings", "roles"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["security.istio.io"]
    resources  = ["peerauthentications"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["telemetry.kyma-project.io"]
    resources  = ["logpipelines", "metricpipelines", "tracepipelines"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["telemetry.kyma-project.io"]
    resources  = ["logpipelines/finalizers", "metricpipelines/finalizers"]
    verbs      = ["update"]
  }
  rule {
    api_groups = ["telemetry.kyma-project.io"]
    resources  = ["logpipelines/status", "metricpipelines/status", "tracepipelines/status"]
    verbs      = ["get", "patch", "update"]
  }
  # Metric-agent: node/pod-level metrics
  rule {
    api_groups = [""]
    resources  = ["nodes", "nodes/metrics", "nodes/stats", "nodes/proxy", "nodes/spec", "services", "endpoints", "pods", "pods/status", "namespaces", "namespaces/status", "replicationcontrollers", "replicationcontrollers/status", "resourcequotas"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    non_resource_urls = ["/metrics", "/metrics/cadvisor"]
    verbs             = ["get"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["daemonsets", "deployments", "replicasets", "statefulsets"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["extensions"]
    resources  = ["daemonsets", "deployments", "replicasets", "statefulsets"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["get", "list", "watch", "create", "update", "patch", "delete"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "telemetry" {
  metadata { name = "telemetry-manager-manager-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.telemetry.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.telemetry.metadata[0].name
    namespace = kubernetes_service_account.telemetry.metadata[0].namespace
  }
}

###############################################################################
# 5. keda (keda-manager)
#    KEDA needs broad "*/scale" wildcard to support arbitrary external scalers
#    and registers an aggregated API server (apiregistration.k8s.io/apiservices).
###############################################################################
resource "kubernetes_service_account" "keda" {
  metadata {
    name      = "keda-manager"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "keda" {
  metadata { name = "keda-manager-role" }

  rule {
    api_groups = [""]
    resources  = ["configmaps", "configmaps/status", "events", "services"]
    verbs      = ["*"]
  }
  rule {
    api_groups = [""]
    resources  = ["pods", "secrets", "serviceaccounts"]
    verbs      = ["create", "delete", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["limitranges"]
    verbs      = ["list", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["namespaces"]
    verbs      = ["create", "delete"]
  }
  # Read-only wildcard across all groups (needed for external scalers to discover resources)
  rule {
    api_groups = ["*"]
    resources  = ["*"]
    verbs      = ["get"]
  }
  # Full access to scale subresource across all groups (KEDA scales any scalable resource)
  rule {
    api_groups = ["*"]
    resources  = ["*/scale"]
    verbs      = ["*"]
  }
  rule {
    api_groups = ["admissionregistration.k8s.io"]
    resources  = ["validatingwebhookconfigurations"]
    verbs      = ["create", "delete", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["create", "delete", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiregistration.k8s.io"]
    resources  = ["apiservices"]
    verbs      = ["create", "delete", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["deployments"]
    verbs      = ["create", "delete", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["replicasets", "statefulsets"]
    verbs      = ["list", "watch"]
  }
  rule {
    api_groups = ["authentication.k8s.io"]
    resources  = ["tokenreviews"]
    verbs      = ["create"]
  }
  rule {
    api_groups = ["authorization.k8s.io"]
    resources  = ["subjectaccessreviews"]
    verbs      = ["create"]
  }
  rule {
    api_groups = ["autoscaling"]
    resources  = ["horizontalpodautoscalers"]
    verbs      = ["*"]
  }
  rule {
    api_groups = ["batch"]
    resources  = ["jobs"]
    verbs      = ["*"]
  }
  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["*"]
  }
  rule {
    api_groups = ["discovery.k8s.io"]
    resources  = ["endpointslices"]
    verbs      = ["list", "watch"]
  }
  rule {
    api_groups = ["eventing.keda.sh"]
    resources  = ["cloudeventsources", "cloudeventsources/status", "clustercloudeventsources", "clustercloudeventsources/status"]
    verbs      = ["*"]
  }
  rule {
    api_groups = ["external.metrics.k8s.io"]
    resources  = ["*"]
    verbs      = ["*"]
  }
  rule {
    api_groups = ["keda.sh"]
    resources  = ["clustertriggerauthentications", "clustertriggerauthentications/status", "scaledjobs", "scaledjobs/finalizers", "scaledjobs/status", "scaledobjects", "scaledobjects/finalizers", "scaledobjects/status", "triggerauthentications", "triggerauthentications/status"]
    verbs      = ["*"]
  }
  rule {
    api_groups = ["networking.k8s.io"]
    resources  = ["networkpolicies"]
    verbs      = ["create", "delete", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["kedas"]
    verbs      = ["create", "delete", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["kedas/finalizers", "kedas/status"]
    verbs      = ["patch", "update"]
  }
  rule {
    api_groups = ["rbac.authorization.k8s.io"]
    resources  = ["clusterrolebindings", "clusterroles", "rolebindings", "roles"]
    verbs      = ["create", "delete", "list", "patch", "update", "watch"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "keda" {
  metadata { name = "keda-manager-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.keda.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.keda.metadata[0].name
    namespace = kubernetes_service_account.keda.metadata[0].namespace
  }
}

###############################################################################
# 6. application-connector
###############################################################################
resource "kubernetes_service_account" "application_connector" {
  metadata {
    name      = "application-connector-controller-manager"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "application_connector" {
  metadata { name = "application-connector-manager-role" }

  rule {
    api_groups = [""]
    resources  = ["configmaps"]
    verbs      = ["create", "delete", "get", "list", "update", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["limitranges"]
    verbs      = ["create", "delete", "get", "list", "update"]
  }
  rule {
    api_groups = [""]
    resources  = ["namespaces"]
    verbs      = ["create", "delete"]
  }
  rule {
    api_groups = [""]
    resources  = ["nodes", "persistentvolumes"]
    verbs      = ["get", "list"]
  }
  rule {
    api_groups = [""]
    resources  = ["pods"]
    verbs      = ["get", "list", "patch"]
  }
  rule {
    api_groups     = [""]
    resources      = ["secrets"]
    resource_names = ["cluster-client-certificates", "compass-agent-configuration"]
    verbs          = ["delete", "get"]
  }
  rule {
    api_groups = [""]
    resources  = ["serviceaccounts"]
    verbs      = ["*"]
  }
  rule {
    api_groups = [""]
    resources  = ["services"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  # Cross-namespace secret management (for certificate distribution)
  rule {
    api_groups = ["*"]
    resources  = ["secrets"]
    verbs      = ["create", "delete", "get", "list", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["create", "delete", "get", "list", "patch", "watch"]
  }
  rule {
    api_groups = ["applicationconnector.kyma-project.io"]
    resources  = ["applications"]
    verbs      = ["create", "delete", "get", "list", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["deployments"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["replicasets"]
    verbs      = ["delete", "list", "watch"]
  }
  rule {
    api_groups = ["autoscaling"]
    resources  = ["horizontalpodautoscalers"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["compass.kyma-project.io"]
    resources  = ["compassconnections"]
    verbs      = ["create", "delete", "get", "list", "update", "watch"]
  }
  rule {
    api_groups = ["metrics.k8s.io"]
    resources  = ["nodes"]
    verbs      = ["get", "list"]
  }
  rule {
    api_groups = ["networking.istio.io"]
    resources  = ["gateways", "virtualservices"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["applicationconnectors"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["applicationconnectors/finalizers"]
    verbs      = ["update"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["applicationconnectors/status"]
    verbs      = ["get", "patch", "update"]
  }
  rule {
    api_groups = ["rbac.authorization.k8s.io"]
    resources  = ["clusterrolebindings", "clusterroles", "rolebindings", "roles"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["scheduling.k8s.io"]
    resources  = ["priorityclasses"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "application_connector" {
  metadata { name = "application-connector-manager-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.application_connector.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.application_connector.metadata[0].name
    namespace = kubernetes_service_account.application_connector.metadata[0].namespace
  }
}

###############################################################################
# 7. eventing (eventing-manager)
#    Depends on: istio (security.istio.io, networking.istio.io)
#                nats  (operator.kyma-project.io/nats)
#                application-connector (applicationconnector.kyma-project.io)
###############################################################################
resource "kubernetes_service_account" "eventing" {
  metadata {
    name      = "eventing-manager"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "eventing" {
  metadata { name = "eventing-manager-role" }

  rule {
    api_groups = [""]
    resources  = ["configmaps", "secrets", "serviceaccounts", "services"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["events"]
    verbs      = ["create", "patch"]
  }
  rule {
    api_groups = ["admissionregistration.k8s.io"]
    resources  = ["mutatingwebhookconfigurations", "validatingwebhookconfigurations"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["applicationconnector.kyma-project.io"]
    resources  = ["applications"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["deployments"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["autoscaling"]
    resources  = ["horizontalpodautoscalers"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["get", "list", "watch", "create", "update", "patch", "delete"]
  }
  rule {
    api_groups = ["eventing.kyma-project.io"]
    resources  = ["subscriptions"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["eventing.kyma-project.io"]
    resources  = ["subscriptions/status"]
    verbs      = ["get", "patch", "update"]
  }
  rule {
    api_groups = ["gateway.kyma-project.io"]
    resources  = ["apirules"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["eventings"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["eventings/finalizers"]
    verbs      = ["update"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["eventings/status"]
    verbs      = ["get", "patch", "update"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["nats"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["rbac.authorization.k8s.io"]
    resources  = ["clusterrolebindings", "clusterroles"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["security.istio.io"]
    resources  = ["authorizationpolicies", "peerauthentications"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "eventing" {
  metadata { name = "eventing-manager-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.eventing.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.eventing.metadata[0].name
    namespace = kubernetes_service_account.eventing.metadata[0].namespace
  }
}

###############################################################################
# 8. nats (nats-manager)
#    Uses resourceNames restrictions — only manages the specific
#    "eventing-nats" named resources.
###############################################################################
resource "kubernetes_service_account" "nats" {
  metadata {
    name      = "nats-manager"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "nats" {
  metadata { name = "nats-manager-role" }

  # Restricted to specific named configmap
  rule {
    api_groups     = [""]
    resources      = ["configmaps"]
    resource_names = ["eventing-nats-config"]
    verbs          = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  # List/watch all configmaps and secrets (needed for reconciliation)
  rule {
    api_groups = [""]
    resources  = ["configmaps", "secrets", "services"]
    verbs      = ["list", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["events"]
    verbs      = ["create", "patch"]
  }
  rule {
    api_groups = [""]
    resources  = ["nodes", "pods"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["persistentvolumeclaims"]
    verbs      = ["delete", "list", "watch"]
  }
  # Restricted to specific named secret
  rule {
    api_groups     = [""]
    resources      = ["secrets"]
    resource_names = ["eventing-nats-secret"]
    verbs          = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  # Restricted to specific named service
  rule {
    api_groups     = [""]
    resources      = ["services"]
    resource_names = ["eventing-nats"]
    verbs          = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["statefulsets"]
    verbs      = ["list", "watch"]
  }
  # Restricted to specific named statefulset
  rule {
    api_groups     = ["apps"]
    resources      = ["statefulsets"]
    resource_names = ["eventing-nats"]
    verbs          = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["networking.istio.io"]
    resources  = ["destinationrules"]
    verbs      = ["list", "watch"]
  }
  # Restricted to specific named DestinationRule
  rule {
    api_groups     = ["networking.istio.io"]
    resources      = ["destinationrules"]
    resource_names = ["eventing-nats"]
    verbs          = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["nats"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["nats/finalizers"]
    verbs      = ["update"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["nats/status"]
    verbs      = ["get", "patch", "update"]
  }
  rule {
    api_groups = ["policy"]
    resources  = ["poddisruptionbudgets"]
    verbs      = ["list", "watch"]
  }
  # Restricted to specific named PDB
  rule {
    api_groups     = ["policy"]
    resources      = ["poddisruptionbudgets"]
    resource_names = ["eventing-nats"]
    verbs          = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["get", "list", "watch", "create", "update", "patch", "delete"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "nats" {
  metadata { name = "nats-manager-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.nats.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.nats.metadata[0].name
    namespace = kubernetes_service_account.nats.metadata[0].namespace
  }
}

###############################################################################
# 9. serverless
###############################################################################
resource "kubernetes_service_account" "serverless" {
  metadata {
    name      = "serverless-operator"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "serverless" {
  metadata { name = "serverless-operator-role" }

  rule {
    api_groups = [""]
    resources  = ["configmaps", "namespaces", "persistentvolumeclaims", "secrets", "serviceaccounts", "services"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["events"]
    verbs      = ["create", "get", "list", "patch", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["nodes"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["admissionregistration.k8s.io"]
    resources  = ["mutatingwebhookconfigurations", "validatingwebhookconfigurations"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["daemonsets", "deployments"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["deployments/status"]
    verbs      = ["get"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["replicasets"]
    verbs      = ["list"]
  }
  rule {
    api_groups = ["autoscaling"]
    resources  = ["horizontalpodautoscalers"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["batch"]
    resources  = ["jobs"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["batch"]
    resources  = ["jobs/status"]
    verbs      = ["get"]
  }
  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["networking.k8s.io"]
    resources  = ["networkpolicies"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["serverlesses", "serverlesses/finalizers", "serverlesses/status"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["rbac.authorization.k8s.io"]
    resources  = ["clusterrolebindings", "clusterroles", "rolebindings", "roles"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["scheduling.k8s.io"]
    resources  = ["priorityclasses"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["serverless.kyma-project.io"]
    resources  = ["functions", "functions/status"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "serverless" {
  metadata { name = "serverless-operator-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.serverless.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.serverless.metadata[0].name
    namespace = kubernetes_service_account.serverless.metadata[0].namespace
  }
}

###############################################################################
# 10. docker-registry
###############################################################################
resource "kubernetes_service_account" "docker_registry" {
  metadata {
    name      = "docker-registry-operator"
    namespace = "kyma-system"
  }
  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role" "docker_registry" {
  metadata { name = "docker-registry-operator-role" }

  rule {
    api_groups = [""]
    resources  = ["configmaps", "namespaces", "persistentvolumeclaims", "secrets", "serviceaccounts", "services"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["events"]
    verbs      = ["create", "get", "list", "patch", "watch"]
  }
  rule {
    api_groups = [""]
    resources  = ["nodes"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["admissionregistration.k8s.io"]
    resources  = ["mutatingwebhookconfigurations", "validatingwebhookconfigurations"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apiextensions.k8s.io"]
    resources  = ["customresourcedefinitions"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["daemonsets", "deployments"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["deployments/status"]
    verbs      = ["get"]
  }
  rule {
    api_groups = ["apps"]
    resources  = ["replicasets"]
    verbs      = ["list"]
  }
  rule {
    api_groups = ["autoscaling"]
    resources  = ["horizontalpodautoscalers"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["batch"]
    resources  = ["jobs"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["batch"]
    resources  = ["jobs/status"]
    verbs      = ["get"]
  }
  rule {
    api_groups = ["coordination.k8s.io"]
    resources  = ["leases"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["networking.istio.io"]
    resources  = ["gateways"]
    verbs      = ["get", "list", "watch"]
  }
  rule {
    api_groups = ["networking.istio.io"]
    resources  = ["virtualservices"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["networking.k8s.io"]
    resources  = ["networkpolicies"]
    verbs      = ["create", "delete", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["operator.kyma-project.io"]
    resources  = ["dockerregistries", "dockerregistries/finalizers", "dockerregistries/status"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["rbac.authorization.k8s.io"]
    resources  = ["clusterrolebindings", "clusterroles", "rolebindings", "roles"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }
  rule {
    api_groups = ["scheduling.k8s.io"]
    resources  = ["priorityclasses"]
    verbs      = ["create", "delete", "deletecollection", "get", "list", "patch", "update", "watch"]
  }

  depends_on = [btp_subaccount_environment_instance.kyma]
}

resource "kubernetes_cluster_role_binding" "docker_registry" {
  metadata { name = "docker-registry-operator-role-binding" }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = kubernetes_cluster_role.docker_registry.metadata[0].name
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.docker_registry.metadata[0].name
    namespace = kubernetes_service_account.docker_registry.metadata[0].namespace
  }
}
