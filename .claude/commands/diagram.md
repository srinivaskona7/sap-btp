Generate architecture diagrams for this project.

Steps:
1. Read key source files to understand system architecture
2. Generate a mermaid flowchart showing components and data flow
3. Generate an ASCII architecture overview (≤80 chars wide) for terminal use
4. Generate a sequence diagram for the main user flow
5. Save diagrams to docs/architecture.md
6. Output the mermaid diagrams in this response so user can see them immediately

Use this mermaid format for the main architecture:
```mermaid
flowchart LR
  subgraph Frontend[Frontend :5173/3000]
    Browser[Browser\nReact+Vite]
  end
  subgraph Backend[Backend :8001]
    API[Fastify API]
    kubectl[kubectl subprocess]
  end
  subgraph Infra[Infrastructure]
    K8s[(K8s Cluster)]
    Docker[Docker/Helm]
  end
  Browser -->|HTTP /api/*| API
  API --> kubectl
  kubectl -->|KUBECONFIG| K8s
```
