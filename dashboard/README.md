# Kyma BTP Dashboard

A production-grade Kubernetes cluster management dashboard for SAP BTP Kyma clusters.
Built with **React 18 + Fastify + TypeScript** — real-time monitoring, Helm management, Istio/RBAC/CRD editing, YAML apply, pod exec, and streaming logs.

```
┌─────────────────────────────────────────────────────────────────┐
│                    KYMA DASHBOARD STACK                         │
├─────────────────┬───────────────────────────────────────────────┤
│  BROWSER        │  http://kyma-dashboard.<cluster>.ondemand.com  │
│  React 18 + TS  │  Vite SPA · TailwindCSS · Monaco Editor       │
├─────────────────┴───────────────────────────────────────────────┤
│                nginx (port 80)                                  │
│                proxy /api/* → backend:8100                      │
├─────────────────────────────────────────────────────────────────┤
│                Fastify (port 8100)                              │
│                60+ REST endpoints · async kubectl/helm          │
├─────────────────────────────────────────────────────────────────┤
│        kubectl  ←──────────────────────→  Kyma Cluster         │
│        helm     ←──────────────────────→  (API Server)         │
└─────────────────────────────────────────────────────────────────┘
```

---

## Features

| Category | What you can do |
|----------|----------------|
| **Cluster Overview** | CPU/MEM donut charts, node status, pods/deployments/services at a glance |
| **Workloads** | Pods (live logs, exec), Deployments, StatefulSets, DaemonSets, Jobs, CronJobs |
| **YAML Edit & Save** | Click any resource → Monaco editor → Save → `kubectl apply` |
| **Helm** | Install/upgrade/rollback, release detail (Resources/Values/Manifest/History) |
| **RBAC & CRDs** | ClusterRoles, ClusterRoleBindings, CRDs (with expansion), editable YAML |
| **Istio** | VirtualServices, Gateways, DestinationRules, PeerAuth, AuthzPolicies, API Rules |
| **Kyma** | API Rules, Functions, Subscriptions, Modules |
| **Terminal** | kubectl/helm commands in browser |

---

## Repository Layout

```
dashboard/
├── backend/                        # Fastify + TypeScript API
│   ├── src/
│   │   ├── routes/                 # cluster, workloads, helm, istio, config, rbac...
│   │   └── lib/kubectl.ts          # async kubectl wrapper + TTL cache + proxy bypass
│   ├── Dockerfile                  # multi-stage: frontend + backend → runtime (kubectl+helm)
│   └── package.json
│
├── frontend/                       # React 18 + Vite + TailwindCSS
│   ├── src/
│   │   ├── pages/                  # 34 pages (lazy loaded)
│   │   ├── components/
│   │   │   ├── shared/
│   │   │   │   └── ResourceYamlPanel.tsx    # shared view/edit/save YAML panel
│   │   │   └── helm/
│   │   │       └── HelmReleaseDetail.tsx    # helm release detail tabs
│   │   └── lib/api.ts              # typed API client
│   ├── nginx.conf                  # SPA routing + proxy /api → backend:8100
│   └── Dockerfile                  # build → nginx:1.25-alpine
│
├── helm/                           # ← Helm chart (self-contained)
│   ├── Chart.yaml
│   ├── values.yaml                 # all configurable defaults
│   ├── kyma-dashboard-1.0.0.tgz   # packaged chart (ready to push)
│   └── templates/
│       ├── _helpers.tpl
│       ├── namespace.yaml
│       ├── rbac.yaml               # ServiceAccount + ClusterRoleBinding (cluster-admin)
│       ├── kubeconfig-secret.yaml  # optional inline kubeconfig secret
│       ├── configmap.yaml
│       ├── backend-deployment.yaml
│       ├── frontend-deployment.yaml
│       ├── services.yaml
│       ├── apirule.yaml            # Kyma APIRule OR standard Ingress
│       └── NOTES.txt
│
├── docker-compose.yml              # local container dev
├── package.json                    # npm workspaces root
└── README.md
```

---

## Local Development

