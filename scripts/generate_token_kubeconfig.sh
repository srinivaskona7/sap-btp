#!/bin/bash
# NOTE: No 'set -e' — we handle errors manually for robustness

# Resolve project root (one level up from scripts/)
PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
GEN_DIR="$PROJECT_ROOT/generated"
TFVARS="$PROJECT_ROOT/config/terraform.tfvars"
TF_DIR="$PROJECT_ROOT/terraform"

KUBECONFIG_FILE="$GEN_DIR/kubeconfig.yaml"
TOKEN_KUBECONFIG="$GEN_DIR/kubeconfig-token.yaml"
SA_NAME="admin-user"
SA_NAMESPACE="kube-system"
SECRET_NAME="admin-user-token"

# Read BTP account info from tfvars for hints and links
BTP_USER=""
SUBACCOUNT_ID=""
GLOBALACCOUNT=""
if [ -f "$TFVARS" ]; then
  BTP_USER=$(grep -E '^\s*btp_username\s*=' "$TFVARS" | cut -d'"' -f2)
  SUBACCOUNT_ID=$(grep -E '^\s*subaccount_id\s*=' "$TFVARS" | cut -d'"' -f2)
  GLOBALACCOUNT=$(grep -E '^\s*globalaccount\s*=' "$TFVARS" | cut -d'"' -f2)
fi

# Fetch dashboard and kubeconfig URLs from terraform outputs (best-effort)
DASHBOARD_URL=""
KC_URL=""
if command -v terraform &>/dev/null && [ -d "$TF_DIR" ]; then
  DASHBOARD_URL=$(terraform -chdir="$TF_DIR" output -raw kyma_dashboard_url 2>/dev/null || echo "")
  LABELS_JSON=$(terraform -chdir="$TF_DIR" output -raw kyma_labels 2>/dev/null || echo "")
  KC_URL=$(echo "$LABELS_JSON" | grep -o '"KubeconfigURL":"[^"]*"' | cut -d'"' -f4 || echo "")
fi

# ── Helper: print useful links on failure ──────────────────────────────────
show_recovery_links() {
  local authed_user="$1"
  echo ""
  echo "=================================================================="
  echo "📋 How to fix: your authenticated user needs the Kyma admin role."
  echo "=================================================================="
  if [ -n "$authed_user" ]; then
    echo "  👤 Authenticated as : $authed_user"
  fi
  if [ -n "$BTP_USER" ]; then
    echo "  📧 BTP account user : $BTP_USER"
  fi
  echo ""
  echo "  Option A — Assign role in BTP Cockpit (recommended):"
  echo "  ┌───────────────────────────────────────────────────────────┐"
  if [ -n "$SUBACCOUNT_ID" ] && [ -n "$GLOBALACCOUNT" ]; then
    echo "  │ https://cockpit.btp.cloud.sap/cockpit#/globalaccount/    │"
    echo "  │   $GLOBALACCOUNT/subaccount/$SUBACCOUNT_ID/roles         │"
  else
    echo "  │ BTP Cockpit → Subaccount → Security → Role Collections   │"
  fi
  echo "  │ Find 'KymaRuntimeNamespaceAdmin' → Add user above         │"
  echo "  └───────────────────────────────────────────────────────────┘"
  echo ""
  echo "  Option B — Download kubeconfig manually with the correct user:"
  if [ -n "$KC_URL" ]; then
    echo "  🔗 KubeconfigURL (open in browser, sign in as BTP user):"
    echo "     $KC_URL"
  fi
  if [ -n "$DASHBOARD_URL" ]; then
    echo "  🌐 Kyma Dashboard:"
    echo "     $DASHBOARD_URL"
  fi
  echo ""
  echo "  Option C — Force re-authentication (run this, then retry gc):"
  echo "     rm -rf \"\$HOME/.kube/cache/oidc-login/\""
  echo "     rm -rf \"\$HOME/Library/Caches/kubelogin/\""
  echo "=================================================================="
}

echo "------------------------------------------------------------------"
echo "🔐 Kyma Token-Based Kubeconfig Generator"
echo "------------------------------------------------------------------"

# Step 1: Set kubeconfig
export KUBECONFIG="$KUBECONFIG_FILE"

if [ ! -f "$KUBECONFIG_FILE" ]; then
  echo "❌ '$KUBECONFIG_FILE' not found. Run option 5 (Download Config) first."
  exit 1
fi

# Step 2: Clear kubelogin token cache to prevent stale/wrong identity reuse
echo "🧹 Clearing OIDC token cache (ensures fresh authentication) ..."
rm -rf "$HOME/.kube/cache/oidc-login/" 2>/dev/null || true
rm -rf "$HOME/Library/Caches/kubelogin/" 2>/dev/null || true

# Step 3: Trigger OIDC login (opens browser)
echo "🌐 Authenticating via OIDC (browser will open)..."
if [ -n "$BTP_USER" ]; then
  echo "   ⚠️  Sign in as: $BTP_USER  (not your Apple/corporate SSO account)"
