# 🌐 Nginx to Kyma Reverse Proxy: Architectural Deep Dive

This document provides a comprehensive technical breakdown of the Proof of Concept (PoC) where we configure an external **Nginx Server** to act as a secure reverse proxy for applications running on **SAP Kyma (Kubernetes)**.

## 📚 Table of Contents

1.  [High-Level Architecture](#high-level-architecture)
2.  [The Request Flow: Step-by-Step](#the-request-flow-step-by-step)
3.  [Component Deep Dive](#component-deep-dive)
    - [3.1 Nginx (The Entry Point)](#31-nginx-the-entry-point)
    - [3.2 Kyma APIRule (The Gatekeeper)](#32-kyma-apirule-the-gatekeeper)
    - [3.3 Istio & Envoy (The Magic Mesh)](#33-istio--envoy-the-magic-mesh)
4.  [Why This Works: The "Host" Header Trick](#why-this-works-the-host-header-trick)
5.  [Trace & Analysis](#trace--analysis-decoding-your-json-response) (Understanding the JSON output)
6.  [Network & Proxy Settings](#network--proxy-settings) (SNAT & Trusted Proxies)
7.  [Deep Dive: numTrustedProxies](#deep-dive-numtrustedproxies)
8.  [Security: ACLs & Source IP](#security-acls--source-ip)
9.  [Gateway & ACL Concepts](#gateway--acl-concepts)
10. [Deep Dive: How APIRule Works](#deep-dive-how-apirule-works)
11. [Example: Annotating an APIRule](#example-annotating-an-apirule) (**New!**)
12. [Technical Glossary](#technical-glossary)
13. [Validation & Commands](#-validation--commands)

---

## High-Level Architecture

We are bridging two worlds: a **Custom Domain** hosted on a standard Linux server (`sri1.srinivaskona.life`) and a microservice running in a **Kyma Kubernetes Cluster**.

```
       User (Browser)
            │
            ▼
+-------------------------+
|   Nginx Reverse Proxy   |  (13.233.199.126)
|   (SSL Termination)     |
+-------------------------+
            │
            ▼
+-------------------------+
|  Kyma Ingress Gateway   |  (Envoy Proxy)
+-------------------------+
            │
            ▼
+-------------------------+
|      App Pod            |
+-------------------------+
```

---

## The Request Flow: Step-by-Step

Here is exactly what happens when you type `https://sri1.srinivaskona.life/kyma/` in your browser.

### 1️⃣ The Client Request

- **Source**: Your Browser (Laptop/VPN)
- **Destination**: `sri1.srinivaskona.life` (Resolved DNS: `13.233.199.126`)
- **Protocol**: HTTPS (Port 443)

### 2️⃣ Nginx Processing (The Reverse Proxy)

The request hits our Nginx server. Nginx acts as the **Edge Router**.

- **SSL Termination**: Nginx decrypts the HTTPS traffic using Let's Encrypt certificates.
- **Path Rewrite**: It sees `/kyma/` and strips it off (rewrites to `/`).
- **Header Manipulation** (CRITICAL STEP):
  - Sets `Host` to the internal Kyma domain (`httpbin-test2...`). **Why?** Because Kyma's Ingress only accepts traffic addressed to _its_ known hosts.
  - Sets `X-Original-Host` to `sri1.srinivaskona.life`. **Why?** To preserve the original custom domain so the app knows where the user actually came from.
- **Forwarding**: It re-encrypts the traffic and sends it to the Kyma Ingress Gateway.

### 3️⃣ Kyma Ingress Gateway (Envoy)

The request arrives at the Kyma cluster's public Load Balancer.

- **Listener**: It listens on port 443.
- **Routing**: It looks at the `Host` header we set in Nginx (`httpbin-test2...`). It matches this against the **VirtualService** created by our APIRule.
- **Header Injection**: Envoy automatically appends the connecting IP (Nginx's IP) to `X-Forwarded-For`.
- **Kyma Override**: Kyma's controller automatically injects `x-forwarded-host` with its own internal domain. _This is why we needed `X-Original-Host`!_

### 4️⃣ The Application Pod

The request reaches the pod.

- **Sidecar (Envoy)**: Verify traffic policies (mTLS).
- **Application**: Receives the request and processes it.

---

## Component Deep Dive

### 3.1 Nginx (The Entry Point)

**Role**: Reverse Proxy & SSL Terminator.
**Key Config**:

```nginx
location /kyma/ {
    rewrite ^/kyma/(.*) /$1 break;
    proxy_pass https://httpbin-test2.b53c68d.kyma.ondemand.com;

    # 1. Trick Kyma into accepting the request
    proxy_set_header Host httpbin-test2.b53c68d.kyma.ondemand.com;

    # 2. Save the REAL domain for the app
    proxy_set_header X-Original-Host sri1.srinivaskona.life;
}
```

### 3.2 Kyma APIRule (The Gatekeeper)

**Role**: Defines how a service is exposed to the internet.
**Technically**: It's a Custom Resource Definition (CRD) provided by Kyma. Behind the scenes, the **API Gateway Controller** converts this `APIRule` into an **Istio VirtualService** and **Istio Gateway**.
**Our Config**:

- **Host**: `httpbin-test2...` (The internal Kyma address)
- **Access Strategy**: `no_auth` (Public access)

### 3.3 Istio & Envoy (The Magic Mesh)

**Istio** is the "Service Mesh" that manages traffic within Kyma.
**Envoy** is the high-performance proxy "engine" that Istio uses.

- **Ingress Gateway**: An Envoy proxy responding to external traffic. It handles load balancing and routing rules.
- **Sidecar Proxy**: A tiny Envoy container running _inside_ every application pod. It intercepts all traffic in/out of the pod, handling security (mTLS), observability (logging), and traffic splitting.

**Why Envoy?**
It natively understands HTTP/2, gRPC, and modern web protocols. It handles the `X-Forwarded-For` chain automatically, ensuring you always know the client's true IP.

---

## Why This Works: The "Host" Header Trick

Kyma's Ingress Gateway is configured to **only** allow traffic if the `Host` header matches a rule defined in an `APIRule` or `VirtualService`.

If we sent `Host: sri1.srinivaskona.life` directly to Kyma:

> 🚫 **Kyma says**: "I don't know who 'sri1' is. 404 Not Found."

So, Nginx performs a "man-in-the-middle" translation:

1.  **Incoming**: `Host: sri1.srinivaskona.life`
2.  **Translation**: Nginx changes it to `Host: httpbin-test2.kyma...`
3.  **Outgoing**: Kyma receives the expected host.
    > ✅ **Kyma says**: "Ah, 'httpbin-test2', I know you. Come on in."

But the app still needs to know the user visited `sri1`. That's why we pass `X-Original-Host` as a "note" attached to the request.

---

## Trace & Analysis: Decoding Your JSON Response

When you curl `https://sri1.srinivaskona.life/kyma/`, the app returns a JSON object. Here's how to read it:

```json
{
  "headers": {
    // 🔥 1. The Real Destination
    // Nginx rewrote "sri1..." to this internal domain so Kyma accepts it.
    "host": "httpbin-test2.b53c68d.kyma.ondemand.com",

    // 🔥 2. The Original Source Domain
    // This is the custom header we added in Nginx. The app reads this to know the true domain.
    "x-original-host": "sri1.srinivaskona.life",

    // 🔥 3. The Path of Travel (IP Chain)
    // [Client IP] -> [Kyma Ingress IP]
    // Envoy automatically maintains this list.
    "x-forwarded-for": "17.233.173.107, 240.243.226.80",

    // 🔥 4. Protocol Security
    // Confirms the user connected via HTTPS initially.
    "x-forwarded-proto": "https",

    // 🔥 5. Kyma's Override
    // Kyma automatically sets this to its own domain.
    // If we relied only on this, the app would think it's running on "kyma.ondemand.com"
    "x-forwarded-host": "httpbin-test2.b53c68d.kyma.ondemand.com"
  }
}
```

---

## Network & Proxy Settings

### `numTrustedProxies`

You asked if `numTrustedProxies` configuration (or lack thereof) is an issue.
**Status: No Issue ✅**

- **Default Behavior**: Istio/Envoy defaults to trusting the immediate downstream for basic header processing.
- **Our Setup**: Nginx successfully passes the `X-Forwarded-For` header containing your Client IP (`17.233...`). Envoy accepts this and appends the internal source IP it sees (`240...`).
- **Result**: The application receives the full chain `17.233..., 240...`. Your app can correctly identify the client IP as the first entry in this list.

### `externalTrafficPolicy: Cluster`

You might wonder why the Nginx IP (`13.233...`) isn't explicitly visible in `x-forwarded-for`.

- The Kyma Ingress Service uses `externalTrafficPolicy: Cluster`.
- This causes **Source NAT (SNAT)**: The traffic arriving at the Ingress Pod appears to come from an internal Kubernetes Node IP (or CNI IP) rather than the external Nginx IP.
- **Impact**: Neutral. We don't strictly need the Nginx IP in the trace for logic, as long as the **Client IP is preserved**—which it is!

---

## Deep Dive: numTrustedProxies

What happens if we tweak this setting?

| Setting         | Behavior                                                                                                           | Impact on Your Setup                                                                                                                                |
| :-------------- | :----------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0 (Default)** | Envoy trusts **NO** X-Forwarded-For headers from the outside. It treats the immediate connecting IP as the client. | **Current Status**. Envoy sees the internal Cluster IP (SNAT). XFF has your Client IP, but Envoy doesn't treat it as authoritative for ACLs.        |
| **1**           | Envoy trusts the **last 1 proxy** in the chain. It pops 1 IP off the stack to find the Client IP.                  | **This Fixes ACLs**. Envoy trusts the "SNAT" hop. It looks inside XFF, sees `17.233...` (from Nginx), and treats it as the authoritative Client IP. |
| **2**           | Envoy trusts the **last 2 proxies**. It pops 2 IPs off.                                                            | **Breaks Things**. Envoy would trust `17.233...` (Client IP) as a _proxy_ and look for _another_ IP behind it. Since there isn't one, logic breaks. |

**Recommendation**: Set `numTrustedProxies: 1` if you need IP-based ACLs on Kyma.

---

## Security: ACLs & Source IP

> ⚠️ **Critical Check**: Will an ACL policy for `17.x.x.x` (Apple CIDR) work out-of-the-box?
> **Answer: NO, it will FAIL.**

Detailed breakdown:

### Why Source IP ACLs fail by default

Usually, ACLs (Istio AuthorizationPolicy) check the **direct source IP** of the packet arriving at the Ingress Gateway.

1.  **Physical Connection**: The packet arrives from the Nginx Server (`13.233.199.126`), NOT from your client (`17.x.x.x`).
2.  **SNAT**: Due to `externalTrafficPolicy: Cluster`, even the Nginx IP is masked by an internal Cluster IP (`10.x.x.x`).
3.  **Result**: The policy sees a source IP of `10.x.x.x`. It checks if `10.x.x.x` matches `17.x.x.x` -> **DENY**.

### How to Fix This (If you needed ACLs)

To make ACLs work based on the **Client IP** in `X-Forwarded-For`:

1.  **RequestAuthentication**: Use `request.auth.claims["ip"]` if authenticated. (Recommended)
2.  **Use Header Matching**: Create an AuthorizationPolicy that specifically inspects the `X-Forwarded-For` header:
    ```yaml
    rules:
      - when:
          - key: request.headers[x-forwarded-for]
            values: ["17.233.*"] # Pseudo logic
    ```
    _(Note: This is brittle because headers can be spoofed unless your gateway strictly strips untrusted headers)_
3.  **Configure `numTrustedProxies`**: Set this deep in the Istio MeshConfig so Envoy extracts the real Client IP from `X-Forwarded-For` and treats it as the authoritative `source.ip`.

---

## Gateway & ACL Concepts

### 1. Ingress Gateway vs. Istio Gateway: Are they the same?

**Conceptually?** Configured together, they act as one unit.
**Technically?** They are two different things that work in tandem:

- **Ingress Gateway (The Workload/Deployable)**:
  This is the **actual Pod** (Envoy) running in the cluster. It receives traffic, handles SSL, and routes packets. Think of it as the "Hardware" (even though it's software).
- **Istio Gateway (The Configuration)**:
  This is a **Kubernetes Resource (CRD)**. It _configures_ the Ingress Gateway pod—telling it which ports to open (e.g., 443) and which domains (`*.kyma...`) to listen for. Think of it as the "Settings".

**In Kyma**: The API Gateway Controller automatically creates an `Istio Gateway` resource for you when you make an `APIRule`.

### 2. Does ACL work with Ingress Gateway?

**YES!**
You apply an **AuthorizationPolicy** to the Ingress Gateway workload.

Example (Selector targeting the gateway):

```yaml
apiVersion: security.istio.io/v1beta1
kind: AuthorizationPolicy
metadata:
  name: deny-bad-ips
  namespace: istio-system
spec:
  selector:
    matchLabels:
      app: istio-ingressgateway # 🔥 Targets the Gateway Pod
  action: DENY
  rules:
    - from:
        - source:
            ipBlocks: ["1.2.3.4/32"]
```

This policy tells the Gateway pod (Envoy) to drop connections from `1.2.3.4`.

---

## Deep Dive: How APIRule Works

You asked: _"The APIRule creates the Istio Gateway validation for you automatically. How is this implemented?"_

It uses the **Operator Pattern**. There is a dedicated piece of software running in your cluster called the **API Gateway Controller**.

### The Automation Workflow

1.  **You Apply YAML**: You apply an `APIRule` CRD to the cluster.
2.  **Controller Wakes Up**: The API Gateway Controller is "watching" for new APIRules. It sees yours.
3.  **Translation Logic**: The Controller reads your specialized Kyma syntax and translates it into standard Istio resources.

### The Mapping Table

| Your APIRule Config           | Becomes Istio Resource                              | Purpose                                                                                                             |
| :---------------------------- | :-------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| `spec.gateway: kyma-gateway`  | **Gateway (CRD)**                                   | Updates or references the existing Ingress Gateway listener configuration to accept traffic for your specific host. |
| `spec.service.name` + `port`  | **VirtualService**                                  | Creates routing rules sending traffic from the Gateway to your internal K8s Service.                                |
| `spec.rules.accessStrategies` | **RequestAuthentication** + **AuthorizationPolicy** | If you enable JWT/OAuth, it creates these policies to enforce security. If `no_auth`, it skips them.                |
| `spec.rules.mutators`         | **VirtualService** (Header operations)              | Adds `headers.request.set` logic to the VirtualService (like our `X-Forwarded-Proto`).                              |

### Why use APIRule instead of native Istio?

- **Simplicity**: You define 1 file instead of 3 (Gateway + VirtualService + AuthorizationPolicy).
- **Safety**: The Controller validates your config before applying it, preventing you from breaking the entire cluster ingress with a bad regex.

---

## Example: Annotating an APIRule

Here is a full `APIRule` example that generates all three Istio resources (`VirtualService`, `RequestAuthentication`, `AuthorizationPolicy`).

```yaml
apiVersion: gateway.kyma-project.io/v1beta1
kind: APIRule
metadata:
  name: secured-httpbin
  namespace: test2
spec:
  # -------------------------------------------------------------
  # 🧱 ISTIO GATEWAY (The "Listener")
  # This line tells the controller to attach this rule to the main
  # Ingress Gateway. It ensures port 443 is open for this host.
  # -------------------------------------------------------------
  gateway: kyma-system/kyma-gateway

  host: httpbin.kyma.example.com

  # -------------------------------------------------------------
  # 🔀 VIRTUAL SERVICE (The "Router")
  # Target the 'httpbin' service on port 8000.
  # "When traffic hits this host, send it here."
  # -------------------------------------------------------------
  service:
    name: httpbin
    port: 8000

  rules:
    - path: /.*
      methods: ["GET"]

      # -------------------------------------------------------------
      # 🛡️ REQUEST AUTHENTICATION (The "Validator")
      # & AUTHORIZATION POLICY (The "Enforcer")
      #
      # This block triggers the creation of TWO resources:
      # 1. RequestAuthentication: Validates the JWT signature using the issuer URL.
      # 2. AuthorizationPolicy: Ensures a valid token is present before allowing access.
      # -------------------------------------------------------------
      accessStrategies:
        - handler: jwt
          config:
            trusted_issuers: ["https://accounts.google.com"]
            jwks_uris: ["https://www.googleapis.com/oauth2/v3/certs"]

      # -------------------------------------------------------------
      # 🔀 VIRTUAL SERVICE (Header Modification)
      # This block injects header manipulation rules directly into
      # the generated VirtualService.
      # -------------------------------------------------------------
      mutators:
        - handler: header
          config:
            headers:
              X-Forwarded-Proto: "https"
```

### Summary of What Happens Here

1.  **Routing**: Traffic to `httpbin.kyma.example.com` -> `httpbin` service (via **VirtualService**).
2.  **Security**: User MUST possess a valid Google JWT token (checked by **RequestAuthentication**). User MUST be authenticated to pass (enforced by **AuthorizationPolicy**).
3.  **Headers**: Every request gets `X-Forwarded-Proto: https` added (via **VirtualService** request manipulation).

---

## Technical Glossary

| Term                | Definition                                                                                                                                     |
| :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| **Reverse Proxy**   | A server (Nginx) that sits in front of backend servers and forwards client requests to them. Used for security, caching, and load balancing.   |
| **Ingress Gateway** | The entry point for a Kubernetes cluster. It routes external traffic to internal services. In Kyma, this is powered by **Istio**.              |
| **VirtualService**  | An Istio configuration object that defines traffic routing rules (e.g., "Route traffic for `host.com` to Service A").                          |
| **APIRule**         | A Kyma-specific simplified wrapper around VirtualService + Access Rule (OAuth/JWT). Easier to use than raw Istio.                              |
| **Sidecar**         | A helper container (Envoy) that runs alongside your main app container in the same Pod.                                                        |
| **X-Forwarded-For** | A standard HTTP header for identifying the originating IP address of a client connecting to a web server through an HTTP proxy.                |
| **mTLS**            | Mutual TLS. A security practice where both the client and server confirm each other's identity via certificates. Istio uses this between pods. |

---

## 🛠 Validation & Commands

### 1. Check Public Access

Run this from your local terminal:

```bash
curl -sk https://sri1.srinivaskona.life/kyma/
```

### 2. Verify Nginx Config (on Server)

SSH into `13.233.199.126`:

```bash
cat /etc/nginx/conf.d/srinivaskona.conf
```

### 3. Verify Kyma Config (on Cluster)

Check the VirtualService created by the APIRule:

```bash
kubectl get virtualservice -n test2 -o yaml
```

You will see the route rules matching the host `httpbin-test2...`.

---

## 🔗 Related Resources

- **Nginx Documentation**: [https://nginx.org/en/docs/](https://nginx.org/en/docs/)
- **Kyma Project**: [https://kyma-project.io/](https://kyma-project.io/)
- **Istio / Envoy**: [https://istio.io/latest/docs/](https://istio.io/latest/docs/)
