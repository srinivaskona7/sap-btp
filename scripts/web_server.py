#!/usr/bin/env python3
import http.server
import socketserver
import subprocess
import os
import json
import urllib.parse
import sys
import webbrowser
import threading
import time
import tempfile
import re as _re
from datetime import datetime, timezone
import shutil

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


def _load_template(name):
    """Load HTML template from ui/ directory."""
    tmpl_path = os.path.join(PROJECT_ROOT, "ui", name)
    with open(tmpl_path, "r", encoding="utf-8") as f:
        return f.read()

# Lazy-load templates (loaded once on first access)
_LOGIN_PAGE_CACHE = None
_HTML_PAGE_CACHE = None

def get_login_page():
    global _LOGIN_PAGE_CACHE
    if _LOGIN_PAGE_CACHE is None:
        _LOGIN_PAGE_CACHE = _load_template("login.html")
    return _LOGIN_PAGE_CACHE

def get_dashboard_page():
    """Always load fresh from disk so UI changes appear without server restart."""
    return _load_template("dashboard.html")

PORT = 8001
GEN_DIR = os.path.join(PROJECT_ROOT, "generated")
TF_DIR  = os.path.join(PROJECT_ROOT, "terraform")
CLUSTERS_DIR = os.path.expanduser("~/Documents/clusters")
# Primary kubeconfig: ~/Documents/clusters/trail/kubeconfig-token.yaml
TOKEN_KUBECONFIG = os.path.join(CLUSTERS_DIR, "trail", "kubeconfig-token.yaml")
# Legacy fallbacks (generated/ dir)
_GEN_TOKEN_KUBECONFIG = os.path.join(GEN_DIR, "kubeconfig-token.yaml")
OIDC_KUBECONFIG  = os.path.join(GEN_DIR, "kubeconfig.yaml")
OIDC_KUBECONFIG2 = os.path.join(GEN_DIR, "kubeconfig.oidc.yaml")

# ── Resolve btp CLI path ──────────────────────────────────────────────────────
# subprocess doesn't inherit the interactive shell PATH (e.g. ~/bin is missing).
# Search shutil.which with an expanded PATH, then fall back to known locations.
def _find_btp() -> str:
    _extra = [
        os.path.expanduser("~/bin"),
        os.path.expanduser("~/.local/bin"),
        "/usr/local/bin",
        "/opt/homebrew/bin",
        "/usr/bin",
    ]
    _path = os.environ.get("PATH", "") + os.pathsep + os.pathsep.join(_extra)
    found = shutil.which("btp", path=_path)
    if found:
        return found
    # Hard fallback — check each extra dir directly
    for d in _extra:
        candidate = os.path.join(d, "btp")
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return "btp"   # last resort: hope it's on PATH at call time

BTP_CMD = _find_btp()

_AUTH = {"authenticated": False, "username": None, "token": None}
_BTP_AUTH = {"authenticated": False, "user": None, "global_account": None, "subaccount": None, "last_check": 0}

def update_btp_status_background():
    """Background task to poll BTP authentication status periodically.
    Uses the same check as manage.sh ensure_btp_auth — 'btp --info' always
    exits 0 even when not authenticated, so we use 'list accounts/subaccount'
    which returns non-zero when the session is invalid."""
    global _BTP_AUTH
    import subprocess
    import time
    while True:
        try:
            res = subprocess.run(
                [BTP_CMD, "--format", "json", "list", "accounts/subaccount"],
                capture_output=True, text=True, check=False, timeout=15
            )
            now = time.time()
            if res.returncode == 0:
                _BTP_AUTH = {"authenticated": True, "user": "Active Session", "last_check": now}
            else:
                _BTP_AUTH = {"authenticated": False, "last_check": now}
        except Exception:
            _BTP_AUTH = {"authenticated": False, "last_check": time.time()}
        time.sleep(30)

# Start background poller thread
import threading
threading.Thread(target=update_btp_status_background, daemon=True).start()
# Default to ~/Documents/clusters/trail/kubeconfig-token.yaml if it exists,
# then fall back to generated/ dir. Can be overridden via POST /api/set-kubeconfig.
_ACTIVE_KUBECONFIG = (
    TOKEN_KUBECONFIG if os.path.isfile(TOKEN_KUBECONFIG)
    else _GEN_TOKEN_KUBECONFIG if os.path.isfile(_GEN_TOKEN_KUBECONFIG)
    else None
)


def _calc_age(timestamp_str):
    """Convert an ISO timestamp to a human-readable age string."""
    if not timestamp_str:
        return ""
    try:
        ct = datetime.fromisoformat(timestamp_str.replace("Z", "+00:00"))
        delta = datetime.now(timezone.utc) - ct
        secs = int(delta.total_seconds())
        if secs < 3600:
            return f"{secs // 60}m"
        elif secs < 86400:
            return f"{secs // 3600}h"
        else:
            return f"{secs // 86400}d"
    except Exception:
        return ""


def _get_kubectl_env():
    """Return (env_dict, kubeconfig_path_or_None) for kubectl calls."""
    env = os.environ.copy()
    # Ensure SAP/Kyma endpoints bypass the corporate proxy
    _bypass = "localhost,127.0.0.1,::1,*.kyma.ondemand.com,*.hana.ondemand.com,*.sap.com,*.btp.cloud.sap,accounts.sap.com"
    for _k in ("NO_PROXY", "no_proxy"):
        existing = env.get(_k, "")
        if _bypass not in existing:
            env[_k] = (_bypass + "," + existing).strip(",") if existing else _bypass
    kc = (_ACTIVE_KUBECONFIG if _ACTIVE_KUBECONFIG and os.path.isfile(_ACTIVE_KUBECONFIG)
          else TOKEN_KUBECONFIG if os.path.isfile(TOKEN_KUBECONFIG)
          else _GEN_TOKEN_KUBECONFIG if os.path.isfile(_GEN_TOKEN_KUBECONFIG)
          else OIDC_KUBECONFIG if os.path.isfile(OIDC_KUBECONFIG)
          else OIDC_KUBECONFIG2 if os.path.isfile(OIDC_KUBECONFIG2)
          else None)
    if kc:
        env["KUBECONFIG"] = kc
    return env, kc


# ---------------------------------------------------------------------------
# Health data helper — reads terraform.tfstate directly (no subprocess)
# ---------------------------------------------------------------------------
def get_health_data():
    import re as _re
    tfstate = os.path.join(TF_DIR, "terraform.tfstate")
    data = {
        "state": "UNKNOWN", "name": "N/A", "plan": "N/A",
        "region": "N/A", "dashboard": "N/A",
        "created_date": None, "expiry_msg": None, "days_left": None,
        "kubeconfig_type": None, "kubeconfig_path": None,
        "api_server": None,
        "modules": [],          # list of {name, channel} actually provisioned
        "modules_configured": [], # list from variables.tf default (desired)
    }
    if not os.path.isfile(tfstate):
        return data
    try:
        with open(tfstate) as f:
            state = json.load(f)
        for res in state.get("resources", []):
            if res.get("type") == "btp_subaccount_environment_instance":
                attr = res["instances"][0]["attributes"]
                data["state"]        = attr.get("state", "UNKNOWN")
                data["name"]         = attr.get("name", "N/A")
                data["plan"]         = attr.get("plan_name", "N/A")
                data["created_date"] = attr.get("created_date")
                data["dashboard"]    = attr.get("dashboard_url", "N/A")
                labels_raw = attr.get("labels", "{}")
                try:
                    labels = json.loads(labels_raw)
                    expiry = labels.get("Trial account expiration details", "")
                    if expiry:
                        data["expiry_msg"] = expiry
                        m = _re.search(r'(\d+)', expiry)
                        if m:
                            data["days_left"] = int(m.group(1))
                    data["api_server"] = labels.get("APIServerURL")
                except Exception:
                    pass
                # Extract modules that were actually sent to BTP during provisioning
                params_raw = attr.get("parameters", "{}")
                try:
                    params = json.loads(params_raw)
                    mod_list = params.get("modules", {}).get("list", [])
                    data["modules"] = [
                        {"name": m.get("name", ""), "channel": m.get("channel", "regular")}
                        for m in mod_list
                    ]
                except Exception:
                    pass
            if res.get("type") == "btp_subaccount":
                attr = res["instances"][0]["attributes"]
                data["region"] = attr.get("region", "N/A")
    except Exception:
        pass

    # Desired modules from config/terraform.tfvars (what will be applied next)
    tfvars_path = os.path.join(PROJECT_ROOT, "config", "terraform.tfvars")
    if os.path.isfile(tfvars_path):
        try:
            with open(tfvars_path) as f:
                content = f.read()
            # Strip comment lines so commented-out modules don't appear as configured
            active_lines = [l for l in content.splitlines() if not _re.match(r'\s*#', l)]
            active = '\n'.join(active_lines)
            names = _re.findall(r'name\s*=\s*"([^"]+)"', active)
            channels = _re.findall(r'channel\s*=\s*"([^"]+)"', active)
            configured = []
            for i, n in enumerate(names):
                configured.append({"name": n, "channel": channels[i] if i < len(channels) else "regular"})
            if configured:
                data["modules_configured"] = configured
        except Exception:
            pass

    # Kubeconfig presence
    if os.path.isfile(TOKEN_KUBECONFIG):
        data["kubeconfig_type"] = "token"
        data["kubeconfig_path"] = TOKEN_KUBECONFIG
    elif os.path.isfile(OIDC_KUBECONFIG):
        data["kubeconfig_type"] = "oidc"
        data["kubeconfig_path"] = OIDC_KUBECONFIG
    elif os.path.isfile(OIDC_KUBECONFIG2):
        data["kubeconfig_type"] = "oidc"
        data["kubeconfig_path"] = OIDC_KUBECONFIG2

    # Cluster age in days
    if data["created_date"]:
        try:
            from datetime import datetime, timezone, timedelta
            dt = datetime.fromisoformat(data["created_date"].replace("Z", "+00:00"))
            now = datetime.now(timezone.utc)
            data["age_days"] = (now - dt).days
        except Exception:
            data["age_days"] = None

    # Compute exact expiry date from days_left
    if data.get("days_left") is not None:
        try:
            from datetime import datetime, timezone, timedelta
            expiry_dt = datetime.now(timezone.utc) + timedelta(days=data["days_left"])
            data["expiry_date"]     = expiry_dt.strftime("%d %b %Y")
            data["expiry_datetime"] = expiry_dt.strftime("%d %b %Y · %H:%M UTC")
            data["expiry_iso"]      = expiry_dt.isoformat()
        except Exception:
            data["expiry_date"] = data["expiry_datetime"] = data["expiry_iso"] = None
    else:
        data["expiry_date"] = data["expiry_datetime"] = data["expiry_iso"] = None

    return data


def get_btp_status(force=False):
    """Returns the cached BTP status immediately."""
    return _BTP_AUTH

