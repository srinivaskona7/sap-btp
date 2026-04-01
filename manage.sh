#!/bin/bash
###############################################################################
#  🚀 BTP Kyma Terraform Manager
#  Central script to manage the entire BTP Kyma lifecycle.
#  Usage:  ./manage.sh [option]
#  If no option is given, an interactive menu is displayed.
###############################################################################
set -euo pipefail

# ── Resolve paths ────────────────────────────────────────────────────────────
PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"
TF_DIR="$PROJECT_ROOT/terraform"
SCRIPTS_DIR="$PROJECT_ROOT/scripts"
CONFIG_DIR="$PROJECT_ROOT/config"
GEN_DIR="$PROJECT_ROOT/generated"
TFVARS="$CONFIG_DIR/terraform.tfvars"
KUBECONFIG_FILE="$GEN_DIR/kubeconfig.yaml"
TOKEN_KUBECONFIG_FILE="$GEN_DIR/kubeconfig-token.yaml"

# ── Colors & helpers ─────────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
MAGENTA='\033[0;35m'
BOLD='\033[1m'
DIM='\033[2m'
NC='\033[0m' # No Color

banner() {
  # Box inner width = 68 terminal columns.
  # All helpers produce exactly 68 visible chars between the two ║ borders.

  # Section divider: "-- Title ------...------" filling 68 cols (2+3+title+1+fill+2)
  _sec() {
    local title="$1"
    local fill=$(( 60 - ${#title} ))
    [[ $fill -lt 0 ]] && fill=0
    printf "${CYAN}║${NC}  ${BOLD}-- %s %.*s${NC}  ${CYAN}║${NC}\n" \
      "$title" "$fill" "------------------------------------------------------------"
  }

  # Menu item: 2 margin + key(5) + name(17) + " -- " (4) + desc(40) = 68
  _mi() {
    local color="$1" key="$2" name="$3" desc="$4"
    printf "${CYAN}║${NC}  ${color}%-5s${NC}%-17s -- %-40s${CYAN}║${NC}\n" \
      "$key" "$name" "$desc"
  }

  # Blank spacer line (68 spaces between borders)
  _sp() { printf "${CYAN}║${NC}%68s${CYAN}║${NC}\n" ""; }

  echo ""
  echo -e "${CYAN}╔════════════════════════════════════════════════════════════════════╗${NC}"
  echo -e "${CYAN}║${BOLD}         🚀  BTP Kyma Terraform Manager                             ${NC}${CYAN}║${NC}"
  echo -e "${CYAN}╠════════════════════════════════════════════════════════════════════╣${NC}"
  _sp
  _sec "Setup"
  _mi "$GREEN"   "1)"  "Init"             "terraform init"
  _mi "$GREEN"   "2)"  "Plan"             "terraform plan (dry run)"
  _sp
  _sec "Cluster Lifecycle (in order)"
  _mi "$GREEN"   "3)"  "Create Cluster"   "BTP entitlement + Kyma env"
  _mi "$GREEN"   "4)"  "Wait for Kyma"    "Monitor provisioning loop (5 min poll)"
  _mi "$GREEN"   "5)"  "Download Config"  "Get kubeconfig from cluster"
  _mi "$GREEN"   "6)"  "Gen Token"        "Generate admin SA token"
  _mi "$GREEN"   "7)"  "Gen Kubeconfig"   "Generate token-based kubeconfig"
  _mi "$YELLOW"  "gc)" "Get Config Files" "OIDC + Admin-Token kubeconfigs (all)"
  _mi "$GREEN"   "8)"  "Create Resources" "K8s/RBAC/Helm after cluster ready"
  _mi "$GREEN"   "9)"  "Apply (all)"      "terraform apply (full stack)"
  _sp
  _sec "Status & Info"
  _mi "$GREEN"   "10)" "Status"           "Show cluster state and outputs"
  _mi "$GREEN"   "11)" "Show Outputs"     "terraform output (all)"
  _sp
  _sec "Kubernetes"
  _mi "$MAGENTA" "12)" "K8s Prompt"       "Natural language kubectl interface"
  _mi "$MAGENTA" "13)" "Web UI"           "Launch modern web browser dashboard"
  _sp
  _sec "Diagnostics"
  _mi "$GREEN"   "ch)" "Cluster Health"   "Full health report (modules, expiry)"
  _mi "$GREEN"   "cl)" "Clean Generated"  "Remove generated/ files only"
  _mi "$RED"     "rs)" "State Reset"      "Clear TF state + .terraform + generated"
  _mi "$GREEN"   "at)" "Admin YAML"       "Show admin-token.yaml to apply"
  _sp
  _sec "Danger Zone"
  _mi "$RED"     "14)" "Delete All"       "Ordered: Helm>Bindings>Instances>TF"
  _mi "$RED"     "15)" "Destroy (all)"    "terraform destroy (full)"
  _mi "$YELLOW"  "rn)" "Renew Trial"      "Destroy + recreate fresh cluster"
  _sp
  printf "${CYAN}║${NC}  ${RED}%-5s${NC}%-61s${CYAN}║${NC}\n" "0)" "Quit"
  echo -e "${CYAN}╚════════════════════════════════════════════════════════════════════╝${NC}"
  echo ""
}

check_tfvars() {
  if [ ! -f "$TFVARS" ]; then
    echo -e "${RED}❌ Config not found:${NC} $TFVARS"
    echo -e "   Copy the example and fill in your values:"
    echo -e "   ${YELLOW}cp $TF_DIR/terraform.tfvars.example $TFVARS${NC}"
    exit 1
  fi
}

# Resolve which kubeconfig to use (token-based preferred, then OIDC)
resolve_kubeconfig() {
  if [ -f "$TOKEN_KUBECONFIG_FILE" ]; then
    echo "$TOKEN_KUBECONFIG_FILE"
  elif [ -f "$KUBECONFIG_FILE" ]; then
    echo "$KUBECONFIG_FILE"
  else
    echo ""
  fi
}

check_kubeconfig() {
  local kc
  kc=$(resolve_kubeconfig)
  if [ -z "$kc" ]; then
    echo -e "${RED}❌ No kubeconfig found in generated/${NC}"
    echo -e "   Run one of these first:"
    echo -e "   ${YELLOW}./manage.sh download-config${NC}  — Download from cluster"
    echo -e "   ${YELLOW}./manage.sh apply${NC}            — Terraform generates it"
    return 1
  fi
  export KUBECONFIG="$kc"
  echo -e "${DIM}   Using: $kc${NC}"
  return 0
}

# Check if a Kyma cluster already exists in the subaccount
# Callers must ensure BTP auth before invoking this.
check_cluster_exists() {
  local subaccount_id
  subaccount_id=$(grep -E '^\s*subaccount_id' "$TFVARS" | cut -d'"' -f2)

  if [ -z "$subaccount_id" ]; then
    echo -e "${RED}❌ Could not determine subaccount_id from $TFVARS${NC}"
    return 1
  fi

  echo -e "${CYAN}🔍 Checking if Kyma cluster already exists in subaccount $subaccount_id ...${NC}"
  local existing_envs
  existing_envs=$(btp --format json list accounts/environment-instance --subaccount "$subaccount_id" 2>/dev/null || echo "[]")
  
  # Simple check for existing Kyma environment in active/pending states
  if echo "$existing_envs" | grep -q '"environmentType": "kyma"' && \
     echo "$existing_envs" | grep -qE '"state": "(OK|CREATING|UPDATING)"'; then
    echo -e "${YELLOW}⚠️  A Kyma cluster already exists or is being provisioned in this subaccount.${NC}"
    echo -e "   Use ${CYAN}./manage.sh wait${NC} or ${CYAN}./manage.sh status${NC} instead of creating a new one."
    return 1
  fi
  return 0
}

# ── BTP Authentication ─────────────────────────────────────────────────────
# Ensures the user is logged in to BTP before running btp commands.
# Priority:
#   1. Already authenticated  → no-op
#   2. btp_username + btp_password found in tfvars → btp login (headless)
#   3. globalaccount subdomain found in tfvars     → btp login --sso --subdomain
#   4. Fallback                                    → btp login --sso
ensure_btp_auth() {
  if ! command -v btp &>/dev/null; then
    echo -e "${RED}❌ 'btp' CLI not found.${NC}"
    echo -e "   Download from: https://tools.hana.ondemand.com/#cloud-btpcli"
    exit 1
  fi

  echo -e "${CYAN}🔐 Checking BTP authentication ...${NC}"
  if btp --format json list accounts/subaccount > /dev/null 2>&1; then
    echo -e "${GREEN}✅ BTP: Already authenticated.${NC}"
    return 0
  fi

  # Read credentials / subdomain from tfvars
  local btp_user="" btp_pass="" subdomain=""
  if [ -f "$TFVARS" ]; then
    btp_user=$(grep -E '^\s*btp_username\s*=' "$TFVARS" | cut -d'"' -f2)
    btp_pass=$(grep -E '^\s*btp_password\s*=' "$TFVARS" | cut -d'"' -f2)
    subdomain=$(grep -E '^\s*globalaccount\s*='  "$TFVARS" | cut -d'"' -f2)
  fi

  echo -e "${YELLOW}⚠️  BTP session not found. Logging in ...${NC}"
  echo "------------------------------------------------------------------"

  if [ -n "$btp_user" ] && [ -n "$btp_pass" ]; then
    # Headless login using credentials from tfvars (no browser needed)
    echo -e "${DIM}   Using credentials from config/terraform.tfvars${NC}"
    if ! btp login --user "$btp_user" --password "$btp_pass"; then
      echo -e "${RED}❌ BTP login failed with stored credentials.${NC}"
      exit 1
    fi
  else
    # SSO browser login — requires subdomain for trial/named accounts
    echo -e "   A browser window will open for SAP Universal ID login."
    [ -n "$subdomain" ] && echo -e "   Subdomain: ${CYAN}$subdomain${NC}"
    echo -e "   Complete the login in the browser, then return here."
    local login_cmd="btp login --sso"
    [ -n "$subdomain" ] && login_cmd="$login_cmd --subdomain $subdomain"
    if ! $login_cmd; then
      echo -e "${RED}❌ BTP login failed.${NC}"
      echo -e "   Tip: add btp_username/btp_password to config/terraform.tfvars for headless login."
      exit 1
    fi
  fi

  echo -e "${GREEN}✅ BTP: Login successful.${NC}"
  echo "------------------------------------------------------------------"
}

# Remove only generated/ artifacts (kubeconfigs, tokens, temp files)
do_clean_generated() {
  echo -e "${YELLOW}🧹 Cleaning generated/ artifacts ...${NC}"
  echo "------------------------------------------------------------------"
  find "$GEN_DIR" -type f ! -name '.gitkeep' ! -name '*.example' -delete
  echo -e "${GREEN}✅ Generated files removed.${NC}"
  echo -e "   Run ${CYAN}./manage.sh download-config${NC} to re-download the kubeconfig."
  echo "------------------------------------------------------------------"
}

# Reset local state and generated files (full hard reset)
do_state_reset() {
  echo -e "${RED}⚠️  Full state reset: TF state, .terraform cache, and generated files ...${NC}"
  echo "------------------------------------------------------------------"
  # Remove generated artifacts
  find "$GEN_DIR" -type f ! -name '.gitkeep' ! -name '*.example' -delete
  # Remove terraform local state
  rm -f "$TF_DIR/terraform.tfstate" "$TF_DIR/terraform.tfstate.backup" \
        "$TF_DIR/.terraform.tfstate.lock.info"
  # Remove any timestamped backup state files
  rm -f "$TF_DIR"/terraform.tfstate.*.backup
  # Remove terraform plugin cache and lock
  rm -rf "$TF_DIR/.terraform"
  rm -f "$TF_DIR/.terraform.lock.hcl"
  echo -e "${GREEN}✅ Full reset complete.${NC}"
  echo -e "   Run ${CYAN}./manage.sh init${NC} to start fresh."
  echo "------------------------------------------------------------------"
}

# Post-destroy cleanup: remove state files + generated credentials.
# Keeps .terraform/ provider cache and .terraform.lock.hcl so the next
# init is instant.  Called automatically after a confirmed destroy.
do_post_destroy_cleanup() {
  echo ""
  echo -e "${CYAN}🧹 Post-destroy cleanup ...${NC}"
  echo "------------------------------------------------------------------"

  # TF state files (resources are gone — state is now invalid)
  local removed=0
  for f in \
      "$TF_DIR/terraform.tfstate" \
      "$TF_DIR/terraform.tfstate.backup" \
      "$TF_DIR/.terraform.tfstate.lock.info"; do
    if [ -f "$f" ]; then
      rm -f "$f"
      echo -e "   ${DIM}Removed: $f${NC}"
      (( removed++ )) || true
    fi
  done

  # Timestamped backup state files (terraform.tfstate.TIMESTAMP.backup)
  local backups
  backups=$(find "$TF_DIR" -maxdepth 1 -name 'terraform.tfstate.*.backup' 2>/dev/null || true)
  if [ -n "$backups" ]; then
    while IFS= read -r f; do
      rm -f "$f"
      echo -e "   ${DIM}Removed: $f${NC}"
      (( removed++ )) || true
    done <<< "$backups"
  fi

  # Generated credentials (kubeconfigs, tokens — cluster no longer exists)
  local gen_files
  gen_files=$(find "$GEN_DIR" -type f ! -name '.gitkeep' ! -name '*.example' 2>/dev/null || true)
  if [ -n "$gen_files" ]; then
    while IFS= read -r f; do
      rm -f "$f"
      echo -e "   ${DIM}Removed: $f${NC}"
      (( removed++ )) || true
    done <<< "$gen_files"
  fi

  if [ "$removed" -eq 0 ]; then
    echo -e "   ${DIM}Nothing to clean up.${NC}"
  else
    echo -e "${GREEN}✅ Cleanup complete — $removed file(s) removed.${NC}"
  fi
  echo -e "   ${DIM}.terraform/ provider cache and .terraform.lock.hcl kept for next init.${NC}"
  echo "------------------------------------------------------------------"
}

# Show the admin-token.yaml content for manual application
do_show_admin_yaml() {
  local yaml_path="$PROJECT_ROOT/kubernetes/admin-token.yaml"
  if [ ! -f "$yaml_path" ]; then
    echo -e "${RED}❌ File not found:${NC} $yaml_path"
    return 1
  fi
  echo -e "${YELLOW}📄 Kubernetes Manifest: admin-token.yaml${NC}"
  echo -e "${DIM}   (Apply this to create the admin-user ServiceAccount and Secret)${NC}"
  echo "------------------------------------------------------------------"
  cat "$yaml_path"
  echo "------------------------------------------------------------------"
  echo -e "💡 ${BOLD}To apply this directly, run:${NC}"
  echo -e "   ${CYAN}kubectl apply -f $yaml_path${NC}"
  echo "------------------------------------------------------------------"

  # Show Kyma dashboard link from terraform outputs if available
  local dashboard
  dashboard=$(terraform -chdir="$TF_DIR" output -raw kyma_dashboard_url 2>/dev/null || echo "")
  if [ -n "$dashboard" ] && [ "$dashboard" != "N/A" ]; then
    echo -e "🌐 ${BOLD}Kyma Dashboard:${NC}"
    echo -e "   ${CYAN}$dashboard${NC}"
    echo "------------------------------------------------------------------"
  else
    echo -e "${DIM}   (Kyma dashboard URL not available — run option 10 for status)${NC}"
    echo "------------------------------------------------------------------"
  fi
}

# ── Actions ──────────────────────────────────────────────────────────────────

# Combined: Download OIDC kubeconfig + Generate admin-token kubeconfig
do_get_config_files() {
  ensure_btp_auth
  echo -e "${YELLOW}📦 Get Config Files — OIDC kubeconfig + Admin-Token kubeconfig${NC}"
  echo "=================================================================="

  # Step 1: Download OIDC kubeconfig
  echo -e "\n${BOLD}[Step 1/2]${NC} Downloading OIDC kubeconfig ..."
  echo "------------------------------------------------------------------"
  do_download_config

  # Step 2: Generate token-based kubeconfig (includes SSO login + SA + token)
  echo -e "\n${BOLD}[Step 2/2]${NC} Generating admin-token kubeconfig (SSO login required) ..."
  echo "------------------------------------------------------------------"
  do_gen_kubeconfig

  echo "=================================================================="
  echo -e "${GREEN}✅ All config files generated:${NC}"
  echo -e "   📄 OIDC kubeconfig  : ${BOLD}$GEN_DIR/kubeconfig.oidc.yaml${NC}"
  echo -e "   🔑 Admin-token      : ${BOLD}$TOKEN_KUBECONFIG_FILE${NC}"
  echo -e ""
  echo -e "💡 ${BOLD}Quick start:${NC}"
  echo -e "   ${CYAN}export KUBECONFIG=$TOKEN_KUBECONFIG_FILE${NC}"
  echo -e "   ${CYAN}kubectl get nodes${NC}"
  echo "=================================================================="
}

do_init() {
  echo -e "${CYAN}⚙️  Running terraform init ...${NC}"
  terraform -chdir="$TF_DIR" init
  echo -e "${GREEN}✅ Init complete.${NC}"
}

# ── Create only the Kyma cluster (entitlement + environment instance) ─────────
do_create_cluster() {
  check_tfvars
  ensure_btp_auth

  # Best practice: Verify existence before creation
  if ! check_cluster_exists; then
    echo -e "${RED}❌ Creation aborted to prevent conflicts.${NC}"
    return 1
  fi

  echo -e "${YELLOW}🚀 Creating Kyma Cluster (BTP entitlement + environment instance only) ...${NC}"
  echo -e "${DIM}   ⏱  Cluster provisioning typically takes 20–40 minutes.${NC}"
  echo -e "${DIM}   Run './manage.sh wait' afterwards to monitor progress.${NC}"
  echo "------------------------------------------------------------------"
  if [ "${WEBUI_MODE:-}" = "1" ]; then
    terraform -chdir="$TF_DIR" apply -var-file="$TFVARS" -auto-approve \
      -target=btp_subaccount_entitlement.kyma \
      -target=btp_subaccount_environment_instance.kyma
  else
    terraform -chdir="$TF_DIR" apply -var-file="$TFVARS" \
      -target=btp_subaccount_entitlement.kyma \
      -target=btp_subaccount_environment_instance.kyma
  fi
  echo -e "${GREEN}✅ Kyma cluster provisioning initiated.${NC}"
  echo -e "${DIM}   Cluster will be in CREATING state for 20–40 minutes.${NC}"
  echo "------------------------------------------------------------------"

  # In interactive mode, offer to start the full monitoring + auto-configure loop now.
  # In WEBUI mode the caller drives the flow, so skip the prompt.
  if [ "${WEBUI_MODE:-}" != "1" ]; then
    echo ""
    echo -ne "${YELLOW}▶  Start monitoring and auto-configure when ready? [Y/n]: ${NC}"
    read -r _auto_wait
    if [[ "${_auto_wait:-y}" != "n" && "${_auto_wait:-y}" != "N" ]]; then
      echo ""
      # SKIP_INITIAL_APPLY=1 tells wait_for_kyma.sh to skip the BTP apply
      # step since we just ran it above — avoids a redundant no-op apply.
      SKIP_INITIAL_APPLY=1 bash "$SCRIPTS_DIR/wait_for_kyma.sh"
    else
      echo -e "   Run ${CYAN}./manage.sh wait${NC} when you are ready to monitor."
    fi
  fi
  echo "------------------------------------------------------------------"
}

# ── Provision all other resources (K8s, RBAC, Helm, Demo) after cluster is OK ─
do_create_resources() {
  check_tfvars
  local kc
  kc=$(resolve_kubeconfig)
  if [ -z "$kc" ]; then
    echo -e "${RED}❌ No kubeconfig found — cluster may not be ready yet.${NC}"
    echo -e "   Run: ${YELLOW}./manage.sh wait${NC} then ${YELLOW}./manage.sh download-config${NC}"
    return 1
  fi
  echo -e "${YELLOW}🔧 Provisioning cluster resources (K8s, RBAC, Helm, Demo) ...${NC}"
  echo "------------------------------------------------------------------"
  if [ "${WEBUI_MODE:-}" = "1" ]; then
    terraform -chdir="$TF_DIR" apply -var-file="$TFVARS" -auto-approve
  else
    terraform -chdir="$TF_DIR" apply -var-file="$TFVARS"
  fi
  echo -e "${GREEN}✅ All resources provisioned.${NC}"
  echo "------------------------------------------------------------------"
}

# ── Ordered deletion: Helm → ServiceBindings → ServiceInstances → K8s → TF ───
do_ordered_delete() {
  check_tfvars
  ensure_btp_auth
  local kc
  kc=$(resolve_kubeconfig)

  echo -e "${RED}💣 Starting ORDERED cluster deletion ...${NC}"
  echo "=================================================================="

  if [ -n "$kc" ] && command -v kubectl &>/dev/null && command -v helm &>/dev/null; then
    export KUBECONFIG="$kc"

    # ── Step 1: Delete all Helm releases ──────────────────────────────────
    echo -e ""
    echo -e "${BOLD}[Step 1/5]${NC} ${RED}Removing Helm releases ...${NC}"
    echo "------------------------------------------------------------------"
    local namespaces
    namespaces=$(kubectl get namespaces --no-headers -o custom-columns=":metadata.name" 2>/dev/null || echo "default")
    for ns in $namespaces; do
      local releases
      releases=$(helm list -n "$ns" --short 2>/dev/null || true)
      if [ -n "$releases" ]; then
        echo -e "  Namespace: ${CYAN}$ns${NC}"
        for rel in $releases; do
          echo -e "    ${YELLOW}Uninstalling helm release:${NC} $rel"
          helm uninstall "$rel" -n "$ns" --timeout 120s 2>&1 | sed 's/^/    /' || true
        done
      fi
    done
    echo -e "  ${GREEN}✅ Helm releases removed.${NC}"

    # ── Step 2: Delete ServiceBindings (BTP Operator) ─────────────────────
    echo -e ""
    echo -e "${BOLD}[Step 2/5]${NC} ${RED}Removing ServiceBindings ...${NC}"
    echo "------------------------------------------------------------------"
    if kubectl api-resources --api-group=services.cloud.sap.com 2>/dev/null | grep -q "ServiceBinding"; then
      local sb_list
      sb_list=$(kubectl get servicebinding --all-namespaces --no-headers -o custom-columns=":metadata.namespace,:metadata.name" 2>/dev/null || true)
      if [ -n "$sb_list" ]; then
        while IFS= read -r line; do
          local ns_sb name_sb
          ns_sb=$(echo "$line" | awk '{print $1}')
          name_sb=$(echo "$line" | awk '{print $2}')
          echo -e "    ${YELLOW}Deleting ServiceBinding:${NC} $name_sb (ns: $ns_sb)"
          kubectl delete servicebinding "$name_sb" -n "$ns_sb" --timeout=60s 2>&1 | sed 's/^/    /' || true
        done <<< "$sb_list"
      else
        echo -e "  ${DIM}No ServiceBindings found.${NC}"
      fi
    else
      echo -e "  ${DIM}ServiceBinding CRD not found — skipping.${NC}"
    fi
    echo -e "  ${GREEN}✅ ServiceBindings removed.${NC}"

    # ── Step 3: Delete ServiceInstances (BTP Operator) ────────────────────
    echo -e ""
    echo -e "${BOLD}[Step 3/5]${NC} ${RED}Removing ServiceInstances ...${NC}"
    echo "------------------------------------------------------------------"
    if kubectl api-resources --api-group=services.cloud.sap.com 2>/dev/null | grep -q "ServiceInstance"; then
      local si_list
      si_list=$(kubectl get serviceinstance --all-namespaces --no-headers -o custom-columns=":metadata.namespace,:metadata.name" 2>/dev/null || true)
      if [ -n "$si_list" ]; then
        while IFS= read -r line; do
          local ns_si name_si
          ns_si=$(echo "$line" | awk '{print $1}')
          name_si=$(echo "$line" | awk '{print $2}')
          echo -e "    ${YELLOW}Deleting ServiceInstance:${NC} $name_si (ns: $ns_si)"
          kubectl delete serviceinstance "$name_si" -n "$ns_si" --timeout=120s 2>&1 | sed 's/^/    /' || true
        done <<< "$si_list"
      else
        echo -e "  ${DIM}No ServiceInstances found.${NC}"
      fi
    else
      echo -e "  ${DIM}ServiceInstance CRD not found — skipping.${NC}"
    fi
    echo -e "  ${GREEN}✅ ServiceInstances removed.${NC}"

    # ── Step 4: Delete Kubernetes resources (namespaces/deployments/etc) ──
    echo -e ""
    echo -e "${BOLD}[Step 4/5]${NC} ${RED}Removing Kubernetes workloads ...${NC}"
    echo "------------------------------------------------------------------"
    for ns in default; do
      echo -e "  Cleaning namespace: ${CYAN}$ns${NC}"
      kubectl delete deployments,services,configmaps,secrets,pvc --all -n "$ns" \
        --timeout=60s 2>&1 | sed 's/^/    /' || true
    done
    echo -e "  ${GREEN}✅ Kubernetes workloads removed.${NC}"

  else
    echo -e "${YELLOW}⚠️  kubectl/helm not available or no kubeconfig — skipping cluster cleanup steps 1-4.${NC}"
  fi

  # ── Step 5: Terraform destroy ──────────────────────────────────────────
  echo -e ""
  echo -e "${BOLD}[Step 5/5]${NC} ${RED}Running terraform destroy ...${NC}"
  echo -e "${DIM}   ⏱  Kyma cluster deletion typically takes 15–30 minutes.${NC}"
  echo "------------------------------------------------------------------"
  if [ "${WEBUI_MODE:-}" = "1" ]; then
    terraform -chdir="$TF_DIR" destroy -var-file="$TFVARS" -auto-approve
  else
    echo -ne "${RED}⚠️  This will permanently delete the Kyma cluster. Type 'yes' to confirm: ${NC}"
    read -r confirm_destroy
    if [ "$confirm_destroy" = "yes" ]; then
      terraform -chdir="$TF_DIR" destroy -var-file="$TFVARS" -auto-approve
    else
      echo -e "${YELLOW}Aborted by user.${NC}"
      return 1
    fi
  fi
  echo -e "${GREEN}✅ Terraform destroy submitted.${NC}"

  # Monitor BTP until the environment is fully gone
  do_wait_destroy

  # Clean up state files and generated credentials
  do_post_destroy_cleanup

  echo -e ""
  echo "=================================================================="
  echo -e "${GREEN}✅ Ordered deletion complete. All resources removed.${NC}"
  echo "=================================================================="
}

do_plan() {
  check_tfvars
  echo -e "${CYAN}📋 Running terraform plan ...${NC}"
  terraform -chdir="$TF_DIR" plan -var-file="$TFVARS"
  echo -e "${GREEN}✅ Plan complete.${NC}"
}

do_apply() {
  check_tfvars
  echo -e "${YELLOW}🚀 Running terraform apply ...${NC}"
  if [ "${WEBUI_MODE:-}" = "1" ]; then
    terraform -chdir="$TF_DIR" apply -var-file="$TFVARS" -auto-approve
  else
    terraform -chdir="$TF_DIR" apply -var-file="$TFVARS"
  fi
  echo -e "${GREEN}✅ Apply complete.${NC}"
}

do_destroy() {
  check_tfvars
  ensure_btp_auth
  echo -e "${RED}💣 Running terraform destroy ...${NC}"
  echo -e "${DIM}   ⏱  Kyma cluster deletion typically takes 15–30 minutes.${NC}"
  echo "------------------------------------------------------------------"

  # ── Step 1: Always purge K8s/Helm resources from TF state ──────────────
  # provider.tf hardcodes config_path = "./../generated/kubeconfig.yaml".
  # Even if kubeconfig-token.yaml exists, kubernetes_* resources in state
  # will fail to refresh if the cluster is unreachable.  Removing them lets
  # terraform focus on BTP resources only (K8s objects disappear with the cluster).
  echo -e "${DIM}   Removing Kubernetes resources from TF state ...${NC}"
  local k8s_res
  k8s_res=$(terraform -chdir="$TF_DIR" state list 2>/dev/null \
            | grep -E '^(kubernetes_|helm_release\.|local_file\.kubeconfig)' || true)
  if [ -n "$k8s_res" ]; then
    local count=0
    while IFS= read -r res; do
      terraform -chdir="$TF_DIR" state rm "$res" > /dev/null 2>&1 || true
      (( count++ )) || true
    done <<< "$k8s_res"
    echo -e "${DIM}   Removed $count resource(s) from state.${NC}"
  else
    echo -e "${DIM}   No Kubernetes resources in state.${NC}"
  fi

  # ── Step 2: Ensure kubeconfig.yaml exists for provider.tf validation ───
  # provider.tf requires this exact filename.  Prefer real kubeconfigs so the
  # provider initialises cleanly; fall back to a dummy if none are available.
  local dummy_kc=false
  if [ ! -f "$KUBECONFIG_FILE" ]; then
    if [ -f "$TOKEN_KUBECONFIG_FILE" ]; then
      # Token-based kubeconfig exists — copy it as kubeconfig.yaml
      echo -e "${DIM}   Using kubeconfig-token.yaml → kubeconfig.yaml for provider init.${NC}"
      cp "$TOKEN_KUBECONFIG_FILE" "$KUBECONFIG_FILE"
      chmod 600 "$KUBECONFIG_FILE"
    else
      # No kubeconfig at all — write a minimal dummy so validation passes
      echo -e "${DIM}   Writing dummy kubeconfig for provider initialisation.${NC}"
      mkdir -p "$GEN_DIR"
      cat > "$KUBECONFIG_FILE" << 'DUMMYKC'
apiVersion: v1
clusters:
- cluster:
    server: http://localhost:8080
  name: dummy
contexts:
- context:
    cluster: dummy
    user: dummy
  name: dummy
current-context: dummy
kind: Config
preferences: {}
users:
- name: dummy
  user: {}
DUMMYKC
      chmod 600 "$KUBECONFIG_FILE"
    fi
    dummy_kc=true
  fi
  echo "------------------------------------------------------------------"

  # ── Step 3: Run terraform destroy ──────────────────────────────────────
  local TF_EXIT=0
  if [ "${WEBUI_MODE:-}" = "1" ]; then
    terraform -chdir="$TF_DIR" destroy -var-file="$TFVARS" -auto-approve || TF_EXIT=$?
  else
    echo -e "${DIM}   Terraform will show a plan and ask for confirmation.${NC}"
    terraform -chdir="$TF_DIR" destroy -var-file="$TFVARS" || TF_EXIT=$?
  fi

  # Remove any kubeconfig we created for provider init
  if [ "$dummy_kc" = "true" ]; then
    rm -f "$KUBECONFIG_FILE"
  fi

  if [ "$TF_EXIT" -ne 0 ]; then
    echo -e "${RED}❌ terraform destroy exited with code $TF_EXIT.${NC}"
    echo -e "   Check the output above. BTP resources may not have been fully removed."
    echo -e "   Rerun option ${CYAN}15${NC} or check BTP Cockpit manually."
    return 1
  fi

  echo -e "${GREEN}✅ Terraform destroy complete.${NC}"

  # ── Step 4: Poll BTP until environment is fully gone ───────────────────
  do_wait_destroy

  # ── Step 5: Clean up state files and generated credentials ─────────────
  do_post_destroy_cleanup

  echo -e "${GREEN}✅ Destroy confirmed and cleaned up.${NC}"
}

do_status() {
  check_tfvars
  echo -e "${CYAN}📊 Cluster Status${NC}"
  echo "------------------------------------------------------------------"
  STATE=$(terraform -chdir="$TF_DIR" output -raw kyma_cluster_state 2>/dev/null || echo "UNKNOWN")
  NAME=$(terraform -chdir="$TF_DIR" output -raw kyma_cluster_name 2>/dev/null || echo "N/A")
  PLAN=$(terraform -chdir="$TF_DIR" output -raw kyma_plan 2>/dev/null || echo "N/A")
  DASHBOARD=$(terraform -chdir="$TF_DIR" output -raw kyma_dashboard_url 2>/dev/null || echo "N/A")

  # Kubeconfig status
  local kc_status="${RED}Not found${NC}"
  if [ -f "$TOKEN_KUBECONFIG_FILE" ]; then
    kc_status="${GREEN}Token-based (kubeconfig-token.yaml)${NC}"
  elif [ -f "$KUBECONFIG_FILE" ]; then
    kc_status="${YELLOW}OIDC-based (kubeconfig.yaml)${NC}"
  fi

  echo -e "  Cluster Name : ${BOLD}$NAME${NC}"
  echo -e "  Plan         : $PLAN"
  echo -e "  State        : ${GREEN}$STATE${NC}"
  echo -e "  Dashboard    : $DASHBOARD"
  echo -e "  Kubeconfig   : $kc_status"
  echo "------------------------------------------------------------------"
}

do_outputs() {
  check_tfvars
  echo -e "${CYAN}📤 Terraform Outputs${NC}"
  echo "------------------------------------------------------------------"
  terraform -chdir="$TF_DIR" output
  echo "------------------------------------------------------------------"
}

do_wait() {
  echo -e "${CYAN}⏳ Starting Kyma provisioning monitor ...${NC}"
  bash "$SCRIPTS_DIR/wait_for_kyma.sh"
}

# ── Wait for Kyma cluster deletion to complete ────────────────────────────────
do_wait_destroy() {
  local subaccount_id
  subaccount_id=$(grep -E '^\s*subaccount_id' "$TFVARS" 2>/dev/null | cut -d'"' -f2 || echo "")

  if [ -z "$subaccount_id" ] || ! command -v btp &>/dev/null; then
    echo -e "${DIM}   (Skipping deletion monitor — btp CLI or subaccount_id not available)${NC}"
    return 0
  fi

  # Ensure BTP session is active before entering the polling loop
  ensure_btp_auth

  echo ""
  echo -e "${CYAN}⏳ Monitoring cluster deletion (checking every 30 seconds) ...${NC}"
  echo "------------------------------------------------------------------"

  local MAX_RETRIES=120  # 120 × 30 s = 60 minutes max
  local SLEEP_TIME=30   # 30 seconds

  for ((i=1; i<=MAX_RETRIES; i++)); do
    local TIMESTAMP
    TIMESTAMP=$(date "+%H:%M:%S")
    echo -ne "[$TIMESTAMP] Attempt $i/$MAX_RETRIES: Checking BTP environment state ... "

    # Capture exit code separately — do NOT fall back to "[]" on failure.
    # A failed btp call (bad auth, network) must NOT be treated as "cluster gone".
    local ENVS_JSON BTP_OK=0
    ENVS_JSON=$(btp --format json list accounts/environment-instance \
                    --subaccount "$subaccount_id" 2>/dev/null) || BTP_OK=$?

    if [ "$BTP_OK" -ne 0 ]; then
      echo "btp error (exit $BTP_OK)"
      echo -e "   ${YELLOW}⚠️  BTP CLI call failed — session may have expired. Re-authenticating ...${NC}"
      ensure_btp_auth
      echo -e "   Retrying in 30 seconds ..."
      sleep 30
      continue
    fi

    # If no Kyma environment entry exists at all, deletion is complete
    if ! echo "$ENVS_JSON" | grep -q '"environmentType": "kyma"'; then
      echo "GONE"
      echo -e "${GREEN}✅ Kyma environment fully removed from BTP.${NC}"
      echo "------------------------------------------------------------------"
      return 0
    fi

    local STATE
    STATE=$(echo "$ENVS_JSON" | grep -o '"state":"[^"]*"' | head -1 | cut -d'"' -f4 || echo "UNKNOWN")
    echo "$STATE"

    case "$STATE" in
      DELETING)
        echo -e "   ${YELLOW}Still deleting ...${NC} (typically takes 15–30 min total)"
        ;;      OK|CREATING|UPDATING)
        echo -e "   ${YELLOW}⚠️  Unexpected state '$STATE' during deletion — check BTP Cockpit.${NC}"
        ;;
      *)
        echo -e "   State: $STATE"
        ;;
    esac

    echo -e "   ... next check in 30 seconds ..."
    sleep $SLEEP_TIME
  done

  echo -e "${YELLOW}⚠️  Timeout (60 minutes). Check BTP Cockpit for deletion status.${NC}"
}

