###############################################################################
# Kubernetes Resources — Service Account & Token
###############################################################################

# 1. Create a Service Account
resource "kubernetes_service_account" "admin_user" {
  metadata {
    name      = "admin-user"
    namespace = "kube-system"
  }
}

# 2. Assign Cluster-Admin Role
resource "kubernetes_cluster_role_binding" "admin_role" {
  metadata {
    name = "admin-user"
  }
  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "ClusterRole"
    name      = "cluster-admin"
  }
  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account.admin_user.metadata[0].name
    namespace = kubernetes_service_account.admin_user.metadata[0].namespace
  }
}

# 3. Generate a Long-Lived Token (Secret)
# Kubernetes 1.24+ requires manually creating a Secret for ServiceAccount tokens
resource "kubernetes_secret" "admin_token" {
  metadata {
    name      = "admin-user-token"
    namespace = "kube-system"
    annotations = {
      "kubernetes.io/service-account.name" = kubernetes_service_account.admin_user.metadata[0].name
    }
  }
  type = "kubernetes.io/service-account-token"
}
