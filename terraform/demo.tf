###############################################################################
# Demo: Using Kubernetes & Helm Providers
###############################################################################

# 1. Kubernetes Provider: Deploy a simple Nginx application
resource "kubernetes_deployment" "nginx_demo" {
  metadata {
    name = "nginx-demo"
    namespace = "default"
  }
  spec {
    replicas = 1
    selector {
      match_labels = {
        app = "nginx-demo"
      }
    }
    template {
      metadata {
        labels = {
          app = "nginx-demo"
        }
      }
      spec {
        container {
          image = "nginx:latest"
          name  = "nginx"
          port {
            container_port = 80
          }
        }
      }
    }
  }
}

resource "kubernetes_service" "nginx_service" {
  metadata {
    name = "nginx-demo-svc"
    namespace = "default"
  }
  spec {
    selector = {
      app = kubernetes_deployment.nginx_demo.spec[0].template[0].metadata[0].labels.app
    }
    port {
      port        = 80
      target_port = 80
    }
    type = "ClusterIP"
  }
}

# 2. Helm Provider: Deploy a Redis chart
resource "helm_release" "redis" {
  name       = "my-redis"
  repository = "https://charts.bitnami.com/bitnami"
  chart      = "redis"
  version    = "18.1.5"
  namespace  = "default"

  set {
    name  = "auth.enabled"
    value = "false"
  }
}
