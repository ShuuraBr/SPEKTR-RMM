# Board Briefing: Spektr RMM (Round 2 Evaluation)

## 1. Executive Summary
Spektr RMM has incorporated the board's and market's core feedback:
1. Implemented `spektr-switch.ps1` in repository for automated silent migration from NinjaOne, Datto, Atera, AnyDesk, and TeamViewer without reboots.
2. Formally integrated the MSP Velocity offer on the public landing page with Setup ZERO on annual subscriptions (saving R$ 4,500), 14-day free pilot for up to 15 endpoints without credit card, and 30-day "Zero Technical Dispatch" money-back guarantee.
3. Updated pricing display with interactive Annual/Monthly toggle (10% discount on annual subscriptions).

## 2. Target Market and Buyer Persona
- **Primary Audience**: Managed Service Providers (MSPs), IT outsourcing consultancies, and internal IT departments in medium-to-large multi-branch enterprises in Brazil and Latin America.
- **Pain Points Solved**:
  - High operational costs and technician downtime caused by physical on-site travel.
  - Blind spots in distributed hardware inventory (missing parts, unmonitored disk/memory decay).
  - Security threats, unauthorized USB usage, unpatched software, and compliance exposure under Brazilian data privacy laws (LGPD).
  - Heavy, bloated legacy RMM software that hogs endpoint memory and CPU (>200MB RAM, high background latency).
  - High friction and technician labor to switch between RMM solutions.

## 3. Core Architecture and Value Proposition
- **Ultra-lightweight Go Agent**: Compiles to a single standalone binary under 10MB (`spektr-agent.exe`), consuming less than 15-30MB RAM and under 0.1% CPU as a Windows `NT AUTHORITY\SYSTEM` service.
- **Zero Trust Security**: Secure WSS communication over port 443 with HMAC authentication and Cloudflare proxy edge.
- **Predictive AI Engine**: Background workers analyzing telemetry heuristics to forecast hardware degradation before physical breakdowns occur.
- **Integrated Tooling**: Unified single pane of glass combining real-time hardware telemetry, active/passive remote screen and terminal access, silent software deploy, automated Windows patch management, and cryptographic audit trails (SHA-256).
- **Automated Migration Engine**: `spektr-switch.ps1` script to detect, uninstall legacy tools, and register Spektr silently in batch via GPO.

## 4. Commercial Model & Pricing Tiers (With Setup ZERO on Annual)
- **Basic Plan**: R$ 1,080/mo annual (R$ 1,200 monthly) with Setup ZERO. Up to 100 devices.
- **Intermediate Plan (Flagship)**: R$ 2,160/mo annual (R$ 2,400 monthly) with Setup ZERO (R$ 4,500 savings). Up to 200 devices. Includes remote access, USB blocking, silent deploy, geolocation, audit logs, patch management, and `spektr-switch.ps1`.
- **Premium Plan**: R$ 3,780/mo annual (R$ 4,200 monthly) with Setup ZERO (R$ 7,000 savings). Up to 300 devices. Adds predictive AI hardware failure alerts, deep hardware hashing, extended 10TB retention, automated LGPD reports, and 4h SLA.
- **Enterprise Plan**: Custom pricing (Unlimited devices, multi-tenant multi-branch isolation, full white-label, on-premise installation option, corporate SSO Azure AD/Okta, 24/7 support with 1h SLA).
- **Risk-Free Entry**: 14-day free pilot for 15 machines + 30-day money-back guarantee.
