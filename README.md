# Spektr RMM — Remote Monitoring & Management Enterprise

> **Plataforma corporativa proprietária de monitoramento remoto de ativos, telemetria contínua, acesso e suporte remoto, IA preditiva e gerenciamento de parque computacional da Objetiva Atacadista da Construção.**

[![Status](https://img.shields.io/badge/Status-Produção%20Ativa-00965E?style=flat-square)](https://spektr.objetivaatacadista.com.br)
[![Frontend](https://img.shields.io/badge/Frontend-spektr.objetivaatacadista.com.br-0E2E9B?style=flat-square)](https://spektr.objetivaatacadista.com.br)
[![API Backend](https://img.shields.io/badge/API-api--spektr.objetivaatacadista.com.br-blueviolet?style=flat-square)](https://api-spektr.objetivaatacadista.com.br)
[![Agente Windows](https://img.shields.io/badge/Agente%20Windows-Go%20v2.50.45.0-00ADD8?style=flat-square&logo=go)](agent/)
[![Fastify](https://img.shields.io/badge/Fastify-5.7.2-000000?style=flat-square&logo=fastify)](https://fastify.dev)
[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-000000?style=flat-square&logo=next.js)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19.2.8-61DAFB?style=flat-square&logo=react)](https://react.dev)
[![MySQL](https://img.shields.io/badge/MySQL-8.0-4479A1?style=flat-square&logo=mysql)](https://mysql.com)
[![Redis](https://img.shields.io/badge/Redis-IoRedis-DC382D?style=flat-square&logo=redis)](https://redis.io)

---

## 1. Visão Geral & Propósito

O **Spektr RMM** é a solução de telemetria e gestão de infraestrutura de TI da **Objetiva Atacadista da Construção**. 

Projetado para substituir ferramentas legadas e caras de mercado (como TeamViewer, AnyDesk, Datto e NinjaRMM), o Spektr combina um agente leve de baixo consumo em Go instalado nas estações de trabalho e servidores com um backend assíncrono em Fastify e um dashboard executivo em Next.js.

### Principais Recursos & Capacidades:
1. **Agente Windows Nativo em Go (v2.50.45.0)**:
   * Consumo mínimo de hardware (< 20MB de RAM e < 0.5% de CPU).
   * Coleta profunda de hardware e SO via WMI (CPU, RAM, Discos, GPUs, Temperatura, Processos ativos).
   * Comunicação contínua via WebSocket criptografado (`wss://api-spektr.objetivaatacadista.com.br/ws`).
   * **Mecanismo Store-and-Forward**: Armazenamento local em SQLite caso a internet caia, descarregando os dados automaticamente assim que a conexão é restabelecida sem perda de histórico.
2. **Suporte & Desktop Remoto Seguro**:
   * Captura de tela em tempo real e controle remoto sem dependência de DLLs pesadas ou VNC de terceiros.
   * Utilização de chamadas Win32 nativas (`WTSQueryUserToken`, `CreateProcessAsUser`) para operar mesmo em telas de bloqueio do Windows (Session 1 / UAC).
3. **IA Preditiva de Falhas de TI (`ai-worker.ts`)**:
   * Worker autônomo com suporte multimodelo (Anthropic Claude, Google Gemini e OpenAI).
   * Análise proativa de anomalias de hardware (ex: disco rígido atingindo 95% de capacidade ou perda súbita de pacotes na filial).
4. **Governança & Rastreabilidade de Chaves**:
   * Validação rígida de integridade por chave mestre (`agent_keys`).

---

## 2. Arquitetura da Solução

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                             ESTAÇÕES & SERVIDORES WINDOWS                        │
└──────────────────────────────────────────────────────────────────────────────────┘
   [spektr-agent.exe (Go v2.50.45.0)] ─── Windows Service (SpektrAgent)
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
* **Linguagem**: Go (Golang) `1.21+`
* **Arquitetura**: x86_64 Windows Service nativo (`golang.org/x/sys/windows`)
* **Persistência Local**: SQLite store-and-forward
* **Comunicação**: Gorilla WebSocket com TLS e reconexão exponencial com jitter

### Backend API & Workers (`/backend`):
* **Framework**: Fastify `^5.7.2`
* **Linguagem**: TypeScript `^5.3.3` (executado via `ts-node` em dev / compilado em prod)
* **WebSockets**: `@fastify/websocket ^11.3.0`
* **Cache & Filas**: Redis (`ioredis ^6.0.0` e `@upstash/redis ^1.38.2`)
* **Banco de Dados**: MySQL 8.0 (`mysql2 ^3.23.4`)
* **Segurança**: `@fastify/helmet`, `@fastify/rate-limit`, `jose ^6.2.10`, `bcrypt ^6.0.0`
* **Inteligência Artificial**: Anthropic Claude (`^0.120.0`), Google Gemini (`^0.24.1`), OpenAI (`^4.28.4`)

### Frontend Dashboard (`/frontend`):
* **Framework**: Next.js `16.4.6`
* **Biblioteca UI**: React `19.2.8`
* **Estilização**: Tailwind CSS `^4` + Shadcn UI
* **Gerenciamento de Estado**: TanStack React Query `^5.101.4`
* **Gráficos**: Recharts `^3.8.1`
* **Mapas**: MapLibre GL `^6.17.0`

---

## 4. Estrutura de Diretórios Detalhada

```
SPEKTR-RMM/
│
├── agent/                      # Código-fonte do Agente Windows em Go
│   ├── main.go                 # Ponto de entrada, loop de serviço, WMI e WebSocket
│   ├── go.mod                  # Declaração de dependências Go
│   └── spektr-agent.exe        # Binário compilado final (v2.50.45.0)
│
├── backend/                    # API Fastify e Workers de IA
│   ├── src/
│   │   ├── index.ts            # Ponto de entrada Fastify, rotas HTTP e handler /ws
│   │   ├── routes/             # Rotas de telemetria, autenticação e dispositivos
│   │   ├── services/           # Lógica de banco, Redis e validação de chaves
│   │   ├── workers/            # Processamento de IA preditiva (ai-worker.ts)
│   │   └── scripts/            # Seed de administradores e chaves mestras
│   ├── package.json            # Dependências da API
│   └── tsconfig.json           # Configurações do compilador TypeScript
│
├── frontend/                   # Dashboard administrativo em Next.js
│   ├── src/                    # Código-fonte do dashboard
│   │   ├── app/                # Next.js App Router (páginas e layouts)
│   │   ├── components/         # Componentes Shadcn, gráficos Recharts e modais
│   │   └── hooks/              # Hooks do TanStack Query para atualização automática
│   ├── package.json            # Dependências do frontend
│   └── next.config.ts          # Configurações do Next.js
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
.\spektr-agent.exe -service install -key "REDACTED_MASTER_KEY"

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
* **API Backend**: [`https://api-spektr.objetivaatacadista.com.br`](https://api-spektr.objetivaatacadista.com.br)
* **WebSocket Endpoint**: `wss://api-spektr.objetivaatacadista.com.br/ws`
* **Política de Redirecionamento**: As conexões `/ws` são preservadas contra redirecionamentos HTTP 308 no Fastify, garantindo conectividade estável para centenas de agentes Windows simultâneos.
