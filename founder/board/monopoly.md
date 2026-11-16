# Monopoly lens
Score: 6/10 | Vote: FUND IF

## What is strong
- **Genuinely superior engineering in the agent core**: A compiled native Go agent consuming < 15MB RAM and < 0.1% CPU is objectively 5x to 10x lighter and faster than bloated .NET/Java/Python-based legacy agents (which frequently consume 150MB+ RAM and trigger Windows background lag). In older client machines or virtualized desktops, this is a real, measurable performance moat.
- **Defensible niche in Brazilian regulatory compliance (LGPD + Local Currency)**: Global RMM giants (NinjaOne, Datto, ManageEngine, ConnectWise) price in US Dollars (or peg exchange rates) and treat Brazilian compliance as an afterthought. Spektr offers native BRL pricing, local NF-e billing, and an immutable SHA-256 audit log specifically mapped to LGPD requirements.
- **Proprietary predictive hardware AI**: Moving beyond static threshold alerts (e.g. "Disk > 90%") into actual heuristic decay prediction provides a meaningful feature differentiation.

## What would kill it (the top 3, most dangerous first)
1. **The Distribution Bottleneck (The 50% Rule)**: RMM is an enterprise B2B sale with high inertia and sticky switching costs. MSPs do not casually rip out existing agents across hundreds of endpoints. Without a clear, systematic distribution engine to capture the first 50-100 MSP accounts, the business will starve from long sales cycles.
2. **Lack of Network Effects**: Device #1,000 adds almost zero network utility to Device #1. Spektr is a pure utility software, not a platform with network effects. If a well-funded competitor offers a cheaper clone or an open-source alternative (e.g. Tactical RMM, MeshCentral) gains polish, customer retention relies purely on switching friction.
3. **Severe Multi-Platform Gap**: Enterprises and modern MSPs increasingly manage mixed fleets (Windows + macOS + Linux + mobile). Being 100% Windows-only locks Spektr out of modern tech startups, creative agencies, and heterogeneous IT environments, capping addressable market size.

## The questions I would ask the founder
- What is the "secret"—what does Spektr know about Brazilian MSPs or Windows endpoint telemetry that NinjaOne or Action1 does not?
- Exactly who are the first 20 paying customers, how will you get their attention, and what will customer acquisition cost (CAC) look like?
- How does Spektr prevent a copycat once an MSP sees how clean the Go agent is? Where is the long-term moat (switching cost, proprietary data models, or ecosystem integrations)?

## If FUND IF: the conditions
- **Condition 1: Dominate a micro-monopoly first**: Do not market as a "general RMM for everyone". Own a hyper-specific, defensible sub-segment first: e.g., "The lightweight, LGPD-compliant RMM for Brazilian mid-market retail & logistics chains" or "The RMM designed specifically for regional MSPs serving Windows desktop fleets".
- **Condition 2: Build an automatic migration bridge**: Create a 1-click silent migration script that automatically uninstalls competitor agents (AnyDesk, TeamViewer, Tactical, Ninja) and replaces them with Spektr via GPO/PowerShell, destroying the switching cost barrier.
- **Condition 3: Engineer data-driven durability**: Use aggregated telemetry across all client endpoints to train proprietary hardware failure models that get more accurate as more machines join, creating an actual data moat.
