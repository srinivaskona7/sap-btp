.PHONY: dev build docker-build docker-push docker-up docker-down deploy undeploy install

# ── Development ───────────────────────────────────────────────
install:
	npm install -w backend && npm install -w frontend

dev:
	npm run dev

dev-backend:
	npm run dev:backend

dev-frontend:
	npm run dev:frontend

build:
	npm run build

# ── Docker ────────────────────────────────────────────────────
docker-build:
	npm run docker:build

docker-push:
	npm run docker:push

docker-up:
	docker compose up -d

docker-down:
	docker compose down

docker-logs:
	docker compose logs -f

docker-restart:
	docker compose restart

# ── Kubernetes / Helm ─────────────────────────────────────────
# First create the kubeconfig secret:
# kubectl create secret generic kyma-kubeconfig \
#   --from-file=config=../generated/kubeconfig-token.yaml \
#   -n kyma-manager --dry-run=client -o yaml | kubectl apply -f -
kubeconfig-secret:
	kubectl create namespace kyma-manager --dry-run=client -o yaml | kubectl apply -f -
	kubectl create secret generic kyma-kubeconfig \
	  --from-file=config=../generated/kubeconfig-token.yaml \
	  -n kyma-manager --dry-run=client -o yaml | kubectl apply -f -

deploy: kubeconfig-secret
	npm run deploy

undeploy:
	npm run undeploy

helm-lint:
	npm run helm:lint

helm-template:
	npm run helm:template

# ── Observability stack (optional) ───────────────────────────
observability-up:
	docker compose --profile observability up -d

observability-down:
	docker compose --profile observability down