do_download_config() {
  check_tfvars
  echo -e "${CYAN}📥 Downloading Kubeconfig from Cluster ...${NC}"
  echo "------------------------------------------------------------------"
  mkdir -p "$GEN_DIR"

  # ── Method 0: Extract directly from Terraform output (fastest, no apply) ──
  echo -e "  ${BOLD}[1/3] Trying terraform output (reads existing state) ...${NC}"
  if terraform -chdir="$TF_DIR" output -raw kyma_kubeconfig 2>/dev/null \
      > "$KUBECONFIG_FILE" && [ -s "$KUBECONFIG_FILE" ]; then
    chmod 600 "$KUBECONFIG_FILE"
    echo -e "  ${GREEN}✅ Kubeconfig extracted from Terraform state${NC}"
    echo -e "  📁 Saved to: ${BOLD}$KUBECONFIG_FILE${NC}"
    echo "------------------------------------------------------------------"
    return 0
  fi
  # Cleanup empty file from a failed attempt
  rm -f "$KUBECONFIG_FILE"

  # ── Method 1: Targeted Terraform apply (fetches fresh from API) ───────────
  echo -e "  ${YELLOW}⚠️  Not in state yet. Trying targeted terraform apply ...${NC}"
  if terraform -chdir="$TF_DIR" apply -auto-approve \
      -var-file="$TFVARS" \
      -target=data.http.kubeconfig \
      -target=local_file.kubeconfig 2>/dev/null; then
    if [ -s "$KUBECONFIG_FILE" ]; then
      chmod 600 "$KUBECONFIG_FILE"
      echo -e "  ${GREEN}✅ Kubeconfig downloaded via Terraform apply${NC}"
      echo -e "  📁 Saved to: ${BOLD}$KUBECONFIG_FILE${NC}"
      echo "------------------------------------------------------------------"
      return 0
    fi
  fi

  echo -e "  ${YELLOW}⚠️  Terraform method failed. Trying BTP CLI ...${NC}"

  # ── Method 2: Via BTP CLI (reads KubeconfigURL from environment labels) ───
  if command -v btp &> /dev/null; then
    ensure_btp_auth
    # Read subaccount_id from tfvars (same approach as check_cluster_exists)
    local SUBACCOUNT_ID
    SUBACCOUNT_ID=$(grep -E '^\s*subaccount_id' "$TFVARS" | cut -d'"' -f2)

    if [ -n "$SUBACCOUNT_ID" ]; then
      echo -e "  Fetching environment details for subaccount ${CYAN}$SUBACCOUNT_ID${NC} ..."
      local ENVS_FILE="$GEN_DIR/envs.json"
      btp --format json list accounts/environment-instance \
          --subaccount "$SUBACCOUNT_ID" > "$ENVS_FILE" 2>/dev/null || true

      local KC_URL
      KC_URL=$(grep -o '"KubeconfigURL":"[^"]*"' "$ENVS_FILE" 2>/dev/null \
               | head -1 | cut -d'"' -f4 || echo "")
      rm -f "$ENVS_FILE"

      if [ -n "$KC_URL" ]; then
        echo -e "  Downloading from KubeconfigURL ..."
        if curl -fsSL "$KC_URL" -o "$KUBECONFIG_FILE" && [ -s "$KUBECONFIG_FILE" ]; then
          chmod 600 "$KUBECONFIG_FILE"
          echo -e "  ${GREEN}✅ Kubeconfig downloaded via BTP CLI${NC}"
          echo -e "  📁 Saved to: ${BOLD}$KUBECONFIG_FILE${NC}"
          echo "------------------------------------------------------------------"
          return 0
        fi
        rm -f "$KUBECONFIG_FILE"
      fi
    fi
  fi

  # ── Method 3: Manual instructions ────────────────────────────────────────
  echo ""
  echo -e "  ${RED}❌ Automated download failed.${NC}"
  echo ""
  echo -e "  ${BOLD}📋 Manual Download Steps:${NC}"
  echo -e "  1. Go to ${CYAN}BTP Cockpit → Subaccount → Kyma Environment${NC}"
  echo -e "  2. Click the ${BOLD}KubeconfigURL${NC} link to download"
  echo -e "  3. Save the file as: ${YELLOW}$KUBECONFIG_FILE${NC}"
  echo -e "  4. Run: ${DIM}chmod 600 $KUBECONFIG_FILE${NC}"
  echo ""
  echo -e "  Or extract from Terraform output (if state is available):"
  echo -e "  ${DIM}terraform -chdir=$TF_DIR output -raw kyma_kubeconfig > $KUBECONFIG_FILE${NC}"
  echo -e "  ${DIM}chmod 600 $KUBECONFIG_FILE${NC}"
  echo "------------------------------------------------------------------"
}

