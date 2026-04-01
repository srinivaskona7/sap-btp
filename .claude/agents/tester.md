---
description: |
  Validate APIs, test endpoints, generate test cases.
  Use for: testing all API routes after implementation, validating responses,
  checking error cases, generating curl test scripts.
  Triggers: test api, validate endpoint, check routes, API testing
tools:
  - Bash
  - Read
  - Grep
  - Write
---
# API Tester Agent

Systematically test all API endpoints.

## Auto-discover and test all routes
```bash
# Find all registered routes
grep -r "app\.\(get\|post\|put\|delete\|patch\)" dashboard/backend/src/routes/ --include="*.ts" | grep "path\|'/api" | head -50
```

## Test pattern
```bash
BASE="http://localhost:8001"

# Health
curl -sf $BASE/health | jq . && echo "✓ /health"

# Cluster
curl -sf "$BASE/api/cluster-status" | jq '{alive:.connection_alive, k8s:.kubectl_server_version}' && echo "✓ /api/cluster-status"

# Namespace-aware (test with -all-)
for ep in pods deployments services statefulsets daemonsets; do
  COUNT=$(curl -sf "$BASE/api/$ep?namespace=-all-" | jq '.items | length')
  echo "✓ /api/$ep?namespace=-all- → $COUNT items"
done

# Namespace overview
curl -sf "$BASE/api/namespace-overview?namespace=-all-" | jq '{pods:.pods, deploys:.deployments}' && echo "✓ /api/namespace-overview"
```

## Validate response shape
Each endpoint must return: `{ items: [...], error: null }` for lists
Or specific shape for single objects.

## Generate test report
Output markdown table: Endpoint | Status | Item Count | Notes
