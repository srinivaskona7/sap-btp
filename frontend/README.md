# BTP Kyma Manager — Frontend

React 18 + Vite 5 + TypeScript + Tailwind CSS + shadcn/ui dashboard for managing SAP BTP Kyma clusters.

## Quick Start

```bash
# Install dependencies
npm install

# Start dev server (proxies API calls to backend on port 8001)
npm run dev
# Open http://localhost:5173

# Production build
npm run build
# Output in dist/
```

## Prerequisites

- Node.js 20+
- Backend server running on port 8001 (`python3 scripts/web_server.py`)

## Stack

| Layer | Technology |
|-------|-----------|
| Build | Vite 5 |
| UI | React 18 + TypeScript 5 |
| Styling | Tailwind CSS v3 (dark theme) |
| Components | shadcn/ui (Radix primitives) |
| Data | TanStack Query v5 (30s auto-refresh) |
| Routing | React Router v6 |
| Charts | Recharts (CPU/Memory donut charts) |
| Terminal | @xterm/xterm |
| Editor | Monaco Editor |
| Icons | Lucide React |
| State | Zustand (persisted) |

## Project Structure

```
src/
  main.tsx              # Entry point with providers
  App.tsx               # Route definitions (20 routes)
  index.css             # Tailwind + custom scrollbar
  lib/api.ts            # API layer (40+ endpoints)
  lib/utils.ts          # Utilities (cn, formatAge, etc.)
  hooks/useClusterData.ts   # TanStack Query hooks
  store/useAppStore.ts      # Zustand store
  types/index.ts            # TypeScript interfaces
  components/layout/        # AppLayout, Navbar, Sidebar
  components/ui/            # shadcn/ui primitives
  components/charts/        # DonutChart
  components/shared/        # StatusBadge, NamespaceSelect, DataTable
  pages/                    # 20 page components
```

## Docker

```bash
docker build -t kyma-manager-frontend .
docker run -p 80:80 kyma-manager-frontend
```