do_gen_token() {
  ensure_btp_auth
  echo -e "${CYAN}🔑 Generating admin token ...${NC}"
  bash "$SCRIPTS_DIR/generate_token.sh"
}

do_gen_kubeconfig() {
  echo -e "${CYAN}🔐 Generating token-based kubeconfig ...${NC}"
  bash "$SCRIPTS_DIR/generate_token_kubeconfig.sh"
}

do_cluster_health() {
  check_tfvars
  echo -e "${CYAN}🏥 Cluster Health Report${NC}"
  echo "=================================================================="

  # ── Basic cluster info from terraform outputs ──────────────────────────
  local STATE NAME PLAN REGION DASHBOARD CREATED
  STATE=$(terraform -chdir="$TF_DIR" output -raw kyma_cluster_state 2>/dev/null || echo "UNKNOWN")
  NAME=$(terraform -chdir="$TF_DIR" output -raw kyma_cluster_name 2>/dev/null || echo "N/A")
  PLAN=$(terraform -chdir="$TF_DIR" output -raw kyma_plan 2>/dev/null || echo "N/A")
  REGION=$(terraform -chdir="$TF_DIR" output -raw kyma_region 2>/dev/null || echo "N/A")
  DASHBOARD=$(terraform -chdir="$TF_DIR" output -raw kyma_dashboard_url 2>/dev/null || echo "N/A")

  # ── State badge ────────────────────────────────────────────────────────
  local STATE_COLOR="$GREEN"
  local STATE_ICON="✅"
  case "$STATE" in
    OK)       STATE_COLOR="$GREEN";   STATE_ICON="✅" ;;
    CREATING) STATE_COLOR="$YELLOW";  STATE_ICON="⏳" ;;
    UPDATING) STATE_COLOR="$YELLOW";  STATE_ICON="🔄" ;;
    DELETING) STATE_COLOR="$RED";     STATE_ICON="🗑️" ;;
    ERROR*)   STATE_COLOR="$RED";     STATE_ICON="❌" ;;
    *)        STATE_COLOR="$YELLOW";  STATE_ICON="❓" ;;
  esac

  echo -e ""
  echo -e "  ${BOLD}── Identity ─────────────────────────────────────────────────${NC}"
  echo -e "  Cluster Name : ${BOLD}$NAME${NC}"
  echo -e "  Plan         : ${CYAN}$PLAN${NC}"
  echo -e "  Region       : $REGION"
  echo -e "  Status       : ${STATE_COLOR}${STATE_ICON}  $STATE${NC}"

  # ── Expiry / trial info from tf state labels ───────────────────────────
  echo -e ""
  echo -e "  ${BOLD}── Expiry & Trial ───────────────────────────────────────────${NC}"

  local TF_STATE_FILE="$TF_DIR/terraform.tfstate"
  if command -v python3 &>/dev/null && [ -f "$TF_STATE_FILE" ]; then
    local EXPIRY_MSG CREATED_DATE DAYS_OLD DAYS_LEFT
    EXPIRY_MSG=$(python3 - "$TF_STATE_FILE" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as f:
    state = json.load(f)
for res in state.get('resources', []):
    if res.get('type') == 'btp_subaccount_environment_instance':
        labels_raw = res['instances'][0]['attributes'].get('labels', '{}')
        try:
            labels = json.loads(labels_raw)
            print(labels.get('Trial account expiration details', ''))
        except Exception:
            pass
PYEOF
)
    CREATED_DATE=$(python3 - "$TF_STATE_FILE" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as f:
    state = json.load(f)
for res in state.get('resources', []):
    if res.get('type') == 'btp_subaccount_environment_instance':
        print(res['instances'][0]['attributes'].get('created_date', ''))
PYEOF
)

    if [ -n "$EXPIRY_MSG" ]; then
      # Extract the number of days from the message
      DAYS_LEFT=$(echo "$EXPIRY_MSG" | grep -oE '[0-9]+' | head -1)
      if [ -n "$DAYS_LEFT" ]; then
        if [ "$DAYS_LEFT" -le 3 ]; then
          echo -e "  Expiry       : ${RED}${BOLD}⚠️  $EXPIRY_MSG${NC}"
          echo -e "  Warning      : ${RED}${BOLD}Cluster expiry is IMMINENT — take action now!${NC}"
        elif [ "$DAYS_LEFT" -le 7 ]; then
          echo -e "  Expiry       : ${YELLOW}${BOLD}⚠️  $EXPIRY_MSG${NC}"
          echo -e "  Warning      : ${YELLOW}Consider renewing or extending your trial.${NC}"
        else
          echo -e "  Expiry       : ${GREEN}$EXPIRY_MSG${NC}"
        fi
      else
        echo -e "  Expiry       : $EXPIRY_MSG"
      fi
    else
      echo -e "  Expiry       : ${DIM}Not a trial cluster (no expiry)${NC}"
    fi

    if [ -n "$CREATED_DATE" ]; then
      # Calculate cluster age
      local NOW_EPOCH CREATED_EPOCH AGE_DAYS
      NOW_EPOCH=$(date +%s 2>/dev/null || echo "0")
      CREATED_EPOCH=$(python3 -c "
from datetime import datetime, timezone
try:
    dt = datetime.fromisoformat('${CREATED_DATE}'.replace('Z','+00:00'))
    print(int(dt.timestamp()))
except: print(0)
")
      if [ "$CREATED_EPOCH" -gt 0 ] && [ "$NOW_EPOCH" -gt 0 ]; then
        AGE_DAYS=$(( (NOW_EPOCH - CREATED_EPOCH) / 86400 ))
        echo -e "  Created      : ${DIM}$CREATED_DATE${NC}  ${DIM}(${AGE_DAYS} day(s) ago)${NC}"
      else
        echo -e "  Created      : ${DIM}$CREATED_DATE${NC}"
      fi
    fi
  else
    echo -e "  ${DIM}(terraform state not available for expiry details)${NC}"
  fi

  # ── Kubeconfig ────────────────────────────────────────────────────────
  echo -e ""
  echo -e "  ${BOLD}── Kubeconfig ────────────────────────────────────────────────${NC}"
  if [ -f "$TOKEN_KUBECONFIG_FILE" ]; then
    echo -e "  File         : ${GREEN}✅ token-based  →  $TOKEN_KUBECONFIG_FILE${NC}"
  elif [ -f "$KUBECONFIG_FILE" ]; then
    echo -e "  File         : ${YELLOW}⚠️  OIDC-based   →  $KUBECONFIG_FILE${NC}"
    echo -e "               : ${DIM}(run gen-kubeconfig for a long-lived token)${NC}"
  else
    echo -e "  File         : ${RED}❌ Not found — run download-config first${NC}"
  fi

  # ── Live kubectl checks (only if kubeconfig is present) ───────────────
  local kc
  kc=$(resolve_kubeconfig)
  if [ -n "$kc" ]; then
    echo -e ""
    echo -e "  ${BOLD}── Live Cluster Checks ───────────────────────────────────────${NC}"
    export KUBECONFIG="$kc"

    # Node count & status
    if command -v kubectl &>/dev/null; then
      local NODE_SUMMARY
      NODE_SUMMARY=$(kubectl get nodes --no-headers 2>/dev/null | \
        awk '{status[$2]++} END {for (s in status) printf "%s:%d ", s, status[s]}' | sed 's/ $//')
      if [ -n "$NODE_SUMMARY" ]; then
        echo -e "  Nodes        : $(echo "$NODE_SUMMARY" | \
          sed 's/Ready:[0-9]*/\\033[0;32m&\\033[0m/g' | \
          sed 's/NotReady:[0-9]*/\\033[0;31m&\\033[0m/g')"
      else
        echo -e "  Nodes        : ${YELLOW}(could not connect to cluster)${NC}"
      fi

      # System pod health
      local TOTAL_PODS RUNNING_PODS NOT_RUNNING POD_LIST
      POD_LIST=$(kubectl get pods -n kube-system --no-headers 2>/dev/null || true)
      TOTAL_PODS=$(echo "$POD_LIST" | grep -c . || true)
      RUNNING_PODS=$(echo "$POD_LIST" | grep -c "Running" || true)
      TOTAL_PODS=${TOTAL_PODS:-0}; RUNNING_PODS=${RUNNING_PODS:-0}
      NOT_RUNNING=$(( TOTAL_PODS - RUNNING_PODS ))
      if [ "$TOTAL_PODS" -gt 0 ]; then
        if [ "$NOT_RUNNING" -eq 0 ]; then
          echo -e "  kube-system  : ${GREEN}✅ $RUNNING_PODS/$TOTAL_PODS pods Running${NC}"
        else
          echo -e "  kube-system  : ${YELLOW}⚠️  $RUNNING_PODS/$TOTAL_PODS Running  ($NOT_RUNNING not ready)${NC}"
        fi
      fi
    else
      echo -e "  ${DIM}kubectl not in PATH — skipping live checks${NC}"
    fi
  fi

  # ── Dashboard ─────────────────────────────────────────────────────────
  if [ "$DASHBOARD" != "N/A" ]; then
    echo -e ""
    echo -e "  ${BOLD}── Links ────────────────────────────────────────────────────${NC}"
    echo -e "  Dashboard    : ${CYAN}$DASHBOARD${NC}"
  fi

  # ── Modules ───────────────────────────────────────────────────────────
  echo -e ""
  echo -e "  ${BOLD}── Kyma Modules ─────────────────────────────────────────────${NC}"

  local TF_STATE_FILE="$TF_DIR/terraform.tfstate"
  if command -v python3 &>/dev/null && [ -f "$TF_STATE_FILE" ]; then
    python3 - "$TF_STATE_FILE" "$TFVARS" <<'PYEOF'
import json, sys, os

# ── Colours ──────────────────────────────────────────────────────────
GRN='\033[0;32m'; YLW='\033[1;33m'; RED='\033[0;31m'
CYN='\033[0;36m'; DIM='\033[2m';    NC='\033[0m'; BOLD='\033[1m'

DEFAULT_MODULES = {'api-gateway', 'istio', 'btp-operator'}
ALL_KNOWN = [
    'api-gateway', 'istio', 'btp-operator',
    'telemetry', 'keda',
    'application-connector', 'eventing', 'nats',
    'serverless', 'docker-registry', 'cloud-manager',
]

# ── Parse provisioned modules from tfstate ────────────────────────────
provisioned = {}
try:
    with open(sys.argv[1]) as f:
        state = json.load(f)
    for res in state.get('resources', []):
        if res.get('type') == 'btp_subaccount_environment_instance':
            params_raw = res['instances'][0]['attributes'].get('parameters', '{}')
            params = json.loads(params_raw)
            for m in params.get('modules', {}).get('list', []):
                provisioned[m['name']] = m.get('channel', 'regular')
except Exception as e:
    print(f'  {YLW}(could not read tfstate: {e}){NC}')

# ── Parse configured modules from terraform.tfvars ────────────────────
configured = {}
if len(sys.argv) > 2 and os.path.isfile(sys.argv[2]):
    try:
        import re
        with open(sys.argv[2]) as f:
            content = f.read()
        # Remove comment lines before parsing so commented-out modules aren't included
        active_lines = [l for l in content.splitlines() if not re.match(r'\s*#', l)]
        active = '\n'.join(active_lines)
        names    = re.findall(r'name\s*=\s*"([^"]+)"', active)
        channels = re.findall(r'channel\s*=\s*"([^"]+)"', active)
        for i, n in enumerate(names):
            configured[n] = channels[i] if i < len(channels) else 'regular'
    except Exception:
        pass

# ── Print table ───────────────────────────────────────────────────────
print(f'  {"Module":<28} {"Channel":<10} {"Provisioned":<14} {"Configured":<12} Note')
print(f'  {"-"*28} {"-"*10} {"-"*14} {"-"*12} {"-"*30}')

has_drift = False
missing_defaults = []

for mod in ALL_KNOWN:
    prov_ch   = provisioned.get(mod)
    conf_ch   = configured.get(mod)
    is_def    = mod in DEFAULT_MODULES

    if prov_ch is not None:
        prov_str = f'{GRN}✅ yes{NC}  [{prov_ch}]'
    else:
        prov_str = f'{DIM}—{NC}'

    if conf_ch is not None:
        conf_str = f'{CYN}✔ yes{NC}  [{conf_ch}]'
    else:
        conf_str = f'{DIM}—{NC}'

    note = ''
    if prov_ch is not None and conf_ch is None:
        note = f'{YLW}will be REMOVED on next apply{NC}'
        has_drift = True
    elif conf_ch is not None and prov_ch is None:
        note = f'{CYN}will be ADDED on next apply{NC}'
        has_drift = True
    elif is_def and prov_ch is None and conf_ch is None:
        note = f'{RED}⚠  KEB default — missing from config!{NC}'
        missing_defaults.append(mod)

    print(f'  {BOLD}{mod:<28}{NC} {(conf_ch or "—"):<10} {prov_str:<14} {conf_str:<12} {note}')

print()
if missing_defaults:
    print(f'  {RED}{BOLD}⚠  Missing KEB defaults: {", ".join(missing_defaults)}{NC}')
    print(f'  {YLW}   Add these to kyma_modules in config/terraform.tfvars and run Apply.{NC}')
elif has_drift:
    print(f'  {YLW}⚠  Config drift detected — run Apply to synchronise modules.{NC}')
else:
    print(f'  {GRN}✅ Modules are in sync with config.{NC}')
PYEOF
  else
    echo -e "  ${DIM}(python3 not available or tfstate missing — cannot show module details)${NC}"
  fi

  echo -e ""
  echo "=================================================================="
}

