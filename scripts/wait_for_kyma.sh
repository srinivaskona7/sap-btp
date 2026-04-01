#!/bin/bash
set -e

# Resolve project root (one level up from scripts/)
PROJECT_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TF_DIR="$PROJECT_ROOT/terraform"
GEN_DIR="$PROJECT_ROOT/generated"
CONFIG_DIR="$PROJECT_ROOT/config"

echo "------------------------------------------------------------------"
echo "🚀 Kyma Provisioning & Monitoring Loop"
echo "------------------------------------------------------------------"

# ── Initial BTP resource apply ─────────────────────────────────────────────
# Skip when called from do_create_cluster() which already ran this apply.
if [ "${SKIP_INITIAL_APPLY:-}" != "1" ]; then
    echo "➡️  Triggering Infrastructure Provisioning..."
    if terraform -chdir="$TF_DIR" apply -auto-approve \
        -var-file="$CONFIG_DIR/terraform.tfvars" \
        -target=btp_subaccount_entitlement.kyma \
        -target=btp_subaccount_environment_instance.kyma; then
        echo "✅ Submit Success: Infrastructure request sent."
    else
        echo "❌ Submit Failed: Terraform returned an error."
        exit 1
    fi
else
    echo "↩️  Skipping initial apply (cluster already submitted)."
fi

echo "------------------------------------------------------------------"
echo "⏳ Monitoring Status (Re-checking every 5 minutes)"
echo "------------------------------------------------------------------"

MAX_RETRIES=24  # 24 × 5 min = 2 hours max
SLEEP_TIME=300  # 5 minutes

