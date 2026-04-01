###############################################################################
# Data Source — Read the existing subaccount
###############################################################################

data "btp_subaccount" "this" {
  id = var.subaccount_id
}

###############################################################################
# Entitlement — Enable kymaruntime service in the subaccount
###############################################################################

resource "btp_subaccount_entitlement" "kyma" {
  subaccount_id = var.subaccount_id
  service_name  = "kymaruntime"
  plan_name     = var.kyma_plan
  amount        = 1
}

###############################################################################
# Kyma Environment Instance — Create the Kyma cluster
###############################################################################

resource "btp_subaccount_environment_instance" "kyma" {
  subaccount_id    = var.subaccount_id
  name             = var.cluster_name
  environment_type = "kyma"
  service_name     = "kymaruntime"
  plan_name        = var.kyma_plan
  # landscape_label  = "cf-us10"

  parameters = jsonencode({
    name          = var.cluster_name
    # region        = var.kyma_region
    autoScalerMin = var.kyma_auto_scaler_min
    autoScalerMax = var.kyma_auto_scaler_max
    modules = {
      list = [
        for mod in var.kyma_modules : {
          name                 = mod.name
          channel              = mod.channel
          customResourcePolicy = "CreateAndDelete"
        }
      ]
    }
  })

  # timeouts {
  #   create = "60m"
  #   update = "30m"
  #   delete = "60m"
  # }

  depends_on = [btp_subaccount_entitlement.kyma]
}

###############################################################################
# Kubeconfig Retrieval
###############################################################################

data "http" "kubeconfig" {
  url = jsondecode(btp_subaccount_environment_instance.kyma.labels)["KubeconfigURL"]
}
