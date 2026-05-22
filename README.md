# Spektr RMM — Repositório do Projeto

**Remote Monitoring & Management Proprietário**
Versão 2.3.1 — 2026 — Breno Mattos Vilela (CEO)

---

## Estrutura do Projeto

```
spektr-rmm/
├── agent/                   ← Agente Windows (Go)
│   ├── main.go              ← Código principal: WMI, hash, telemetria, WebSocket
│   └── go.mod               ← Dependências Go
│
├── backend/                 ← API + Workers (Node.js / TypeScript)
│   ├── src/
│   │   ├── workers/
│   │   │   └── ai-worker.ts ← Worker autônomo de IA Preditiva (Cron + OpenAI)
│   │   └── routes/
│   │       └── api-routes.ts ← Rotas Next.js: /api/ai/* e /api/lifecycle/*
│   ├── package.json
│   └── tsconfig.json
│
├── db/
│   └── schema.sql           ← Schema completo MySQL/Aurora com particionamento
│
├── frontend/
│   ├── pricing-page.jsx     ← Página de preços (4 planos + Empresarial)
│   └── dashboard-prototype.jsx ← Protótipo navegável completo do dashboard
│
├── docs/
│   ├── Spektr_RMM_Documentacao_Completa_v4.docx  ← Documentação estratégica atualizada
│   └── Spektr_Brand_Guidelines_v2.docx           ← Manual de identidade visual
│
├── docker-compose.yml       ← Ambiente local: MySQL + Redis + Backend + Frontend
├── Makefile                 ← Comandos: make dev, make build-agent, make deploy-*
└── .env.example             ← Template de variáveis de ambiente
```

## Início Rápido (Dev Local)

```bash
# 1. Copie as variáveis de ambiente
cp .env.example backend/.env
# Edite backend/.env e adicione sua OPENAI_API_KEY

# 2. Suba todos os serviços com Docker
docker compose up -d

# 3. Acesse:
#    Dashboard:  http://localhost:3000
#    API:        http://localhost:3001
#    DB (GUI):   http://localhost:8080
```

## Compilar o Agente Windows

```powershell
# No Windows, com Go 1.21+ instalado:
cd agent
go mod tidy
go build -ldflags="-s -w -H=windowsgui" -o spektr-agent.exe .
```

## Documentação Completa

Ver `docs/Spektr_RMM_Documentacao_Completa_v4.docx` — inclui:
- Planos comerciais (Básico, Intermediário, Premium, Empresarial, MSPs)
- Arquitetura técnica completa (seções 11.1–11.9)
- Custos operacionais e validação de preços
- Estrutura jurídica e capital inicial
- Roadmap de desenvolvimento

# SPEKTR-RMM
