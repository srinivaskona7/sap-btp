#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════
#  BTP Kyma Manager — Interactive Runner
#  Usage: bash run.sh
# ═══════════════════════════════════════════════════════════════

DASHBOARD_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND_DIR="$DASHBOARD_DIR/backend"
FRONTEND_DIR="$DASHBOARD_DIR/frontend"
BACKEND_LOG="/tmp/kyma-backend.log"
FRONTEND_LOG="/tmp/kyma-frontend.log"

# Track PIDs started by this script session
STARTED_BACKEND_PID=""
STARTED_FRONTEND_PID=""

# Cleanup handler — stops all servers (both session-started and pre-existing)
cleanup_on_quit() {
  echo ""
  local stopped=0
  # Kill by tracked PID first (most precise)
  if [[ -n "$STARTED_BACKEND_PID" ]] && kill -0 "$STARTED_BACKEND_PID" 2>/dev/null; then
    kill "$STARTED_BACKEND_PID" 2>/dev/null
    info "Backend stopped (PID $STARTED_BACKEND_PID)"
    stopped=1
  fi
  if [[ -n "$STARTED_FRONTEND_PID" ]] && kill -0 "$STARTED_FRONTEND_PID" 2>/dev/null; then
    kill "$STARTED_FRONTEND_PID" 2>/dev/null
    info "Frontend stopped (PID $STARTED_FRONTEND_PID)"
    stopped=1
  fi
  # Also kill any remaining processes by pattern (handles pre-existing or disowned)
  pkill -f "tsx.*src/index" 2>/dev/null && { info "Backend (tsx) stopped"; stopped=1; } || true
  pkill -f "node.*tsx.*src/index" 2>/dev/null && { info "Backend (node+tsx) stopped"; stopped=1; } || true
  pkill -f "node.*import.*tsx.*src/index" 2>/dev/null && { stopped=1; } || true
  # Kill by port as fallback
  lsof -ti:8100 2>/dev/null | xargs kill 2>/dev/null && { info "Backend (:8100) stopped"; stopped=1; } || true
  pkill -f "vite" 2>/dev/null && { info "Frontend stopped"; stopped=1; } || true
  lsof -ti:5173 2>/dev/null | xargs kill 2>/dev/null && { stopped=1; } || true
  [[ $stopped -eq 0 ]] && info "No servers were running"
  echo ""
  info "Bye!"
  echo ""
  exit 0
}

# ── Colors ────────────────────────────────────────────────────
R='\033[0;31m' G='\033[0;32m' Y='\033[1;33m'
C='\033[0;36m' B='\033[0;34m' M='\033[0;35m'
BOLD='\033[1m' DIM='\033[2m' NC='\033[0m'

# ── Helpers ───────────────────────────────────────────────────
ok()   { echo -e "  ${G}✓${NC} $1"; }
err()  { echo -e "  ${R}✗${NC} $1"; }
info() { echo -e "  ${C}→${NC} $1"; }
warn() { echo -e "  ${Y}⚠${NC} $1"; }

is_running() {
  local port=$1
  curl -sf "http://127.0.0.1:${port}/health" >/dev/null 2>&1
}

backend_pid() { lsof -ti:8100 2>/dev/null | head -1; }
frontend_pid() { lsof -ti:5173 2>/dev/null | head -1; }

status_line() {
  echo ""
  echo -e "  ${DIM}Status:${NC}"
  if is_running 8100; then
    ok "Backend  → ${G}http://localhost:8100${NC} (PID: $(backend_pid))"
  else
    err "Backend  → not running"
  fi
  if curl -sf "http://localhost:5173" >/dev/null 2>&1; then
    ok "Frontend → ${G}http://localhost:5173${NC} (PID: $(frontend_pid))"
  else
    err "Frontend → not running"
  fi
  echo ""
}

# ── Actions ───────────────────────────────────────────────────
start_backend() {
  if is_running 8100; then
    warn "Backend already running on :8100"
    STARTED_BACKEND_PID=$(lsof -ti:8100 2>/dev/null | head -1)
    return
  fi
  info "Starting backend (DEV_SKIP_AUTH=true)..."
  cd "$BACKEND_DIR"
  DEV_SKIP_AUTH=true node --import tsx/esm src/index.ts >"$BACKEND_LOG" 2>&1 &
  STARTED_BACKEND_PID=$!
  disown
  sleep 3
  if is_running 8100; then
    ok "Backend live → http://localhost:8100"
  else
    err "Backend failed to start. Log:"
    tail -15 "$BACKEND_LOG"
    STARTED_BACKEND_PID=""
  fi
  cd "$DASHBOARD_DIR"
}

