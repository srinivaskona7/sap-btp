# Keycloak OIDC — Kubernetes Authentication Setup

> Cluster: `my-kyma-cluster` (SAP BTP Kyma, AWS us10)
> API Server: `https://api.c-8bd426f.kyma.ondemand.com`
> Keycloak: `https://keycloak.c-8bd426f.kyma.ondemand.com`

---

## Architecture

```
Developer (kubectl)
      │
      │  Bearer token (id_token from Keycloak)
      ▼
Kubernetes API Server (Gardener-managed)
      │
      │  TokenReview webhook
      ▼
Gardener OIDC Webhook Authenticator (in seed)
      │
      │  Validates JWT signature using inline JWKS
      ▼
OpenIDConnect CRD (keycloak-kyma)
      │
      │  User identity + groups extracted
      ▼
RBAC: ClusterRoleBinding (cluster-admins → cluster-admin)
```

---

## Prerequisites

- `kubectl` installed
- `kubectl-oidc_login` installed: `brew install int128/kubelogin/kubelogin`
- Admin access to the cluster (`kubeconfig-token.yaml`)
- Keycloak deployed in the cluster (namespace: `keycloak`)

---

## Step 1 — Fix Keycloak Proxy Headers

Keycloak runs behind Istio (TLS-terminating proxy). Without proxy headers, it generates `http://` issuer URLs causing JWT validation failures.

**Problem symptoms:**
- Admin console shows: *"Timeout when waiting for 3rd party check iframe message"*
- OIDC discovery returns `http://` instead of `https://` issuer

**Fix — patch the ConfigMap:**

```bash
kubectl patch configmap keycloak-env-vars -n keycloak --type merge -p '{
  "data": {
    "KC_HOSTNAME": "keycloak.c-8bd426f.kyma.ondemand.com",
    "KC_PROXY_HEADERS": "xforwarded",
    "KC_HOSTNAME_STRICT": "false",
    "KEYCLOAK_PRODUCTION": "true"
  }
}'

kubectl rollout restart statefulset keycloak -n keycloak
kubectl rollout status statefulset keycloak -n keycloak
```

**Verify issuer is now `https://`:**

```bash
curl -sk "https://keycloak.c-8bd426f.kyma.ondemand.com/auth/realms/kyma/.well-known/openid-configuration" \
  | python3 -c "import json,sys; d=json.load(sys.stdin); print('issuer:', d['issuer'])"
# issuer: https://keycloak.c-8bd426f.kyma.ondemand.com/auth/realms/kyma
```

---

## Step 2 — Get Keycloak Admin Token

```bash
KC_URL="https://keycloak.c-8bd426f.kyma.ondemand.com/auth"

TOKEN=$(curl -sk -X POST "$KC_URL/realms/master/protocol/openid-connect/token" \
  -d "client_id=admin-cli" \
  -d "username=admin" \
  -d "password=admin-password-123" \
  -d "grant_type=password" \
  | python3 -c "import json,sys; print(json.load(sys.stdin)['access_token'])")
```

**Keycloak admin credentials:**

| Field    | Value                 |
|----------|-----------------------|
| URL      | `https://keycloak.c-8bd426f.kyma.ondemand.com/auth/admin` |
| Username | `admin`               |
| Password | `admin-password-123`  |

> Credentials are stored in secret: `kubectl get secret keycloak -n keycloak -o jsonpath='{.data.admin-password}' | base64 -d`

---

## Step 3 — Create Keycloak OIDC Client

```bash
KC_URL="https://keycloak.c-8bd426f.kyma.ondemand.com/auth"
REALM="kyma"

curl -sk -X POST "$KC_URL/admin/realms/$REALM/clients" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "clientId": "kubectl",
    "name": "kubectl",
    "description": "kubectl OIDC authentication",
    "enabled": true,
    "publicClient": true,
    "standardFlowEnabled": true,
    "directAccessGrantsEnabled": true,
    "redirectUris": ["http://localhost:8000", "http://localhost:18000"],
    "webOrigins": ["*"],
    "protocol": "openid-connect"
  }'
```

**Add groups claim mapper** (includes group membership in id_token):

```bash
CLIENT_UUID=$(curl -sk "$KC_URL/admin/realms/$REALM/clients?clientId=kubectl" \
  -H "Authorization: Bearer $TOKEN" \
  | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")

curl -sk -X POST "$KC_URL/admin/realms/$REALM/clients/$CLIENT_UUID/protocol-mappers/models" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "groups",
    "protocol": "openid-connect",
    "protocolMapper": "oidc-group-membership-mapper",
    "consentRequired": false,
    "config": {
      "full.path": "false",
      "id.token.claim": "true",
      "access.token.claim": "true",
      "claim.name": "groups",
      "userinfo.token.claim": "true"
    }
  }'
```