### Prerequisites
- Node.js 20+
- `kubectl` configured
- `helm` 3.x

```bash
cd dashboard

# Install all workspace dependencies
npm install

# Start frontend (5173) + backend (8100)
npm run dev

# Or individually
npm run dev:backend    # Fastify on :8100
npm run dev:frontend   # Vite on :5173
```

Open **http://localhost:5173** → Admin → upload kubeconfig.

---

## Docker Images

| Image | Repository | Tag |
|-------|-----------|-----|
| Backend (includes frontend + kubectl + helm) | `sriniv7654/kyma-dashboard-backend` | `1` |
| Frontend nginx (standalone) | `sriniv7654/kyma-dashboard-frontend` | `1` |

> **Note:** The backend image already serves the frontend via `@fastify/static`.
> You can deploy **backend only** for a single-container setup, or use both for a proper split.

### Build

```bash
cd dashboard

# ── Backend image (contains frontend build + kubectl + helm) ──
docker build \
  -f backend/Dockerfile \
  --build-arg TARGETARCH=amd64 \
  -t sriniv7654/kyma-dashboard-backend:1 \
  -t sriniv7654/kyma-dashboard-backend:latest \
  .

# Apple Silicon (M1/M2/M3): use --build-arg TARGETARCH=arm64

# ── Frontend image (nginx standalone) ──
docker build \
  -f frontend/Dockerfile \
  -t sriniv7654/kyma-dashboard-frontend:1 \
  -t sriniv7654/kyma-dashboard-frontend:latest \
  ./frontend
```

### Push to Docker Hub

```bash
docker login

docker push sriniv7654/kyma-dashboard-backend:1
docker push sriniv7654/kyma-dashboard-backend:latest
docker push sriniv7654/kyma-dashboard-frontend:1
docker push sriniv7654/kyma-dashboard-frontend:latest
```

---

## Helm Chart

The chart is at **`dashboard/helm/`** and is already packaged as `kyma-dashboard-1.0.0.tgz`.

### Package (if you make changes)

```bash
cd dashboard
helm package helm/
# → kyma-dashboard-1.0.0.tgz
```

### Push Chart to OCI Registry (Docker Hub)

```bash
cd dashboard

# Login
helm registry login registry-1.docker.io -u sriniv7654

# Push
helm push helm/kyma-dashboard-1.0.0.tgz \
  oci://registry-1.docker.io/sriniv7654
```

### Push Chart to GitHub Pages (alternative)

```bash
# Upload helm/kyma-dashboard-1.0.0.tgz to GitHub releases
# Then install with:
helm install kyma-dashboard \
  https://github.com/<user>/<repo>/releases/download/v1.0.0/kyma-dashboard-1.0.0.tgz \
  --namespace kyma-dashboard --create-namespace \
  --set kubeconfig.secretName=kyma-dashboard-kubeconfig
```

---

## Deploy to Kyma Cluster

### Step 1 — Create kubeconfig Secret

```bash
# Create namespace first
kubectl create namespace kyma-dashboard

# Create the kubeconfig secret from file
kubectl create secret generic kyma-dashboard-kubeconfig \
  --from-file=kubeconfig.yaml=/path/to/kubeconfig-token.yaml \
  --namespace kyma-dashboard

# Verify
kubectl get secret kyma-dashboard-kubeconfig -n kyma-dashboard
```

### Step 2 — Install from local chart

```bash
cd dashboard

# With pre-created secret (recommended)
helm install kyma-dashboard ./helm/ \
  --namespace kyma-dashboard \
  --set kubeconfig.secretName=kyma-dashboard-kubeconfig

# With inline kubeconfig (base64 encoded)
KUBECONFIG_B64=$(base64 -i /path/to/kubeconfig-token.yaml | tr -d '\n')
helm install kyma-dashboard ./helm/ \
  --namespace kyma-dashboard \
  --create-namespace \
  --set kubeconfig.value="${KUBECONFIG_B64}"
```

### Step 3 — Install from OCI registry

