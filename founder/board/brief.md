# Board Briefing: Spektr RMM

## 1. Executive Summary
Spektr RMM is a proprietary, enterprise-grade Remote Monitoring and Management (RMM) platform specifically designed to monitor, manage, automate, and secure distributed Windows workstation and server fleets.

## 2. Target Market and Buyer Persona
- **Primary Audience**: Managed Service Providers (MSPs), IT outsourcing consultancies, and internal IT departments in medium-to-large multi-branch enterprises in Brazil and Latin America.
- **Pain Points Solved**:
  - High operational costs and technician downtime caused by physical on-site travel.
  - Blind spots in distributed hardware inventory (missing parts, unmonitored disk/memory decay).
  - Security threats, unauthorized USB usage, unpatched software, and compliance exposure under Brazilian data privacy laws (LGPD).
  - Heavy, bloated legacy RMM software that hogs endpoint memory and CPU (>200MB RAM, high background latency).

## 3. Core Architecture and Value Proposition
- **Ultra-lightweight Go Agent**: Compiles to a single standalone binary under 10MB (`spektr-agent.exe`), consuming less than 15-30MB RAM and under 0.1% CPU as a Windows `NT AUTHORITY\SYSTEM` service.
- **Zero Trust Security**: Secure WSS communication over port 443 with HMAC authentication and Cloudflare proxy edge.
- **Predictive AI Engine**: Background workers analyzing telemetry heuristics to forecast hardware degradation before physical breakdowns occur.
- **Integrated Tooling**: Unified single pane of glass combining real-time hardware telemetry, active/passive remote screen and terminal access, silent software deploy, automated Windows patch management, and cryptographic audit trails (SHA-256).

## 4. Commercial Model & Pricing Tiers
- **Basic Plan**: R$ 1,200/month + R$ 2,500 one-off setup (up to 100 devices). Hardware/software inventory, basic telemetry (CPU/RAM/disk), 2FA dashboard, PDF health reports.
- **Intermediate Plan (Flagship)**: R$ 2,400/month + R$ 4,500 one-off setup (up to 200 devices). Adds active/passive remote access, USB blocking/tracking, silent deployment, hybrid geolocation (IP+GPS), immutable LGPD audit trail, Windows patch management, and remote PowerShell scripts.
- **Premium Plan**: R$ 4,200/month + R$ 7,000 one-off setup (up to 300 devices). Adds predictive AI hardware failure alerts, deep hardware hashing, extended 10TB retention, automated LGPD reports, and 4h SLA.
- **Enterprise Plan**: Custom pricing (Unlimited devices, multi-tenant multi-branch isolation, full white-label, on-premise installation option, corporate SSO Azure AD/Okta, 24/7 support with 1h SLA).
- Annual payment discount: 10% off monthly subscriptions.

## 5. Current State of Development
- Development version: v2.50+ complete.
- Functional native Go agent, Fastify Node.js API, Next.js web dashboard, Electron desktop client, and production-ready marketing website.
- Technical documentation, architecture diagrams, and brand guidelines already authored.
