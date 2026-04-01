#!/bin/bash
set -e

# Resolve project root (one level up from scripts/)
PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TF_DIR="$PROJECT_ROOT/terraform"
GEN_DIR="$PROJECT_ROOT/generated"
CONFIG_DIR="$PROJECT_ROOT/config"

# Configuration
CLUSTER_NAME="my-kyma-cluster"
KUBECONFIG_FILE="$GEN_DIR/kubeconfig.yaml"

# Resolve subaccount_id from terraform output or tfvars (never hardcode)
SUBACCOUNT_ID=""
if command -v terraform &>/dev/null && [ -f "$CONFIG_DIR/terraform.tfvars" ]; then
  SUBACCOUNT_ID=$(terraform -chdir="$TF_DIR" output -raw kyma_cluster_id 2>/dev/null | cut -d'-' -f1-5 || true)
fi
if [ -z "$SUBACCOUNT_ID" ] && [ -f "$CONFIG_DIR/terraform.tfvars" ]; then
  SUBACCOUNT_ID=$(grep -E '^subaccount_id' "$CONFIG_DIR/terraform.tfvars" | sed 's/.*=\s*"\(.*\)"/\1/' | tr -d ' ' || true)
fi
if [ -z "$SUBACCOUNT_ID" ]; then
  echo "❌ Could not determine subaccount_id."
  echo "   Ensure config/terraform.tfvars exists with subaccount_id set."
  exit 1
fi

echo "------------------------------------------------------------------"
echo "🚀 Kyma Check & Credentials Script"
echo "------------------------------------------------------------------"

# Check if btp CLI is installed
if ! command -v btp &> /dev/null; then
    echo "❌ 'btp' CLI not found. Please install it first."
    exit 1
fi

echo "🔍 Checking Kyma Environment Status..."
if btp --format json list accounts/environment-instance --subaccount "$SUBACCOUNT_ID" > "$GEN_DIR/envs.json" 2>/dev/null; then
    # Parse status (using python for portability if jq missing, or grep)
    STATE=$(grep -o '"state":"[^"]*"' "$GEN_DIR/envs.json" | grep -o ':[^"]*"[^"]*"' | cut -d'"' -f2 || echo "UNKNOWN")
    echo "   Current State: $STATE"
else
    echo "   ⚠️  Could not check status via BTP CLI (auth required). Proceeding..."
fi

if [[ "$STATE" == "OK" ]] || [[ "$STATE" == "CREATING" ]]; then
    echo "✅ Cluster is active or creating."
else
    echo "⚠️ Cluster state is '$STATE'. Terraform might have failed."
    echo "   Attempting to fetch Kubeconfig anyway..."
fi

echo "------------------------------------------------------------------"
echo "📄 Downloading Kubeconfig..."

echo "   NOTE: If Terraform failed, the Kubeconfig might not be available yet."

echo "------------------------------------------------------------------"
echo "⚠️  MANUAL STEPS REQUIRED (if automated fetch failed):"
echo "1. Go to BTP Cockpit -> Subaccount -> Kyma Environment."
echo "2. Click 'KubeconfigURL' link to download."
echo "3. Save as '$KUBECONFIG_FILE' in the generated/ directory."
echo "------------------------------------------------------------------"

# Configure Admin Token if Kubeconfig exists
if [ -f "$KUBECONFIG_FILE" ]; then
    export KUBECONFIG="$KUBECONFIG_FILE"
    echo "🔑 Generating Admin Token..."
    
    # Create SA if not exists
    kubectl create serviceaccount -n kube-system admin-user --dry-run=client -o yaml | kubectl apply -f -
    
    # Create RoleBinding
    kubectl create clusterrolebinding admin-user-binding --clusterrole=cluster-admin --serviceaccount=kube-system:admin-user --dry-run=client -o yaml | kubectl apply -f -
    
    # Create Secret (for K8s 1.24+)
    kubectl apply -f - <<EOF
apiVersion: v1
kind: Secret
metadata:
  name: admin-user-token
  namespace: kube-system
  annotations:
    kubernetes.io/service-account.name: admin-user
type: kubernetes.io/service-account-token
EOF

    echo "------------------------------------------------------------------"
    echo "🎉 Token Generated:"
    kubectl get secret -n kube-system admin-user-token -o jsonpath='{.data.token}' | base64 --decode
    echo ""
    echo "------------------------------------------------------------------"
else
    echo "❌ '$KUBECONFIG_FILE' not found. Cannot generate token."
fi