start_frontend() {
  if curl -sf "http://localhost:5173" >/dev/null 2>&1; then
    warn "Frontend already running on :5173"
    return
  fi
  info "Starting frontend (VITE_SKIP_AUTH=true)..."
  cd "$FRONTEND_DIR"
  VITE_SKIP_AUTH=true npm run dev >"$FRONTEND_LOG" 2>&1 &
  STARTED_FRONTEND_PID=$!
  disown
  sleep 4
  if grep -q "Local:" "$FRONTEND_LOG" 2>/dev/null; then
    ok "Frontend live → http://localhost:5173"
  else
    err "Frontend failed. Log:"
    tail -10 "$FRONTEND_LOG"
    STARTED_FRONTEND_PID=""
  fi
  cd "$DASHBOARD_DIR"
}

stop_all() {
  info "Stopping servers..."
  local stopped=0
  lsof -ti:8100 2>/dev/null | xargs kill 2>/dev/null && ok "Backend (:8100) stopped" && stopped=1 || warn "Backend was not running"
  lsof -ti:5173 2>/dev/null | xargs kill 2>/dev/null && ok "Frontend (:5173) stopped" && stopped=1 || warn "Frontend was not running"
  pkill -f "web_server.py" 2>/dev/null && ok "Legacy Python server stopped" || true
  sleep 1
}

start_docker_dev() {
  info "Starting Local Test (docker compose, hot-reload)..."
  info "Frontend → http://localhost:5173  |  Backend → http://localhost:8100"
  info "Press Ctrl+C to stop and return to menu"
  echo ""
  cd "$DASHBOARD_DIR"
  # Foreground — streams logs; Ctrl+C stops containers and returns to menu
  trap 'echo ""; docker compose -f docker-compose.yml -f docker-compose.dev.yml down --remove-orphans 2>/dev/null; info "Docker dev stopped — returning to menu..."' INT
  docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
  trap 'echo ""; warn "Cancelled — returning to menu..."' INT
}

build_prod() {
  info "Building backend (TypeScript)..."
  cd "$BACKEND_DIR" && npm run build && ok "Backend built → dist/"
  info "Building frontend (Vite)..."
  cd "$FRONTEND_DIR" && npm run build && ok "Frontend built → dist/"
  cd "$DASHBOARD_DIR"
}

typecheck() {
  echo ""
  info "Checking backend TypeScript..."
  cd "$BACKEND_DIR"
  if npx tsc --noEmit 2>&1 | tee /tmp/ts-backend.log | grep -q "error"; then
    err "Backend TypeScript errors:"
    cat /tmp/ts-backend.log | head -20
  else
    ok "Backend: zero TypeScript errors"
  fi
  info "Checking frontend TypeScript..."
  cd "$FRONTEND_DIR"
  if npx tsc --noEmit 2>&1 | tee /tmp/ts-frontend.log | grep -q "error"; then
    err "Frontend TypeScript errors:"
    cat /tmp/ts-frontend.log | head -20
  else
    ok "Frontend: zero TypeScript errors"
  fi
  cd "$DASHBOARD_DIR"
}

show_logs() {
  echo ""
  echo -e "  ${BOLD}Select log to view:${NC}"
  echo "  [1] Backend log"
  echo "  [2] Frontend log"
  echo "  [3] Both (split)"
  echo "  [b] Back"
  echo ""
  read -rp "  Choice: " lchoice
  case "$lchoice" in
    1) echo -e "\n${C}── Backend log (tail -40) ──${NC}"; tail -40 "$BACKEND_LOG" 2>/dev/null || warn "No backend log yet" ;;
    2) echo -e "\n${C}── Frontend log (tail -40) ──${NC}"; tail -40 "$FRONTEND_LOG" 2>/dev/null || warn "No frontend log yet" ;;
    3) echo -e "\n${C}── Backend ──${NC}"; tail -20 "$BACKEND_LOG" 2>/dev/null
       echo -e "\n${C}── Frontend ──${NC}"; tail -20 "$FRONTEND_LOG" 2>/dev/null ;;
  esac
}

