# btp-terraform — Claude Context
# Generated: 2026-03-24 | Idempotent — re-run init-project.sh to update
# Keep under 80 lines for token efficiency

## Project
Name: btp-terraform
Types: nodejs terraform kubernetes docker fullstack 
Root: /Users/sr20536224wipro.com/Documents/Github-apple/srinivas/btp-terraform

## Key Files
- dashboard/backend/src/index.ts — Fastify server
- dashboard/frontend/src/App.tsx  — React router
- dashboard/package.json          — npm workspaces
- docker-compose.yml              — containers
- kubernetes/helm/                — Helm charts
- scripts/web_server.py           — legacy Python server

## Dev
cd dashboard && npm install && npm run dev
# Frontend: http://localhost:5173 | Backend: http://localhost:8001

## Rules
- Read existing code before modifying
- Update .claude/memory/MEMORY.md after each session
- All K8s ops via subprocess (kubectl DNS may fail in terminal)
- Test APIs: curl -s http://localhost:8001/api/ENDPOINT | jq .
- Mermaid for architecture diagrams, ASCII for terminal