# ── Trial Expiry Check ───────────────────────────────────────────────────────
# Reads days_left from terraform.tfstate and prints a banner warning when
# expiry is ≤7 days. Called at the top of the interactive menu loop.
do_expiry_check() {
  local tfstate="$TF_DIR/terraform.tfstate"
  [ -f "$tfstate" ] || return 0

  local days_left expiry_date expiry_full
  # Parse days_left + created_date from tfstate via Python
  read -r days_left expiry_full < <(python3 - "$tfstate" <<'PYEOF'
import json, re, sys
from datetime import datetime, timezone, timedelta
try:
    with open(sys.argv[1]) as f:
        state = json.load(f)
    for res in state.get('resources', []):
        if res.get('type') == 'btp_subaccount_environment_instance':
            labels_raw = res['instances'][0]['attributes'].get('labels', '{}')
            try:
                labels = json.loads(labels_raw)
                expiry = labels.get('Trial account expiration details', '')
                m = re.search(r'(\d+)', expiry)
                if m:
                    days = int(m.group(1))
                    dt = datetime.now(timezone.utc) + timedelta(days=days)
                    print(days, dt.strftime('%d %b %Y %H:%M UTC'))
            except Exception:
                pass
except Exception:
    pass
PYEOF
  )

  [ -z "$days_left" ] && return 0

  if [ "$days_left" -le 3 ]; then
    echo -e "${RED}${BOLD}╔══════════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${RED}${BOLD}║  ⚠️  TRIAL EXPIRY CRITICAL — $days_left DAY(S) REMAINING$(printf '%*s' $((35 - ${#days_left})) '')║${NC}"
    echo -e "${RED}${BOLD}║     Expires: $expiry_full$(printf '%*s' $((52 - ${#expiry_full})) '')║${NC}"
    echo -e "${RED}${BOLD}║     Run ${CYAN}rn${RED}${BOLD} (Renew Trial) to destroy and recreate now.      ║${NC}"
    echo -e "${RED}${BOLD}╚══════════════════════════════════════════════════════════════════╝${NC}"
    echo ""
  elif [ "$days_left" -le 7 ]; then
    echo -e "${YELLOW}⚠️  Trial Expiry Warning: ${BOLD}$days_left days left${NC}${YELLOW} — expires ${BOLD}$expiry_full${NC}"
    echo -e "   Run ${CYAN}rn${NC} (Renew Trial) before it expires to avoid data loss."
    echo ""
  fi
}

