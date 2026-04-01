###############################################################################
# Terraform & Provider Configuration
###############################################################################

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    btp = {
      source  = "SAP/btp"
      version = "~> 1.9.0"
    }
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.30.0"
    }
    helm = {
      source  = "hashicorp/helm"
      version = "~> 2.13.0"
    }
    http = {
      source  = "hashicorp/http"
      version = "~> 3.4.0"
    }
    local = {
      source  = "hashicorp/local"
      version = "~> 2.7.0"
    }
  }
}

provider "btp" {
  globalaccount  = var.globalaccount
  cli_server_url = "https://cli.btp.cloud.sap"
  username       = var.btp_username
  password       = var.btp_password
}

###############################################################################
# Configure Kubernetes Provider using the downloaded Kubeconfig
###############################################################################

provider "kubernetes" {
  config_path = "${path.module}/../generated/kubeconfig-token.yaml"
}

provider "helm" {
  kubernetes {
    config_path = "${path.module}/../generated/kubeconfig-token.yaml"
  }
}

resource "local_file" "kubeconfig" {
  content         = data.http.kubeconfig.response_body
  filename        = "${path.module}/../generated/kubeconfig.yaml"
  file_permission = "0600"
}