for ((i=1; i<=MAX_RETRIES; i++)); do
    TIMESTAMP=$(date "+%H:%M:%S")
    echo "[$TIMESTAMP] Attempt $i/$MAX_RETRIES: Checking State..."

    if ! terraform -chdir="$TF_DIR" apply -refresh-only -auto-approve \
            -var-file="$CONFIG_DIR/terraform.tfvars" -lock=false > /dev/null 2>&1; then
        echo "   ⚠️  Terraform refresh failed. Retrying in 10s..."
        sleep 10
        continue
    fi

    STATE=$(terraform -chdir="$TF_DIR" output -raw kyma_cluster_state 2>/dev/null || echo "UNKNOWN")

    if [[ "$STATE" == "OK" ]]; then
        echo "------------------------------------------------------------------"
        echo "✅ SUCCESS: Cluster is READY!"
        echo "------------------------------------------------------------------"

        # ── Step 1: Download kubeconfig ──────────────────────────────────────
        echo "📄 Downloading Kubeconfig..."
        mkdir -p "$GEN_DIR"
        if terraform -chdir="$TF_DIR" output -raw kyma_kubeconfig \
                -var-file="$CONFIG_DIR/terraform.tfvars" 2>/dev/null > "$GEN_DIR/kubeconfig.yaml" \
                && [ -s "$GEN_DIR/kubeconfig.yaml" ]; then
            echo "✅ Kubeconfig extracted from Terraform state."
        else
            terraform -chdir="$TF_DIR" apply -auto-approve \
                -var-file="$CONFIG_DIR/terraform.tfvars" \
                -target=data.http.kubeconfig \
                -target=local_file.kubeconfig
        fi
        chmod 600 "$GEN_DIR/kubeconfig.yaml"
        export KUBECONFIG="$GEN_DIR/kubeconfig.yaml"

        # ── Step 2: OIDC authentication ──────────────────────────────────────
        echo "------------------------------------------------------------------"
        echo "🔐 Authenticating with Kyma cluster (OIDC)..."
        echo "   A browser window will open for login."
        echo "   Sign in as your BTP account user (not Apple/corporate SSO)."
        echo "------------------------------------------------------------------"
        export BROWSER="python3 $PROJECT_ROOT/scripts/playwright_login.py"
        OIDC_OUTPUT=$(kubectl get ns 2>&1 || true)

        # Detect authenticated user from OIDC result
        AUTHED_USER=$(echo "$OIDC_OUTPUT" | grep -oE 'User "[^"]*"' | head -1 | cut -d'"' -f2 || echo "")

        # ── Step 3: Verify authentication ────────────────────────────────────
        echo "🔍 Verifying access..."
        if kubectl auth can-i create deployments --namespace default 2>/dev/null; then
            echo "✅ Authentication successful! Deploying resources..."

            # ── Step 4: Apply Kubernetes resources ───────────────────────────
            terraform -chdir="$TF_DIR" apply -auto-approve \
                -var-file="$CONFIG_DIR/terraform.tfvars"

            # ── Step 5: Auto-generate admin SA + token kubeconfig ────────────
            echo "------------------------------------------------------------------"
            echo "🔑 Auto-generating admin ServiceAccount and token kubeconfig ..."
            echo "------------------------------------------------------------------"
            if bash "$PROJECT_ROOT/scripts/generate_token_kubeconfig.sh"; then
                echo ""
                echo "✅ Admin token kubeconfig ready:"
                echo "   $GEN_DIR/kubeconfig-token.yaml"
            else
                echo ""
                echo "⚠️  Token generation failed (see above for details)."
                echo "   Fix the role assignment, then retry: ./manage.sh gen-kubeconfig"
            fi

            # ── Final summary ─────────────────────────────────────────────────
            DASHBOARD=$(terraform -chdir="$TF_DIR" output -raw kyma_dashboard_url 2>/dev/null || echo "")
            echo "------------------------------------------------------------------"
            echo "🎉 Full Automation Complete!"
            echo "------------------------------------------------------------------"
            if [ -n "$DASHBOARD" ]; then
                echo "🌐 Kyma Dashboard : $DASHBOARD"
            fi
            echo "📁 Token kubeconfig: $GEN_DIR/kubeconfig-token.yaml"
            echo "📁 OIDC kubeconfig : $GEN_DIR/kubeconfig.oidc.yaml"
            echo ""
            echo "Quick start:"
            echo "  export KUBECONFIG=$GEN_DIR/kubeconfig-token.yaml"
            echo "  kubectl get nodes"
            echo "------------------------------------------------------------------"

        else
            # ── Permission failure: show targeted fix instructions ────────────
            SUBACCOUNT_ID=$(grep -E '^\s*subaccount_id' "$CONFIG_DIR/terraform.tfvars" 2>/dev/null \
                            | cut -d'"' -f2 || echo "")
            GLOBALACCOUNT=$(grep -E '^\s*globalaccount' "$CONFIG_DIR/terraform.tfvars" 2>/dev/null \
                            | cut -d'"' -f2 || echo "")
            DASHBOARD=$(terraform -chdir="$TF_DIR" output -raw kyma_dashboard_url 2>/dev/null || echo "")

            echo ""
            echo "⚠️  Authentication succeeded but user lacks Kyma admin permissions."
            echo "=================================================================="
            if [ -n "$AUTHED_USER" ]; then
                echo "   👤 Authenticated as: $AUTHED_USER"
            fi
            echo ""
            echo "   Assign 'KymaRuntimeNamespaceAdmin' to the user above:"
            if [ -n "$SUBACCOUNT_ID" ] && [ -n "$GLOBALACCOUNT" ]; then
                echo "   🔗 https://cockpit.btp.cloud.sap/cockpit#/globalaccount/$GLOBALACCOUNT/subaccount/$SUBACCOUNT_ID/roles"
            else
                echo "   🔗 BTP Cockpit → Subaccount → Security → Role Collections"
            fi
            echo ""
            echo "   After assigning the role, re-run: ./manage.sh gc"
            echo ""
            if [ -n "$DASHBOARD" ]; then
                echo "   🌐 Kyma Dashboard: $DASHBOARD"
            fi
            echo "   📁 Kubeconfig saved: $GEN_DIR/kubeconfig.yaml"
            echo "=================================================================="
        fi

        exit 0

    elif [[ "$STATE" == "CREATING" ]]; then
        echo "   Status: CREATING (expected, usually takes 20-40 mins)"
        echo "   Next check in 5 minutes ..."

    elif [[ "$STATE" == "CREATION_FAILED" ]]; then
        echo "❌ FAILURE: Cluster State is CREATION_FAILED."
        echo "   Check BTP Cockpit → Kyma Environment → View details"
        exit 1

    elif [[ "$STATE" == "UNKNOWN" ]]; then
        echo "   Status: UNKNOWN (possibly initializing...)"
    else
        echo "   Status: $STATE"
    fi

    echo "   ... waiting $SLEEP_TIME seconds ..."
    sleep $SLEEP_TIME
done

echo "❌ Timeout waiting for cluster (2 hours)."
exit 1