```bash
helm install kyma-dashboard \
  oci://registry-1.docker.io/sriniv7654/kyma-dashboard \
  --version 1.0.0 \
  --namespace kyma-dashboard \
  --create-namespace \
  --set kubeconfig.secretName=kyma-dashboard-kubeconfig
```

### Step 4 — Verify & Access

```bash
# Check pods
kubectl get pods -n kyma-dashboard

# Check APIRule
kubectl get apirule -n kyma-dashboard

# Get dashboard URL
kubectl get apirule kyma-dashboard -n kyma-dashboard \
  -o jsonpath='https://{.spec.host}' && echo
```

### Upgrade

```bash
# Upgrade image tag
helm upgrade kyma-dashboard ./helm/ -n kyma-dashboard \
  --set backend.image.tag=2 \
  --set frontend.image.tag=2

# Uninstall
helm uninstall kyma-dashboard -n kyma-dashboard
```

---

## Helm Chart values.yaml Reference

```yaml
backend:
  image:
    repository: sriniv7654/kyma-dashboard-backend
    tag: "1"
  replicaCount: 1
  clusterAdmin: true          # grant cluster-admin (required for full edit)
  kubeconfigMountPath: /etc/kubeconfig/kubeconfig.yaml
  resources:
    requests: { cpu: 100m, memory: 256Mi }
    limits:   { cpu: 500m, memory: 512Mi }

frontend:
  image:
    repository: sriniv7654/kyma-dashboard-frontend
    tag: "1"
  replicaCount: 1
  resources:
    requests: { cpu: 50m,  memory: 64Mi }
    limits:   { cpu: 200m, memory: 128Mi }

# Kubeconfig — provide ONE of:
kubeconfig:
  secretName: "kyma-dashboard-kubeconfig"   # pre-created secret
  value: ""                                  # OR base64 encoded kubeconfig

# Kyma APIRule (for Kyma clusters)
apiRule:
  enabled: true
  host: "kyma-dashboard"      # → kyma-dashboard.<cluster>.ondemand.com
  gateway: kyma-system/kyma-gateway
  noAuth: true                # set false to enable JWT auth

# Standard Ingress (non-Kyma clusters)
ingress:
  enabled: false
  host: "kyma-dashboard.example.com"
```

---

## Environment Variables (Backend Container)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `8100` | Server port |
| `LOG_LEVEL` | `info` | `fatal` `error` `warn` `info` `debug` |
| `NODE_ENV` | `production` | Enables prod logging |
| `KUBECONFIG` | `/etc/kubeconfig/kubeconfig.yaml` | Mounted from kubeconfig secret |
| `SESSION_SECRET` | built-in | Override in production |

---

## API Endpoints

```
GET  /health                                    → cluster health
GET  /api/cluster-status                        → nodes + namespaces + top (parallel)
GET  /api/pods?namespace=X                      → pod list (5s TTL cache)
GET  /api/deployments?namespace=X
GET  /api/crds                                  → all CRDs (30s TTL cache)
GET  /api/resource-yaml?kind=X&name=Y&ns=Z      → raw YAML for any resource
POST /api/resource-apply                        → kubectl apply -f
GET  /api/helm-releases?namespace=X
GET  /api/helm-detail?release=X&namespace=Y     → values + manifest + history
POST /api/helm-install                          → helm install (SSE streaming)
POST /api/helm-upgrade                          → helm upgrade
POST /api/helm-rollback
GET  /api/istio-gateways?namespace=X
GET  /api/istio-virtualservices?namespace=X
GET  /api/pod-logs-stream                       → SSE streaming logs
POST /api/exec-pod                              → kubectl exec
POST /api/apply-manifest                        → kubectl apply
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Vite 5, TailwindCSS |
| State | TanStack React Query v5 + TTL cache |
| Editor | Monaco Editor (YAML mode) |
| Charts | Recharts |
| Backend | Fastify 4, TypeScript, ESM |
| kubectl | Async `exec` (non-blocking event loop) |
| Container | Docker multi-stage (node:20-alpine + nginx:1.25-alpine) |
| Deploy | Helm 3, Kyma APIRule, ClusterRoleBinding |

---

## License

Internal use only.
