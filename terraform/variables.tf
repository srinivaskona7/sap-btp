###############################################################################
# SAP BTP Account Variables
###############################################################################

variable "globalaccount" {
  type        = string
  description = "The subdomain of your SAP BTP global account."
}

variable "subaccount_id" {
  type        = string
  description = "The ID of the existing subaccount where Kyma will be provisioned."
}

variable "btp_username" {
  type        = string
  description = "SAP BTP username (email) for authentication."
  sensitive   = true
}

variable "btp_password" {
  type        = string
  description = "SAP BTP password for authentication."
  sensitive   = true
}

###############################################################################
# Kyma Cluster Variables
###############################################################################

variable "cluster_name" {
  type        = string
  description = "Name of the Kyma cluster."
  default     = "my-kyma-cluster"
}

variable "kyma_plan" {
  type        = string
  description = "Kyma service plan. Use 'trial' for trial accounts, 'aws' / 'azure' / 'gcp' for enterprise."
  default     = "trial"
}

variable "kyma_region" {
  type        = string
  description = "Cloud provider region for the Kyma cluster."
  default     = "us-east-1"
}

variable "kyma_machine_type" {
  type        = string
  description = "Machine type for Kyma worker nodes. Trial accounts use small instances."
  default     = "m5.xlarge"
}

variable "kyma_auto_scaler_min" {
  type        = number
  description = "Minimum number of worker nodes (autoscaler). Trial = 1."
  default     = 1
}

variable "kyma_auto_scaler_max" {
  type        = number
  description = "Maximum number of worker nodes (autoscaler). Trial = 1."
  default     = 1
}

###############################################################################
# Kyma Modules
#
# Default modules (always enabled by Kyma Environment Broker):
#   api-gateway      — Expose and secure APIs (requires istio)
#   istio            — Kyma service mesh, required by api-gateway
#   btp-operator     — Consume SAP BTP services from the cluster
#
# Additional modules available on trial (resource-permitting, 1-node):
#   telemetry        — Logs / traces / metrics pipeline
#   keda             — Kubernetes Event-Driven Autoscaler
#
# Optional modules (may strain a single trial node — enable on enterprise):
#   application-connector — Connect on-premise / external systems
#   eventing              — CloudEvents pub/sub (needs nats or SAP Event Mesh)
#   nats                  — NATS cluster, required by eventing with NATS backend
#   serverless            — Deploy Functions-as-a-Service
#   docker-registry       — In-cluster OCI container registry
#
# cloud-manager is enterprise-only (hyperscaler resource access).
###############################################################################

variable "kyma_modules" {
  type = list(object({
    name    = string
    channel = optional(string, "regular")
  }))
  description = "List of Kyma modules to enable on the cluster."
  default = [
    # ── Default modules (KEB enables these on every plan) ──────────────
    { name = "api-gateway",  channel = "regular" },
    { name = "istio",        channel = "regular" },
    { name = "btp-operator", channel = "regular" },

    # ── Lightweight modules, safe to enable on trial (1 node) ──────────
    { name = "telemetry",    channel = "regular" },
    { name = "keda",         channel = "regular" },

    # ── Optional — uncomment on enterprise plans with sufficient nodes ──
    # { name = "application-connector", channel = "regular" },
    # { name = "eventing",              channel = "regular" },
    # { name = "nats",                  channel = "regular" },
    # { name = "serverless",            channel = "regular" },
    # { name = "docker-registry",       channel = "regular" },
  ]
}
