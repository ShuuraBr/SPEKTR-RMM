# Spektr RMM — Remote Monitoring & Management Enterprise

> **Plataforma corporativa proprietária de monitoramento remoto de ativos, telemetria contínua, acesso e suporte remoto, IA preditiva e gerenciamento de parque computacional da Objetiva Atacadista da Construção.**

[![Status](https://img.shields.io/badge/Status-Produção%20Ativa-00965E?style=flat-square)](https://spektr.objetivaatacadista.com.br)
[![Frontend](https://img.shields.io/badge/Frontend-spektr.objetivaatacadista.com.br-0E2E9B?style=flat-square)](https://spektr.objetivaatacadista.com.br)
[![Site Institucional](https://img.shields.io/badge/Institucional-institucional.spektr.objetivaatacadista.com.br-00965E?style=flat-square)](https://institucional.spektr.objetivaatacadista.com.br)
[![API Backend](https://img.shields.io/badge/API-api--spektr.objetivaatacadista.com.br-blueviolet?style=flat-square)](https://api-spektr.objetivaatacadista.com.br)
[![Agente Windows](https://img.shields.io/badge/Agente%20Windows-Go%20v2.50.52-00ADD8?style=flat-square&logo=go)](agent/)
[![Fastify](https://img.shields.io/badge/Fastify-5.12.8-000000?style=flat-square&logo=fastify)](https://fastify.dev)
[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-000000?style=flat-square&logo=next.js)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19.3.1-61DAFB?style=flat-square&logo=react)](https://react.dev)
[![Tailwind](https://img.shields.io/badge/Tailwind-4.3.5-06B6D4?style=flat-square&logo=tailwindcss)](https://tailwindcss.com)
[![MySQL](https://img.shields.io/badge/MySQL-8.0-4479A1?style=flat-square&logo=mysql)](https://mysql.com)
[![Redis](https://img.shields.io/badge/Redis-IoRedis%20%2B%20Upstash-DC382D?style=flat-square&logo=redis)](https://redis.io)

---

## 1. Visão Geral & Propósito

O **Spektr RMM** é a solução de telemetria e gestão de infraestrutura de TI da **Objetiva Atacadista da Construção**. 

Projetado para substituir ferramentas legadas e caras de mercado (como TeamViewer, AnyDesk, Datto e NinjaRMM), o Spektr combina um agente leve de baixo consumo em Go instalado nas estações de trabalho e servidores com um backend assíncrono em Fastify e um dashboard executivo em Next.js.

### Principais Recursos & Capacidades (Identidade Visual v3.0):
1. **Agente Windows Nativo em Go (`v2.50.52` — Go 1.26.0)**:
   * Consumo mínimo de hardware (< 20MB de RAM e < 0.5% de CPU), blindado contra encerramento acidental e compatível com `sc.exe` em Windows pt-BR.
   * Coleta profunda de hardware e SO via WMI (CPU, RAM, Discos, GPUs, Temperatura, Processos ativos e inventário de software).
   * Comunicação contínua via WebSocket criptografado (`wss://api-spektr.objetivaatacadista.com.br/ws`).
   * **Fila Persistente Offline (Store-and-Forward SQLite)**: Armazena comandos e telemetria localmente via `modernc.org/sqlite` em quedas de rede e sincroniza automaticamente na reconexão.
   * **Patching 3rd-Party via Winget & App Store 1-Clique**: Atualização centralizada de aplicativos de terceiros e instalação remota com 1 clique diretamente pelo painel.
   * **Motor Self-Healing Condicional**: Ações corretivas automáticas baseadas em regras/políticas quando serviços ou métricas ultrapassam limiares críticos.
   * **Auto-Update In-Place Infalível**: Atualização remota automatizada via rename de binário e runner `cmd` com verificação de checksum SHA-256.
2. **Suporte & Desktop Remoto Seguro (RDP / WTS)**:
   * Captura de tela em tempo real e controle remoto nativo sem dependência de DLLs ou VNC de terceiros.
   * Chamadas Win32 nativas (`WTSQueryUserToken`, `CreateProcessAsUser`) com popup de autorização em sessões WTS e operação em telas de bloqueio/UAC.
3. **Webhooks Corporativos & IA Preditiva (`ai-worker.ts` + `webhooks.routes.ts`)**:
   * Alertas instantâneos via **Webhooks para WhatsApp, Microsoft Teams e Slack**.
   * Worker autônomo de IA preditiva multimodelo (**Anthropic Claude**, **Google GenAI** e **OpenAI**) para detecção proativa de falhas de disco, memória e rede.
4. **Site Institucional v3.0 & SEO Técnico (`spektr-site/`)**:
   * Identidade visual v3.0 com barra de espectro, alternância Dark/Light Mode, partículas 3D, `robots.txt`, `sitemap.xml`, Open Graph, schemas JSON-LD, `llms.txt`, Termos de Serviço e Política de Privacidade.

---

## 2. Arquitetura da Solução

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             ESTAÇÕES & SERVIDORES WINDOWS                        │
└──────────────────────────────────────────────────────────────────────────────────┘
   [spektr-agent.exe (Go v2.50.52)] ─── Windows Service (SpektrAgent)
         │
         ├── WMI Engine: Monitoramento de CPU, RAM, SMART de Discos, Rede
         ├── SQLite Local Buffer: Fila de contingência store-and-forward
         └── Win32 Screen Capture: Desktop remoto em tempo real
         │
         ▼ [Conexão Persistente WebSocket com TLS 1.3]
┌──────────────────────────────────────────────────────────────────────────────────┐
│                       BACKEND FASTIFY & WORKERS (Porta 3001/3002)                │
└──────────────────────────────────────────────────────────────────────────────────┘
   [api-spektr.objetivaatacadista.com.br]
         │
         ├── Router HTTP Fastify 5 + WebSockets (@fastify/websocket em /ws)
         ├── Validação de Master Keys (agent_keys) e Zod Schemas
         ├── Redis Pub/Sub (IoRedis) para distribuição horizontal de eventos
         │
         ├── Workers em Background:
         │   └── ai-worker.ts (Análise Preditiva de Incidentes com LLMs)
         │
         └── MySQL 8.0 Database (Particionamento temporal de métricas)
                                              │
                                              ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│                      FRONTEND NEXT.JS 16 (Porta 3000)                            │
└──────────────────────────────────────────────────────────────────────────────────┘
   [spektr.objetivaatacadista.com.br]
         │
         ├── Next.js 16 + React 19 + TanStack Query
         ├── Grid de Máquinas (Online / Offline / Alertas Críticos)
         ├── Painel de Telemetria com Recharts (Gráficos em tempo real)
         ├── Terminal Web e Visualizador de Tela Remoto (Canvas interativo)
         └── Relatórios Executivos em PDF e Excel (JSPDF + SheetJS)
```

---

## 3. Tecnologias, Linguagens & Versões

### Agente Windows (`/agent`):
* **Linguagem**: Go (Golang) `1.26.0` (binário atual `v2.50.52`)
* **Arquitetura**: x86_64 Windows Service nativo (`golang.org/x/sys v0.50.0`)
* **Persistência Local**: SQLite store-and-forward (`modernc.org/sqlite v1.62.0`)
* **Comunicação & Coleta**: Gorilla WebSocket (`v1.5.3`), WMI (`v1.2.4`), Winget CLI, Win32 WTS

### Backend API & Workers (`/backend` — `v2.50.50`):
* **Framework**: Fastify `^5.12.8`
* **Linguagem**: TypeScript `^5.3.3`
* **WebSockets**: `@fastify/websocket ^11.3.7`
* **Cache & Filas**: Redis (`ioredis ^6.0.0` e `@upstash/redis ^1.41.0`)
* **Banco de Dados**: MySQL 8.0 (`mysql2 ^3.24.6`)
* **Segurança & Validação**: `@fastify/helmet ^13.2.0`, `@fastify/rate-limit ^11.2.2`, `jose ^6.2.18`, `bcrypt ^6.0.0`, `otpauth ^9.6.0`, `zod ^4.6.7`
* **Inteligência Artificial**: Anthropic Claude (`^0.120.0`), Google GenAI (`@google/genai ^3.6.1`), OpenAI (`^4.28.4`)

### Frontend Dashboard (`/frontend`):
* **Framework**: Next.js `16.4.6`
* **Biblioteca UI**: React `19.3.1`
* **Estilização**: Tailwind CSS `^4.3.5` + Shadcn UI (`^4.23.0`) + Radix UI (`^1.8.1`) + Lucide React (`^1.76.0`)
* **Gerenciamento de Estado**: TanStack React Query `^5.108.0`
* **Gráficos & Mapas**: Recharts `^3.11.0`, MapLibre GL `^6.19.0`, JSPDF `^4.2.1`, SheetJS (`xlsx 0.20.3`)

---

## 4. Estrutura de Diretórios Detalhada

```
SPEKTR-RMM/
│
├── agent/                      # Código-fonte do Agente Windows em Go (v2.50.52)
│   ├── main.go                 # Ponto de entrada, serviço Windows, WMI, Winget, Self-Healing, RDP e WS
│   ├── go.mod                  # Declaração de dependências Go 1.26
│   └── spektr-agent.exe        # Binário compilado final (v2.50.52)
│
├── backend/                    # API Fastify 5.12 e Workers de IA (v2.50.50)
│   ├── src/
│   │   ├── index.ts            # Ponto de entrada Fastify, rotas HTTP e handler /ws
│   │   ├── routes/             # admin, agent, ai, audit, auth, deploy, groups, machines, patches, policies, reports, scripts, webhooks
│   │   ├── services/           # Lógica de banco, Redis, self-healing e validação de chaves
│   │   ├── workers/            # Processamento de IA preditiva (ai-worker.ts)
│   │   └── scripts/            # Seed de administradores e chaves mestras
│   ├── package.json            # Dependências da API
│   └── tsconfig.json           # Configurações do compilador TypeScript
│
├── frontend/                   # Dashboard administrativo em Next.js 16 + React 19.3
│   ├── app/                    # App Router: admin, ai, audit, auth, deploy, inventory, login, map, patches, policies, privacidade, processes, rdp, reports, resilience, scripts, settings, telemetry, terminal, termos
│   ├── components/             # Componentes Shadcn, Identidade v3.0, gráficos Recharts e modais
│   ├── package.json            # Dependências do frontend
│   └── next.config.mjs         # Configurações do Next.js
│
├── spektr-site/                # Site Institucional v3.0 (SEO, JSON-LD, sitemap, llms.txt, Dark/Light)
├── desktop/                    # Utilitários e recursos de captura desktop/RDP
├── founder/                    # Materiais executivos e governança do produto
│
├── db/                         # Schemas e scripts de migração MySQL
│   └── schema.sql              # DDL de dispositivos, métricas, alertas e agent_keys
│
├── docs/                       # Documentação técnica e manuais corporativos
├── docker-compose.yml          # Orquestração local de contêineres (MySQL + Redis)
├── Makefile                    # Automação de compilação do agente e deploy
└── README.md                   # Este manual oficial de arquitetura e operação
```

---

## 5. Como Compilar & Instalar o Agente Windows

### Compilação do Agente (Windows com Go 1.21+):
```powershell
cd "H:\00 - HTML\SPEKTR-RMM\agent"
go mod tidy
go build -ldflags="-s -w -H=windowsgui" -o spektr-agent.exe .
```

### Instalação como Serviço do Windows:
Abra o PowerShell como **Administrador** e execute:
```powershell
# 1. Copie o executável para uma pasta protegida
mkdir "C:\Program Files\SpektrRMM"
copy .\spektr-agent.exe "C:\Program Files\SpektrRMM\"
cd "C:\Program Files\SpektrRMM"

# 2. Instale e configure a chave mestre da empresa
.\spektr-agent.exe -service install -key "<SUA_MASTER_AGENT_KEY>"

# 3. Inicie o serviço
.\spektr-agent.exe -service start
```

### Verificação de Logs do Agente:
Os logs diários são gerados em:
```
C:\Windows\Temp\spektr_agent_AAAA-MM-DD.log
```
Uma conexão bem-sucedida registra: `[WS] connected to wss://api-spektr.objetivaatacadista.com.br/ws`.

---

## 6. Variáveis de Ambiente & Configuração

### Backend (`backend/.env`):
| Variável | Tipo | Descrição |
| :--- | :--- | :--- |
| `PORT` | Número | Porta da API Fastify (Padrão: `3001` ou `3002`) |
| `NODE_ENV` | String | `production` ou `development` |
| `DATABASE_URL` | URL | String de conexão MySQL `mysql://user:pass@host:3306/db` |
| `REDIS_URL` | URL | Conexão com a instância Redis para Pub/Sub e cache |
| `JWT_SECRET` | String | Chave de assinatura dos tokens de autenticação |
| `MASTER_AGENT_KEY` | Hex | Chave mestre pré-autorizada para pareamento rápido |
| `ANTHROPIC_API_KEY`| String | Chave de integração Claude para análise preditiva |
| `OPENAI_API_KEY`   | String | Chave de fallback para análise de incidentes |

### Frontend (`frontend/.env`):
| Variável | Tipo | Descrição |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_API_URL` | URL | `https://api-spektr.objetivaatacadista.com.br` |
| `NEXT_PUBLIC_WS_URL`  | URL | `wss://api-spektr.objetivaatacadista.com.br/ws` |

---

## 7. Como Executar o Backend e Frontend Localmente

```bash
# 1. Iniciar os serviços auxiliares (MySQL + Redis)
docker compose up -d

# 2. Executar o backend Fastify
cd backend
npm install
npm run dev

# 3. Executar o frontend Next.js (em outro terminal)
cd ../frontend
npm install
npm run dev
```

---

## 8. Produção, Deploy & Infraestrutura Hostinger

* **Frontend Oficial**: [`https://spektr.objetivaatacadista.com.br`](https://spektr.objetivaatacadista.com.br)
* **Site Institucional**: [`https://institucional.spektr.objetivaatacadista.com.br`](https://institucional.spektr.objetivaatacadista.com.br)
* **API Backend**: [`https://api-spektr.objetivaatacadista.com.br`](https://api-spektr.objetivaatacadista.com.br)
* **WebSocket Endpoint**: `wss://api-spektr.objetivaatacadista.com.br/ws`
* **Política de Redirecionamento**: As conexões `/ws` são preservadas contra redirecionamentos HTTP 308 no Fastify, garantindo conectividade estável para centenas de agentes Windows simultâneos.
