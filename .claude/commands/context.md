# BTP Kyma Manager — Project Context

This is the **BTP Kyma Manager** project. Here is all the context you need:

## What this repo is

A full-stack Terraform + Kubernetes lifecycle management tool for **SAP BTP (Business Technology Platform) Kyma clusters**.

It provides:
- **Terraform automation** to provision/destroy SAP BTP Kyma clusters
- **Web UI dashboard** (`ui/dashboard.html`) served by a Python backend (`scripts/web_server.py`) on port **8001**
- **Kubernetes management** — pods, workloads, secrets, port forwarding, exec into pods, YAML apply
- **Helm chart deployment** — search repos, select chart + version, install/upgrade/rollback/uninstall
- **Observability** — cluster health, resource graphs, events, logs
- **BTP authentication** — direct login with BTP credentials, kubeconfig manager

## Tech stack

| Layer | Tech |
|---|---|
| Infra provisioning | Terraform (HCL in `terraform/`) |
| Backend server | Python (`scripts/web_server.py`), single-file, port 8001 |
| Frontend | Single-page HTML (`ui/dashboard.html`) — Tailwind CSS, Vanilla JS, Font Awesome |
| K8s interaction | `kubectl`, `helm` CLIs called via subprocess |
| Auth | SAP BTP CLI (`btp`), kubeconfig YAML files in `generated/` or user-supplied |

## Key files

```
btp-terraform/
├── ui/
│   ├── dashboard.html       ← Main SPA (~300KB, all-in-one HTML+CSS+JS)
│   └── login.html           ← Login page
├── scripts/
│   └── web_server.py        ← Python HTTP server (routes, API handlers, subprocess runner)
├── terraform/               ← Terraform configs for BTP Kyma cluster
├── config/                  ← Configuration YAML files
├── generated/               ← Generated kubeconfig files (gitignored)
├── manage.sh                ← Main CLI entry point (menu-driven shell script)
└── kubernetes/              ← K8s manifests / RBAC configs
```

## UI structure (dashboard.html)

The UI is a single large HTML file. Key panels (switched via `switchView()`):
- `terminalView` — main terminal/command output
- `helmPanel` — Helm chart search, install, manage releases
- `podsPanel` — pod explorer with exec/logs
- `workloadsPanel` — deployments, services, ingresses
- `observePanel` — events, metrics, resource graphs
- `secretsPanel` — K8s secrets viewer
- `portfwdPanel` — port-forward manager
- `clusterStatusPanel` — cluster health overview
- `yamlPanel` — apply YAML manifests
- `execPanel` — exec into pods

## Design

- **Dark terminal theme** — pure black background (`#000000`), dark cards, terminal green/cyan accents
- Tailwind CSS (CDN) with custom dark overrides in `<style>` block
- Font: Inter (UI) + JetBrains Mono (terminal/code)
- Color palette: slate-900 base, indigo/violet accents, orange for Helm, cyan for K8s

## Backend API routes (web_server.py)

| Route | Purpose |
|---|---|
| `GET /dashboard` | Serves dashboard.html (always reads fresh from disk) |
| `POST /api/run-script` | Runs shell commands (kubectl, helm, etc.) |
| `GET /api/status` | BTP + K8s connection status |
| `GET /api/health` | Cluster health check |
| `POST /api/login` | BTP direct login |
| `GET /api/namespaces` | List K8s namespaces |
| `GET /api/helm-charts` | Helm chart catalog |

## Running

```bash
python3 scripts/web_server.py   # starts on port 8001
# OR
bash manage.sh                  # menu-driven CLI (option 13 = Web UI)
```

Then open: http://127.0.0.1:8001/dashboard

## Notes

- `web_server.py` now reads `dashboard.html` fresh on every request (no caching) so UI edits are live
- Kubeconfigs stored in `generated/` or user home `~/Documents/clusters/`
- All kubectl/helm commands run as subprocesses server-side
- The Helm panel version field is always visible (not hidden in Advanced Options)