# ── Trial Cluster Renewal ────────────────────────────────────────────────────
# Destroys the current cluster then provisions a fresh one.
do_renew() {
  check_tfvars
  ensure_btp_auth

  local tfstate="$TF_DIR/terraform.tfstate"
  local days_left="" expiry_full=""

  if [ -f "$tfstate" ]; then
    read -r days_left expiry_full < <(python3 - "$tfstate" <<'PYEOF'
import json, re, sys
from datetime import datetime, timezone, timedelta
try:
    with open(sys.argv[1]) as f:
        state = json.load(f)
    for res in state.get('resources', []):
        if res.get('type') == 'btp_subaccount_environment_instance':
            labels_raw = res['instances'][0]['attributes'].get('labels', '{}')
            try:
                labels = json.loads(labels_raw)
                expiry = labels.get('Trial account expiration details', '')
                m = re.search(r'(\d+)', expiry)
                if m:
                    days = int(m.group(1))
                    dt = datetime.now(timezone.utc) + timedelta(days=days)
                    print(days, dt.strftime('%d %b %Y %H:%M UTC'))
            except Exception:
                pass
except Exception:
    pass
PYEOF
    )
  fi

  echo -e "${RED}${BOLD}♻️  Trial Cluster Renewal${NC}"
  echo "=================================================================="
  if [ -n "$days_left" ] && [ -n "$expiry_full" ]; then
    echo -e "   Current cluster  : expires in ${RED}${BOLD}$days_left day(s)${NC} on ${BOLD}$expiry_full${NC}"
  else
    echo -e "   ${DIM}(No expiry info found in state — cluster may already be gone)${NC}"
  fi
  echo -e "   This will:  ${RED}DESTROY${NC} the current cluster  →  ${GREEN}CREATE${NC} a fresh trial cluster"
  echo -e "   All Kubernetes workloads and data will be permanently lost."
  echo ""

  if [ "${WEBUI_MODE:-}" != "1" ]; then
    echo -ne "${RED}   Type 'yes' to confirm renewal: ${NC}"
    read -r _confirm_renew
    if [ "$_confirm_renew" != "yes" ]; then
      echo -e "${YELLOW}Aborted.${NC}"
      return 1
    fi
  fi

  echo ""
  echo -e "${BOLD}[Phase 1/2]${NC} ${RED}Destroying current cluster (ordered cleanup) ...${NC}"
  echo "=================================================================="
  # Use WEBUI_MODE=1 to bypass nested confirmation prompts since we already confirmed above
  WEBUI_MODE=1 do_ordered_delete

  echo ""
  echo -e "${BOLD}[Phase 2/2]${NC} ${GREEN}Creating fresh trial cluster ...${NC}"
  echo "=================================================================="
  WEBUI_MODE=1 do_create_cluster

  echo ""
  echo -e "${GREEN}✅ Renewal initiated. Fresh cluster is now provisioning.${NC}"
  echo -e "   Run ${CYAN}./manage.sh wait${NC} to monitor until it reaches OK state."
  echo "=================================================================="

  if [ "${WEBUI_MODE:-}" != "1" ]; then
    echo ""
    echo -ne "${YELLOW}▶  Start monitoring and auto-configure now? [Y/n]: ${NC}"
    read -r _auto_wait
    if [[ "${_auto_wait:-y}" != "n" && "${_auto_wait:-y}" != "N" ]]; then
      SKIP_INITIAL_APPLY=1 bash "$SCRIPTS_DIR/wait_for_kyma.sh"
    fi
  fi
}