---

## Step 4 — Create Group and User

**Create group `cluster-admins`:**

```bash
curl -sk -X POST "$KC_URL/admin/realms/$REALM/groups" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "cluster-admins"}'
```

**Create user `kube-user`:**

```bash
curl -sk -X POST "$KC_URL/admin/realms/$REALM/users" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "username": "kube-user",
    "email": "kube-user@example.com",
    "firstName": "Kube",
    "lastName": "User",
    "enabled": true,
    "credentials": [{"type": "password", "value": "Kube@1234", "temporary": false}]
  }'
```

**Add user to group:**

```bash
GROUP_ID=$(curl -sk "$KC_URL/admin/realms/$REALM/groups?search=cluster-admins" \
  -H "Authorization: Bearer $TOKEN" \
  | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")

USER_ID=$(curl -sk "$KC_URL/admin/realms/$REALM/users?username=kube-user" \
  -H "Authorization: Bearer $TOKEN" \
  | python3 -c "import json,sys; print(json.load(sys.stdin)[0]['id'])")

curl -sk -X PUT "$KC_URL/admin/realms/$REALM/users/$USER_ID/groups/$GROUP_ID" \
  -H "Authorization: Bearer $TOKEN"
```

**Verify token contains groups claim:**

```bash
TOKEN_USER=$(curl -sk -X POST "$KC_URL/realms/$REALM/protocol/openid-connect/token" \
  -d "client_id=kubectl" \
  -d "username=kube-user" \
  -d "password=Kube@1234" \
  -d "grant_type=password" \
  -d "scope=openid")

echo $TOKEN_USER | python3 -c "
import json,sys,base64
d=json.load(sys.stdin)
payload = d['id_token'].split('.')[1]
payload += '=' * (4 - len(payload) % 4)
claims = json.loads(base64.b64decode(payload))
print('username:', claims.get('preferred_username'))
print('groups:',   claims.get('groups'))
print('aud:',      claims.get('aud'))
"
# username: kube-user
# groups: ['cluster-admins']
# aud: kubectl
```

---

## Step 5 — Configure Kubernetes OIDC (Gardener OpenIDConnect CRD)

> **Note:** SAP BTP Kyma clusters use Gardener's `OpenIDConnect` CRD instead of API server flags.
> The inline JWKS (`jwks.keys`) is **required** because the Gardener seed cannot reach the Keycloak instance inside the shoot cluster to fetch JWKS dynamically.

**Get JWKS signing key (base64-encoded):**

```bash
JWKS_B64=$(curl -sk "https://keycloak.c-8bd426f.kyma.ondemand.com/auth/realms/kyma/protocol/openid-connect/certs" | \
  python3 -c "
import json,sys,base64
d=json.load(sys.stdin)
sig_key = next(k for k in d['keys'] if k.get('use') == 'sig')
print(base64.b64encode(json.dumps({'keys': [sig_key]}).encode()).decode())
")
```

**Apply OpenIDConnect resource:**

```bash
cat <<EOF | kubectl apply -f -
apiVersion: authentication.gardener.cloud/v1alpha1
kind: OpenIDConnect
metadata:
  name: keycloak-kyma
spec:
  issuerURL: https://keycloak.c-8bd426f.kyma.ondemand.com/auth/realms/kyma
  clientID: kubectl
  usernameClaim: preferred_username
  usernamePrefix: "-"
  groupsClaim: groups
  groupsPrefix: "-"
  supportedSigningAlgs:
    - RS256
  jwks:
    keys: "$JWKS_B64"
EOF
```

**Apply ClusterRoleBinding (group → cluster-admin):**

```bash
cat <<EOF | kubectl apply -f -
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: keycloak-cluster-admins
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: cluster-admin
subjects:
  - kind: Group
    name: cluster-admins
    apiGroup: rbac.authorization.k8s.io
EOF
```

---

## Step 6 — Verify Authentication

**Check registered OIDC providers:**

```bash
kubectl get openidconnects
# NAME            ISSUER                                                    AUDIENCES   USERNAME CLAIM       GROUPS CLAIM
# keycloak-kyma   https://keycloak.c-8bd426f.kyma.ondemand.com/...          ["kubectl"] preferred_username   groups
# kyma-oidc-0     https://kyma.accounts.ondemand.com                        ...         sub                  groups
```

**Test TokenReview directly:**

