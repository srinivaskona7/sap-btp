KUBECONFIG  ?= $(shell echo "$$KUBECONFIG")
NAMESPACE   := ci-system
DOCKERHUB_USER  := sriniv7654
DOCKERHUB_TOKEN := $(if $(DOCKERHUB_TOKEN),$(DOCKERHUB_TOKEN),$(error Set DOCKERHUB_TOKEN env var))

.PHONY: setup dockerhub-secret apply trigger status logs clean-jobs

# ── Full setup (run once) ────────────────────────────────────────────────────
setup: apply dockerhub-secret
	@echo ""
	@echo "✅ CI pipeline deployed to namespace: $(NAMESPACE)"
	@echo "   • Git poller runs every 5 minutes"
	@echo "   • Run 'make status' to check state"
	@echo "   • Run 'make trigger' to force a build now"

# ── Apply all manifests ───────────────────────────────────────────────────────
apply:
	kubectl apply -f 00-namespace.yaml
	kubectl apply -f 02-rbac.yaml
	kubectl apply -f 03-build-config.yaml
	kubectl apply -f 04-git-poller.yaml
	@echo "✅ Manifests applied"

# ── Create Docker Hub secret from credentials ─────────────────────────────────
# Usage: DOCKERHUB_TOKEN=<token> make dockerhub-secret
dockerhub-secret:
	@echo "==> Creating Docker Hub secret..."
	@AUTH_B64=$$(echo -n "$(DOCKERHUB_USER):$(DOCKERHUB_TOKEN)" | base64); \
	DOCKER_CONFIG=$$(printf '{"auths":{"https://index.docker.io/v1/":{"username":"$(DOCKERHUB_USER)","password":"$(DOCKERHUB_TOKEN)","auth":"%s"}}}' "$$AUTH_B64"); \
	kubectl create secret generic dockerhub-config \
	  --namespace=$(NAMESPACE) \
	  --type=kubernetes.io/dockerconfigjson \
	  --from-literal=.dockerconfigjson="$$DOCKER_CONFIG" \
	  --dry-run=client -o yaml | kubectl apply -f -
	@echo "✅ Docker Hub secret updated"

# ── Force immediate build (ignores SHA check) ─────────────────────────────────
trigger:
	@echo "==> Triggering manual build..."
	kubectl delete job build-manual-trigger -n $(NAMESPACE) --ignore-not-found
	@sleep 2
	kubectl apply -f 05-manual-trigger-job.yaml
	@echo "✅ Manual build job created — watch with: make logs"

# ── Reset last-built-sha to force next poll to rebuild ───────────────────────
force-rebuild:
	kubectl patch configmap build-config -n $(NAMESPACE) \
	  --type merge -p '{"data":{"last-built-sha":"none"}}'
	@echo "✅ SHA reset — next git-poller run will trigger a build"

# ── Status overview ───────────────────────────────────────────────────────────
status:
	@echo "\n── ConfigMap state ──────────────────────────────────────"
	@kubectl get configmap build-config -n $(NAMESPACE) \
	  -o jsonpath='{"\nLast built SHA : "}{.data.last-built-sha}{"\nLast build time: "}{.data.last-build-time}{"\nGit repo       : "}{.data.GIT_REPO}{"\nGit branch     : "}{.data.GIT_BRANCH}{"\n"}'
	@echo "\n── Active Jobs ───────────────────────────────────────────"
	@kubectl get jobs -n $(NAMESPACE) --sort-by=.metadata.creationTimestamp 2>/dev/null || true
	@echo "\n── Recent Pods ───────────────────────────────────────────"
	@kubectl get pods -n $(NAMESPACE) --sort-by=.metadata.creationTimestamp 2>/dev/null || true
	@echo "\n── CronJob ───────────────────────────────────────────────"
	@kubectl get cronjob git-poller -n $(NAMESPACE) 2>/dev/null || true

# ── Stream logs from latest build ────────────────────────────────────────────
logs:
	@LATEST_POD=$$(kubectl get pods -n $(NAMESPACE) \
	  -l app=kaniko-build \
	  --sort-by=.metadata.creationTimestamp \
	  -o jsonpath='{.items[-1].metadata.name}' 2>/dev/null); \
	if [ -z "$$LATEST_POD" ]; then \
	  echo "No build pods found"; \
	else \
	  echo "==> Streaming logs for: $$LATEST_POD"; \
	  kubectl logs -n $(NAMESPACE) $$LATEST_POD --all-containers -f; \
	fi

# ── Watch all build pod logs ─────────────────────────────────────────────────
logs-all:
	kubectl logs -n $(NAMESPACE) -l app=kaniko-build --all-containers --prefix -f 2>/dev/null || true

# ── Clean completed/failed jobs older than 1h ────────────────────────────────
clean-jobs:
	kubectl delete jobs -n $(NAMESPACE) \
	  -l app=kaniko-build \
	  --field-selector=status.conditions[0].type=Complete \
	  --ignore-not-found 2>/dev/null || true
	@echo "✅ Completed jobs cleaned"

# ── Teardown ──────────────────────────────────────────────────────────────────
teardown:
	kubectl delete namespace $(NAMESPACE) --ignore-not-found
	@echo "✅ $(NAMESPACE) namespace deleted"