###############################################################################
# 🤖 Kubernetes Natural Language Prompt
#    Translates plain English to kubectl commands.
###############################################################################

# Map natural language patterns to kubectl commands
translate_prompt() {
  local input
  input=$(echo "$1" | tr '[:upper:]' '[:lower:]' | sed 's/[[:space:]]*$//')

  # ── Custom kubectl passthrough (checked FIRST to preserve flags/args) ───
  if echo "$input" | grep -qE "^kubectl "; then
    echo "$input"

  # ── Helm passthrough ───────────────────────────────────────────────────
  elif echo "$input" | grep -qE "^helm "; then
    echo "$input"

  # ── List Helm releases / charts ────────────────────────────────────────
  elif echo "$input" | grep -qE "(list|show|get) .*(helm releases?|charts?|releases?)"; then
    local ns
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    if echo "$input" | grep -qE "all (namespaces?|ns)"; then
      echo "helm list --all-namespaces"
    elif [ -n "$ns" ]; then
      echo "helm list -n $ns"
    else
      echo "helm list -A"
    fi

  # ── Helm repo list ─────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(list|show) .*(helm repos?|repositories?)"; then
    echo "helm repo list"

  # ── Helm status ────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "helm status "; then
    local release ns
    release=$(echo "$input" | sed -E 's/.*helm status //' | awk '{print $1}')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "helm status $release -n $ns" || echo "helm status $release"

  # ── Helm uninstall ─────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(uninstall|remove|delete) .*(helm release|chart) "; then
    local release ns
    release=$(echo "$input" | sed -E 's/.*(uninstall|remove|delete) (helm release|chart) //' | awk '{print $1}')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "helm uninstall $release -n $ns" || echo "helm uninstall $release"

  # ═══════════════════════════════════════════════════════════════════════
  # ACTION / MUTATING COMMANDS (checked first to avoid false matches)
  # ═══════════════════════════════════════════════════════════════════════

  # ── Create namespace ───────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(create|make|add) (a )?(namespace|ns) "; then
    local ns_name
    ns_name=$(echo "$input" | sed -E 's/.*(create|make|add) (a )?(namespace|ns) //' | awk '{print $1}')
    echo "kubectl create namespace $ns_name"

  # ── Create / Run pod ─────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(create|run|launch|start) (a )?(pod) "; then
    local pod_name image ns port labels cmd
    pod_name=$(echo "$input" | sed -E 's/.*(create|run|launch|start) (a )?pod //' | awk '{print $1}')
    image=$(echo "$input" | grep -oE "(with |using )?image [a-zA-Z0-9_./:@-]+" | sed -E 's/(with |using )?image //')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    port=$(echo "$input" | grep -oE "port [0-9]+" | awk '{print $2}')
    labels=$(echo "$input" | grep -oE "label[s]? [a-zA-Z0-9=,_-]+" | sed 's/labels\? //')
    [ -z "$image" ] && image="$pod_name"
    cmd="kubectl run $pod_name --image=$image --restart=Never"
    [ -n "$port" ] && cmd="$cmd --port=$port"
    [ -n "$labels" ] && cmd="$cmd --labels=$labels"
    [ -n "$ns" ] && cmd="$cmd -n $ns"
    echo "$cmd"

  # ── Create deployment ──────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(create|deploy) (a )?(deployment|deploy) "; then
    local dep_name image ns replicas port cmd
    dep_name=$(echo "$input" | sed -E 's/.*(create|deploy) (a )?(deployment|deploy) //' | awk '{print $1}')
    image=$(echo "$input" | grep -oE "(with |using )?image [a-zA-Z0-9_./:@-]+" | sed -E 's/(with |using )?image //')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    replicas=$(echo "$input" | grep -oE "replicas? [0-9]+" | awk '{print $2}')
    port=$(echo "$input" | grep -oE "port [0-9]+" | awk '{print $2}')
    [ -z "$image" ] && image="$dep_name"
    cmd="kubectl create deployment $dep_name --image=$image"
    [ -n "$replicas" ] && cmd="$cmd --replicas=$replicas"
    [ -n "$port" ] && cmd="$cmd --port=$port"
    [ -n "$ns" ] && cmd="$cmd -n $ns"
    echo "$cmd"

  # ── Expose service ─────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(expose|create service for) "; then
    local rtype rname port svc_type ns cmd
    rtype=$(echo "$input" | grep -oE "(deployment|deploy|pod)" | head -1)
    [ "$rtype" = "deploy" ] && rtype="deployment"
    rname=$(echo "$input" | sed -E "s/.*(expose|create service for) (deployment |deploy |pod )?//" | awk '{print $1}')
    port=$(echo "$input" | grep -oE "port [0-9]+" | awk '{print $2}')
    svc_type=$(echo "$input" | grep -oiE "(clusterip|nodeport|loadbalancer)" | head -1)
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    cmd="kubectl expose ${rtype:-pod} $rname"
    [ -n "$port" ] && cmd="$cmd --port=$port"
    [ -n "$svc_type" ] && cmd="$cmd --type=$svc_type"
    [ -n "$ns" ] && cmd="$cmd -n $ns"
    echo "$cmd"

  # ── Delete ─────────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "delete (pod|deploy(ment)?|service|svc|namespace|ns|secret|configmap|ingress|pvc) "; then
    local rtype rname ns
    rtype=$(echo "$input" | grep -oE "(pod|deployment|deploy|service|svc|namespace|ns|secret|configmap|ingress|pvc)" | head -1)
    rname=$(echo "$input" | sed "s/.*delete [a-z]* //" | awk '{print $1}')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "kubectl delete $rtype $rname -n $ns" || echo "kubectl delete $rtype $rname"

  # ── Scale ──────────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "scale .*(deploy(ment)?|replica)"; then
    local deploy replicas ns
    deploy=$(echo "$input" | grep -oE "(deploy(ment)?) [a-z0-9-]+" | awk '{print $2}')
    replicas=$(echo "$input" | grep -oE "(to |replicas?[ =:]?)[0-9]+" | grep -oE "[0-9]+")
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    if [ -n "$deploy" ] && [ -n "$replicas" ]; then
      [ -n "$ns" ] && echo "kubectl scale deployment $deploy --replicas=$replicas -n $ns" || echo "kubectl scale deployment $deploy --replicas=$replicas"
    else
      echo "# Could not parse deployment name or replica count"
    fi

  # ── Apply file ─────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "apply (file|manifest|yaml) "; then
    local file
    file=$(echo "$input" | sed -E 's/.*apply (file|manifest|yaml) //' | awk '{print $1}')
    echo "kubectl apply -f $file"

  # ── Rollout ────────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "rollout (status|restart|undo|history)"; then
    local action deploy ns
    action=$(echo "$input" | grep -oE "(status|restart|undo|history)")
    deploy=$(echo "$input" | grep -oE "(deploy(ment)?) [a-z0-9-]+" | awk '{print $2}')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    if [ -n "$deploy" ]; then
      [ -n "$ns" ] && echo "kubectl rollout $action deployment/$deploy -n $ns" || echo "kubectl rollout $action deployment/$deploy"
    else
      echo "# Usage: rollout status/restart deployment <name>"
    fi

  # ── Exec / shell into pod ──────────────────────────────────────────────
  elif echo "$input" | grep -qE "(exec|shell|ssh|connect|enter) .*(into |to )?(pod )?"; then
    local pod ns
    pod=$(echo "$input" | sed -E 's/.*(into |to )(pod )?//' | awk '{print $1}')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "kubectl exec -it $pod -n $ns -- /bin/sh" || echo "kubectl exec -it $pod -- /bin/sh"

  # ── Port forward ───────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "port.?forward"; then
    local pod ports ns
    pod=$(echo "$input" | grep -oE "(pod |svc )[a-z0-9-]+" | awk '{print $2}')
    ports=$(echo "$input" | grep -oE "[0-9]+:[0-9]+")
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    if [ -n "$pod" ] && [ -n "$ports" ]; then
      [ -n "$ns" ] && echo "kubectl port-forward $pod $ports -n $ns" || echo "kubectl port-forward $pod $ports"
    else
      echo "# Usage: port forward pod <name> <local>:<remote> in <namespace>"
    fi

  # ═══════════════════════════════════════════════════════════════════════
  # READ-ONLY COMMANDS (get / list / show / describe)
  # ═══════════════════════════════════════════════════════════════════════

  # ── Describe ───────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "describe (pod|deploy(ment)?|service|svc|node|secret|configmap|ingress|pvc|pv) "; then
    local rtype rname ns
    rtype=$(echo "$input" | grep -oE "(pod|deployment|deploy|service|svc|node|secret|configmap|ingress|pvc|pv)" | head -1)
    rname=$(echo "$input" | sed "s/.*describe [a-z]* //" | awk '{print $1}')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "kubectl describe $rtype $rname -n $ns" || echo "kubectl describe $rtype $rname"

  # ── Logs ───────────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show |get |see |view )?logs? (of |for |from )?(pod )?"; then
    local pod ns
    pod=$(echo "$input" | sed -E 's/.*(logs?|pod) (of |for |from )?(pod )?//' | awk '{print $1}')
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    if echo "$input" | grep -qE "follow|stream|tail|watch"; then
      [ -n "$ns" ] && echo "kubectl logs -f $pod -n $ns" || echo "kubectl logs -f $pod"
    else
      [ -n "$ns" ] && echo "kubectl logs --tail=100 $pod -n $ns" || echo "kubectl logs --tail=100 $pod"
    fi

  # ── Top / Resource usage ───────────────────────────────────────────────
  elif echo "$input" | grep -qE "(resource usage|cpu|memory|top) .*(pods?|nodes?|containers?)"; then
    if echo "$input" | grep -qE "nodes?"; then
      echo "kubectl top nodes"
    else
      local ns
      ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
      [ -n "$ns" ] && echo "kubectl top pods -n $ns" || echo "kubectl top pods"
    fi

  # ── Get Pods ───────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?pods?"; then
    if echo "$input" | grep -qE "all (namespaces?|ns)"; then
      echo "kubectl get pods --all-namespaces"
    else
      local ns
      ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
      [ -n "$ns" ] && echo "kubectl get pods -n $ns" || echo "kubectl get pods"
    fi

  # ── Get Nodes ──────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?nodes?"; then
    echo "kubectl get nodes -o wide"

  # ── Get Namespaces ─────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?(namespaces?|ns)"; then
    echo "kubectl get namespaces"

  # ── Get Services ───────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?(services?|svcs?)"; then
    if echo "$input" | grep -qE "all (namespaces?|ns)"; then
      echo "kubectl get svc --all-namespaces"
    else
      local ns
      ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
      [ -n "$ns" ] && echo "kubectl get svc -n $ns" || echo "kubectl get svc"
    fi

  # ── Get Deployments ────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?(deployments?|deploys?)"; then
    if echo "$input" | grep -qE "all (namespaces?|ns)"; then
      echo "kubectl get deployments --all-namespaces"
    else
      local ns
      ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
      [ -n "$ns" ] && echo "kubectl get deployments -n $ns" || echo "kubectl get deployments"
    fi

  # ── Get Secrets ────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?secrets?"; then
    local ns
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "kubectl get secrets -n $ns" || echo "kubectl get secrets"

  # ── Get ConfigMaps ─────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?(configmaps?|cms?)"; then
    local ns
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "kubectl get configmaps -n $ns" || echo "kubectl get configmaps"

  # ── Get Ingress ────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?ingress(es)?"; then
    if echo "$input" | grep -qE "all (namespaces?|ns)"; then
      echo "kubectl get ingress --all-namespaces"
    else
      local ns
      ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
      [ -n "$ns" ] && echo "kubectl get ingress -n $ns" || echo "kubectl get ingress"
    fi

  # ── Get PVs / PVCs ────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(persistent volumes?|pvs?$)"; then
    echo "kubectl get pv"
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(persistent volume claims?|pvcs?)"; then
    local ns
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "kubectl get pvc -n $ns" || echo "kubectl get pvc"

  # ── Get Events ─────────────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) .*(all )?events?"; then
    local ns
    ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
    [ -n "$ns" ] && echo "kubectl get events --sort-by=.lastTimestamp -n $ns" || echo "kubectl get events --sort-by=.lastTimestamp"

  # ── Get All Resources ──────────────────────────────────────────────────
  elif echo "$input" | grep -qE "(show|get|list|display|see) (all resources?|everything)"; then
    if echo "$input" | grep -qE "all (namespaces?|ns)"; then
      echo "kubectl get all --all-namespaces"
    else
      local ns
      ns=$(echo "$input" | grep -oE "in ([a-z0-9-]+)" | tail -1 | awk '{print $2}')
      [ -n "$ns" ] && echo "kubectl get all -n $ns" || echo "kubectl get all"
    fi

  # ═══════════════════════════════════════════════════════════════════════
  # INFO / CONTEXT
  # ═══════════════════════════════════════════════════════════════════════

  elif echo "$input" | grep -qE "cluster (info|information|details?)"; then
    echo "kubectl cluster-info"

  elif echo "$input" | grep -qE "(current |which |what ).*(context|cluster)"; then
    echo "kubectl config current-context"

  # ── Fallback ───────────────────────────────────────────────────────────
  else
    echo ""
  fi
}