# ---------------------------------------------------------------------------
# LOGIN PAGE
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# HTML PAGE
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Request Handler
# ---------------------------------------------------------------------------
class RequestHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def handle(self):
        try:
            super().handle()
        except ConnectionError:
            pass

    def do_GET(self):
        parsed_path = urllib.parse.urlparse(self.path)

        # ── Root: Serve the new index.html ───────────────────────────────
        if parsed_path.path == "/":
            file_path = os.path.join(PROJECT_ROOT, "ui", "index.html")
            if os.path.isfile(file_path):
                try:
                    with open(file_path, "rb") as f:
                        content = f.read()
                    self.send_response(200)
                    self.send_header("Content-type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(content)))
                    self.send_header("Cache-Control", "no-cache")
                    self.end_headers()
                    self.wfile.write(content)
                except Exception as e:
                    self.send_response(500)
                    self.end_headers()
                    self.wfile.write(f"Error reading index.html: {e}".encode())
            else:
                # Fallback to old login page if index.html doesn't exist
                self.send_response(200)
                self.send_header("Content-type", "text/html; charset=utf-8")
                login_body = get_login_page().encode("utf-8")
                self.send_header("Content-Length", str(len(login_body)))
                self.end_headers()
                self.wfile.write(login_body)

        # ── Static file serving ────────────────────────────────────────────
        elif parsed_path.path.startswith(("/css/", "/js/")):
            file_path = None
            content_type = "text/plain"

            if parsed_path.path.startswith("/css/"):
                file_path = os.path.join(PROJECT_ROOT, "ui", parsed_path.path[1:])  # Remove leading /
                content_type = "text/css; charset=utf-8"
            elif parsed_path.path.startswith("/js/"):
                file_path = os.path.join(PROJECT_ROOT, "ui", parsed_path.path[1:])  # Remove leading /
                content_type = "application/javascript; charset=utf-8"

            if file_path and os.path.isfile(file_path):
                try:
                    with open(file_path, "rb") as f:
                        content = f.read()
                    self.send_response(200)
                    self.send_header("Content-type", content_type)
                    self.send_header("Content-Length", str(len(content)))
                    self.send_header("Cache-Control", "no-cache")
                    self.end_headers()
                    self.wfile.write(content)
                except Exception as e:
                    self.send_response(500)
                    self.end_headers()
                    self.wfile.write(f"Error reading file: {e}".encode())
            else:
                self.send_response(404)
                self.end_headers()
                self.wfile.write(b"File not found")

        # ── Dashboard: Gated main interface ────────────────────────────────
        elif parsed_path.path == "/dashboard":
            btp = get_btp_status()
            session_auth = _AUTH.get("authenticated", False)
            
            if btp.get("authenticated") or session_auth:
                body = get_dashboard_page().encode("utf-8")
                self.send_response(200)
                self.send_header("Content-type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                # Redirect to login if not authenticated
                self.send_response(302)
                self.send_header("Location", "/")
                self.end_headers()

        # ── /health: JSON cluster health from tfstate ──────────────────────
        elif parsed_path.path == "/health":
            data = get_health_data()
            body = json.dumps(data).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /kubeconfig: serve kubeconfig YAML for download ────────────────
        elif parsed_path.path == "/kubeconfig":
            kc_file = None
            if os.path.isfile(TOKEN_KUBECONFIG):
                kc_file = TOKEN_KUBECONFIG
            elif os.path.isfile(OIDC_KUBECONFIG):
                kc_file = OIDC_KUBECONFIG
            elif os.path.isfile(OIDC_KUBECONFIG2):
                kc_file = OIDC_KUBECONFIG2

            if kc_file:
                with open(kc_file, "rb") as f:
                    content = f.read()
                self.send_response(200)
                self.send_header("Content-type", "application/x-yaml; charset=utf-8")
                self.send_header("Content-Disposition", 'attachment; filename="kubeconfig.yaml"')
                self.send_header("Content-Length", str(len(content)))
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                self.wfile.write(content)
            else:
                msg = b"No kubeconfig found. Run 'D/L Kubeconfig' or 'download-config' first."
                self.send_response(404)
                self.send_header("Content-type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(msg)))
                self.end_headers()
                self.wfile.write(msg)

        # ── /run: stream command output ────────────────────────────────────
        elif parsed_path.path == "/run":
            query  = urllib.parse.parse_qs(parsed_path.query)
            action = query.get("action", [""])[0]
            arg    = query.get("arg",    [""])[0]

            self.send_response(200)
            self.send_header("Content-type", "text/plain; charset=utf-8")
            self.send_header("Transfer-Encoding", "chunked")
            self.send_header("Connection", "close")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()

            def send_chunk(text: bytes):
                try:
                    hex_len = hex(len(text))[2:]
                    self.wfile.write((hex_len + "\r\n").encode())
                    self.wfile.write(text)
                    self.wfile.write(b"\r\n")
                    self.wfile.flush()
                except Exception:
                    pass

            manage_sh = os.path.join(PROJECT_ROOT, "manage.sh")

            if action == "k8s" and arg:
                safe_arg = arg.replace("'", "'\\''").strip()
                import re as _re_k8s
                raw_kubectl = False
                raw_helm = False

                if safe_arg.startswith("kubectl "):
                    raw_kubectl = True
                    raw_cmd = safe_arg
                elif _re_k8s.match(r'^(get|describe|delete|logs|exec|apply|top|rollout|scale|create)\b', safe_arg):
                    raw_kubectl = True
                    raw_cmd = "kubectl " + safe_arg
                elif _re_k8s.match(r'^helm\b', safe_arg) or _re_k8s.search(r'&&\s*helm\b', safe_arg):
                    # Raw helm command or compound command containing helm — run directly
                    raw_helm = True
                    raw_cmd = safe_arg

                if raw_kubectl or raw_helm:
                    bash_eval = f'echo -e "\\033[36m→ {raw_cmd}\\033[0m\\n"; {raw_cmd}'
                    command_to_run = ["bash", "-c", bash_eval]
                else:
                    # Natural language → translate_prompt
                    bash_eval = (
                        f"source {manage_sh} 2>/dev/null; "
                        f"cmd=$(translate_prompt '{safe_arg}'); "
                        "if [ -z \"$cmd\" ] || [[ \"$cmd\" == \"#\"* ]]; then "
                        "echo \"\\033[33m❓ Could not map to a command. Try rephrasing or use: helm <cmd> / kubectl <cmd>.\\033[0m\"; "
                        "else echo -e \"\\033[36m→ $cmd\\033[0m\\n\"; eval \"$cmd\"; fi"
                    )
                    command_to_run = ["bash", "-c", bash_eval]
            else:
                cmd = [manage_sh]
                if action:
                    cmd.append(action)
                command_to_run = cmd

            try:
                env = os.environ.copy()
                env.update({
                    "TERM": "xterm-color",
                    "FORCE_COLOR": "1",
                    "TF_FORCE_COLOR": "1",
                    "WEBUI_MODE": "1",
                })
                # Pass active kubeconfig so kubectl commands inside manage.sh find the cluster
                _, kc = _get_kubectl_env()
                if kc:
                    env["KUBECONFIG"] = kc
                process = subprocess.Popen(
                    command_to_run,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    bufsize=1,
                    env=env,
                    cwd=PROJECT_ROOT,
                )
                for line in iter(process.stdout.readline, ""):
                    send_chunk(line.encode("utf-8"))
                process.stdout.close()
                process.wait()
                self.wfile.write(b"0\r\n\r\n")
            except Exception as e:
                err = f"\n\033[0;31m[Server Error] {e}\033[0m\n".encode("utf-8")
                send_chunk(err)
                try:
                    self.wfile.write(b"0\r\n\r\n")
                except Exception:
                    pass

        # ── /api/execute: Execute manage.sh commands ─────────────────────
        elif parsed_path.path == "/api/execute":
            if self.command == "POST":
                try:
                    content_length = int(self.headers.get('Content-Length', 0))
                    post_data = self.rfile.read(content_length)
                    data = json.loads(post_data.decode('utf-8'))
                    command = data.get('command', '')

                    # Execute the command
                    manage_sh = os.path.join(PROJECT_ROOT, "manage.sh")
                    env = os.environ.copy()
                    env.update({
                        "TERM": "xterm-color",
                        "FORCE_COLOR": "1",
                        "TF_FORCE_COLOR": "1",
                        "WEBUI_MODE": "1",
                    })

                    # Pass active kubeconfig
                    _, kc = _get_kubectl_env()
                    if kc:
                        env["KUBECONFIG"] = kc

                    process = subprocess.run(
                        [manage_sh, command],
                        capture_output=True,
                        text=True,
                        env=env,
                        cwd=PROJECT_ROOT,
                        timeout=300  # 5 minute timeout
                    )

                    result = {
                        "success": process.returncode == 0,
                        "output": process.stdout,
                        "error": process.stderr if process.returncode != 0 else None
                    }

                    body = json.dumps(result).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)

                except subprocess.TimeoutExpired:
                    result = {"success": False, "error": "Command timed out after 5 minutes"}
                    body = json.dumps(result).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                except Exception as e:
                    result = {"success": False, "error": str(e)}
                    body = json.dumps(result).encode("utf-8")
                    self.send_response(500)
                    self.send_header("Content-type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
            else:
                self.send_response(405)
                self.end_headers()
                self.wfile.write(b"Method not allowed")

        # ── /api/k8s-status: Kubernetes connection status ─────────────────
        elif parsed_path.path == "/api/k8s-status":
            env, kc = _get_kubectl_env()
            connected = False

            if kc:
                try:
                    result = subprocess.run(
                        ["kubectl", "version", "--request-timeout=5s"],
                        capture_output=True, text=True, env=env, timeout=10
                    )
                    connected = result.returncode == 0
                except Exception:
                    pass

            data = {"connected": connected}
            body = json.dumps(data).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/download/kubeconfig: Download kubeconfig ────────────────
        elif parsed_path.path == "/api/download/kubeconfig":
            kc_file = None
            if os.path.isfile(TOKEN_KUBECONFIG):
                kc_file = TOKEN_KUBECONFIG
            elif os.path.isfile(OIDC_KUBECONFIG):
                kc_file = OIDC_KUBECONFIG
            elif os.path.isfile(OIDC_KUBECONFIG2):
                kc_file = OIDC_KUBECONFIG2

            if kc_file:
                try:
                    with open(kc_file, "rb") as f:
                        content = f.read()
                    self.send_response(200)
                    self.send_header("Content-type", "application/x-yaml")
                    self.send_header("Content-Disposition", 'attachment; filename="kubeconfig.yaml"')
                    self.send_header("Content-Length", str(len(content)))
                    self.end_headers()
                    self.wfile.write(content)
                except Exception as e:
                    self.send_response(500)
                    self.end_headers()
                    self.wfile.write(f"Error reading kubeconfig: {e}".encode())
            else:
                self.send_response(404)
                self.end_headers()
                self.wfile.write(b"No kubeconfig found")

        # ── /api/btp-status: JSON BTP authentication status ────────────────
        elif parsed_path.path == "/api/btp-status":
            data = get_btp_status()
            body = json.dumps(data).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/btp-login: Get BTP SSO login URL ──────────────────────────
        elif parsed_path.path == "/api/btp-login":
            try:
                # Read subdomain from tfvars — required for trial/named accounts
                # (same logic as manage.sh ensure_btp_auth)
                subdomain = None
                tfvars_path = os.path.join(PROJECT_ROOT, "config", "terraform.tfvars")
                if os.path.isfile(tfvars_path):
                    try:
                        with open(tfvars_path) as _f:
                            for _line in _f:
                                _m = _re.match(r'\s*globalaccount\s*=\s*"([^"]+)"', _line)
                                if _m:
                                    subdomain = _m.group(1)
                                    break
                    except Exception:
                        pass

                sso_cmd = [BTP_CMD, "login", "--url", "https://cli.btp.cloud.sap", "--sso", "manual"]
                if subdomain:
                    sso_cmd += ["--subdomain", subdomain]

                # Run btp login --sso manual [--subdomain X] to get the login URL.
                # The command prints the URL then waits for a browser callback.
                # We read output for a short window then let the process continue.
                process = subprocess.Popen(
                    sso_cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True
                )

                # Give it time to print the URL
                time.sleep(1.5)

                output = ""
                try:
                    stdout, stderr = process.communicate(timeout=0.1)
                    s_out = stdout.decode("utf-8") if isinstance(stdout, bytes) else (stdout or "")
                    s_err = stderr.decode("utf-8") if isinstance(stderr, bytes) else (stderr or "")
                    output = s_out + s_err
                except subprocess.TimeoutExpired as e:
                    s_out = e.stdout.decode("utf-8") if hasattr(e, "stdout") and isinstance(e.stdout, bytes) else (getattr(e, "stdout", "") or "")
                    s_err = e.stderr.decode("utf-8") if hasattr(e, "stderr") and isinstance(e.stderr, bytes) else (getattr(e, "stderr", "") or "")
                    output = s_out + s_err
                except Exception:
                    pass

                # Fallback: short blocking run if Popen gave nothing
                if not output:
                    try:
                        res = subprocess.run(sso_cmd, capture_output=True, text=True, timeout=1.5)
                        s_out = res.stdout.decode("utf-8") if isinstance(res.stdout, bytes) else (res.stdout or "")
                        s_err = res.stderr.decode("utf-8") if isinstance(res.stderr, bytes) else (res.stderr or "")
                        output = s_out + s_err
                    except subprocess.TimeoutExpired as e:
                        s_out = e.stdout.decode("utf-8") if hasattr(e, "stdout") and isinstance(e.stdout, bytes) else (getattr(e, "stdout", "") or "")
                        s_err = e.stderr.decode("utf-8") if hasattr(e, "stderr") and isinstance(e.stderr, bytes) else (getattr(e, "stderr", "") or "")
                        output = s_out + s_err

                # Strip the interactive prompt lines before searching,
                # so we never capture "https://cli.btp.cloud.sap]>" as the SSO URL.
                clean_output = "\n".join(
                    l for l in output.splitlines()
                    if "CLI server URL" not in l and "Server Certificate" not in l
                )
                # Require a path segment (/something) — bare domain-only URLs
                # (like the server URL) won't match. Also exclude ]>)" prompt chars.
                url_match = _re.search(r'(https://[^\s\]>"<)]+/[^\s\]>"<)]+)', clean_output)
                if url_match:
                    data = {"url": url_match.group(1)}
                elif "already logged in" in output.lower():
                    data = {"authenticated": True, "message": "Already logged in."}
                else:
                    data = {
                        "error": "Could not extract SSO URL. BTP CLI may already be authenticated or the session is busy.",
                        "output": output,
                        "subdomain_used": subdomain or "(none — set globalaccount in terraform.tfvars)"
                    }
            except Exception as e:
                data = {"error": str(e)}
            
            body = json.dumps(data).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/cluster-status: detailed cluster + connection info ────────
        elif parsed_path.path == "/api/cluster-status":
            health = get_health_data()
            env, kc = _get_kubectl_env()

            cluster_state = health.get("state", "UNKNOWN")
            cluster_active = cluster_state in ("OK", "READY") or "PROVISIONED" in cluster_state.upper()

            result = {
                "cluster_active": cluster_active,
                "cluster_state": cluster_state,
                "cluster_name": health.get("name", "N/A"),
                "api_server": health.get("api_server"),
                "dashboard_url": health.get("dashboard") if health.get("dashboard") != "N/A" else None,
                "plan": health.get("plan", "N/A"),
                "region": health.get("region", "N/A"),
                "created_date": health.get("created_date"),
                "age_days": health.get("age_days"),
                "expiry_msg": health.get("expiry_msg"),
                "days_left": health.get("days_left"),
                "expiry_date": health.get("expiry_date"),
                "expiry_datetime": health.get("expiry_datetime"),
                "expiry_iso": health.get("expiry_iso"),
                "kubeconfig_available": kc is not None,
                "kubeconfig_type": health.get("kubeconfig_type"),
                "connection_alive": False,
                "connection_latency_ms": None,
                "kubectl_server_version": None,
                "namespaces": [],
                "node_count": None,
                "node_resources": [],
                "avg_cpu_percent": None,
                "avg_memory_percent": None,
                "last_checked": datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z'),
            }

            # Connection check via kubectl
            if kc:
                try:
                    t0 = time.time()
                    ver_out = subprocess.run(
                        ["kubectl", "version", "-o", "json", "--request-timeout=5s"],
                        capture_output=True, text=True, env=env, timeout=15
                    )
                    latency = int((time.time() - t0) * 1000)
                    if ver_out.returncode == 0:
                        try:
                            ver_json = json.loads(ver_out.stdout)
                            srv = ver_json.get("serverVersion", {})
                            if srv:
                                result["connection_alive"] = True
                                result["connection_latency_ms"] = latency
                                result["kubectl_server_version"] = srv.get("gitVersion", "")
                        except Exception:
                            # fallback: non-JSON output still means server responded
                            if "serverVersion" in ver_out.stdout or "Server Version" in ver_out.stdout:
                                result["connection_alive"] = True
                                result["connection_latency_ms"] = latency
                except Exception:
                    pass

            # Namespaces
            if result["connection_alive"]:
                try:
                    ns_out = subprocess.run(
                        ["kubectl", "get", "namespaces", "--no-headers",
                         "-o", "custom-columns=NAME:.metadata.name",
                         "--request-timeout=5s"],
                        capture_output=True, text=True, env=env, timeout=15
                    )
                    if ns_out.returncode == 0:
                        result["namespaces"] = [
                            l.strip() for l in ns_out.stdout.strip().splitlines() if l.strip()
                        ]
                except Exception:
                    pass

            # Node count
            if result["connection_alive"]:
                try:
                    node_out = subprocess.run(
                        ["kubectl", "get", "nodes", "--no-headers",
                         "--request-timeout=5s"],
                        capture_output=True, text=True, env=env, timeout=15
                    )
                    if node_out.returncode == 0:
                        lines = [l for l in node_out.stdout.strip().splitlines() if l.strip()]
                        result["node_count"] = len(lines)
                except Exception:
                    pass

            # CPU / Memory from kubectl top nodes (requires metrics-server)
            if result["connection_alive"]:
                try:
                    top_out = subprocess.run(
                        ["kubectl", "top", "nodes", "--no-headers",
                         "--request-timeout=10s"],
                        capture_output=True, text=True, env=env, timeout=20
                    )
                    if top_out.returncode == 0:
                        node_resources = []
                        total_cpu, total_mem, count = 0, 0, 0
                        for line in top_out.stdout.strip().splitlines():
                            parts = line.split()
                            # NAME  CPU(cores)  CPU%  MEMORY(bytes)  MEMORY%
                            if len(parts) >= 5:
                                try:
                                    cpu_pct = int(parts[2].rstrip('%'))
                                    mem_pct = int(parts[4].rstrip('%'))
                                    node_resources.append({
                                        "name":           parts[0],
                                        "cpu_cores":      parts[1],
                                        "cpu_percent":    cpu_pct,
                                        "memory_bytes":   parts[3],
                                        "memory_percent": mem_pct,
                                    })
                                    total_cpu += cpu_pct
                                    total_mem += mem_pct
                                    count += 1
                                except (ValueError, IndexError):
                                    pass
                        if count > 0:
                            result["node_resources"]      = node_resources
                            result["avg_cpu_percent"]     = round(total_cpu / count)
                            result["avg_memory_percent"]  = round(total_mem / count)
                except Exception:
                    pass

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/pods?namespace=<ns> ──────────────────────────────────────
        elif parsed_path.path == "/api/pods":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"namespace": ns, "pods": [], "error": None}

            try:
                pod_out = subprocess.run(
                    ["kubectl", "get", "pods", "-n", ns, "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if pod_out.returncode != 0:
                    result["error"] = pod_out.stderr.strip() or pod_out.stdout.strip()
                else:
                    pod_json = json.loads(pod_out.stdout)
                    for item in pod_json.get("items", []):
                        meta = item.get("metadata", {})
                        spec = item.get("spec", {})
                        status = item.get("status", {})

                        # Container names and images
                        containers = [c.get("name", "") for c in spec.get("containers", [])]
                        images = [c.get("image", "") for c in spec.get("containers", [])]

                        # Ready count
                        cs_list = status.get("containerStatuses", [])
                        ready_count = sum(1 for c in cs_list if c.get("ready", False))
                        total_count = len(spec.get("containers", []))
                        ready_str = f"{ready_count}/{total_count}"

                        # Restarts
                        restarts = sum(c.get("restartCount", 0) for c in cs_list)

                        # Phase / reason
                        phase = status.get("phase", "Unknown")
                        # Check container statuses for CrashLoopBackOff etc.
                        for cs in cs_list:
                            waiting = cs.get("state", {}).get("waiting", {})
                            if waiting.get("reason"):
                                phase = waiting["reason"]
                                break

                        # Age
                        age_str = ""
                        start_time = status.get("startTime")
                        if start_time:
                            try:
                                st = datetime.fromisoformat(start_time.replace("Z", "+00:00"))
                                delta = datetime.now(timezone.utc) - st
                                secs = int(delta.total_seconds())
                                if secs < 60:
                                    age_str = f"{secs}s"
                                elif secs < 3600:
                                    age_str = f"{secs // 60}m"
                                elif secs < 86400:
                                    age_str = f"{secs // 3600}h"
                                else:
                                    age_str = f"{secs // 86400}d"
                            except Exception:
                                age_str = ""

                        result["pods"].append({
                            "name": meta.get("name", ""),
                            "namespace": meta.get("namespace", ns),
                            "status": phase,
                            "ready": ready_str,
                            "restarts": restarts,
                            "age": age_str,
                            "node": spec.get("nodeName", ""),
                            "ip": status.get("podIP", ""),
                            "containers": containers,
                            "images": images,
                        })
            except Exception as e:
                result["error"] = str(e)

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/namespaces ───────────────────────────────────────────────
        elif parsed_path.path == "/api/namespaces":
            env, kc = _get_kubectl_env()
            result = {"namespaces": [], "error": None}

            try:
                ns_out = subprocess.run(
                    ["kubectl", "get", "namespaces", "-o", "json",
                     "--request-timeout=5s"],
                    capture_output=True, text=True, env=env, timeout=15
                )
                if ns_out.returncode != 0:
                    result["error"] = ns_out.stderr.strip() or ns_out.stdout.strip()
                else:
                    ns_json = json.loads(ns_out.stdout)
                    result["namespaces"] = [
                        item["metadata"]["name"]
                        for item in ns_json.get("items", [])
                    ]
            except Exception as e:
                result["error"] = str(e)

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/nodes ────────────────────────────────────────────────────
        elif parsed_path.path == "/api/nodes":
            env, kc = _get_kubectl_env()
            result = {"nodes": [], "error": None}

            try:
                node_out = subprocess.run(
                    ["kubectl", "get", "nodes", "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if node_out.returncode != 0:
                    result["error"] = node_out.stderr.strip() or node_out.stdout.strip()
                else:
                    node_json = json.loads(node_out.stdout)
                    for item in node_json.get("items", []):
                        meta = item.get("metadata", {})
                        spec = item.get("spec", {})
                        status = item.get("status", {})
                        node_info = status.get("nodeInfo", {})
                        allocatable = status.get("allocatable", {})

                        # Status from conditions
                        node_status = "Unknown"
                        for cond in status.get("conditions", []):
                            if cond.get("type") == "Ready":
                                node_status = "Ready" if cond.get("status") == "True" else "NotReady"
                                break

                        # Roles from labels
                        labels = meta.get("labels", {})
                        roles = []
                        for lk in labels:
                            if lk.startswith("node-role.kubernetes.io/"):
                                roles.append(lk.split("/")[-1])
                        role_str = ",".join(roles) if roles else "<none>"

                        # Age
                        age_str = ""
                        creation = meta.get("creationTimestamp")
                        if creation:
                            try:
                                ct = datetime.fromisoformat(creation.replace("Z", "+00:00"))
                                delta = datetime.now(timezone.utc) - ct
                                secs = int(delta.total_seconds())
                                if secs < 3600:
                                    age_str = f"{secs // 60}m"
                                elif secs < 86400:
                                    age_str = f"{secs // 3600}h"
                                else:
                                    age_str = f"{secs // 86400}d"
                            except Exception:
                                age_str = ""

                        # All conditions
                        conditions = []
                        for cond in status.get("conditions", []):
                            conditions.append({
                                "type": cond.get("type", ""),
                                "status": cond.get("status", ""),
                                "reason": cond.get("reason", ""),
                                "message": cond.get("message", ""),
                            })

                        result["nodes"].append({
                            "name": meta.get("name", ""),
                            "status": node_status,
                            "roles": role_str,
                            "age": age_str,
                            "version": node_info.get("kubeletVersion", ""),
                            "os": node_info.get("osImage", ""),
                            "arch": node_info.get("architecture", ""),
                            "cpu": allocatable.get("cpu", ""),
                            "memory": allocatable.get("memory", ""),
                            "kernel_version": node_info.get("kernelVersion", ""),
                            "container_runtime": node_info.get("containerRuntimeVersion", ""),
                            "conditions": conditions,
                        })

                    # Try to get cpu/memory usage via kubectl top nodes
                    try:
                        top_out = subprocess.run(
                            ["kubectl", "top", "nodes", "--no-headers",
                             "--request-timeout=10s"],
                            capture_output=True, text=True, env=env, timeout=20
                        )
                        if top_out.returncode == 0:
                            usage_map = {}
                            for line in top_out.stdout.strip().splitlines():
                                parts = line.split()
                                if len(parts) >= 5:
                                    # NAME  CPU(cores)  CPU%  MEMORY(bytes)  MEMORY%
                                    name = parts[0]
                                    try:
                                        cpu_pct = int(parts[2].rstrip('%'))
                                        mem_pct = int(parts[4].rstrip('%'))
                                        usage_map[name] = {"cpu_percent": cpu_pct, "memory_percent": mem_pct}
                                    except (ValueError, IndexError):
                                        pass
                            for node in result["nodes"]:
                                if node["name"] in usage_map:
                                    node["cpu_percent"] = usage_map[node["name"]]["cpu_percent"]
                                    node["memory_percent"] = usage_map[node["name"]]["memory_percent"]
                    except Exception:
                        pass  # top not available, skip

            except Exception as e:
                result["error"] = str(e)

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/events?namespace=<ns> ────────────────────────────────────
        elif parsed_path.path == "/api/events":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"events": [], "error": None}

            try:
                ev_out = subprocess.run(
                    ["kubectl", "get", "events", "-n", ns,
                     "--sort-by=.lastTimestamp", "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if ev_out.returncode != 0:
                    result["error"] = ev_out.stderr.strip() or ev_out.stdout.strip()
                else:
                    ev_json = json.loads(ev_out.stdout)
                    items = ev_json.get("items", [])
                    # Take last 20 and reverse (newest first)
                    last_items = items[-20:]
                    last_items.reverse()
                    for item in last_items:
                        meta = item.get("metadata", {})
                        involved = item.get("involvedObject", {})
                        result["events"].append({
                            "namespace": meta.get("namespace", ns),
                            "name": meta.get("name", ""),
                            "reason": item.get("reason", ""),
                            "message": item.get("message", ""),
                            "type": item.get("type", ""),
                            "count": item.get("count", 0),
                            "last_seen": item.get("lastTimestamp", ""),
                            "object": f"{involved.get('kind', '')}/{involved.get('name', '')}",
                        })
            except Exception as e:
                result["error"] = str(e)

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/pod-logs?namespace=<ns>&pod=<name>&container=<c>&lines=<n>
        elif parsed_path.path == "/api/pod-logs":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            pod = query.get("pod", [""])[0]
            container = query.get("container", [""])[0]
            lines = query.get("lines", ["100"])[0]
            try:
                lines = str(min(int(lines), 10000))
            except ValueError:
                lines = "100"
            env, kc = _get_kubectl_env()
            result = {"logs": "", "error": None}

            if not pod:
                result["error"] = "Missing required parameter: pod"
            else:
                try:
                    cmd = ["kubectl", "logs", "-n", ns, pod,
                           f"--tail={lines}", "--timestamps=true",
                           "--request-timeout=10s"]
                    if container:
                        cmd.extend(["-c", container])
                    log_out = subprocess.run(
                        cmd, capture_output=True, text=True, env=env, timeout=20
                    )
                    if log_out.returncode != 0:
                        result["error"] = log_out.stderr.strip() or log_out.stdout.strip()
                    else:
                        result["logs"] = log_out.stdout
                except Exception as e:
                    result["error"] = str(e)

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/helm-charts ──────────────────────────────────────────────
        elif parsed_path.path == "/api/helm-charts":
            charts = [
                {"id":"nginx-ingress","name":"NGINX Ingress Controller","namespace":"ingress-nginx","description":"Kubernetes ingress controller using NGINX","script":"helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx && helm repo update && helm install ingress-nginx ingress-nginx/ingress-nginx -n ingress-nginx --create-namespace"},
                {"id":"cert-manager","name":"Cert Manager","namespace":"cert-manager","description":"X.509 certificate management for Kubernetes","script":"helm repo add jetstack https://charts.jetstack.io && helm repo update && helm install cert-manager jetstack/cert-manager -n cert-manager --create-namespace --set installCRDs=true"},
                {"id":"prometheus","name":"Prometheus Stack","namespace":"monitoring","description":"Full monitoring stack with Grafana","script":"helm repo add prometheus-community https://prometheus-community.github.io/helm-charts && helm repo update && helm install prometheus prometheus-community/kube-prometheus-stack -n monitoring --create-namespace"},
                {"id":"redis","name":"Redis (Bitnami)","namespace":"default","description":"In-memory data structure store","script":"helm repo add bitnami https://charts.bitnami.com/bitnami && helm repo update && helm install redis bitnami/redis -n default --set auth.enabled=false"},
                {"id":"grafana","name":"Grafana","namespace":"monitoring","description":"Analytics and monitoring dashboards","script":"helm repo add grafana https://grafana.github.io/helm-charts && helm repo update && helm install grafana grafana/grafana -n monitoring --create-namespace"},
            ]
            body = json.dumps(charts).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/sa-scripts ───────────────────────────────────────────────
        elif parsed_path.path == "/api/sa-scripts":
            scripts = [
                {"id":"admin-sa","name":"Admin Service Account","description":"Full cluster-admin service account","script":"kubectl create serviceaccount kyma-admin -n kube-system --dry-run=client -o yaml | kubectl apply -f -\nkubectl create clusterrolebinding kyma-admin-binding --clusterrole=cluster-admin --serviceaccount=kube-system:kyma-admin --dry-run=client -o yaml | kubectl apply -f -"},
                {"id":"readonly-sa","name":"Read-Only Service Account","description":"View-only access across all namespaces","script":"kubectl create serviceaccount kyma-readonly -n default --dry-run=client -o yaml | kubectl apply -f -\nkubectl create clusterrolebinding kyma-readonly-binding --clusterrole=view --serviceaccount=default:kyma-readonly --dry-run=client -o yaml | kubectl apply -f -"},
                {"id":"ci-sa","name":"CI/CD Service Account","description":"Service account for CI/CD pipelines","script":"kubectl create serviceaccount kyma-ci -n default --dry-run=client -o yaml | kubectl apply -f -\nkubectl create clusterrolebinding kyma-ci-binding --clusterrole=edit --serviceaccount=default:kyma-ci --dry-run=client -o yaml | kubectl apply -f -"},
                {"id":"dev-sa","name":"Developer Service Account","description":"Namespace-scoped developer access","script":"kubectl create namespace dev 2>/dev/null || true\nkubectl create serviceaccount kyma-dev -n dev --dry-run=client -o yaml | kubectl apply -f -\nkubectl create rolebinding kyma-dev-binding --clusterrole=edit --serviceaccount=dev:kyma-dev -n dev --dry-run=client -o yaml | kubectl apply -f -"},
            ]
            body = json.dumps(scripts).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /auth/status ──────────────────────────────────────────────────
        elif parsed_path.path == "/auth/status":
            body = json.dumps({
                "authenticated": _AUTH["authenticated"],
                "username": _AUTH["username"],
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /auth/login ───────────────────────────────────────────────────
        elif parsed_path.path == "/auth/login":
            username_hint = ""
            tfvars_path = os.path.join(PROJECT_ROOT, "config", "terraform.tfvars")
            if os.path.isfile(tfvars_path):
                try:
                    with open(tfvars_path) as f:
                        for line in f:
                            m = _re.match(r'\s*btp_username\s*=\s*"([^"]*)"', line)
                            if m:
                                username_hint = m.group(1)
                                break
                except Exception:
                    pass
            body = json.dumps({
                "portal_url": f"https://cockpit.btp.cloud.sap/cockpit/?redirectUrl=http://localhost:{PORT}/auth/callback",
                "username_hint": username_hint,
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/kubeconfig-info ──────────────────────────────────────────
        elif parsed_path.path == "/api/kubeconfig-info":
            def _parse_kubeconfig(path):
                """Return (contexts, current_context, clusters) from a kubeconfig file."""
                contexts, current_context, clusters = [], None, []
                try:
                    with open(path) as _f:
                        content = _f.read()
                    try:
                        import yaml as _yaml
                        kc = _yaml.safe_load(content)
                        if isinstance(kc, dict):
                            current_context = kc.get("current-context")
                            for c in (kc.get("contexts") or []):
                                n = (c or {}).get("name")
                                if n:
                                    contexts.append(n)
                            for c in (kc.get("clusters") or []):
                                n = (c or {}).get("name")
                                if n:
                                    clusters.append(n)
                    except ImportError:
                        # Fallback: regex
                        m = _re.search(r'^current-context:\s*(\S+)', content, _re.MULTILINE)
                        if m:
                            current_context = m.group(1)
                        for m in _re.finditer(r'^\s*- name:\s*(\S+)', content, _re.MULTILINE):
                            val = m.group(1)
                            if val not in contexts:
                                contexts.append(val)
                            if val not in clusters:
                                clusters.append(val)
                except Exception:
                    pass
                return contexts, current_context, clusters

            # Collect candidate (abs_path, label) pairs
            candidate_paths = []  # list of (abs_path, label)

            # 1. Primary: ~/Documents/clusters/trail/kubeconfig-token.yaml (hardcoded, no scanning)
            candidate_paths.append((TOKEN_KUBECONFIG, "trail-token"))

            # 2. Generated/ dir fallbacks
            candidate_paths.append((_GEN_TOKEN_KUBECONFIG, "generated-token"))
            candidate_paths.append((OIDC_KUBECONFIG,       "generated-oidc"))
            candidate_paths.append((OIDC_KUBECONFIG2,      "generated-oidc-alt"))

            # 3. If _ACTIVE_KUBECONFIG was explicitly set to something else (e.g. pasted+saved), include it
            if _ACTIVE_KUBECONFIG and os.path.abspath(_ACTIVE_KUBECONFIG) not in [os.path.abspath(c[0]) for c in candidate_paths]:
                candidate_paths.append((_ACTIVE_KUBECONFIG, "session-active"))

            # Determine the "active" kubeconfig — prefer _ACTIVE_KUBECONFIG set by user
            if _ACTIVE_KUBECONFIG and os.path.isfile(_ACTIVE_KUBECONFIG):
                active_kubeconfig = _ACTIVE_KUBECONFIG
            elif os.path.isfile(TOKEN_KUBECONFIG):
                active_kubeconfig = TOKEN_KUBECONFIG
            elif os.path.isfile(_GEN_TOKEN_KUBECONFIG):
                active_kubeconfig = _GEN_TOKEN_KUBECONFIG
            elif os.path.isfile(OIDC_KUBECONFIG):
                active_kubeconfig = OIDC_KUBECONFIG
            elif os.path.isfile(OIDC_KUBECONFIG2):
                active_kubeconfig = OIDC_KUBECONFIG2
            else:
                active_kubeconfig = None

            # Deduplicate while preserving order
            seen_paths = set()
            unique_candidates = []
            for _path, _label in candidate_paths:
                _ap = os.path.abspath(_path)
                if _ap not in seen_paths:
                    seen_paths.add(_ap)
                    unique_candidates.append((_ap, _label))

            def _detect_auth_type(path):
                """Return auth type string: token | exec | certificate | unknown."""
                try:
                    with open(path) as _f:
                        raw = _f.read()
                    try:
                        import yaml as _yaml
                        kc = _yaml.safe_load(raw)
                    except ImportError:
                        kc = None
                    if kc and isinstance(kc, dict):
                        for u in (kc.get("users") or []):
                            uinfo = (u or {}).get("user") or {}
                            if uinfo.get("token"):
                                return "token"
                            if uinfo.get("exec"):
                                return "exec/oidc"
                            if uinfo.get("client-certificate-data") or uinfo.get("client-certificate"):
                                return "certificate"
                    # Fallback regex
                    if _re.search(r'^\s+token:', raw, _re.MULTILINE):
                        return "token"
                    if _re.search(r'^\s+exec:', raw, _re.MULTILINE):
                        return "exec/oidc"
                    if _re.search(r'client-certificate', raw):
                        return "certificate"
                except Exception:
                    pass
                return "unknown"

            files = []
            for _path, _label in unique_candidates:
                _exists = os.path.isfile(_path)
                _size = os.path.getsize(_path) if _exists else 0
                _contexts, _cur_ctx, _clusters = (
                    _parse_kubeconfig(_path) if _exists else ([], None, [])
                )
                _auth_type = _detect_auth_type(_path) if _exists else None
                _active = (_path == active_kubeconfig)
                files.append({
                    "path": _path,
                    "label": _label,
                    "exists": _exists,
                    "size_bytes": _size,
                    "contexts": _contexts,
                    "current_context": _cur_ctx,
                    "clusters": _clusters,
                    "auth_type": _auth_type,
                    "active": _active,
                })

            body = json.dumps({
                "files": files,
                "active_kubeconfig": active_kubeconfig,
                "error": None,
            }).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /auth/callback?token=X ────────────────────────────────────────
        elif parsed_path.path == "/auth/callback":
            query = urllib.parse.parse_qs(parsed_path.query)
            token = query.get("token", [None])[0]
            # Read username from tfvars
            username = None
            tfvars_path = os.path.join(PROJECT_ROOT, "config", "terraform.tfvars")
            if os.path.isfile(tfvars_path):
                try:
                    with open(tfvars_path) as f:
                        for line in f:
                            m = _re.match(r'\s*btp_username\s*=\s*"([^"]*)"', line)
                            if m:
                                username = m.group(1)
                                break
                except Exception:
                    pass
            _AUTH["authenticated"] = True
            _AUTH["username"] = username
            if token:
                _AUTH["token"] = token
            # 302 redirect to root
            self.send_response(302)
            self.send_header("Location", "/")
            self.end_headers()

        # ── /api/kubeconfig-content?path=<abs-path> ───────────────────────
        elif parsed_path.path == "/api/kubeconfig-content":
            query = urllib.parse.parse_qs(parsed_path.query)
            kc_path = query.get("path", [None])[0]

            result = {
                "path": kc_path,
                "content": None,
                "contexts": [],
                "current_context": None,
                "clusters": [],
                "error": None,
            }

            def _send_kc_json(status=200):
                body = json.dumps(result).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-type", "application/json; charset=utf-8")
                self.send_header("Cache-Control", "no-cache")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            if not kc_path:
                result["error"] = "Missing required query parameter: path"
                _send_kc_json(400)
            else:
                # Normalise to an absolute, resolved path
                kc_path_abs = os.path.realpath(kc_path)
                result["path"] = kc_path_abs

                # Security: only allow paths inside approved directories
                home_kube     = os.path.realpath(os.path.join(os.path.expanduser("~"), ".kube"))
                gen_dir_real  = os.path.realpath(GEN_DIR)
                home_kube_cfg = os.path.realpath(os.path.join(os.path.expanduser("~"), ".kube", "config"))

                def _allowed(p):
                    # Exact match for ~/.kube/config
                    if p == home_kube_cfg:
                        return True
                    # Must be inside ~/.kube/ or generated/
                    in_home_kube = p.startswith(home_kube + os.sep)
                    in_gen_dir   = p.startswith(gen_dir_real + os.sep)
                    if not (in_home_kube or in_gen_dir):
                        return False
                    # Extension / name check: .yaml, .yml, or basename == "config"
                    basename = os.path.basename(p)
                    return basename == "config" or p.endswith(".yaml") or p.endswith(".yml")

                if not _allowed(kc_path_abs):
                    result["error"] = (
                        "Path not permitted: must be inside ~/.kube/ or generated/ "
                        "and end in .yaml/.yml or be named 'config'"
                    )
                    _send_kc_json(403)
                elif not os.path.exists(kc_path_abs):
                    result["error"] = "Path does not exist: " + kc_path_abs
                    _send_kc_json(404)
                elif not os.path.isfile(kc_path_abs):
                    result["error"] = "Path is not a file: " + kc_path_abs
                    _send_kc_json(400)
                else:
                    try:
                        with open(kc_path_abs, "r", encoding="utf-8") as _f:
                            content_str = _f.read()
                        result["content"] = content_str

                        # Parse YAML — prefer PyYAML, fall back to regex
                        try:
                            import yaml as _yaml
                            kc_data = _yaml.safe_load(content_str) or {}
                            raw_contexts = kc_data.get("contexts") or []
                            result["contexts"] = [
                                c["name"] for c in raw_contexts
                                if isinstance(c, dict) and "name" in c
                            ]
                            result["current_context"] = kc_data.get("current-context") or None
                            raw_clusters = kc_data.get("clusters") or []
                            result["clusters"] = [
                                c["name"] for c in raw_clusters
                                if isinstance(c, dict) and "name" in c
                            ]
                        except Exception:
                            # Regex fallback (no PyYAML available)
                            result["contexts"] = _re.findall(
                                r'^\s*-\s+name:\s+(\S+)', content_str, _re.MULTILINE
                            )
                            _m_cc = _re.search(
                                r'^current-context:\s+(\S+)', content_str, _re.MULTILINE
                            )
                            result["current_context"] = _m_cc.group(1) if _m_cc else None
                            result["clusters"] = _re.findall(
                                r'^\s*cluster:\s*\n\s+server:', content_str, _re.MULTILINE
                            )

                        _send_kc_json(200)
                    except Exception as exc:
                        result["error"] = "Failed to read file: " + str(exc)
                        _send_kc_json(500)

        # ── /api/services?namespace=<ns> ─────────────────────────────────
        elif parsed_path.path == "/api/services":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"namespace": ns, "items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "svc", "-n", ns, "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        spec = item.get("spec", {})
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "namespace": meta.get("namespace", ns),
                            "type": spec.get("type", ""),
                            "clusterIP": spec.get("clusterIP", ""),
                            "ports": [
                                {"port": p.get("port"), "targetPort": p.get("targetPort"),
                                 "protocol": p.get("protocol", "TCP")}
                                for p in spec.get("ports", [])
                            ],
                            "selector": spec.get("selector", {}),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/configmaps?namespace=<ns> ───────────────────────────────
        elif parsed_path.path == "/api/configmaps":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"namespace": ns, "items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "configmaps", "-n", ns, "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "namespace": meta.get("namespace", ns),
                            "dataKeys": list((item.get("data") or {}).keys()),
                            "creationTimestamp": meta.get("creationTimestamp", ""),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/deployments?namespace=<ns> ──────────────────────────────
        elif parsed_path.path == "/api/deployments":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"namespace": ns, "items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "deployments", "-n", ns, "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        spec = item.get("spec", {})
                        status = item.get("status", {})
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "namespace": meta.get("namespace", ns),
                            "replicas": spec.get("replicas", 0),
                            "readyReplicas": status.get("readyReplicas", 0),
                            "availableReplicas": status.get("availableReplicas", 0),
                            "updatedReplicas": status.get("updatedReplicas", 0),
                            "creationTimestamp": meta.get("creationTimestamp", ""),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/statefulsets?namespace=<ns> ─────────────────────────────
        elif parsed_path.path == "/api/statefulsets":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"namespace": ns, "items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "statefulsets", "-n", ns, "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        spec = item.get("spec", {})
                        status = item.get("status", {})
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "namespace": meta.get("namespace", ns),
                            "replicas": spec.get("replicas", 0),
                            "readyReplicas": status.get("readyReplicas", 0),
                            "currentReplicas": status.get("currentReplicas", 0),
                            "creationTimestamp": meta.get("creationTimestamp", ""),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/daemonsets?namespace=<ns> ───────────────────────────────
        elif parsed_path.path == "/api/daemonsets":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"namespace": ns, "items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "daemonsets", "-n", ns, "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        status = item.get("status", {})
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "namespace": meta.get("namespace", ns),
                            "desiredNumberScheduled": status.get("desiredNumberScheduled", 0),
                            "currentNumberScheduled": status.get("currentNumberScheduled", 0),
                            "numberReady": status.get("numberReady", 0),
                            "numberAvailable": status.get("numberAvailable", 0),
                            "creationTimestamp": meta.get("creationTimestamp", ""),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/replicasets?namespace=<ns> ──────────────────────────────
        elif parsed_path.path == "/api/replicasets":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"namespace": ns, "items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "replicasets", "-n", ns, "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        spec = item.get("spec", {})
                        status = item.get("status", {})
                        owner_refs = meta.get("ownerReferences", [])
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "namespace": meta.get("namespace", ns),
                            "replicas": spec.get("replicas", 0),
                            "readyReplicas": status.get("readyReplicas", 0),
                            "availableReplicas": status.get("availableReplicas", 0),
                            "ownerName": owner_refs[0].get("name", "") if owner_refs else "",
                            "ownerKind": owner_refs[0].get("kind", "") if owner_refs else "",
                            "creationTimestamp": meta.get("creationTimestamp", ""),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/clusterroles ────────────────────────────────────────────
        elif parsed_path.path == "/api/clusterroles":
            env, kc = _get_kubectl_env()
            result = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "clusterroles", "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "creationTimestamp": meta.get("creationTimestamp", ""),
                            "labels": meta.get("labels", {}),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/clusterrolebindings ─────────────────────────────────────
        elif parsed_path.path == "/api/clusterrolebindings":
            env, kc = _get_kubectl_env()
            result = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "clusterrolebindings", "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        role_ref = item.get("roleRef", {})
                        subjects = item.get("subjects", []) or []
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "roleRefName": role_ref.get("name", ""),
                            "roleRefKind": role_ref.get("kind", ""),
                            "subjects": [
                                {"kind": s.get("kind", ""), "name": s.get("name", ""),
                                 "namespace": s.get("namespace", "")}
                                for s in subjects
                            ],
                            "creationTimestamp": meta.get("creationTimestamp", ""),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/serviceaccounts?namespace=<ns> ─────────────────────────
        elif parsed_path.path == "/api/serviceaccounts":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            result = {"namespace": ns, "items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "serviceaccounts", "-n", ns, "-o", "json",
                     "--request-timeout=10s"],
                    capture_output=True, text=True, env=env, timeout=20
                )
                if out.returncode != 0:
                    result["error"] = out.stderr.strip() or out.stdout.strip()
                else:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        meta = item.get("metadata", {})
                        secrets = item.get("secrets", []) or []
                        result["items"].append({
                            "name": meta.get("name", ""),
                            "namespace": meta.get("namespace", ns),
                            "secrets": [s.get("name", "") for s in secrets],
                            "creationTimestamp": meta.get("creationTimestamp", ""),
                        })
            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/namespace-overview?namespace=<ns> ───────────────────────
        elif parsed_path.path == "/api/namespace-overview":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            all_ns = ns in ("-all-", "--all-namespaces", "_all", "")
            ns_flag = ["--all-namespaces"] if all_ns else ["-n", ns]
            result = {
                "namespace": ns,
                "pods": 0, "running_pods": 0, "pending_pods": 0, "failed_pods": 0,
                "deployments": 0, "services": 0, "loadbalancers": 0,
                "statefulsets": 0, "daemonsets": 0, "replicasets": 0,
                "configmaps": 0, "secrets": 0, "serviceaccounts": 0,
                "persistentvolumes": 0, "pv_capacity": "0Gi",
                "jobs": 0, "cronjobs": 0, "networkpolicies": 0,
                "limitranges": 0, "resourcequotas": 0, "hpa": 0, "pdb": 0,
                "error": None,
            }
            resources = [
                ("deployments", "deployments"), ("services", "svc"),
                ("statefulsets", "statefulsets"), ("daemonsets", "daemonsets"),
                ("replicasets", "replicasets"), ("configmaps", "configmaps"),
                ("secrets", "secrets"), ("serviceaccounts", "serviceaccounts"),
                ("jobs", "jobs"), ("cronjobs", "cronjobs"),
                ("networkpolicies", "networkpolicies"),
                ("limitranges", "limitrange"),
                ("resourcequotas", "resourcequota"),
                ("hpa", "hpa"), ("pdb", "pdb"),
            ]
            try:
                # Pods — with phase breakdown
                pod_out = subprocess.run(
                    ["kubectl", "get", "pods"] + ns_flag + ["-o", "json", "--request-timeout=5s"],
                    capture_output=True, text=True, env=env, timeout=15
                )
                if pod_out.returncode == 0:
                    pod_data = json.loads(pod_out.stdout)
                    items = pod_data.get("items", [])
                    result["pods"] = len(items)
                    for p in items:
                        phase = (p.get("status", {}).get("phase") or "").lower()
                        if phase == "running":
                            result["running_pods"] += 1
                        elif phase == "pending":
                            result["pending_pods"] += 1
                        elif phase in ("failed", "unknown"):
                            result["failed_pods"] += 1
                        else:
                            result["running_pods"] += 1  # succeeded/other → treat as healthy

                # Other namespaced resources
                for key, resource in resources:
                    out = subprocess.run(
                        ["kubectl", "get", resource] + ns_flag + ["-o", "json", "--request-timeout=5s"],
                        capture_output=True, text=True, env=env, timeout=15
                    )
                    if out.returncode == 0:
                        data = json.loads(out.stdout)
                        items = data.get("items", [])
                        result[key] = len(items)
                        # Count LoadBalancer services
                        if key == "services":
                            result["loadbalancers"] = sum(
                                1 for svc in items
                                if svc.get("spec", {}).get("type") == "LoadBalancer"
                            )

                # Persistent Volumes (cluster-scoped, ignore ns flag)
                if all_ns:
                    pv_out = subprocess.run(
                        ["kubectl", "get", "pv", "-o", "json", "--request-timeout=5s"],
                        capture_output=True, text=True, env=env, timeout=15
                    )
                    if pv_out.returncode == 0:
                        pv_data = json.loads(pv_out.stdout)
                        pvs = pv_data.get("items", [])
                        result["persistentvolumes"] = len(pvs)
                        # Sum capacity
                        total_gi = 0.0
                        for pv in pvs:
                            cap = pv.get("spec", {}).get("capacity", {}).get("storage", "0")
                            try:
                                if cap.endswith("Gi"):
                                    total_gi += float(cap[:-2])
                                elif cap.endswith("Mi"):
                                    total_gi += float(cap[:-2]) / 1024
                                elif cap.endswith("Ti"):
                                    total_gi += float(cap[:-2]) * 1024
                            except ValueError:
                                pass
                        result["pv_capacity"] = f"{total_gi:.1f}Gi" if total_gi > 0 else "0Gi"

            except Exception as e:
                result["error"] = str(e)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/ingresses?namespace=<ns> ─────────────────────────────────
        elif parsed_path.path == "/api/ingresses":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "ingress", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        hosts = [rule.get("host", "*") for rule in spec.get("rules", [])]
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "class": m.get("annotations", {}).get("kubernetes.io/ingress.class", spec.get("ingressClassName", "—")),
                            "hosts": hosts,
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/resourcequotas?namespace=<ns> ────────────────────────────
        elif parsed_path.path == "/api/resourcequotas":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "resourcequota", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        status = item.get("status", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "hard": status.get("hard", {}),
                            "used": status.get("used", {}),
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/limitranges?namespace=<ns> ───────────────────────────────
        elif parsed_path.path == "/api/limitranges":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "limitrange", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "limits": item.get("spec", {}).get("limits", []),
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/jobs?namespace=<ns> ──────────────────────────────────────
        elif parsed_path.path == "/api/jobs":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "jobs", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        st = item.get("status", {})
                        sp = item.get("spec", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "completions": str(st.get("succeeded", 0)) + "/" + str(sp.get("completions", 1)),
                            "duration": "—",
                            "status": "Complete" if st.get("completionTime") else "Running" if st.get("active", 0) > 0 else "Failed",
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/roles?namespace=<ns> ─────────────────────────────────────
        elif parsed_path.path == "/api/roles":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "roles", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/rolebindings?namespace=<ns> ──────────────────────────────
        elif parsed_path.path == "/api/rolebindings":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "rolebindings", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "role": item.get("roleRef", {}).get("name", "—"),
                            "subjects": [s.get("name", "—") for s in item.get("subjects", [])],
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # GET /api/persistentvolumes
        elif parsed_path.path == "/api/persistentvolumes":
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                result = subprocess.run(
                    ["kubectl", "get", "pv", "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if result.returncode == 0:
                    data = json.loads(result.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        status = item.get("status", {})
                        resp["items"].append({
                            "name": m.get("name",""),
                            "capacity": spec.get("capacity",{}).get("storage","—"),
                            "accessModes": spec.get("accessModes",[]),
                            "reclaimPolicy": spec.get("persistentVolumeReclaimPolicy","—"),
                            "status": status.get("phase","—"),
                            "storageClass": spec.get("storageClassName","—"),
                            "claim": spec.get("claimRef",{}).get("name","—") + "/" + spec.get("claimRef",{}).get("namespace","") if spec.get("claimRef") else "—",
                            "age": _calc_age(m.get("creationTimestamp",""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # GET /api/persistentvolumeclaims?namespace=X
        elif parsed_path.path == "/api/persistentvolumeclaims":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                result = subprocess.run(
                    ["kubectl", "get", "pvc", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if result.returncode == 0:
                    data = json.loads(result.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        status = item.get("status", {})
                        resp["items"].append({
                            "name": m.get("name",""),
                            "namespace": m.get("namespace",""),
                            "status": status.get("phase","—"),
                            "volume": spec.get("volumeName","—"),
                            "capacity": status.get("capacity",{}).get("storage","—"),
                            "accessModes": spec.get("accessModes",[]),
                            "storageClass": spec.get("storageClassName","—"),
                            "age": _calc_age(m.get("creationTimestamp",""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # GET /api/storageclasses
        elif parsed_path.path == "/api/storageclasses":
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                result = subprocess.run(
                    ["kubectl", "get", "storageclass", "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if result.returncode == 0:
                    data = json.loads(result.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        resp["items"].append({
                            "name": m.get("name",""),
                            "provisioner": item.get("provisioner","—"),
                            "reclaimPolicy": item.get("reclaimPolicy","—"),
                            "volumeBindingMode": item.get("volumeBindingMode","—"),
                            "isDefault": m.get("annotations",{}).get("storageclass.kubernetes.io/is-default-class","false"),
                            "age": _calc_age(m.get("creationTimestamp",""))
                        })
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/cronjobs?namespace=<ns> ─────────────────────────────────
        elif parsed_path.path == "/api/cronjobs":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "cronjobs", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        st = item.get("status", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "schedule": spec.get("schedule", "—"),
                            "lastSchedule": st.get("lastScheduleTime", "—"),
                            "active": len(st.get("active", [])),
                            "suspended": spec.get("suspend", False),
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
                else:
                    resp["error"] = out.stderr[:200] if out.stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/networkpolicies?namespace=<ns> ───────────────────────────
        elif parsed_path.path == "/api/networkpolicies":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "networkpolicies", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "podSelector": str(spec.get("podSelector", {})),
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
                else:
                    resp["error"] = out.stderr[:200] if out.stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/horizontalpodautoscalers?namespace=<ns> ──────────────────
        elif parsed_path.path == "/api/horizontalpodautoscalers":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "hpa", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        st = item.get("status", {})
                        metrics = spec.get("metrics", [])
                        target_cpu = None
                        for metric in metrics:
                            if metric.get("type") == "Resource":
                                res_m = metric.get("resource", {})
                                if res_m.get("name") == "cpu":
                                    target = res_m.get("target", {})
                                    target_cpu = target.get("averageUtilization")
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "minReplicas": spec.get("minReplicas", 1),
                            "maxReplicas": spec.get("maxReplicas", 1),
                            "currentReplicas": st.get("currentReplicas", 0),
                            "targetCPU": target_cpu,
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
                else:
                    resp["error"] = out.stderr[:200] if out.stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/poddisruptionbudgets?namespace=<ns> ──────────────────────
        elif parsed_path.path == "/api/poddisruptionbudgets":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "pdb", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        st = item.get("status", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "minAvailable": spec.get("minAvailable"),
                            "maxUnavailable": spec.get("maxUnavailable"),
                            "currentHealthy": st.get("currentHealthy", 0),
                            "desiredHealthy": st.get("desiredHealthy", 0),
                            "age": _calc_age(m.get("creationTimestamp", ""))
                        })
                else:
                    resp["error"] = out.stderr[:200] if out.stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/istio-virtualservices?namespace=<ns> ─────────────────────
        elif parsed_path.path == "/api/istio-virtualservices":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "virtualservices.networking.istio.io", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "hosts": spec.get("hosts", []),
                            "gateways": spec.get("gateways", []),
                        })
                else:
                    stderr = out.stderr or ""
                    if any(x in stderr.lower() for x in ["no kind", "not found", "not recognized", "does not exist", "couldn't find"]):
                        resp["not_found"] = True
                    else:
                        resp["error"] = stderr[:200] if stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/istio-destinationrules?namespace=<ns> ────────────────────
        elif parsed_path.path == "/api/istio-destinationrules":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "destinationrules.networking.istio.io", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "host": spec.get("host", "—"),
                        })
                else:
                    stderr = out.stderr or ""
                    if any(x in stderr.lower() for x in ["no kind", "not found", "not recognized", "does not exist", "couldn't find"]):
                        resp["not_found"] = True
                    else:
                        resp["error"] = stderr[:200] if stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/istio-peerauthentications?namespace=<ns> ─────────────────
        elif parsed_path.path == "/api/istio-peerauthentications":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "peerauthentications.security.istio.io", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "mtlsMode": spec.get("mtls", {}).get("mode", "STRICT"),
                        })
                else:
                    stderr = out.stderr or ""
                    if any(x in stderr.lower() for x in ["no kind", "not found", "not recognized", "does not exist", "couldn't find"]):
                        resp["not_found"] = True
                    else:
                        resp["error"] = stderr[:200] if stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/istio-authorizationpolicies?namespace=<ns> ───────────────
        elif parsed_path.path == "/api/istio-authorizationpolicies":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "authorizationpolicies.security.istio.io", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "action": spec.get("action", "ALLOW"),
                        })
                else:
                    stderr = out.stderr or ""
                    if any(x in stderr.lower() for x in ["no kind", "not found", "not recognized", "does not exist", "couldn't find"]):
                        resp["not_found"] = True
                    else:
                        resp["error"] = stderr[:200] if stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/kyma-apirules?namespace=<ns> ─────────────────────────────
        elif parsed_path.path == "/api/kyma-apirules":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "apirules.gateway.kyma-project.io", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        st = item.get("status", {})
                        api_status = st.get("APIRuleStatus", {}).get("code") or st.get("lastProcessedTime", "") or "Unknown"
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "host": spec.get("host", "—"),
                            "status": api_status,
                        })
                else:
                    stderr = out.stderr or ""
                    if any(x in stderr.lower() for x in ["no kind", "not found", "not recognized", "does not exist", "couldn't find", "404"]):
                        resp["not_found"] = True
                    else:
                        resp["error"] = stderr[:200] if stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/kyma-subscriptions?namespace=<ns> ────────────────────────
        elif parsed_path.path == "/api/kyma-subscriptions":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "subscriptions.eventing.kyma-project.io", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        st = item.get("status", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "source": spec.get("source", "—"),
                            "status": "Ready" if st.get("ready") else "NotReady",
                        })
                else:
                    stderr = out.stderr or ""
                    if any(x in stderr.lower() for x in ["no kind", "not found", "not recognized", "does not exist", "couldn't find", "404"]):
                        resp["not_found"] = True
                    else:
                        resp["error"] = stderr[:200] if stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/kyma-functions?namespace=<ns> ────────────────────────────
        elif parsed_path.path == "/api/kyma-functions":
            query = urllib.parse.parse_qs(parsed_path.query)
            ns = query.get("namespace", ["default"])[0]
            env, kc = _get_kubectl_env()
            resp = {"items": [], "error": None}
            try:
                out = subprocess.run(
                    ["kubectl", "get", "functions.serverless.kyma-project.io", "-n", ns, "-o", "json", "--request-timeout=10s"],
                    capture_output=True, text=True, timeout=20, env=env
                )
                if out.returncode == 0:
                    data = json.loads(out.stdout)
                    for item in data.get("items", []):
                        m = item.get("metadata", {})
                        spec = item.get("spec", {})
                        st = item.get("status", {})
                        resp["items"].append({
                            "name": m.get("name", ""),
                            "namespace": m.get("namespace", ""),
                            "created": m.get("creationTimestamp"),
                            "runtime": spec.get("runtime", "—"),
                            "status": st.get("phase", "Unknown"),
                        })
                else:
                    stderr = out.stderr or ""
                    if any(x in stderr.lower() for x in ["no kind", "not found", "not recognized", "does not exist", "couldn't find", "404"]):
                        resp["not_found"] = True
                    else:
                        resp["error"] = stderr[:200] if stderr else "kubectl error"
            except Exception as e:
                resp["error"] = str(e)
            body = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        else:
            self.send_response(404)
            self.send_header("Content-Length", "9")
            self.end_headers()
            self.wfile.write(b"Not Found")

    # -------------------------------------------------------------------
    # POST handler
    # -------------------------------------------------------------------
    def do_POST(self):
        parsed_path = urllib.parse.urlparse(self.path)

        # ── /api/btp-login-credentials ────────────────────────────────────
        if parsed_path.path == "/api/btp-login-credentials":
            content_length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(content_length)
            try:
                payload = json.loads(raw)
                user = payload.get("user")
                password = payload.get("pass")
                if not user or not password:
                    raise ValueError("Missing user/password")

                # Read subdomain from tfvars (required to avoid interactive prompt hang)
                subdomain = None
                tfvars_path = os.path.join(PROJECT_ROOT, "config", "terraform.tfvars")
                if os.path.isfile(tfvars_path):
                    try:
                        with open(tfvars_path) as _tf:
                            for _line in _tf:
                                _m = _re.match(r'\s*globalaccount\s*=\s*"([^"]+)"', _line)
                                if _m:
                                    subdomain = _m.group(1)
                                    break
                    except Exception:
                        pass

                cmd = [BTP_CMD, "login", "--url", "https://cli.btp.cloud.sap", "--user", user, "--password", password]
                if subdomain:
                    cmd += ["--subdomain", subdomain]
                res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)

                if res.returncode == 0:
                    _BTP_AUTH.update({"authenticated": True, "user": user, "last_check": time.time()})
                    _AUTH.update({"authenticated": True, "username": user})
                    body = json.dumps({"success": True}).encode("utf-8")
                else:
                    body = json.dumps({"success": False, "error": res.stdout + res.stderr}).encode("utf-8")
            except Exception as e:
                body = json.dumps({"success": False, "error": str(e)}).encode("utf-8")

            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/exec-pod ─────────────────────────────────────────────────
        elif parsed_path.path == "/api/exec-pod":
            content_length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(content_length)
            try:
                payload = json.loads(raw)
            except Exception:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b'{"error":"Invalid JSON"}')
                return

            ns = payload.get("namespace", "default")
            pod = payload.get("pod", "")
            container = payload.get("container", "")
            command = payload.get("command", [])

            env, kc = _get_kubectl_env()
            cmd = ["kubectl", "exec", "-n", ns, pod]
            if container:
                cmd.extend(["-c", container])
            cmd.append("--")
            cmd.extend(command)

            self.send_response(200)
            self.send_header("Content-type", "text/plain; charset=utf-8")
            self.send_header("Transfer-Encoding", "chunked")
            self.send_header("Connection", "close")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()

            def send_chunk(text: bytes):
                try:
                    hex_len = hex(len(text))[2:]
                    self.wfile.write((hex_len + "\r\n").encode())
                    self.wfile.write(text)
                    self.wfile.write(b"\r\n")
                    self.wfile.flush()
                except Exception:
                    pass

            try:
                process = subprocess.Popen(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    bufsize=1,
                    env=env,
                    cwd=PROJECT_ROOT,
                )
                for line in iter(process.stdout.readline, ""):
                    send_chunk(line.encode("utf-8"))
                process.stdout.close()
                process.wait()
                self.wfile.write(b"0\r\n\r\n")
            except Exception as e:
                err = f"\n[Error] {e}\n".encode("utf-8")
                send_chunk(err)
                try:
                    self.wfile.write(b"0\r\n\r\n")
                except Exception:
                    pass

        # ── /api/create-pod ───────────────────────────────────────────────
        elif parsed_path.path == "/api/create-pod":
            content_length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(content_length)
            try:
                payload = json.loads(raw)
            except Exception:
                body = json.dumps({"success": False, "output": "", "error": "Invalid JSON"}).encode("utf-8")
                self.send_response(400)
                self.send_header("Content-type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            name = payload.get("name", "")
            namespace = payload.get("namespace", "default")
            image = payload.get("image", "")
            command = payload.get("command")
            args = payload.get("args")
            env_vars = payload.get("env")
            labels = payload.get("labels")
            cpu_request = payload.get("cpu_request")
            memory_request = payload.get("memory_request")
            cpu_limit = payload.get("cpu_limit")
            memory_limit = payload.get("memory_limit")
            restart_policy = payload.get("restart_policy", "Never")
            image_pull_policy = payload.get("image_pull_policy", "IfNotPresent")

            # Build pod manifest
            manifest = {
                "apiVersion": "v1",
                "kind": "Pod",
                "metadata": {
                    "name": name,
                    "namespace": namespace,
                },
                "spec": {
                    "restartPolicy": restart_policy,
                    "containers": [{
                        "name": name,
                        "image": image,
                        "imagePullPolicy": image_pull_policy,
                    }],
                },
            }
            if labels:
                manifest["metadata"]["labels"] = labels

            container_spec = manifest["spec"]["containers"][0]
            if command:
                container_spec["command"] = command
            if args:
                container_spec["args"] = args
            if env_vars:
                container_spec["env"] = [
                    {"name": k, "value": v} for k, v in env_vars.items()
                ]

            # Resources
            resources = {}
            requests = {}
            limits = {}
            if cpu_request:
                requests["cpu"] = cpu_request
            if memory_request:
                requests["memory"] = memory_request
            if cpu_limit:
                limits["cpu"] = cpu_limit
            if memory_limit:
                limits["memory"] = memory_limit
            if requests:
                resources["requests"] = requests
            if limits:
                resources["limits"] = limits
            if resources:
                container_spec["resources"] = resources

            yaml_str = json.dumps(manifest)
            env_k, kc = _get_kubectl_env()
            result = {"success": False, "output": "", "error": None}

            try:
                apply_out = subprocess.run(
                    ["kubectl", "apply", "-f", "-"],
                    input=yaml_str, capture_output=True, text=True,
                    env=env_k, timeout=30
                )
                result["output"] = apply_out.stdout.strip()
                if apply_out.returncode != 0:
                    result["error"] = apply_out.stderr.strip() or apply_out.stdout.strip()
                else:
                    result["success"] = True
            except Exception as e:
                result["error"] = str(e)

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/run-script ───────────────────────────────────────────────
        elif parsed_path.path == "/api/run-script":
            content_length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(content_length)
            try:
                payload = json.loads(raw)
            except Exception:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b'{"error":"Invalid JSON"}')
                return

            script = payload.get("script", "")

            self.send_response(200)
            self.send_header("Content-type", "text/plain; charset=utf-8")
            self.send_header("Transfer-Encoding", "chunked")
            self.send_header("Connection", "close")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()

            def send_chunk(text: bytes):
                try:
                    hex_len = hex(len(text))[2:]
                    self.wfile.write((hex_len + "\r\n").encode())
                    self.wfile.write(text)
                    self.wfile.write(b"\r\n")
                    self.wfile.flush()
                except Exception:
                    pass

            tmp_file = None
            try:
                with tempfile.NamedTemporaryFile(
                    mode="w", suffix=".sh", delete=False, dir=PROJECT_ROOT
                ) as tmp:
                    tmp.write(script)
                    tmp_file = tmp.name
                os.chmod(tmp_file, 0o755)

                env_k, kc = _get_kubectl_env()
                env_k.update({
                    "TERM": "xterm-color",
                    "FORCE_COLOR": "1",
                })
                process = subprocess.Popen(
                    ["bash", tmp_file],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    bufsize=1,
                    env=env_k,
                    cwd=PROJECT_ROOT,
                )
                for line in iter(process.stdout.readline, ""):
                    send_chunk(line.encode("utf-8"))
                process.stdout.close()
                process.wait()
                self.wfile.write(b"0\r\n\r\n")
            except Exception as e:
                err = f"\n[Error] {e}\n".encode("utf-8")
                send_chunk(err)
                try:
                    self.wfile.write(b"0\r\n\r\n")
                except Exception:
                    pass
            finally:
                if tmp_file and os.path.isfile(tmp_file):
                    os.unlink(tmp_file)

        # ── /api/save-kubeconfig ──────────────────────────────────────────
        elif parsed_path.path == "/api/save-kubeconfig":
            global _ACTIVE_KUBECONFIG
            content_length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(content_length)
            result = {"success": False, "path": None, "auth_type": None, "error": None}
            try:
                payload = json.loads(raw)
            except Exception:
                self.send_response(400)
                self.send_header("Content-type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"success": False, "error": "Invalid JSON"}).encode())
                return

            kc_content = payload.get("content", "").strip()
            kc_name    = payload.get("name", "").strip() or "kubeconfig-custom.yaml"
            merge      = payload.get("merge", False)
            set_active = payload.get("set_active", True)

            if not kc_content:
                result["error"] = "Missing 'content'"
            else:
                # Sanitise filename
                safe_name = _re.sub(r'[^a-zA-Z0-9._-]', '-', kc_name)
                if not safe_name.endswith((".yaml", ".yml")):
                    safe_name += ".yaml"

                # Detect auth type from content
                auth_type = "unknown"
                try:
                    import yaml as _yaml
                    _kc = _yaml.safe_load(kc_content)
                    if isinstance(_kc, dict):
                        for _u in (_kc.get("users") or []):
                            _ui = (_u or {}).get("user") or {}
                            if _ui.get("token"):
                                auth_type = "token"; break
                            if _ui.get("exec"):
                                auth_type = "exec/oidc"; break
                            if _ui.get("client-certificate-data") or _ui.get("client-certificate"):
                                auth_type = "certificate"; break
                except ImportError:
                    if _re.search(r'^\s+token:', kc_content, _re.MULTILINE):
                        auth_type = "token"
                    elif _re.search(r'^\s+exec:', kc_content, _re.MULTILINE):
                        auth_type = "exec/oidc"
                    elif _re.search(r'client-certificate', kc_content):
                        auth_type = "certificate"
                except Exception:
                    pass

                try:
                    if merge:
                        # Merge into ~/.kube/config
                        kube_dir = os.path.expanduser("~/.kube")
                        os.makedirs(kube_dir, exist_ok=True)
                        tmp_path = os.path.join(kube_dir, ".kc-tmp-merge.yaml")
                        with open(tmp_path, "w") as _f:
                            _f.write(kc_content)
                        os.chmod(tmp_path, 0o600)
                        default_cfg = os.path.join(kube_dir, "config")
                        if os.path.isfile(default_cfg):
                            merged = subprocess.run(
                                ["kubectl", "config", "view", "--merge", "--flatten"],
                                env={**os.environ, "KUBECONFIG": default_cfg + ":" + tmp_path},
                                capture_output=True, text=True
                            )
                            if merged.returncode == 0:
                                with open(default_cfg, "w") as _f:
                                    _f.write(merged.stdout)
                                os.chmod(default_cfg, 0o600)
                                save_path = default_cfg
                            else:
                                result["error"] = "kubectl merge failed: " + merged.stderr[:200]
                                save_path = None
                        else:
                            import shutil as _sh
                            _sh.copy2(tmp_path, default_cfg)
                            os.chmod(default_cfg, 0o600)
                            save_path = default_cfg
                        if os.path.isfile(tmp_path):
                            os.unlink(tmp_path)
                    else:
                        # Save to project's generated/ directory
                        save_dir = GEN_DIR
                        os.makedirs(save_dir, exist_ok=True)
                        save_path = os.path.join(save_dir, safe_name)
                        with open(save_path, "w") as _f:
                            _f.write(kc_content)
                        os.chmod(save_path, 0o600)

                    if save_path and not result.get("error"):
                        result["success"] = True
                        result["path"]    = save_path
                        result["auth_type"] = auth_type
                        if set_active and not merge:
                            _ACTIVE_KUBECONFIG = save_path
                except Exception as _e:
                    result["error"] = str(_e)

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/set-kubeconfig ───────────────────────────────────────────
        elif parsed_path.path == "/api/set-kubeconfig":
            content_length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(content_length)
            result = {"success": False, "path": None, "error": None}
            try:
                payload = json.loads(raw)
            except Exception:
                self.send_response(400)
                self.send_header("Content-type", "application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(json.dumps({"success": False, "path": None, "error": "Invalid JSON"}).encode("utf-8"))
                return

            kc_path = payload.get("path", "")
            if not kc_path:
                result["error"] = "Missing 'path' in request body"
            elif not os.path.isabs(kc_path):
                result["error"] = "Path must be absolute"
            elif not os.path.isfile(kc_path):
                result["error"] = f"File not found: {kc_path}"
            elif not os.access(kc_path, os.R_OK):
                result["error"] = f"File is not readable: {kc_path}"
            else:
                _ACTIVE_KUBECONFIG = kc_path
                result["success"] = True
                result["path"] = kc_path

            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        # ── /api/toggle-module ───────────────────────────────────────────
        elif parsed_path.path == "/api/toggle-module":
            content_length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(content_length)
            try:
                payload = json.loads(raw)
            except Exception:
                self.send_response(400)
                self.end_headers()
                self.wfile.write(b'{"error":"Invalid JSON"}')
                return

            mod_name = payload.get("module", "")
            enable = payload.get("enable", True)
            tfvars_path = os.path.join(PROJECT_ROOT, "config", "terraform.tfvars")

            if os.path.isfile(tfvars_path):
                import shutil, fcntl
                shutil.copy2(tfvars_path, tfvars_path + ".bak")
                with open(tfvars_path, "r+") as f:
                    fcntl.flock(f, fcntl.LOCK_EX)
                    try:
                        lines = f.readlines()
                        f.seek(0)
                        f.truncate()
                        for line in lines:
                            if ('name = "' + mod_name + '"') in line:
                                if enable:
                                    line = line.replace("# {", "{").replace("#{", "{")
                                else:
                                    if not line.strip().startswith("#"):
                                        line = "  # " + line.lstrip()
                            f.write(line)
                    finally:
                        fcntl.flock(f, fcntl.LOCK_UN)

            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(b'{"success": true}')

        # ── /api/enable-all-modules ──────────────────────────────────────
        elif parsed_path.path == "/api/enable-all-modules":
            tfvars_path = os.path.join(PROJECT_ROOT, "config", "terraform.tfvars")
            if os.path.isfile(tfvars_path):
                import shutil, fcntl
                shutil.copy2(tfvars_path, tfvars_path + ".bak")
                with open(tfvars_path, "r+") as f:
                    fcntl.flock(f, fcntl.LOCK_EX)
                    try:
                        lines = f.readlines()
                        f.seek(0)
                        f.truncate()
                        for line in lines:
                            if 'name =' in line and 'channel =' in line and line.strip().startswith('#'):
                                line = line.replace("# {", "{").replace("#{", "{")
                            f.write(line)
                    finally:
                        fcntl.flock(f, fcntl.LOCK_UN)

            self.send_response(200)
            self.send_header("Content-type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(b'{"success": true}')

        else:
            self.send_response(404)
            self.send_header("Content-Length", "9")
            self.end_headers()
            self.wfile.write(b"Not Found")

    def log_message(self, format, *args):
        pass


if __name__ == "__main__":
    class ThreadedTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
        allow_reuse_address = True
        daemon_threads = True

    try:
        with ThreadedTCPServer(("0.0.0.0", PORT), RequestHandler) as httpd:
            print("\033[1;36m✈️  BTP Kyma Web UI initialized.\033[0m")
            print(f"\033[0;32m   Dashboard URL: http://localhost:{PORT}\033[0m")
            print("\033[2m   (Press Ctrl+C to terminate Server)\033[0m\n")

            def open_browser():
                time.sleep(1.5)
                webbrowser.open(f"http://localhost:{PORT}")

            threading.Thread(target=open_browser, daemon=True).start()
            httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n\033[1;31mServer stopped.\033[0m")
    except OSError as e:
        print(f"\033[1;31mError binding to port {PORT}: {e}\033[0m")
