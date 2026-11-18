# ⚡ Spektr RMM — Remote Monitoring & Management

> **Plataforma Proprietária de Monitoramento, Gestão de Ativos, Telemetria e Suporte Remoto**  
> **Objetiva Atacadista da Construção** | Versão 2.50.45 (Fastify 5 / Next.js / Go Agent)

---

## 📌 1. Visão Geral & Capacidades do Sistema

O **Spektr RMM** é a solução definitiva de monitoramento e gestão remota de estações de trabalho e servidores Windows da **Objetiva Atacadista da Construção**. Desenvolvido com foco estrito em **latência zero, consumo enxuto de recursos (< 20MB de RAM no cliente) e resiliência total contra quedas de rede**.

### Principais Módulos Operacionais:
1. **Inventário Completo de Hardware e Software**:
   - Detecção profunda via WMI e Windows API: Placa-mãe, modelo de CPU, pentes de memória RAM (DDR4/DDR5), GPUs ativas, discos (SMART, espaço, modelo) e relação de todos os softwares instalados com versão.
2. **Telemetria Contínua de Sub-Segundo**:
   - Coleta e transmissão em tempo real: Uso de CPU (%), temperatura, consumo de RAM (MB), tráfego de rede (KB/s upload/download), velocidade de I/O de disco e usuário conectado na console ativa.
3. **Resiliência Offline (Store-and-Forward SQLite)**:
   - Se a máquina perder a conexão com a internet, todos os eventos de telemetria, logs e mudanças são retidos localmente em banco SQLite seguro (`spektr_buffer.db`). Assim que a rota se restabelece, a fila é descarregada sem perda de dados.
4. **Terminal PowerShell & Execução Remota de Scripts**:
   - Acesso interativo a terminal silencioso em tempo real com privilégios de `SYSTEM` ou de usuário logado.
5. **Deploy Silencioso de Aplicativos (.exe / .msi)**:
   - Instalação remota em lote de pacotes corporativos sem interrupção do operador.
6. **Gerenciamento de Atualizações do Windows (Patch Management)**:
   - Escaneamento de vulnerabilidades, listagem de KBs pendentes e instalação forçada de correções críticas.
7. **Controle de Bloqueio de USB & Dispositivos Móveis**:
   - Aplicação instantânea de políticas de restrição de pendrives e mídias removíveis para proteção contra exfiltração de dados (LGPD).
8. **Motor de IA Preditiva & Saúde de Ativos**:
   - Worker autônomo em background que analisa degradação de discos, picos anômalos de temperatura e prevê manutenções corretivas antes da parada da máquina.

---

## 🏗️ 2. Arquitetura Multi-Camadas

```mermaid
flowchart TD
    subgraph ClientEndpoints ["Parque de Máquinas Clientes (Windows 10/11 / Server)"]
        AgentSvc["spektr-agent.exe (Windows Service - Go)"]
        WatchdogSvc["spektr-watchdog.exe (Auto-Recuperação)"]
        LocalBuffer[("spektr_buffer.db (SQLite Offline Buffer)")]
        AgentSvc <--> WatchdogSvc
        AgentSvc <--> LocalBuffer
    end

    subgraph EdgeGateway ["Borda & DNS Seguro (Hostinger CDN / Cloudflare)"]
        EdgeWSS["WSS Gateway (wss://api-spektr.objetivaatacadista.com.br/ws)"]
        EdgeHTTPS["REST API & Downloads (https://api-spektr.objetivaatacadista.com.br)"]
        EdgeDash["Painel Web (https://spektr.objetivaatacadista.com.br)"]
    end

    subgraph BackendCore ["Backend API & Micro-Kernel (Fastify 5)"]
        WSGateway["Fastify WebSocket Gateway (/ws)"]
        RESTRouter["Rotas Modulares (Machines, Scripts, Patches, USB)"]
        AuthModule["Zero-Trust Auth (API Keys + JWT + 2FA)"]
        AIWorker["AI Predictive Worker (Google Gemini / OpenAI)"]
    end

    subgraph StorageLayer ["Persistência & Cache Distribuído"]
        MySQLCore[("MySQL 8.0 Particionado<br/>(u437346867_spektr)")]
        RedisCache[("Redis (TTL Cache & Brokers Online)")]
    end

    AgentSvc -->|WSS Persistente + Handshake X-API-Key| EdgeWSS
    AgentSvc -->|Download de Auto-Update /api/agent/version| EdgeHTTPS
    EdgeWSS --> WSGateway
    EdgeHTTPS --> RESTRouter
    EdgeDash --> RESTRouter
    WSGateway <--> RedisCache
    WSGateway --> MySQLCore
    RESTRouter --> MySQLCore
    AIWorker --> MySQLCore
```

---

## 🛠️ 3. Componentes do Monorepo