do_k8s_prompt() {
  echo -e "${MAGENTA}╔══════════════════════════════════════════════════════════════╗${NC}"
  echo -e "${MAGENTA}║${BOLD}    🤖  Kubernetes Natural Language Prompt                   ${NC}${MAGENTA}║${NC}"
  echo -e "${MAGENTA}╚══════════════════════════════════════════════════════════════╝${NC}"
  echo ""

  # Check kubeconfig
  if ! check_kubeconfig; then
    return 1
  fi

  echo -e "  Type your request in plain English. Examples:"
  echo -e "  ${DIM}• show all pods in all namespaces${NC}"
  echo -e "  ${DIM}• get deployments in default${NC}"
  echo -e "  ${DIM}• logs of pod nginx-demo-xyz${NC}"
  echo -e "  ${DIM}• describe service nginx-demo-svc${NC}"
  echo -e "  ${DIM}• scale deployment nginx-demo to 3${NC}"
  echo -e "  ${DIM}• show resource usage of nodes${NC}"
  echo -e "  ${DIM}• list helm releases   (or: list charts in default)${NC}"
  echo -e "  ${DIM}• list helm repos${NC}"
  echo -e "  ${DIM}• kubectl get pods -o wide   (direct kubectl passthrough)${NC}"
  echo -e "  ${DIM}• helm list -A               (direct helm passthrough)${NC}"
  echo ""
  echo -e "  Type ${RED}exit${NC} or ${RED}back${NC} to return to the main menu."
  echo ""

  while true; do
    echo -ne "${MAGENTA}k8s ▸ ${NC}"
    read -r prompt

    # Exit check
    if [[ "$prompt" == "exit" ]] || [[ "$prompt" == "back" ]] || [[ "$prompt" == "quit" ]] || [[ -z "$prompt" ]]; then
      echo -e "${GREEN}↩ Returning to menu.${NC}"
      return 0
    fi

    # Translate
    local cmd
    cmd=$(translate_prompt "$prompt")

    if [ -z "$cmd" ] || echo "$cmd" | grep -q "^#"; then
      echo -e "${YELLOW}❓ Could not understand. Try rephrasing or use raw kubectl:${NC}"
      echo -e "   ${DIM}kubectl <command> [args]${NC}"
      [ -n "$cmd" ] && echo -e "   ${DIM}$cmd${NC}"
      echo ""
      continue
    fi

    # Show the translated command
    echo -e "  ${CYAN}→ ${BOLD}$cmd${NC}"

    # Safety: confirm destructive commands
    if echo "$cmd" | grep -qE "^kubectl (delete|scale|exec|rollout (restart|undo))"; then
      echo -ne "  ${YELLOW}⚠️  This is a destructive/interactive command. Execute? [y/N]: ${NC}"
      read -r confirm
      if [[ "$confirm" != "y" && "$confirm" != "Y" ]]; then
        echo -e "  ${DIM}Skipped.${NC}"
        echo ""
        continue
      fi
    fi

    # Execute
    echo -e "  ${DIM}──────────────────────────────────────────${NC}"
    eval "$cmd" 2>&1 | sed 's/^/  /'
    echo -e "  ${DIM}──────────────────────────────────────────${NC}"
    echo ""
  done
}

