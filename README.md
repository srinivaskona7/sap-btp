# BTP Kyma Terraform Manager

> Automated provisioning and full lifecycle management of a **Kyma cluster on SAP BTP** using Terraform.
> Includes an interactive CLI menu, a streaming web dashboard, natural-language kubectl, and ordered teardown.

---

## Table of Contents

- [Architecture Overview](#-architecture-overview)
- [Project Structure](#-project-structure)
- [Prerequisites](#-prerequisites)
- [Quick Start](#-quick-start)
- [Provisioning Flow](#-provisioning-flow)
- [Teardown Flow](#-teardown-flow)
- [All CLI Commands](#-all-cli-commands)
- [Kyma Modules](#-kyma-modules)
- [Web Dashboard](#-web-dashboard)
- [Natural Language kubectl](#-natural-language-kubectl)
- [Cluster Health](#-cluster-health)
- [KEDA Autoscaling Demos](#-keda-autoscaling-demos)
- [Terraform Files Reference](#-terraform-files-reference)
- [Configuration Reference](#-configuration-reference)
- [Kubeconfig Strategy](#-kubeconfig-strategy)
- [Security Notes](#-security-notes)
- [Troubleshooting](#-troubleshooting)

---

## 🏗 Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Your Local Machine                           │
│                                                                     │
│   ┌─────────────┐     ┌──────────────┐     ┌───────────────────┐  │
│   │  manage.sh  │────▶│  Terraform   │────▶│   SAP BTP API     │  │
│   │  (CLI Menu) │     │  (IaC core)  │     │  (BTP provider)   │  │
│   └──────┬──────┘     └──────┬───────┘     └─────────┬─────────┘  │
│          │                   │                        │             │
│          │            ┌──────▼───────┐       ┌────────▼──────────┐ │
│          │            │  providers   │       │  Kyma Environment │ │
│          │            │  kubernetes  │       │  (AWS/Azure/GCP)  │ │
│          │            │  helm · http │       └────────┬──────────┘ │
│          │            │  local · btp │                │            │
│          │            └──────────────┘         kubeconfig          │
│          │                                            │            │
│   ┌──────▼───────────────────────────────────────────▼──────────┐ │
│   │               generated/                                     │ │
│   │   kubeconfig.yaml (OIDC)  ·  kubeconfig-token.yaml (SA)     │ │
│   └──────────────────────────────────────────────────────────────┘ │
│          │                                                          │
│   ┌──────▼──────────────────────────────────────────────────────┐  │
│   │                     scripts/                                 │  │
│   │  web_server.py · wait_for_kyma.sh · generate_token*.sh      │  │
│   └─────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
                               │
                     ┌─────────▼──────────┐
                     │   Kyma Cluster     │
                     │  ┌──────────────┐  │
                     │  │  kube-system │  │
                     │  │  RBAC/SA     │  │
                     │  │  Helm charts │  │
                     │  │  Demo apps   │  │
                     │  └──────────────┘  │
                     └────────────────────┘
```

---

## 📂 Project Structure

```
btp-terraform/
│
├── manage.sh                          ← 🎯 Main entry point (CLI menu + command dispatcher)
├── README.md                          ← This file
├── .gitignore
│
├── terraform/                         ← All Terraform IaC (committed to git)
│   ├── provider.tf                    ← Providers: BTP, Kubernetes, Helm, HTTP, Local
│   ├── main.tf                        ← BTP entitlement + Kyma environment instance
│   ├── kubernetes.tf                  ← Admin ServiceAccount + cluster-admin token (K8s 1.24+)
│   ├── rbac.tf                        ← ClusterRoles & ServiceAccounts for 10 Kyma modules
│   ├── demo.tf                        ← Demo: Nginx deployment + Redis Helm chart
│   ├── variables.tf                   ← All variable declarations with defaults & descriptions
│   ├── outputs.tf                     ← Cluster info, dashboard URL, admin token, module SAs
│   └── terraform.tfvars.example       ← Safe example config (committed, no secrets)
│
├── config/                            ← Runtime secrets (gitignored)
│   └── terraform.tfvars               ← ⚠️  Your BTP credentials — NEVER commit this
│
├── scripts/                           ← Automation helper scripts (committed to git)
│   ├── web_server.py                  ← Python web dashboard server (port 8001)
│   ├── wait_for_kyma.sh               ← Polling loop — waits for cluster OK then auto-deploys
│   ├── generate_token.sh              ← Creates admin ServiceAccount + extracts SA token
│   ├── generate_token_kubeconfig.sh   ← Generates standalone token-based kubeconfig
│   └── playwright_login.py            ← Playwright-based OIDC/SSO browser login helper
│
├── kubernetes/                        ← Static Kubernetes manifests
│   ├── admin-token.yaml               ← ServiceAccount + Secret for manual admin token
│   ├── keda-demo.yaml                 ← KEDA ScaledObject (cron-based autoscaling)
│   └── keda-cpu-demo.yaml             ← KEDA ScaledObject (CPU-based autoscaling demo)
│
└── generated/                         ← Runtime output files (gitignored except .gitkeep)
    ├── .gitkeep
    ├── kubeconfig.yaml                ← (generated) OIDC kubeconfig from BTP/Terraform
    ├── kubeconfig-token.yaml          ← (generated) Token-based kubeconfig (preferred)
    └── envs.json                      ← (generated) BTP environment instance details
```

### File Purpose Summary

| File | Purpose |
|------|---------|
| `manage.sh` | Central orchestrator. Interactive numbered menu or `./manage.sh <cmd>` CLI mode |
| `terraform/provider.tf` | Declares all provider versions (BTP, K8s, Helm, HTTP, Local) and configures them |
| `terraform/main.tf` | Creates BTP entitlement, Kyma environment instance, fetches kubeconfig via HTTP |
| `terraform/kubernetes.tf` | Creates `admin-user` ServiceAccount + `cluster-admin` binding + long-lived Secret |
| `terraform/rbac.tf` | ~1,300-line file with ClusterRoles + ClusterRoleBindings for all 10 Kyma modules |
| `terraform/demo.tf` | Demo Nginx deployment + ClusterIP service + Redis Helm chart (Bitnami) |
| `terraform/variables.tf` | All input variables: account IDs, credentials, cluster settings, module list |
| `terraform/outputs.tf` | Exports: cluster state, dashboard URL, kubeconfig (sensitive), admin token, module names |
| `terraform/terraform.tfvars.example` | Safe template — commit this; no real credentials |
| `config/terraform.tfvars` | Your actual BTP credentials and settings — **never commit** |
| `scripts/web_server.py` | Single-file Python HTTP server; serves the full web dashboard on port 8001 |
| `scripts/wait_for_kyma.sh` | Polls cluster state every 60 s; auto-deploys resources once cluster reaches OK |
| `scripts/generate_token.sh` | Creates admin SA in kube-system and prints base64-encoded token |
| `scripts/generate_token_kubeconfig.sh` | Generates token-based `kubeconfig-token.yaml` without OIDC browser login |
| `scripts/playwright_login.py` | Playwright automation for OIDC/SSO login flows |
| `kubernetes/admin-token.yaml` | Standalone manifest to manually create the admin ServiceAccount + Secret |
| `kubernetes/keda-demo.yaml` | KEDA cron ScaledObject — scales an Nginx deployment on a schedule |
| `kubernetes/keda-cpu-demo.yaml` | KEDA CPU ScaledObject — scales a PHP/Apache deployment at 50% CPU threshold |
| `generated/kubeconfig.yaml` | OIDC kubeconfig auto-generated by Terraform via BTP HTTP API |
| `generated/kubeconfig-token.yaml` | Token-based kubeconfig — no OIDC browser login needed; preferred for automation |

---

## 🛠 Prerequisites

### Required Tools

| Tool | Min Version | Install | Verify |
|------|------------|---------|--------|
| **Terraform** | ≥ 1.5.0 | [terraform.io](https://developer.hashicorp.com/terraform/downloads) | `terraform version` |
| **SAP BTP CLI** | Latest | [help.sap.com](https://help.sap.com/docs/btp/btp-cli-command-reference) | `btp --version` |
| **kubectl** | ≥ 1.24 | [kubernetes.io](https://kubernetes.io/docs/tasks/tools/) | `kubectl version --client` |
| **Helm** | ≥ 3.x | [helm.sh](https://helm.sh/docs/intro/install/) | `helm version` |
| **kubelogin** (OIDC) | Latest | `kubectl krew install oidc-login` | `kubectl oidc-login --help` |
| **Python 3** | ≥ 3.8 | [python.org](https://www.python.org/downloads/) | `python3 --version` |

### macOS Quick Install

```bash
brew install terraform kubectl helm python3
brew install int128/kubelogin/kubelogin
# Verify
terraform version && kubectl version --client && helm version && python3 --version
```

### SAP BTP Requirements

- Active SAP BTP **Global Account** (trial or enterprise)
- An existing **Subaccount** with `kymaruntime` entitlement available
- BTP user credentials with **Subaccount Administrator** role

---

## 🚀 Quick Start

```bash
# 1. Enter the project directory
cd btp-terraform

# 2. Make scripts executable (first time only)
chmod +x manage.sh scripts/*.sh

# 3. Copy the example config and fill in your BTP credentials
cp terraform/terraform.tfvars.example config/terraform.tfvars
# Edit: globalaccount, subaccount_id, btp_username, btp_password

# 4. Launch the interactive menu
./manage.sh
```

**Or run any command directly:**
```bash
./manage.sh <command>        # e.g. ./manage.sh init
./manage.sh web              # Launch web UI at http://localhost:8001
```

---

## 🔄 Provisioning Flow

The recommended approach is **two-phase**: first provision the cluster (which can take 20–40 min), then apply K8s resources once it is ready.

```
┌─────────────────────────────────────────────────────────────────────┐
│                     FULL PROVISIONING WORKFLOW                      │
└─────────────────────────────────────────────────────────────────────┘

  Step 1 ──▶ ./manage.sh init
             └─ terraform init
                Downloads SAP/btp, hashicorp/kubernetes, helm, http, local providers

  Step 2 ──▶ ./manage.sh create-cluster  (option 13)
             └─ terraform apply -target=btp_subaccount_entitlement.kyma
                              -target=btp_subaccount_environment_instance.kyma
                ┌─ Creates:
                │    BTP entitlement (kymaruntime)
                │    Kyma Environment Instance (cluster provisioning begins)
                └─ Takes 1–2 min to submit; cluster provisions async (~20–40 min)

  Step 3 ──▶ ./manage.sh wait  (option 7)
             └─ scripts/wait_for_kyma.sh
                ┌─ Polls BTP every 60s
                │    state=CREATING → keeps polling
                │    state=OK       → auto-runs create-resources
                └─ Timeout: 60 min (configurable)

  Step 4 ──▶ ./manage.sh download-config  (option 8)
             └─ Tries three methods in order:
                  [1] terraform output -raw kyma_kubeconfig  (reads existing state)
                  [2] terraform apply -target=data.http.kubeconfig  (fresh API fetch)
                  [3] BTP CLI: btp list accounts/environment-instance → KubeconfigURL → curl
                  [4] Manual instructions (if all automated methods fail)
                └─ Saves → generated/kubeconfig.yaml  (chmod 600)

  Step 5 ──▶ ./manage.sh gen-kubeconfig  (option 10)
             └─ scripts/generate_token_kubeconfig.sh
                ┌─ Uses OIDC kubeconfig to create admin ServiceAccount
                │  Extracts long-lived token → builds standalone kubeconfig
                └─ Saves → generated/kubeconfig-token.yaml
                   Removes generated/kubeconfig.yaml (replaced by token-based)

          ── OR run both steps 4+5 together ──

  Step 4+5 ─▶ ./manage.sh gc  (get-config-files)
             └─ Runs download-config THEN gen-kubeconfig in sequence

  Step 6 ──▶ kubectl get nodes
             └─ Verify cluster access using token-based kubeconfig

  Step 7 ──▶ ./manage.sh create-resources  (option 14)
             └─ terraform apply (full, requires kubeconfig)
                ┌─ Creates:
                │    admin-user ServiceAccount + cluster-admin binding
                │    Long-lived token Secret (K8s 1.24+)
                │    RBAC ClusterRoles for 10 Kyma module operators
                │    Demo: Nginx deployment + ClusterIP service
                └─    Demo: Redis Helm chart (Bitnami, auth disabled)

  Step 8 ──▶ ./manage.sh k8s   — natural language kubectl
             ./manage.sh web   — web dashboard at http://localhost:8001
```

---

## 💣 Teardown Flow

Ordered deletion prevents dependency errors (Helm must go before ServiceInstances, etc.):

```
┌─────────────────────────────────────────────────────────────────────┐
│                ./manage.sh delete-all  (option 15)                  │
└─────────────────────────────────────────────────────────────────────┘

  [Step 1/5]  Remove Helm releases
              └─ foreach namespace: helm list → helm uninstall (--timeout 120s)

  [Step 2/5]  Remove ServiceBindings  (BTP Operator CRD)
              └─ kubectl get servicebinding --all-namespaces
                 foreach binding: kubectl delete servicebinding (--timeout 60s)

  [Step 3/5]  Remove ServiceInstances  (BTP Operator CRD)
              └─ kubectl get serviceinstance --all-namespaces
                 foreach instance: kubectl delete serviceinstance (--timeout 120s)

  [Step 4/5]  Remove Kubernetes workloads
              └─ kubectl delete deployments,services,configmaps,secrets,pvc
                 --all -n default (--timeout 60s)

  [Step 5/5]  Terraform destroy
              └─ terraform destroy -var-file=config/terraform.tfvars
                 ⚠️  Interactive mode: prompts "Type 'yes' to confirm"
                    Web UI mode:      auto-approved (-auto-approve)

  NOTE: Steps 1–4 are skipped gracefully if kubectl/helm are unavailable
        or if no kubeconfig exists in generated/
```

---

## 📋 All CLI Commands

Run `./manage.sh` for the interactive numbered menu, or `./manage.sh <command>` for direct execution.

### Interactive Menu

```
╔════════════════════════════════════════════════════════════════════╗
║             🚀  BTP Kyma Terraform Manager                        ║
╠════════════════════════════════════════════════════════════════════╣
║                                                                    ║
║  ── Terraform ─────────────────────────────────────────────────   ║
║  1)  Init               — terraform init                          ║
║  2)  Plan               — terraform plan (dry run)                ║
║  3)  Apply (all)        — terraform apply (full)                  ║
║  4)  Destroy (all)      — terraform destroy (full)                ║
║  5)  Status             — Show cluster state & outputs            ║
║  6)  Show Outputs       — terraform output (all)                  ║
║                                                                    ║
║  ── Kyma Cluster Lifecycle ────────────────────────────────────   ║
║  13) Create Cluster    — Only BTP entitlement + Kyma env          ║
║  14) Create Resources  — K8s/RBAC/Helm after cluster is OK        ║
║  15) Delete All        — Ordered: Helm→Bindings→Instances→TF      ║
║                                                                    ║
║  ── Cluster Operations ────────────────────────────────────────   ║
║   7) Wait for Kyma    — Monitor provisioning loop                 ║
║   8) Download Config  — Download kubeconfig from cluster          ║
║   9) Gen Token        — Generate admin SA token                   ║
║  10) Gen Kubeconfig   — Generate token-based kubeconfig           ║
║  gc) Get Config Files — OIDC + Admin-Token kubeconfig (all)       ║
║                                                                    ║
║  ── Kubernetes ────────────────────────────────────────────────   ║
║  11) K8s Prompt       — Natural language kubectl interface         ║
║  12) Web UI           — Launch modern web browser dashboard        ║
║                                                                    ║
║  ── Diagnostics ───────────────────────────────────────────────   ║
║  ch) Cluster Health   — Full health report (modules, expiry)      ║
║  cl) Clean Generated  — Remove generated/ files only             ║
║  rs) State Reset      — Clear TF state + .terraform + generated   ║
║  at) Admin YAML       — Show admin-token.yaml to apply            ║
║                                                                    ║
║   0) Quit                                                         ║
╚════════════════════════════════════════════════════════════════════╝
```

### Terraform Lifecycle

| # | Command | Alias | What it does |
|---|---------|-------|-------------|
| 1 | `./manage.sh init` | `1` | `terraform init` — downloads provider plugins into `.terraform/` |
| 2 | `./manage.sh plan` | `2` | `terraform plan` — dry-run preview; shows what will be created/changed |
| 3 | `./manage.sh apply` | `3` | `terraform apply` — provision or update **all** resources |
| 4 | `./manage.sh destroy` | `4` | `terraform destroy` — tear down **all** resources (prompts confirmation) |
| 5 | `./manage.sh status` | `5` | Quick status: cluster name, plan, state, dashboard URL, kubeconfig presence |
| 6 | `./manage.sh outputs` | `6` | Print all Terraform outputs (cluster ID, sensitive token, module SA names) |

### Kyma Cluster Lifecycle (Two-Phase)

| # | Command | Alias | What it does |
|---|---------|-------|-------------|
| 13 | `./manage.sh create-cluster` | `13` | Targeted apply: BTP entitlement + Kyma environment only (no K8s resources yet) |
| 14 | `./manage.sh create-resources` | `14` | Full `terraform apply`: K8s RBAC, Helm charts, demo apps — requires kubeconfig |
| 15 | `./manage.sh delete-all` | `15` | 5-step ordered deletion: Helm → ServiceBindings → ServiceInstances → K8s → TF destroy |

> **Why two phases?** The Kubernetes and Helm providers need a kubeconfig to connect to the cluster.
> Running a full `terraform apply` before the cluster exists will fail on those resources.

### Cluster Operations

| # | Command | Alias | What it does |
|---|---------|-------|-------------|
| 7 | `./manage.sh wait` | `7` | Polling loop (every 60s, up to 60 min) — auto-runs create-resources when cluster reaches OK |
| 8 | `./manage.sh download-config` | `8` | Downloads OIDC kubeconfig via 3 automated methods + manual fallback |
| 9 | `./manage.sh gen-token` | `9` | Creates admin ServiceAccount in kube-system and prints base64-encoded token |
| 10 | `./manage.sh gen-kubeconfig` | `10` | Generates `generated/kubeconfig-token.yaml` — no OIDC browser login needed |
| — | `./manage.sh gc` | `gc` | **Combined**: runs download-config then gen-kubeconfig in sequence |

### Kubernetes & Tooling

| # | Command | Alias | What it does |
|---|---------|-------|-------------|
| 11 | `./manage.sh k8s` | `11` | Interactive natural-language kubectl prompt |
| 12 | `./manage.sh web` | `12` | Launch Python web dashboard at **http://localhost:8001** |

### Diagnostics & Maintenance

| # | Command | Alias | What it does |
|---|---------|-------|-------------|
| ch | `./manage.sh cluster-health` | `ch`, `health` | Full health report: identity, expiry, age, kubeconfig, nodes, kube-system pods, module table |
| cl | `./manage.sh clean` | `cl` | Deletes all files in `generated/` except `.gitkeep` — leaves TF state intact |
| rs | `./manage.sh reset` | `rs` | **Full hard reset**: clears `generated/` + `terraform.tfstate` + `.terraform/` directory |
| at | `./manage.sh admin-token` | `at`, `yaml` | Prints the contents of `kubernetes/admin-token.yaml` with apply instructions |

> ⚠️  `rs` (state reset) is destructive — it removes all local Terraform state. Use only when you want to start completely fresh or when state is corrupted.

---

## 📦 Kyma Modules

Configure via the `kyma_modules` variable in `config/terraform.tfvars`.

```
kyma_modules = [
  { name = "api-gateway",  channel = "regular" },   # ← always required
  { name = "istio",        channel = "regular" },   # ← always required
  { name = "btp-operator", channel = "regular" },   # ← always required
  { name = "telemetry",    channel = "regular" },   # ← safe on trial
  { name = "keda",         channel = "regular" },   # ← safe on trial
  # { name = "application-connector", channel = "regular" },
  # { name = "eventing",              channel = "regular" },
  # { name = "nats",                  channel = "regular" },
  # { name = "serverless",            channel = "regular" },
  # { name = "docker-registry",       channel = "regular" },
]
```

### Module Reference

| Module | Trial | Enterprise | Description | Dependencies |
|--------|-------|------------|-------------|-------------|
| `api-gateway` | ✅ Default | ✅ Default | Expose and secure APIs via Kyma API Rules | Requires `istio` |
| `istio` | ✅ Default | ✅ Default | Service mesh — mTLS, traffic mgmt, observability | None |
| `btp-operator` | ✅ Default | ✅ Default | Consume SAP BTP services from Kubernetes | None |
| `telemetry` | ✅ Safe | ✅ Enabled | Logs / metrics / traces pipeline | None |
| `keda` | ✅ Safe | ✅ Enabled | Kubernetes Event-Driven Autoscaling | None |
| `application-connector` | ⚠️ Optional | ✅ Available | Connect on-premise / external systems | None |
| `eventing` | ⚠️ Optional | ✅ Available | CloudEvents pub/sub | `nats` or SAP Event Mesh |
| `nats` | ⚠️ Optional | ✅ Available | NATS message broker (eventing NATS backend) | None |
| `serverless` | ⚠️ Optional | ✅ Available | Functions-as-a-Service | None |
| `docker-registry` | ⚠️ Optional | ✅ Available | In-cluster OCI container registry | None |
| `cloud-manager` | ❌ N/A | ✅ Enterprise | Hyperscaler resource provisioning | None |

**Channels:**
- `"regular"` — stable, a few days behind fast (recommended)
- `"fast"` — latest validated build

> ⚠️  Trial accounts have a **single worker node**. Enabling too many optional modules may exhaust node resources. Stick to the 5 defaults on trial.

---

## 🌐 Web Dashboard

```bash
./manage.sh web     # Launches http://localhost:8001
```

Python HTTP server (`scripts/web_server.py`) with a full browser-based UI. All output streams to a built-in terminal panel.

### Sidebar Navigation

```
┌─────────────────────┐  ┌────────────────────────────────────────────┐
│   SIDEBAR           │  │   MAIN CONTENT AREA                        │
│                     │  │                                            │
│  ▼ Terraform        │  │  ┌──────────────┬───────────┬──────────┐  │
│    Init             │  │  │  Terminal    │  Status   │   Pods   │  │
│    Plan             │  │  └──────────────┴───────────┴──────────┘  │
│    Apply (All)      │  │                                            │
│    Destroy          │  │  Terminal Tab:                             │
│                     │  │  ─ Streams colored output from any cmd    │
│  ▼ Kyma Cluster     │  │  ─ Stop button to abort running commands  │
│    Create Cluster   │  │                                            │
│    Create Resources │  │  Cluster Status Tab:                       │
│    Delete All       │  │  ─ Cluster name, state badge, plan        │
│                     │  │  ─ Connection status, latency, K8s ver    │
│  ▼ Cluster Tools    │  │  ─ Trial expiry countdown (red/yellow)    │
│    Cluster Health   │  │  ─ Node count, namespace count            │
│    Local Status     │  │  ─ Dashboard URL link                     │
│    TF Outputs       │  │  ─ Quick-select namespace buttons          │
│    Wait for Prov.   │  │                                            │
│    D/L Kubeconfig   │  │  Pods Tab:                                 │
│    Save Kubeconfig  │  │  ─ Namespace dropdown + name filter       │
│    Gen Token        │  │  ─ Color-coded rows (green/yellow/red)    │
│    Gen Kubeconfig   │  │  ─ Per-pod: Exec | Logs | Delete          │
│                     │  │  ─ Create Pod modal (YAML preview)        │
│  ▼ Connection       │  │                                            │
│    [●] live / grey  │  │  Health Panel (overlay):                   │
│    kubeconfig type  │  │  ─ Module status pills                    │
│    trial expiry     │  │  ─ Drift warning                          │
│                     │  │  ─ Expiry badge in navbar                 │
│  ▼ K8s Explorer     │  │                                            │
│    Pods             │  └────────────────────────────────────────────┘
│    Nodes            │
│    Status           │
│    Events           │
│    Deploys          │
│    Services         │
│                     │
│  ▼ Helm Charts      │
│    NGINX Ingress    │
│    Cert Manager     │
│    Prometheus Stack │
│    Redis (Bitnami)  │
│    Grafana          │
│                     │
│  ▼ Service Accounts │
│    Admin SA         │
│    Read-Only SA     │
│    CI/CD SA         │
│    Developer SA     │
│                     │
│  ▼ K8s Prompt       │
│    [natural lang]   │
└─────────────────────┘
```

### One-Click Helm Charts

| Chart | Namespace | Notes |
|-------|-----------|-------|
| NGINX Ingress Controller | `ingress-nginx` | Exposes services externally |
| Cert Manager | `cert-manager` | TLS certificate management |
| Prometheus + Grafana Stack | `monitoring` | Full observability stack |
| Redis (Bitnami) | `default` | Auth disabled for dev use |
| Grafana | `monitoring` | Standalone Grafana instance |

### One-Click Service Accounts

| SA | ClusterRole | Use Case |
|----|-------------|----------|
| **Admin SA** | `cluster-admin` | Full cluster access |
| **Read-Only SA** | `view` | View-only across all namespaces |
| **CI/CD SA** | `edit` | Pipeline deployments |
| **Developer SA** | `edit` (namespace-scoped) | Dev work in `dev` namespace |

---

## 🤖 Natural Language kubectl

```bash
./manage.sh k8s     # or option 11
```

Type requests in plain English; the translator pattern-matches them to real `kubectl` commands.

```
╔══════════════════════════════════════════════════════════════╗
║    🤖  Kubernetes Natural Language Prompt                   ║
╚══════════════════════════════════════════════════════════════╝

k8s ▸ _
```

### Supported Patterns

#### Read-Only Commands

| Natural Language Input | Generated kubectl Command |
|------------------------|--------------------------|
| `show all pods in all namespaces` | `kubectl get pods --all-namespaces` |
| `get pods in kube-system` | `kubectl get pods -n kube-system` |
| `show all nodes` | `kubectl get nodes -o wide` |
| `list namespaces` | `kubectl get namespaces` |
| `list all services` | `kubectl get svc` |
| `get deployments in default` | `kubectl get deployments -n default` |
| `show secrets in kube-system` | `kubectl get secrets -n kube-system` |
| `list configmaps` | `kubectl get configmaps` |
| `show all ingress` | `kubectl get ingress --all-namespaces` |
| `list persistent volumes` | `kubectl get pv` |
| `show pvc in default` | `kubectl get pvc -n default` |
| `show events in kube-system` | `kubectl get events --sort-by=.lastTimestamp -n kube-system` |
| `get all resources in default` | `kubectl get all -n default` |
| `logs of pod nginx-demo-xyz` | `kubectl logs --tail=100 nginx-demo-xyz` |
| `follow logs of pod nginx-demo-xyz` | `kubectl logs -f nginx-demo-xyz` |
| `describe pod nginx-demo-xyz` | `kubectl describe pod nginx-demo-xyz` |
| `describe service nginx-demo-svc` | `kubectl describe service nginx-demo-svc` |
| `show resource usage of nodes` | `kubectl top nodes` |
| `cpu usage of pods in default` | `kubectl top pods -n default` |
| `cluster info` | `kubectl cluster-info` |
| `current context` | `kubectl config current-context` |

#### Mutating Commands (require confirmation)

| Natural Language Input | Generated kubectl Command | Confirmed? |
|------------------------|--------------------------|------------|
| `create namespace demo-app` | `kubectl create namespace demo-app` | No |
| `create pod nginx with image nginx:latest in demo` | `kubectl run nginx --image=nginx:latest --restart=Never -n demo` | No |
| `create deployment web-app with image node:18 replicas 3` | `kubectl create deployment web-app --image=node:18 --replicas=3` | No |
| `expose deployment nginx-demo port 80` | `kubectl expose deployment nginx-demo --port=80` | No |
| `scale deployment nginx-demo to 3` | `kubectl scale deployment nginx-demo --replicas=3` | ⚠️ **Yes** |
| `delete pod crashloop-pod` | `kubectl delete pod crashloop-pod` | ⚠️ **Yes** |
| `exec into pod nginx-xyz` | `kubectl exec -it nginx-xyz -- /bin/sh` | ⚠️ **Yes** |
| `port forward pod nginx-xyz 8080:80` | `kubectl port-forward nginx-xyz 8080:80` | No |
| `rollout restart deployment nginx` | `kubectl rollout restart deployment/nginx` | ⚠️ **Yes** |
| `rollout undo deployment nginx` | `kubectl rollout undo deployment/nginx` | ⚠️ **Yes** |
| `apply manifest kubernetes/keda-demo.yaml` | `kubectl apply -f kubernetes/keda-demo.yaml` | No |

#### Direct kubectl Passthrough

Any input starting with `kubectl` is passed through unchanged:
```
k8s ▸ kubectl get pods -o json | head -20
k8s ▸ kubectl describe node ip-10-0-1-100.ec2.internal
```

> Type `exit`, `back`, or `quit` to return to the main menu.

---

## 🏥 Cluster Health

```bash
./manage.sh cluster-health    # or: ch, health
```

Full diagnostic report output:

```
==================================================================
🏥 Cluster Health Report
==================================================================

  ── Identity ──────────────────────────────────────────────────
  Cluster Name : my-kyma-cluster
  Plan         : trial
  Region       : us-east-1
  Status       : ✅  OK

  ── Expiry & Trial ────────────────────────────────────────────
  Expiry       : Your trial account expires in 30 day(s)   ← green
  Expiry       : ⚠️  expires in 5 day(s)                    ← yellow (≤7d)
  Expiry       : ⚠️  IMMINENT — expires in 2 day(s)         ← red (≤3d)
  Created      : 2025-02-17T12:00:00Z  (30 day(s) ago)

  ── Kubeconfig ────────────────────────────────────────────────
  File         : ✅ token-based  →  generated/kubeconfig-token.yaml
  File         : ⚠️  OIDC-based  →  generated/kubeconfig.yaml
  File         : ❌ Not found — run download-config first

  ── Live Cluster Checks ───────────────────────────────────────
  Nodes        : Ready:1
  kube-system  : ✅ 15/15 pods Running

  ── Links ─────────────────────────────────────────────────────
  Dashboard    : https://dashboard.kyma.example.com

  ── Kyma Modules ──────────────────────────────────────────────
  Module                       Channel    Provisioned    Configured    Note
  ---------------------------- ---------- -------------- ------------- ────────
  api-gateway                  regular    ✅ yes [reg]  ✔ yes [reg]
  istio                        regular    ✅ yes [reg]  ✔ yes [reg]
  btp-operator                 regular    ✅ yes [reg]  ✔ yes [reg]
  telemetry                    regular    ✅ yes [reg]  ✔ yes [reg]
  keda                         regular    ✅ yes [reg]  ✔ yes [reg]
  application-connector        —          —              —
  eventing                     —          —              —
  nats                         —          —              —
  serverless                   —          ✅ yes [reg]  —             will be REMOVED on next apply
  docker-registry              —          —              ✔ yes [reg]  will be ADDED on next apply

  ✅ Modules are in sync with config.
  ⚠️  Config drift detected — run Apply to synchronise modules.
==================================================================
```

**Expiry color thresholds:** `≤ 3 days` → red (IMMINENT) | `≤ 7 days` → yellow | `> 7 days` → green

---

## ⚡ KEDA Autoscaling Demos

KEDA (Kubernetes Event-Driven Autoscaling) is a first-class module in this setup. Two demo manifests are included.

### Demo 1 — Cron-Based Scaling

Scale an NGINX deployment automatically on a cron schedule.

```bash
# Apply the demo ScaledObject
kubectl apply -f kubernetes/keda-demo.yaml

# Verify the ScaledObject and HPA
kubectl get scaledobject,hpa

# Watch the pods scale up/down
kubectl get pods -w
```

### Demo 2 — CPU-Based Scaling

Scale a PHP/Apache deployment when CPU utilization exceeds 50%.

```bash
# Apply the self-contained CPU demo
kubectl apply -f kubernetes/keda-cpu-demo.yaml

# Verify the ScaledObject and HPA are ready
kubectl get hpa,scaledobject

# In a separate terminal — generate CPU load
kubectl run -i --tty load-generator --rm \
  --image=busybox:1.28 --restart=Never \
  -- /bin/sh -c "while sleep 0.01; do wget -q -O- http://php-apache-keda; done"

# Watch pods scale up to 10 replicas
kubectl get pods -w
```

---

## 📝 Terraform Files Reference

### `terraform/provider.tf`

Declares all required providers and configures them:

| Provider | Source | Version | Used For |
|----------|--------|---------|---------|
| `btp` | `SAP/btp` | `~> 1.9.0` | Create BTP entitlement + Kyma environment |
| `kubernetes` | `hashicorp/kubernetes` | `~> 2.30.0` | Create ServiceAccount, RBAC, deployments |
| `helm` | `hashicorp/helm` | `~> 2.13.0` | Deploy Helm charts (Redis demo) |
| `http` | `hashicorp/http` | `~> 3.4.0` | Fetch kubeconfig from BTP KubeconfigURL |
| `local` | `hashicorp/local` | `~> 2.7.0` | Write kubeconfig file to `generated/` |

Both `kubernetes` and `helm` providers are configured using `generated/kubeconfig.yaml` (written by the `local_file` resource in provider.tf).

### `terraform/main.tf`

```
btp_subaccount_entitlement.kyma
  └─ Enables kymaruntime service in the subaccount

btp_subaccount_environment_instance.kyma
  └─ Creates the Kyma cluster with:
       name, plan, autoScalerMin, autoScalerMax, modules list
  └─ depends_on: [btp_subaccount_entitlement.kyma]

data.http.kubeconfig
  └─ Fetches kubeconfig from the KubeconfigURL in environment labels
```

### `terraform/kubernetes.tf`

```
kubernetes_service_account.admin_user
  └─ name: admin-user, namespace: kube-system

kubernetes_cluster_role_binding.admin_role
  └─ Binds admin-user → cluster-admin ClusterRole

kubernetes_secret.admin_token
  └─ type: kubernetes.io/service-account-token
     annotation: kubernetes.io/service-account.name = admin-user
     Kubernetes auto-populates the token field (K8s 1.24+)
```

### `terraform/rbac.tf`

Creates a dedicated ClusterRole and ServiceAccount for each of the 10 Kyma module operators. All roles have a `ClusterRoleBinding` to the module's ServiceAccount.

Modules covered: `api-gateway`, `istio`, `btp-operator`, `telemetry`, `keda`, `application-connector`, `eventing`, `nats`, `serverless`, `docker-registry`.

### `terraform/demo.tf`

```
kubernetes_deployment.nginx_demo
  └─ Nginx:latest, 1 replica, namespace: default

kubernetes_service.nginx_service
  └─ ClusterIP, port 80, selects nginx-demo pods

helm_release.redis
  └─ Bitnami Redis 18.1.5, auth disabled, namespace: default
```

### `terraform/outputs.tf`

| Output | Sensitive | Description |
|--------|-----------|-------------|
| `subaccount_name` | No | BTP subaccount name |
| `subaccount_region` | No | BTP subaccount region |
| `kyma_cluster_id` | No | Environment instance UUID |
| `kyma_cluster_name` | No | Cluster name from var |
| `kyma_cluster_state` | No | `OK` / `CREATING` / `DELETING` / `ERROR` |
| `kyma_plan` | No | `trial` / `aws` / `azure` / `gcp` |
| `kyma_region` | No | Cloud provider region |
| `kyma_dashboard_url` | No | Kyma dashboard HTTPS URL |
| `kyma_labels` | No | Raw JSON labels from BTP |
| `kyma_kubeconfig` | **Yes** | OIDC kubeconfig YAML |
| `admin_token` | **Yes** | Base64 ServiceAccount token |
| `kyma_module_service_accounts` | No | Map of module → SA name |
| `kyma_module_cluster_roles` | No | Map of module → ClusterRole name |

---

## ⚙️ Configuration Reference

### `config/terraform.tfvars`

```hcl
# ── BTP Account ────────────────────────────────────────────────────────────
globalaccount = "your-global-account-subdomain"   # e.g. "a1b2c3d4trial"
subaccount_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"  # UUID

# ── BTP Credentials ────────────────────────────────────────────────────────
# Alternative: export TF_VAR_btp_username and TF_VAR_btp_password
btp_username = "your.email@example.com"
btp_password = "your-password"

# ── Kyma Cluster ───────────────────────────────────────────────────────────
cluster_name         = "my-kyma-cluster"
kyma_plan            = "trial"        # "trial" | "aws" | "azure" | "gcp"
kyma_region          = "us-east-1"   # Ignored for trial (BTP auto-assigns region)
kyma_machine_type    = "m5.xlarge"   # Worker node size (enterprise plans only)
kyma_auto_scaler_min = 1             # Minimum worker nodes
kyma_auto_scaler_max = 1             # Maximum worker nodes (trial max = 1)

# ── Kyma Modules ───────────────────────────────────────────────────────────
kyma_modules = [
  { name = "api-gateway",  channel = "regular" },
  { name = "istio",        channel = "regular" },
  { name = "btp-operator", channel = "regular" },
  { name = "telemetry",    channel = "regular" },
  { name = "keda",         channel = "regular" },
]
```

### All Variables

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `globalaccount` | string | — | BTP global account subdomain |
| `subaccount_id` | string | — | Target subaccount UUID |
| `btp_username` | string (sensitive) | — | BTP login email |
| `btp_password` | string (sensitive) | — | BTP login password |
| `cluster_name` | string | `"my-kyma-cluster"` | Name for the Kyma environment |
| `kyma_plan` | string | `"trial"` | Service plan: `trial`/`aws`/`azure`/`gcp` |
| `kyma_region` | string | `"us-east-1"` | Cloud region (trial ignores this) |
| `kyma_machine_type` | string | `"m5.xlarge"` | Node VM size (enterprise only) |
| `kyma_auto_scaler_min` | number | `1` | Min worker nodes |
| `kyma_auto_scaler_max` | number | `1` | Max worker nodes |
| `kyma_modules` | list(object) | 5 defaults | Modules to enable (see above) |

---

## 🔑 Kubeconfig Strategy

Two kubeconfig files can exist in `generated/`:

```
generated/
├── kubeconfig.yaml          ← OIDC-based (requires browser login via kubelogin)
└── kubeconfig-token.yaml    ← Token-based (long-lived SA token, no browser needed)
```

`manage.sh` automatically resolves the best available kubeconfig:

```
resolve_kubeconfig():
  1. generated/kubeconfig-token.yaml  ← preferred (token-based, no OIDC)
  2. generated/kubeconfig.yaml        ← fallback (OIDC, needs kubelogin)
  3. ""                               ← not found → show instructions
```

**Recommendation:** Always generate `kubeconfig-token.yaml` after downloading the OIDC config.

```bash
./manage.sh gc    # Downloads OIDC config then generates token-based config in one step
```

After `gen-kubeconfig` completes, the OIDC kubeconfig is removed and only the token-based one remains. To use it manually:

```bash
export KUBECONFIG=$PWD/generated/kubeconfig-token.yaml
kubectl get nodes
```

---

## 🔒 Security Notes

| Item | Rule |
|------|------|
| `config/terraform.tfvars` | Contains BTP credentials — **never commit**, gitignored |
| `terraform/terraform.tfstate` | May contain sensitive outputs (kubeconfig, token) — gitignored |
| `terraform/terraform.tfstate.backup` | Same as above — gitignored |
| `generated/*.yaml` | Kubeconfigs contain cluster credentials — gitignored |
| `generated/*.json` | May contain environment URLs — gitignored |
| `generated/*.example` | Safe placeholders only — committed |
| `terraform/terraform.tfvars.example` | Safe template, no secrets — committed |

**Use environment variables instead of storing credentials in the tfvars file:**

```bash
export TF_VAR_btp_username="your.email@example.com"
export TF_VAR_btp_password="your-password"
```

**Sensitive Terraform outputs** (`kyma_kubeconfig`, `admin_token`) are hidden from `terraform output` by default. To extract them:

```bash
terraform -chdir=terraform output -raw kyma_kubeconfig
terraform -chdir=terraform output -raw admin_token
```

---

## 🔧 Troubleshooting

### `config/terraform.tfvars not found`

```
❌ Config not found: config/terraform.tfvars
```
**Fix:** Copy and fill in the example:
```bash
cp terraform/terraform.tfvars.example config/terraform.tfvars
# Edit the file with your BTP credentials
```

### `No kubeconfig found in generated/`

```
❌ No kubeconfig found in generated/
```
**Fix:**
```bash
./manage.sh download-config    # Download from cluster
./manage.sh gen-kubeconfig     # Generate token-based version
# — or both in one step —
./manage.sh gc
```

### Cluster stuck in `CREATING` state

- Trial clusters typically take **20–40 minutes** to provision.
- Use `./manage.sh wait` to poll automatically.
- Check BTP Cockpit → Subaccount → Kyma Environment for detailed status/errors.

### `terraform apply` fails on K8s/Helm resources

This usually means the cluster is not yet ready or the kubeconfig is missing.
```bash
./manage.sh wait               # Wait for cluster OK
./manage.sh download-config    # Get kubeconfig
./manage.sh create-resources   # Apply K8s/Helm resources
```

### Duplicate cluster error during `create-cluster`

`create-cluster` calls `check_cluster_exists` before applying. If a cluster is already running/provisioning, it aborts. Use `./manage.sh status` or `./manage.sh wait` to inspect the existing cluster.

### `btp` CLI not logged in

```bash
btp login --url https://cpcli.cf.eu10.hana.ondemand.com
```
Some operations (download-config via BTP CLI method) require an active BTP CLI session.

### OIDC login loop in kubectl

If `kubectl get nodes` opens a browser repeatedly, generate the token-based kubeconfig:
```bash
./manage.sh gen-kubeconfig    # option 10
export KUBECONFIG=$PWD/generated/kubeconfig-token.yaml
kubectl get nodes
```

### Module drift warning in cluster-health

If the health report shows `will be REMOVED on next apply` or `will be ADDED on next apply`, run:
```bash
./manage.sh apply    # or option 3
```
This synchronises the provisioned modules with what is declared in `config/terraform.tfvars`.

### Full reset when state is corrupted

```bash
./manage.sh reset    # option rs — clears TF state, .terraform/, and generated/
./manage.sh init     # Re-download providers
./manage.sh create-cluster
```

> ⚠️  Only use `reset` when Terraform state is truly corrupted. If the cluster still exists in BTP, Terraform will try to create a new one and conflict. Use `./manage.sh destroy` first when possible.