```bash
KC_URL="https://keycloak.c-8bd426f.kyma.ondemand.com/auth"
ID_TOKEN=$(curl -sk -X POST "$KC_URL/realms/kyma/protocol/openid-connect/token" \
  -d "client_id=kubectl" \
  -d "username=kube-user" \
  -d "password=Kube@1234" \
  -d "grant_type=password" \
  -d "scope=openid" \
  | python3 -c "import json,sys; print(json.load(sys.stdin)['id_token'])")

cat <<EOF | kubectl create -f - -o json | python3 -c "
import json,sys
s=json.load(sys.stdin)['status']
print('authenticated:', s['authenticated'])
print('username:', s['user']['username'])
print('groups:', s['user']['groups'])
"
apiVersion: authentication.k8s.io/v1
kind: TokenReview
spec:
  token: "$ID_TOKEN"
EOF
# authenticated: True
# username: kube-user
# groups: ['cluster-admins', 'system:authenticated']
```

**Test kubectl with token directly:**

```bash
kubectl --token="$ID_TOKEN" get pods -A
kubectl --token="$ID_TOKEN" get nodes
kubectl --token="$ID_TOKEN" auth whoami
```

---

## Step 7 — Kubeconfig Files

Two kubeconfig files are provided:

### `kubeconfig-oidc.yaml` — Password grant (CI/CD, scripting)

Credentials embedded, non-interactive:

```bash
kubectl --kubeconfig=kubeconfig-oidc.yaml get pods -A
kubectl --kubeconfig=kubeconfig-oidc.yaml auth whoami
```

### `kubectl-trail-grant.yaml` — Auth code grant (interactive / browser login)

Opens browser on first use, then caches token:

```bash
kubectl --kubeconfig=kubectl-trail-grant.yaml get pods
# Opens browser → login with kube-user / Kube@1234 → token cached
```

---

## Useful Verification Commands

```bash
# Check all OIDC providers registered on the cluster
kubectl get openidconnects

# Check ClusterRoleBinding
kubectl get clusterrolebinding keycloak-cluster-admins -o yaml

# Check who you are (with OIDC kubeconfig)
kubectl --kubeconfig=kubectl-trail-grant.yaml auth whoami

# Check Keycloak pods
kubectl get pods -n keycloak

# Get admin password from secret
kubectl get secret keycloak -n keycloak \
  -o jsonpath='{.data.admin-password}' | base64 -d && echo

# Decode a Keycloak id_token manually
KC_URL="https://keycloak.c-8bd426f.kyma.ondemand.com/auth"
curl -sk -X POST "$KC_URL/realms/kyma/protocol/openid-connect/token" \
  -d "client_id=kubectl&username=kube-user&password=Kube@1234&grant_type=password&scope=openid" \
  | python3 -c "
import json,sys,base64
d=json.load(sys.stdin)
p=d['id_token'].split('.')[1]+'=='
print(json.dumps(json.loads(base64.b64decode(p+'==')), indent=2))
"

# Verify JWKS signing keys
curl -sk "https://keycloak.c-8bd426f.kyma.ondemand.com/auth/realms/kyma/protocol/openid-connect/certs" \
  | python3 -c "
import json,sys
for k in json.load(sys.stdin)['keys']:
    print(f'kid={k[\"kid\"][:20]}  alg={k[\"alg\"]}  use={k[\"use\"]}')
"
```

---

## Summary

| Component | Value |
|-----------|-------|
| Keycloak URL | `https://keycloak.c-8bd426f.kyma.ondemand.com/auth` |
| Realm | `kyma` |
| OIDC Client | `kubectl` (public) |
| Test User | `kube-user` / `Kube@1234` |
| Group | `cluster-admins` → `cluster-admin` ClusterRole |
| OpenIDConnect CRD | `keycloak-kyma` |
| ClusterRoleBinding | `keycloak-cluster-admins` |
| Kubeconfig (password) | `kubeconfig-oidc.yaml` |
| Kubeconfig (browser) | `kubectl-trail-grant.yaml` |

---

## Key Notes

1. **Inline JWKS required** — The Gardener seed cannot reach Keycloak's JWKS endpoint from its network. Always provide `jwks.keys` (base64-encoded signing key) in the `OpenIDConnect` spec.

2. **Use `id_token` not `access_token`** — The `id_token` has `aud: kubectl` (matching the OpenIDConnect config). The `access_token` has `aud: account` and will be rejected.

3. **`groups` is a claim, not a scope** — Do not add `--oidc-extra-scope=groups` in the kubeconfig exec args; it causes an `invalid_scope` error.

4. **Two OIDC providers coexist** — `kyma-oidc-0` (SAP's built-in) and `keycloak-kyma` (self-hosted) both work simultaneously. The API server tries both.

5. **Keycloak proxy config** — Always set `KC_HOSTNAME`, `KC_PROXY_HEADERS=xforwarded`, and `KEYCLOAK_PRODUCTION=true` when running behind Istio. Without these, the issuer URL is `http://` instead of `https://`.
