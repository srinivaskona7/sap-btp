###############################################################################
# Outputs — Kyma Cluster Information
###############################################################################

output "subaccount_name" {
  description = "Name of the SAP BTP subaccount."
  value       = data.btp_subaccount.this.name
}

output "subaccount_region" {
  description = "Region of the SAP BTP subaccount."
  value       = data.btp_subaccount.this.region
}

output "kyma_cluster_id" {
  description = "The ID of the Kyma environment instance."
  value       = btp_subaccount_environment_instance.kyma.id
}

output "kyma_cluster_name" {
  description = "The name of the Kyma cluster."
  value       = var.cluster_name
}

output "kyma_cluster_state" {
  description = "Current state of the Kyma cluster (e.g., OK, CREATING, DELETING)."
  value       = btp_subaccount_environment_instance.kyma.state
}

output "kyma_plan" {
  description = "Service plan used for the Kyma cluster."
  value       = btp_subaccount_environment_instance.kyma.plan_name
}

output "kyma_region" {
  description = "Cloud provider region where the Kyma cluster is running."
  value       = var.kyma_region
}

output "kyma_dashboard_url" {
  description = "URL to the Kyma dashboard."
  value       = btp_subaccount_environment_instance.kyma.dashboard_url
}

output "kyma_labels" {
  description = "Labels assigned to the Kyma environment instance."
  value       = btp_subaccount_environment_instance.kyma.labels
}

output "kyma_kubeconfig" {
  description = "Kubeconfig for accessing the Kyma cluster (sensitive)."
  value       = data.http.kubeconfig.response_body
  sensitive   = true
}

output "admin_token" {
  description = "Long-lived ServiceAccount token for cluster-admin access."
  value       = kubernetes_secret.admin_token.data["token"]
  sensitive   = true
}

output "kyma_module_service_accounts" {
  description = "ServiceAccount names created for each Kyma module operator."
  value = {
    api_gateway           = kubernetes_service_account.api_gateway.metadata[0].name
    istio                 = kubernetes_service_account.istio.metadata[0].name
    btp_operator          = kubernetes_service_account.btp_operator.metadata[0].name
    telemetry             = kubernetes_service_account.telemetry.metadata[0].name
    keda                  = kubernetes_service_account.keda.metadata[0].name
    application_connector = kubernetes_service_account.application_connector.metadata[0].name
    eventing              = kubernetes_service_account.eventing.metadata[0].name
    nats                  = kubernetes_service_account.nats.metadata[0].name
    serverless            = kubernetes_service_account.serverless.metadata[0].name
    docker_registry       = kubernetes_service_account.docker_registry.metadata[0].name
  }
}

output "kyma_module_cluster_roles" {
  description = "ClusterRole names created for each Kyma module operator."
  value = {
    api_gateway           = kubernetes_cluster_role.api_gateway.metadata[0].name
    istio                 = kubernetes_cluster_role.istio.metadata[0].name
    btp_operator          = kubernetes_cluster_role.btp_operator.metadata[0].name
    telemetry             = kubernetes_cluster_role.telemetry.metadata[0].name
    keda                  = kubernetes_cluster_role.keda.metadata[0].name
    application_connector = kubernetes_cluster_role.application_connector.metadata[0].name
    eventing              = kubernetes_cluster_role.eventing.metadata[0].name
    nats                  = kubernetes_cluster_role.nats.metadata[0].name
    serverless            = kubernetes_cluster_role.serverless.metadata[0].name
    docker_registry       = kubernetes_cluster_role.docker_registry.metadata[0].name
  }
}