docker_build_and_push() {
  local values_file="$DASHBOARD_DIR/helm/values.yaml"
  # Extract current tag (from backend.image.tag)
  local current_tag=$(grep -E '^\s+tag:\s+"[0-9]+"' "$values_file" | head -1 | sed -E 's/.*"([0-9]+)".*/\1/')

  if [[ -z "$current_tag" ]]; then
    err "Could not find current numeric tag in $values_file"
    return 1
  fi

  local next_tag=$((current_tag + 1))
  info "Current Tag: $current_tag → Next Tag: $next_tag"
  info "Platform: linux/amd64 (required for Kyma/AWS cluster)"

  local backend_img="sriniv7654/kyma-dashboard-backend:$next_tag"
  local frontend_img="sriniv7654/kyma-dashboard-frontend:$next_tag"

  # Build backend — run from dashboard root so it can copy frontend/ into the image
  info "Building Backend: $backend_img"
  if docker build --platform linux/amd64 -f "$DASHBOARD_DIR/backend/Dockerfile" -t "$backend_img" "$DASHBOARD_DIR"; then
    ok "Backend build successful (linux/amd64)"
  else
    err "Backend build failed"
    return 1
  fi

  # Build frontend
  info "Building Frontend: $frontend_img"
  if docker build --platform linux/amd64 -f "$DASHBOARD_DIR/frontend/Dockerfile" -t "$frontend_img" "$DASHBOARD_DIR/frontend"; then
    ok "Frontend build successful (linux/amd64)"
  else
    err "Frontend build failed. Cleaning up failed backend image..."
    docker rmi "$backend_img" 2>/dev/null
    return 1
  fi

  # Push both images
  info "Pushing images to Docker Hub..."
  if docker push "$backend_img" && docker push "$frontend_img"; then
    ok "Images pushed successfully"
    # Also tag as latest
    docker tag "$backend_img"  "sriniv7654/kyma-dashboard-backend:latest"
    docker tag "$frontend_img" "sriniv7654/kyma-dashboard-frontend:latest"
    docker push "sriniv7654/kyma-dashboard-backend:latest" &>/dev/null
    docker push "sriniv7654/kyma-dashboard-frontend:latest" &>/dev/null
    ok "Tagged and pushed :latest"
    # Update values.yaml
    sed -i '' "s/tag: \"$current_tag\"/tag: \"$next_tag\"/g" "$values_file"
    ok "Updated $values_file with tag \"$next_tag\""
  else
    err "Push failed. Cleaning up local images..."
    docker rmi "$backend_img" "$frontend_img" 2>/dev/null
    return 1
  fi
}

