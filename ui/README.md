# UI Templates

This folder contains the HTML templates served by the BTP Kyma Manager web server.

## Files

| File | Description |
|------|-------------|
| `login.html` | Authentication page — SSO, credentials, and CLI login methods |
| `dashboard.html` | Main dashboard — terminal, cluster status, Kubernetes explorer, pods management |

## How it works

The Python web server (`scripts/web_server.py`) loads these templates at startup and serves them:
- `/` → `login.html`
- `/dashboard` → `dashboard.html`

Templates use Tailwind CSS (CDN) and Font Awesome (CDN) — no build step needed.