| Subdiretório | Tecnologia | Finalidade |
| :--- | :--- | :--- |
| **`agent/`** | Golang 1.23+ / Windows API | Agente nativo Windows compilação leve, sem runtime externo, execução como serviço (`SpektrAgent`). |
| **`backend/`** | Fastify 5 / TypeScript / Node 20 | Gateway de alto desempenho, servidor WebSocket, rotas de comando e workers assíncronos. |
| **`frontend/`** | Next.js / Tailwind CSS / Leaflet | Dashboard administrativo web responsivo com mapa de calor geográfico de máquinas. |
| **`backend/agent-binary/`** | Binários Compilados (.exe) | Repositório de executáveis servidos para download direto e auto-atualização silenciosa. |

---

## ⚙️ 4. Variáveis de Ambiente do Backend

No ambiente de produção na Hostinger, as variáveis são injetadas diretamente pelo ambiente do servidor (sem necessidade de arquivo `.env` físico):

| Variável | Obrigatória | Descrição / Exemplo |
| :--- | :---: | :--- |
| `DB_HOST` | **Sim** | Host da instância MySQL (ex: `127.0.0.1` ou host interno Hostinger). |
| `DB_PORT` | **Sim** | Porta do MySQL (padrão: `3306`). |
| `DB_USER` | **Sim** | Usuário com permissões completas no banco. |
| `DB_PASSWORD` | **Sim** | Senha de acesso ao banco de dados. |
| `DB_NAME` | **Sim** | Nome do banco: `u437346867_spektr`. |
| `REDIS_URL` | Opcional | URL de conexão Redis para estados de presença em tempo real. |
| `JWT_SECRET` | **Sim** | Segredo para emissão dos tokens JWT dos operadores do painel. |
| `AGENT_VERSION` | **Sim** | Versão atual do agente em produção (ex: `2.50.45`). |
| `CORS_ORIGIN` | **Sim** | Origens permitidas: `https://spektr.objetivaatacadista.com.br`. |
| `GEMINI_API_KEY` | Opcional | Chave para os workers de inteligência preditiva e análise de telemetria. |

---

## 🚀 5. Compilação do Agente Windows (Go)

Para compilar o agente localmente com metadados de versão oficiais embutidos:

```powershell
# 1. Navegue até a pasta do agente
cd "H:\00 - HTML\SPEKTR-RMM\agent"

# 2. Gere o recurso com informações de versão (goversioninfo)
goversioninfo

# 3. Compile o executável otimizado (sem símbolos de debug para redução de tamanho)
go build -ldflags="-s -w" -o ../backend/agent-binary/spektr-agent.exe .
```

O binário resultante será gravado diretamente em `backend/agent-binary/spektr-agent.exe` pronto para ser servido pela API.

---

## 💻 6. Instalação e Comandos do Agente na Máquina Cliente

Para instalar o agente silenciosamente em um computador Windows:

```powershell
# Instalação como Serviço do Windows
spektr-agent.exe --install --server https://api-spektr.objetivaatacadista.com.br --key REDACTED_MASTER_KEY

# Verificação do status do serviço
sc query SpektrAgent

# Desinstalação limpa
spektr-agent.exe --uninstall
```

### Arquivo Local de Configuração (`agent.conf`):
Localizado em `C:\Program Files\Spektr\agent.conf`:
```json
{
  "server_url": "wss://api-spektr.objetivaatacadista.com.br/ws",
  "api_key": "REDACTED_MASTER_KEY",
  "machine_id": "MT-PLANEJ-20-f708ea56"
}
```

---

## 📡 7. Rotas e Endpoints Centrais da API

* `GET /health`: Probe de integridade com versão ativa e timestamp do servidor.
* `GET /ws`: Gateway WebSocket com autenticação por headers (`x-machine-id`, `x-api-key`) ou query params.
* `GET /api/agent/version`: Informa a versão mais recente e a URL de download para auto-atualização.
* `GET /api/agent/download`: Download direto do instalador do agente para máquinas novas.
* `GET /api/agent/download/:keyId`: Download do executável customizado com token embutido no binário.
* `POST /api/auth/login`: Autenticação administrativa com suporte a 2FA TOTP e Turnstile.
* `GET /api/machines`: Listagem completa do inventário e telemetria das máquinas do tenant.
* `POST /api/machines/:id/command`: Despacho de comandos PowerShell em tempo real via WebSocket.

---

## 🛡️ 8. DevSecOps & Conformidade LGPD

* **Integridade Criptográfica (Hardware Hashing)**: A cada ciclo de inventário, o hardware é submetido a um hash SHA-256. Qualquer troca física de componentes (substituição de SSD, remoção de RAM, troca de placa de vídeo) gera um evento de auditoria imediato.
* **Segurança de Transporte**: Tráfego 100% blindado com TLS 1.3 / WSS.
* **Política de Privacidade de Funcionários**: O Spektr RMM não realiza espionagem por webcam nem captura de áudio; a coleta restringe-se estritamente à integridade e inventário de ativos da empresa.