deploy_helm_only() {
  echo ""
  info "🚀 Prod Deploy: select tag from registry → helm upgrade"

  # 1. Select target cluster
  select_kubeconfig || return

  # 2. Select tag and update values.yaml
  local values_file="$DASHBOARD_DIR/helm/values.yaml"
  info "Fetching tags from Docker Hub (sriniv7654/kyma-dashboard-backend)..."
  local tags=($(curl -s "https://hub.docker.com/v2/repositories/sriniv7654/kyma-dashboard-backend/tags/?page_size=15" \
    | grep -o '"name": *"[^"]*"' | cut -d'"' -f4 | grep -E '^[0-9]+$'))

  if [[ ${#tags[@]} -eq 0 ]]; then
    err "No numeric tags found in registry."
    return 1
  fi

  echo ""
  echo -e "  ${BOLD}Select tag to deploy:${NC}"
  for i in "${!tags[@]}"; do
    echo "  [$((i+1))] ${tags[$i]}"
  done
  echo "  [b] Back"
  echo ""
  read -rp "  Selection: " tchoice
  [[ "$tchoice" == "b" ]] && return
  if ! [[ "$tchoice" =~ ^[0-9]+$ ]] || [[ "$tchoice" -lt 1 || "$tchoice" -gt ${#tags[@]} ]]; then
    err "Invalid selection"; return 1
  fi

  local selected_tag=${tags[$((tchoice-1))]}
  local current_tag=$(grep -E '^\s+tag:\s+"[0-9]+"' "$values_file" | head -1 | sed -E 's/.*"([0-9]+)".*/\1/')
  sed -i '' "s/tag: \"$current_tag\"/tag: \"$selected_tag\"/g" "$values_file"
  ok "values.yaml updated → tag \"$selected_tag\""

  # 3. Deploy
  info "Deploying tag $selected_tag to Kyma (namespace: kyma-dashboard)..."
  helm upgrade --install kyma-dashboard "$DASHBOARD_DIR/helm" \
    -n kyma-dashboard --create-namespace \
    --set backend.image.pullPolicy=Always \
    --set frontend.image.pullPolicy=Always \
    --kubeconfig "$KUBECONFIG" \
    && ok "✅ Deployed tag $selected_tag successfully!" \
    || { err "Helm deploy failed"; return 1; }
}

prod_full_flow() {
  echo ""
  info "🚀 Full Prod Flow: linux/amd64 Build → Docker Hub → helm deploy"

  # 1. Select target cluster
  select_kubeconfig || return

  # 2. Build linux/amd64 images & push to Docker Hub (auto tag+1)
  docker_build_and_push || return

  # 3. Deploy via Helm using the newly pushed tag
  local values_file="$DASHBOARD_DIR/helm/values.yaml"
  local new_tag=$(grep -E '^\s+tag:\s+"[0-9]+"' "$values_file" | head -1 | sed -E 's/.*"([0-9]+)".*/\1/')
  info "Deploying tag $new_tag to Kyma cluster (namespace: kyma-dashboard)..."
  helm upgrade --install kyma-dashboard "$DASHBOARD_DIR/helm" \
    -n kyma-dashboard --create-namespace \
    --set backend.image.pullPolicy=Always \
    --set frontend.image.pullPolicy=Always \
    --kubeconfig "$KUBECONFIG" \
    && ok "✅ Full prod complete: built (linux/amd64) → pushed → deployed tag $new_tag" \
    || { err "Helm deploy failed"; return 1; }
}

docker_list_and_deploy() {
  local values_file="$DASHBOARD_DIR/helm/values.yaml"
  
  # 1. Select Kubeconfig first to ensure we know where we are deploying
  select_kubeconfig || return
  
  # 2. Fetch tags
  info "Fetching tags from Docker Hub (sriniv7654/kyma-dashboard-backend)..."
  local tags=($(curl -s "https://hub.docker.com/v2/repositories/sriniv7654/kyma-dashboard-backend/tags/?page_size=15" | grep -o '"name": *"[^"]*"' | cut -d'"' -f4 | grep -E '^[0-9]+$'))
  
  if [[ ${#tags[@]} -eq 0 ]]; then
    err "No numeric tags found in registry."
    return 1
  fi
  
  echo ""
  echo -e "  ${BOLD}Select tag to deploy:${NC}"
  for i in "${!tags[@]}"; do
    echo "  [$((i+1))] ${tags[$i]}"
  done
  echo "  [b] Back"
  echo ""
  read -rp "  Selection: " tchoice
  
  if [[ "$tchoice" == "b" ]]; then return; fi
  if [[ "$tchoice" -lt 1 || "$tchoice" -gt ${#tags[@]} ]]; then
    err "Invalid selection"
    return 1
  fi
  
  local selected_tag=${tags[$((tchoice-1))]}
  local current_tag=$(grep -E '^\s+tag:\s+"[0-9]+"' "$values_file" | head -1 | sed -E 's/.*"([0-9]+)".*/\1/')
  
  info "Selected tag: $selected_tag"
  sed -i '' "s/tag: \"$current_tag\"/tag: \"$selected_tag\"/g" "$values_file"
  ok "Updated $values_file with tag \"$selected_tag\""
  
  # 3. Handle Session Secret
  local current_secret=$(grep "SESSION_SECRET:" "$values_file" | awk '{print $2}' | tr -d '"')
  if [[ "$current_secret" == "change-me-in-production" || "$current_secret" == "a-very-long-secret-key-that-is-at-least-32-characters" ]]; then
    warn "A default or weak SESSION_SECRET is detected in values.yaml."
    read -rp "  Enter a new secret (or press Enter to skip): " new_secret
    if [[ -n "$new_secret" ]]; then
      sed -i '' "s/SESSION_SECRET: \".*\"/SESSION_SECRET: \"$new_secret\"/g" "$values_file"
      ok "Updated SESSION_SECRET in values.yaml"
    fi
  fi

  # 4. Final Deploy
  read -rp "  Deploy now to namespace 'kyma-dashboard'? (y/n): " deploy_confirm
  if [[ "$deploy_confirm" == "y" ]]; then
    info "Deploying to Kyma..."
    npm run deploy
    ok "Deployment command executed."
  fi
}

helm_push_oci() {
  info "Packaging Helm chart..."
  if helm package "$DASHBOARD_DIR/helm" --destination /tmp/; then
    local chart_file=$(ls -t /tmp/kyma-dashboard-*.tgz | head -1)
    local chart_version=$(grep "version:" "$DASHBOARD_DIR/helm/Chart.yaml" | cut -d' ' -f2)
    info "Pushing kyma-dashboard:$chart_version to OCI registry..."
    # Using oci://registry-1.docker.io/sriniv7654 as default
    if helm push "$chart_file" oci://registry-1.docker.io/sriniv7654; then
      ok "Helm chart pushed successfully"
    else
      err "Helm push failed. (Ensure you are logged in: helm registry login registry-1.docker.io)"
    fi
    rm "$chart_file"
  else
    err "Helm package failed"
  fi
}

docker_menu() {
  echo ""
  echo -e "  ${BOLD}Docker options:${NC}"
  echo "  [1] Start Docker-Dev   (Hot-reload, volumes)"
  echo "  [2] Start Docker-Prod  (Images, no-build)"
  echo "  [3] Stop Docker stack  (docker compose down)"
  echo "  [4] Build & Push       (Tag +1 to Docker Hub)"
  echo "  [5] View Docker logs   (docker compose logs -f)"
  echo "  [b] Back"
  echo ""
  read -rp "  Choice: " dchoice
  case "$dchoice" in
    1) 
      info "Starting Docker-Dev..."
      docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
      ok "Docker-Dev live → http://localhost:5173"
      ;;
    2)
      info "Starting Docker-Prod..."
      docker compose up -d
      ok "Docker-Prod live → http://localhost:3000"
      ;;
    3) docker compose down && ok "Stack stopped" ;;
    4) docker_build_and_push ;;
    5) docker compose logs -f ;;
    b|B) return ;;
  esac
}

# Ask user which cluster to target; sets KUBECONFIG env var for the caller
select_kubeconfig() {
  local TRAIL_KUBECONFIG="/Users/sr20536224wipro.com/Documents/Github-apple/srinivas/btp-terraform/generated/kubeconfig-token.yaml"
  echo ""
  echo -e "  ${BOLD}Select target cluster:${NC}"
  echo -e "  ${G}[1]${NC} Trial account  ($(basename "$TRAIL_KUBECONFIG"))"
  echo -e "  ${C}[2]${NC} Custom kubeconfig (enter path)"
  echo -e "  ${DIM}[b]${NC} Back"
  echo ""
  read -rp "  Cluster: " csel
  case "$csel" in
    1)
      if [[ ! -f "$TRAIL_KUBECONFIG" ]]; then
        err "Trial kubeconfig not found: $TRAIL_KUBECONFIG"
        return 1
      fi
      export KUBECONFIG="$TRAIL_KUBECONFIG"
      ok "Using trial kubeconfig"
      ;;
    2)
      read -rp "  Kubeconfig path: " custom_kc
      custom_kc="${custom_kc/#\~/$HOME}"   # expand ~ if present
      if [[ ! -f "$custom_kc" ]]; then
        err "File not found: $custom_kc"
        return 1
      fi
      export KUBECONFIG="$custom_kc"
      ok "Using kubeconfig: $custom_kc"
      ;;
    b|B) return 1 ;;
    *)
      err "Invalid selection"
      return 1
      ;;
  esac
  return 0
}

helm_menu() {
  echo ""
  echo -e "  ${BOLD}Kubernetes / Helm options:${NC}"
  echo "  [1] Deploy  (helm upgrade --install)"
  echo "  [2] Undeploy (helm uninstall)"
  echo "  [3] Status  (helm status)"
  echo "  [4] Lint chart"
  echo "  [5] Template preview"
  echo "  [6] Push Chart (OCI Registry)"
  echo "  [b] Back"
  echo ""
  read -rp "  Choice: " hchoice
  case "$hchoice" in
    1)
      select_kubeconfig || return
      helm upgrade --install kyma-dashboard "$DASHBOARD_DIR/helm" -n kyma-dashboard --create-namespace \
        && ok "Deployed successfully" || err "Deploy failed"
      ;;
    2)
      select_kubeconfig || return
      helm uninstall kyma-dashboard -n kyma-dashboard \
        && ok "Undeployed" || err "Undeploy failed"
      ;;
    3)
      select_kubeconfig || return
      helm status kyma-dashboard -n kyma-dashboard 2>/dev/null || warn "Not deployed"
      ;;
    4) cd "$DASHBOARD_DIR" && helm lint ./helm ;;
    5) cd "$DASHBOARD_DIR" && helm template kyma-dashboard ./helm | head -60 ;;
    6) cd "$DASHBOARD_DIR" && helm_push_oci ;;
    b|B) return ;;
  esac
}

