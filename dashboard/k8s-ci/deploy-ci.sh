#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# deploy-ci.sh — Deploy the in-cluster CI/CD pipeline to your Kyma cluster
# Usage: ./deploy-ci.sh [--kubeconfig PATH]
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
NAMESPACE="ci-system"
DOCKERHUB_USER="sriniv7654"
DOCKERHUB_TOKEN="dckr_pat_2F8_pCihgcO6Ygzdpk2CKjJsz9U"

# ── Parse args ────────────────────────────────────────────────────────────────
for arg in "$@"; do
  case $arg in
    --kubeconfig=*) KUBECONFIG="${arg#*=}"; shift ;;
    --kubeconfig)   KUBECONFIG="$2";       shift 2 ;;
  esac
done

KC_FLAG=""
if [ -n "${KUBECONFIG:-}" ]; then
  KC_FLAG="--kubeconfig=${KUBECONFIG}"
  echo "Using kubeconfig: ${KUBECONFIG}"
fi

kubectl() { command kubectl $KC_FLAG "$@"; }

echo ""
echo "╔══════════════════════════════════════════════╗"
echo "║   In-Cluster CI/CD Pipeline Setup            ║"
echo "╚══════════════════════════════════════════════╝"
echo ""

# ── 1. Namespace ──────────────────────────────────────────────────────────────
echo "1/5  Creating namespace: ${NAMESPACE}"
kubectl apply -f "${SCRIPT_DIR}/00-namespace.yaml"

# ── 2. RBAC ───────────────────────────────────────────────────────────────────
echo "2/5  Applying RBAC..."
kubectl apply -f "${SCRIPT_DIR}/02-rbac.yaml"

# ── 3. Build ConfigMap ────────────────────────────────────────────────────────
echo "3/5  Applying build config..."
kubectl apply -f "${SCRIPT_DIR}/03-build-config.yaml"

# ── 4. Docker Hub secret ─────────────────────────────────────────────────────
echo "4/5  Creating Docker Hub secret..."
AUTH_B64=$(printf '%s:%s' "${DOCKERHUB_USER}" "${DOCKERHUB_TOKEN}" | base64)
DOCKER_CONFIG=$(printf \
  '{"auths":{"https://index.docker.io/v1/":{"username":"%s","password":"%s","auth":"%s"}}}' \
  "${DOCKERHUB_USER}" "${DOCKERHUB_TOKEN}" "${AUTH_B64}")

kubectl create secret generic dockerhub-config \
  --namespace="${NAMESPACE}" \
  --type=kubernetes.io/dockerconfigjson \
  --from-literal=.dockerconfigjson="${DOCKER_CONFIG}" \
  --dry-run=client -o yaml | kubectl apply -f -

# ── 5. Git poller CronJob ─────────────────────────────────────────────────────
echo "5/5  Deploying git-poller CronJob..."
kubectl apply -f "${SCRIPT_DIR}/04-git-poller.yaml"

echo ""
echo "✅  Pipeline deployed successfully!"
echo ""
echo "── Next steps ────────────────────────────────────────────────────────────"
echo "1. Edit 03-build-config.yaml → set GIT_REPO to your actual GitHub URL"
echo "   kubectl patch configmap build-config -n ci-system \\"
echo "     --type merge -p '{\"data\":{\"GIT_REPO\":\"https://github.com/YOUR/REPO.git\"}}'"
echo ""
echo "2. Watch the poller (runs every 5 min):"
echo "   kubectl get cronjob git-poller -n ${NAMESPACE} -w"
echo ""
echo "3. Trigger an immediate build:"
echo "   make trigger   (from k8s-ci/)"
echo ""
echo "4. Check build status:"
echo "   kubectl get jobs,pods -n ${NAMESPACE}"
echo ""
echo "5. Stream build logs:"
echo "   kubectl logs -n ${NAMESPACE} -l app=kaniko-build --all-containers -f"
echo "─────────────────────────────────────────────────────────────────────────"