fi
echo "   Please complete login in your browser and return here."
echo ""

export BROWSER="python3 $PROJECT_ROOT/scripts/playwright_login.py"
OIDC_RESULT=$(kubectl get ns 2>&1 || true)

# Detect which user was authenticated from the kubectl output
AUTHED_USER=$(echo "$OIDC_RESULT" | grep -oE 'User "[^"]*"' | head -1 | cut -d'"' -f2 || echo "")

echo ""
echo "✅ OIDC token obtained."

if [ -n "$AUTHED_USER" ]; then
  echo "   👤 Authenticated as: $AUTHED_USER"
  if [ -n "$BTP_USER" ] && [ "$AUTHED_USER" != "$BTP_USER" ]; then
    echo ""
    echo "   ⚠️  Warning: a different user authenticated ($AUTHED_USER)."
    echo "      This user needs the 'KymaRuntimeNamespaceAdmin' role to proceed."
    echo "      (See recovery options below if the next steps fail.)"
  fi
fi

# Step 4: Create ServiceAccount
echo ""
echo "👤 Creating ServiceAccount '$SA_NAME'..."
SA_OUTPUT=$(kubectl create serviceaccount "$SA_NAME" -n "$SA_NAMESPACE" \
  --dry-run=client -o yaml 2>&1 | kubectl apply --validate=false -f - 2>&1)
SA_EXIT=$?
echo "$SA_OUTPUT"

if [ $SA_EXIT -ne 0 ]; then
  echo ""
  echo "❌ Failed to create ServiceAccount."
  show_recovery_links "$AUTHED_USER"
  exit 1
fi

# Step 5: Bind cluster-admin role
echo "🔗 Binding cluster-admin role..."
kubectl create clusterrolebinding "${SA_NAME}-binding" \
  --clusterrole=cluster-admin \
  --serviceaccount="${SA_NAMESPACE}:${SA_NAME}" \
  --dry-run=client -o yaml | kubectl apply --validate=false -f -

# Step 6: Create token secret (K8s 1.24+)
echo "🔑 Creating token secret..."
kubectl apply --validate=false -f - <<EOF
apiVersion: v1
kind: Secret
metadata:
  name: $SECRET_NAME
  namespace: $SA_NAMESPACE
  annotations:
    kubernetes.io/service-account.name: $SA_NAME
type: kubernetes.io/service-account-token
EOF

# Wait for token to be populated
echo "⏳ Waiting for token..."
sleep 5

# Step 7: Extract token and cluster info
TOKEN=$(kubectl get secret "$SECRET_NAME" -n "$SA_NAMESPACE" -o jsonpath='{.data.token}' | base64 --decode)
SERVER=$(kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}')
CA_DATA=$(kubectl config view --minify --raw -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')
CLUSTER_NAME=$(kubectl config view --minify -o jsonpath='{.clusters[0].name}')

if [ -z "$TOKEN" ]; then
  echo "❌ Failed to retrieve token. Check permissions."
  show_recovery_links "$AUTHED_USER"
  exit 1
fi

# Step 8: Generate token-based kubeconfig
echo "📄 Generating token-based kubeconfig..."
cat > "$TOKEN_KUBECONFIG" <<EOF
apiVersion: v1
kind: Config
current-context: ${CLUSTER_NAME}-admin
clusters:
- name: ${CLUSTER_NAME}
  cluster:
    certificate-authority-data: ${CA_DATA}
    server: ${SERVER}
contexts:
- name: ${CLUSTER_NAME}-admin
  context:
    cluster: ${CLUSTER_NAME}
    user: ${SA_NAME}
users:
- name: ${SA_NAME}
  user:
    token: ${TOKEN}
EOF

chmod 600 "$TOKEN_KUBECONFIG"

echo "------------------------------------------------------------------"
echo "🎉 Done! Token-based kubeconfig created."
echo "------------------------------------------------------------------"
echo "📁 File  : $TOKEN_KUBECONFIG"
echo "🔑 Token : ${TOKEN:0:20}..."
echo ""
echo "Usage:"
echo "  export KUBECONFIG=$TOKEN_KUBECONFIG"
echo "  kubectl get nodes"
if [ -n "$DASHBOARD_URL" ]; then
  echo ""
  echo "🌐 Kyma Dashboard: $DASHBOARD_URL"
fi
echo ""

# Back up the OIDC kubeconfig
if [ -f "$KUBECONFIG_FILE" ]; then
  OIDC_BACKUP="${KUBECONFIG_FILE%.yaml}.oidc.yaml"
  mv "$KUBECONFIG_FILE" "$OIDC_BACKUP"
  chmod 600 "$OIDC_BACKUP"
  echo "📦 OIDC kubeconfig backed up to: $OIDC_BACKUP"
fi
echo "------------------------------------------------------------------"