test_apis() {
  echo ""
  info "Testing backend API endpoints..."
  local base="http://127.0.0.1:8100"
  local pass=0 fail=0
  for ep in "health" "api/cluster-status" "api/namespaces" "api/nodes" "api/namespace-overview?namespace=-all-" "api/helm-charts"; do
    result=$(curl -sf "${base}/${ep}" 2>/dev/null)
    if [ $? -eq 0 ] && [ -n "$result" ]; then
      ok "/${ep}"
      ((pass++))
    else
      err "/${ep} — failed or empty"
      ((fail++))
    fi
  done
  echo ""
  echo -e "  ${G}Passed: $pass${NC}  ${R}Failed: $fail${NC}"
}

open_browser() {
  if curl -sf "http://localhost:5173" >/dev/null 2>&1; then
    open "http://localhost:5173"
    ok "Opened http://localhost:5173"
  elif curl -sf "http://localhost:3000" >/dev/null 2>&1; then
    open "http://localhost:3000"
    ok "Opened http://localhost:3000"
  else
    warn "No server running. Start dev server first (option 1)"
  fi
}

validate_everything() {
  echo ""
  info "Running Pre-Push Validation..."
  typecheck
  build_prod
  ok "Validation complete. Ready for push."
}

# ── Main menu ─────────────────────────────────────────────────
print_banner() {
  clear
  echo ""
  echo -e "${BOLD}${B}╔══════════════════════════════════════════════════╗${NC}"
  echo -e "${BOLD}${B}║     BTP Kyma Manager — Dashboard Runner          ║${NC}"
  echo -e "${BOLD}${B}╚══════════════════════════════════════════════════╝${NC}"
  status_line
  echo -e "  ${BOLD}Development${NC}"
  echo -e "  ${G}[1]${NC} Local Test  — docker compose up (hot-reload, logs)"
  echo -e "  ${G}[2]${NC} Native Dev  — npm run dev (tsx + vite, no Docker)"
  echo ""
  echo -e "  ${BOLD}Production${NC}"
  echo -e "  ${M}[3]${NC} Build & Push   — linux/amd64 → Docker Hub (tag+1)"
  echo -e "  ${M}[4]${NC} Deploy         — select tag from registry → helm upgrade"
  echo -e "  ${M}[5]${NC} Full Prod Flow — Build + Push + Deploy in one step"
  echo ""
  echo -e "  ${BOLD}Operations${NC}"
  echo -e "  ${Y}[6]${NC} Validate  — TypeScript check + local build"
  echo -e "  ${Y}[7]${NC} Stop All  — native servers + compose down"
  echo -e "  ${C}[d]${NC} Docker menu   ${C}[k]${NC} Helm menu"
  echo ""
  echo -e "  ${DIM}[l]${NC} View Logs    ${DIM}[q]${NC} Quit"
  echo ""
}

# Trap Ctrl+C — only active at menu level, sub-operations restore default
trap cleanup_on_quit INT TERM HUP

while true; do
  # Restore exit trap at top of each menu loop
  trap cleanup_on_quit INT TERM HUP
  print_banner
  read -rp "  Select option: " choice
  # During sub-operations, Ctrl+C just cancels the op and returns to menu
  trap 'echo ""; warn "Cancelled — returning to menu..."' INT
  case "$choice" in
    1) start_docker_dev ;;
    2) start_backend; start_frontend; sleep 1; open "http://localhost:5173" 2>/dev/null ;;
    3) docker_build_and_push ;;
    4) deploy_helm_only ;;
    5) prod_full_flow ;;
    6) validate_everything ;;
    7) stop_all; docker compose -f docker-compose.yml -f docker-compose.dev.yml down 2>/dev/null; docker compose down 2>/dev/null; STARTED_BACKEND_PID=""; STARTED_FRONTEND_PID="" ;;
    d|D) docker_menu ;;
    k|K) helm_menu ;;
    l|L) show_logs ;;
    q|Q) cleanup_on_quit ;;
    *) warn "Invalid option" ;;
  esac
  echo ""
  read -rp "  Press Enter to continue..." _
done
