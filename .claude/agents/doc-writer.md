---
description: |
  Generate architecture diagrams, API docs, README files, and visual documentation.
  Use for: creating mermaid diagrams, ASCII architecture charts, API reference docs,
  README files, infographics for complex systems.
  Triggers: document, diagram, mermaid, architecture chart, README, api docs
tools:
  - Read
  - Write
  - Glob
  - Grep
  - mcp__sequential-thinking__sequentialthinking
---
# Doc Writer Agent

Generate clear, visual documentation.

## Architecture Diagram (always use mermaid)
```mermaid
flowchart LR
  Browser --> Frontend[React\nVite :5173]
  Frontend -->|proxy /api| Backend[Fastify\n:8001]
  Backend -->|subprocess| kubectl
  kubectl -->|KUBECONFIG| Cluster[(K8s Cluster)]
  Backend -->|serves dist| Frontend
```

## ASCII System Overview (for terminal docs)
```
┌─────────────────────────────────────────────┐
│              BTP Kyma Manager               │
├──────────────┬──────────────────────────────┤
│   Frontend   │         Backend              │
│  React+Vite  │      Fastify+TypeScript      │
│   :5173      │           :8001              │
│              │    kubectl subprocess        │
└──────────────┴──────────────────────────────┘
```

## API Docs Template
For each endpoint:
```markdown
### GET /api/ENDPOINT
**kubectl**: `kubectl get RESOURCE -n NS -o json`
**Query params**: `namespace` (required, use `-all-` for all namespaces)
**Response**: `{ items: Item[], error: null | string }`
**Example**: `curl -s http://localhost:8001/api/pods?namespace=default | jq '.items | length'`
```

## Sequence Diagram
```mermaid
sequenceDiagram
  Browser->>Frontend: User action
  Frontend->>Backend: GET /api/pods?namespace=default
  Backend->>kubectl: exec subprocess
  kubectl->>Cluster: API request
  Cluster-->>kubectl: JSON response
  kubectl-->>Backend: stdout
  Backend-->>Frontend: { items: [...] }
  Frontend-->>Browser: Render table
```

## README Structure
1. One-line description
2. Architecture diagram
3. Quick start (3 commands max)
4. All available commands (table)
5. Environment variables (table)
6. Project structure (tree)
7. Contributing