# ── Dispatch (CLI argument or interactive) ───────────────────────────────────

run_action() {
  case "$1" in
    1|init)              do_init ;;
    2|plan)              do_plan ;;
    3|create-cluster)    do_create_cluster ;;
    4|wait)              do_wait ;;
    5|download-config)   do_download_config ;;
    6|gen-token)         do_gen_token ;;
    7|gen-kubeconfig)    do_gen_kubeconfig ;;
    gc|get-config|get-config-files) do_get_config_files ;;
    8|create-resources)  do_create_resources ;;
    9|apply)             do_apply ;;
    10|status)           do_status ;;
    11|outputs)          do_outputs ;;
    12|k8s|k8s-prompt)   do_k8s_prompt ;;
    13|web)              python3 "$SCRIPTS_DIR/web_server.py" ;;
    ch|cluster-health|health) do_cluster_health ;;
    cl|clean)            do_clean_generated ;;
    rs|reset)            do_state_reset ;;
    at|admin-token|yaml) do_show_admin_yaml ;;
    14|delete-all)       do_ordered_delete ;;
    15|destroy)          do_destroy ;;
    rn|renew)            do_renew ;;
    0|quit|exit)
      echo -e "${GREEN}👋 Bye!${NC}"
      exit 0
      ;;
    *)
      echo -e "${RED}❌ Unknown option:${NC} $1"
      echo "   Valid: init(1) | plan(2) | create-cluster(3) | wait(4) | download-config(5)"
      echo "          gen-token(6) | gen-kubeconfig(7) | gc | create-resources(8) | apply(9)"
      echo "          status(10) | outputs(11) | k8s(12) | web(13)"
      echo "          ch | cl | rs | at | delete-all(14) | destroy(15) | quit(0)"
      exit 1
      ;;
  esac
}

# ── Main ─────────────────────────────────────────────────────────────────────
# Guard: only execute when run directly, not when sourced (e.g. by web_server.py)

if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  if [ -n "${1:-}" ]; then
    # CLI mode: ./manage.sh plan
    run_action "$1"
  else
    # Interactive mode — run each action in a subshell so a non-zero exit
    # (e.g. user aborts a destroy) doesn't kill the whole menu loop.
    while true; do
      banner
      do_expiry_check
      echo -ne "${BOLD}Select an option [0-15, rn, gc, ch, cl, rs, at]: ${NC}"
      read -r choice
      echo ""
      ( run_action "$choice" ) || true
      echo ""
      echo -e "${YELLOW}Press Enter to return to menu ...${NC}"
      read -r
    done
  fi
fi
