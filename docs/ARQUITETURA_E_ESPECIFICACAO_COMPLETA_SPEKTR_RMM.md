# ⚡ Arquitetura e Especificação Completa da Plataforma Spektr RMM

**Sistema**: Spektr RMM (Remote Monitoring & Management)  
**Versão Atual da Plataforma**: v2.50.45+  
**Organização**: Objetiva Atacadista da Construção  
**Autor**: Gabriel Siqueira (Software Architect) & Equipe DevSecOps  
**Data**: 11 de Novembro de 2026  

---

## 1. Visão Geral da Plataforma

O **Spektr RMM** é uma plataforma corporativa avançada de monitoramento, inventário, resiliência automatizada, suporte remoto visual e governança de endpoints (computadores, servidores e estações de trabalho Windows).

Projetada com arquitetura **Zero Trust**, alto desempenho e consumo enxuto de recursos, a solução oferece controle total sobre ativos de TI distribuídos, garantindo conformidade com a LGPD e altos padrões de segurança cibernética.

```mermaid
graph TD
    subgraph Endpoints["Endpoints Monitorados (Windows)"]
        A1["Spektr Agent (Go)<br/>Estação 1"]
        A2["Spektr Agent (Go)<br/>Estação 2"]
        An["Spektr Agent (Go)<br/>Estação N"]
    end

    subgraph Gateway["Borda de Rede & Gateway"]
        CF["Cloudflare / LiteSpeed Proxy<br/>HTTPS (443) + WSS"]
    end

    subgraph BackendCluster["Backend Spektr (Node.js / Fastify)"]
        API["Fastify REST API & Auth"]
        WS["WebSocket Gateway & Zero Trust HMAC"]
        AI["Autonomous Predictive AI Worker"]
        AUDIT["Immutable Audit Chain (SHA-256)"]
    end

    subgraph DataPersistence["Camada de Dados"]
        DB[("MySQL 8 (Hostinger)<br/>u437346867_spektr")]
        REDIS[("Redis Cache / In-Memory")]
    end

    subgraph ClientPanels["Interfaces Administrativas"]
        WEB["Next.js Web Panel<br/>(Dashboard, Relatórios, Mapa)"]
        DESK["Spektr Desktop App<br/>(Eletron / Nativo)"]
    end

    Endpoints -->|"WSS / TLS (Porta 443)<br/>Heartbeats & Telemetria"| CF
    CF --> Gateway
    Gateway --> BackendCluster
    BackendCluster <--> DataPersistence
    ClientPanels <-->|"HTTPS / WSS<br/>JWT HS256"| BackendCluster
```

---

## 2. Pilha Tecnológica & Linguagens Utilizadas

A plataforma é construída sobre tecnologias modernas de alto desempenho:

| Camada | Tecnologia Principal | Linguagem | Finalidade no Sistema |
| :--- | :--- | :--- | :--- |
| **Endpoint Agent** | Go (Golang 1.22+) | Go nativo | Binário autônomo ultraleve (`spektr-agent.exe`) com consumo < 15MB RAM e < 0.2% CPU. Executado como serviço Windows (`NT AUTHORITY\SYSTEM`). |
| **Backend & API** | Node.js 20+ · Fastify | TypeScript | Servidor REST e WebSocket de baixa latência, validação de esquemas via Zod e orquestração de comandos Zero Trust. |
| **Frontend Web** | Next.js 16 (App Router) · React 19 | TypeScript | Interface reativa, Tailwind CSS, internacionalização multilíngue nativa (PT/EN/ES) e gráficos com Recharts. |
| **Desktop App** | Electron / Chromium wrapper | TypeScript / JS | Aplicativo executável para desktop com atualização automática e atalhos rápidos. |
| **Banco de Dados** | MySQL 8.0 (Hostinger) | SQL (InnoDB) | Persistência relacional, particionamento de eventos, auditoria criptográfica e índices otimizados para busca instantânea. |
| **Cache & Filas** | Redis / Memory Adapter | In-memory | Cache distribuído de presença (TTL), estados de conexão e semáforos de concorrência. |

---

## 3. Módulos e Funcionalidades Oferecidas

O Spektr RMM é dividido em **14 módulos especializados integrados**:

```mermaid
flowchart LR
    M1["1. Máquinas & Dashboard"] --> M2["2. Inventário de Hardware"]
    M2 --> M3["3. Telemetria em Tempo Real"]
    M3 --> M4["4. IA Preditiva & Heurística"]
    M4 --> M5["5. Políticas & Alertas"]
    M5 --> M6["6. Deploys & Instalações"]
    M6 --> M7["7. Relatórios & Analytics"]
    M7 --> M8["8. Trilha de Auditoria Imutável"]
    M8 --> M9["9. Automação & Scripts"]
    M9 --> M10["10. Gerenciamento de Patches"]
    M10 --> M11["11. Mapa Geográfico de Dispositivos"]
    M11 --> M12["12. Processos & Tarefas"]
    M12 --> M13["13. Resiliência Automatizada"]
    M13 --> M14["14. Acesso Visual RDP & Terminal"]
```

### 1. Máquinas & Dashboard Central
- Visão unificada da frota de dispositivos com status em tempo real (Online, Offline, Inativo).
- Filtragem por grupos departamentais (ex: Vendas, TI, Diretoria, Logística).
- Monitoramento de usuário logado no momento (sessão física do console ou sessão remota RDP).

### 2. Inventário Completo de Hardware & Sistema
- **Placa-Mãe & BIOS**: Modelo da placa, fabricante, versão da BIOS, data da BIOS corrigida (formato DD/MM/YYYY) e número de série de fábrica.
- **Processador (CPU)**: Modelo detalhado, contagem de núcleos físicos e lógicos, frequência máxima de clock, arquitetura e memória cache L2/L3.
- **Memória RAM**: Identificação física precisa do slot (`Slot 1 (Canal A)`, `Slot 2 (Canal B)`), capacidade (GB), frequência (MHz), fabricante (ex: Kingston) e part number.
- **Armazenamento**: Detecção de discos físicos (NVMe, SSD, HDD), interface de conexão, saúde SMART (`Healthy/OK`), temperatura e monitoramento em barra percentual de volumes e partições (ex: `C:`, `E: - DockStation`).
- **Placas de Vídeo (GPU)**: Identificação de placas dedicadas (NVIDIA GeForce, AMD) e integradas, VRAM e versão do driver.

### 3. Telemetria em Tempo Real
- Coleta periódica a cada 30 segundos com envio em lote (`batch_telemetry`) caso a conexão seja temporariamente interrompida.
- Gráficos contínuos de consumo de CPU, memória RAM utilizada/total, tráfego de rede enviado/recebido (Kbps) e taxa de leitura/escrita em disco (MB/s).

### 4. IA Preditiva & Análise Heurística Autônoma
- Motor de inteligência que analisa padrões de telemetria sem necessidade de chaves externas obrigatórias (com modo heurístico local autônomo).
- Detecção antecipada de:
  - Risco iminente de esgotamento de espaço em disco (volume `C:` > 90%).
  - Degradação por tempo de atividade contínuo (máquinas ativas há mais de 14 dias com acúmulo de memória não-paginável).
  - Picos anômalos de uso de CPU causados por softwares maliciosos ou processos travados.

### 5. Políticas & Alertas de Segurança
- Criação e distribuição de regras corporativas em lote para endpoints:
  - Bloqueio e desbloqueio de portas USB contra exfiltração de dados.
  - Alertas automáticos ao exceder limites de CPU ou memória.
  - Notificações de queda de conectividade de máquinas críticas.

### 6. Deploys & Instalações Remotas
- Distribuição silenciosa de pacotes corporativos (`.exe`, `.msi`) diretamente para as máquinas cadastradas, com privilégios de Administrador e sem interromper o usuário.

### 7. Relatórios & Analytics Avançados
- **Escopos Dinâmicos**: Relatório geral de todo o parque, filtrado por grupo departamental ou focado em uma máquina específica via `MachineSelect`.
- **Licenças de Sistema Operacional**: Rastreamento da edição do Windows, chave parcial (`***** - 3V66T`), canal de ativação (Retail, OEM, Volume) e status de licenciamento.
- **Softwares Instalados**: Catálogo completo de programas com campo de busca instantâneo, separação de suíte Microsoft Office / 365, soluções de antivírus e softwares comerciais proprietários (Adobe, Autodesk, CorelDraw).
- **Histórico de Logins & Usuários**: Auditoria detalhada de postos rotativos, identificando domínio, operador, data/hora e tipo de sessão (interativa vs remota).
- **Exportação Multiformato**: Exportação direta em **Excel (XLSX)** estruturado com múltiplas abas e relatórios executivos em **PDF corporativo**.

### 8. Trilha de Auditoria Imutável (Blockchain-like SHA-256)
- Registro inviolável de todas as ações administrativas executadas na plataforma.
- Cada registro armazena o hash criptográfico do registro anterior (`previous_hash`), formando uma cadeia de blocos imutável.
- Botão "Verificar Cadeia" que valida instantaneamente a integridade de todos os hashes do banco de dados.
- Apresentação legível em cards estruturados e modal "Ver JSON" com cópia em um clique.

### 9. Automação & Execução de Scripts
- Execução remota e segura de rotinas em PowerShell e Batch Script nos endpoints.
- Saída de execução capturada em tempo real e registrada na auditoria.

### 10. Gerenciamento de Patches (Windows Update)
- Inventário de KB (Knowledge Base) atualizadas e pendentes no Windows.
- Instalação e agendamento de atualizações críticas de segurança sem intervenção manual do usuário local.

### 11. Mapa Geográfico de Dispositivos (Geolocalização)
- Visualização em mapa interativo (Leaflet / OpenStreetMap / Esri).
- Agrupamento inteligente de dispositivos por coordenadas geográficas.
- **Três Níveis de Resolução de Localização**:
  1. *GPS / Manual*: Coordenadas fixadas diretamente pelo administrador com busca inteligente de endereços brasileiros.
  2. *Grupo Corporativo*: Localização da filial ou matriz definida no grupo.
  3. *IP Público GeoIP*: Localização aproximada pelo provedor de internet (ISP).

### 12. Gerenciador de Processos & Tarefas Remotas
- Listagem em tempo real de processos em execução no Windows (PID, consumo de memória, uso de CPU e caminho do executável).
- Encerramento remoto forçado (*kill process*) assinado com Zero Trust HMAC para interromper softwares travados ou maliciosos.

### 13. Resiliência Automatizada (Self-Healing)
- Monitoramento contínuo de serviços essenciais da empresa (bancos locais, coletores de ERP, serviços de impressão).
- Caso um serviço crítico caia, o agente local detecta em menos de 10 segundos e executa a reinicialização automática sem necessidade de chamada de suporte.

### 14. Acesso Visual Remoto (RDP) & Terminal Web
- **Acesso Visual em Tempo Real**: Visualização da tela do usuário com compressão adaptativa e controle de mouse/teclado via WebSockets nativos.
- **Suporte a Múltiplos Monitores**: Alternância instantânea entre Monitores 1, 2 ou N da estação de trabalho.
- **Terminal Remoto Bounded**: Acesso direto ao prompt de comando (`cmd.exe` ou `powershell.exe`) do sistema operacional, sem abrir janelas para o usuário.

---

## 4. Arquitetura de Segurança & Zero Trust

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Administrador
    participant Web as Painel Web / Desktop
    participant API as Backend Fastify
    participant Agent as Spektr Agent (Windows)

    Admin->>Web: Solicita Ação Crítica (ex: Reboot / Kill Process)
    Web->>API: POST /api/machines/:id/reboot (com JWT Bearer)
    API->>API: Valida RBAC & Autorização de Inquilino
    API->>API: Gera Hash HMAC SHA-256 (Secret + Timestamp + Comando)
    API->>Agent: Mensagem WebSocket com Assinatura Criptográfica
    Agent->>Agent: Valida HMAC SHA-256 e Timestamp (anti-replay < 5 min)
    alt Assinatura Válida
        Agent->>Agent: Executa ação com privilégios NT AUTHORITY\SYSTEM
        Agent-->>API: Retorna status de execução
        API->>API: Registra evento na Trilha Imutável (SHA-256)
        API-->>Web: Confirmação de Sucesso
    else Assinatura Inválida ou Expirada
        Agent-->>API: Rejeita execução com erro de integridade
    end
```

### Principais Pilares de Segurança:
1. **Comunicação Criptografada**: Todos os canais operam exclusivamente sob TLS/HTTPS e WSS.
2. **Prevenção contra Ataques de Replay**: Comandos assinados contêm timestamp UTC com janela de validade máxima de 5 minutos.
3. **Hardware Fingerprint**: O agente calcula um hash de hardware único baseado em placa-mãe, processador e BIOS (`hardware_hash`), prevenindo clonagem de agentes ou personificação de máquinas.
4. **Armazenamento de Senhas**: Utilização de `bcrypt` com fator de custo 12.
5. **Prevenção de Injeção**: Validação de esquemas com Zod e consultas SQL 100% parametrizadas (Prepared Statements).
6. **Política de Variáveis de Servidor (12-Factor App)**: Conforme o padrão corporativo da Objetiva Atacadista na Hostinger, as variáveis são injetadas no ambiente nativo do servidor, garantindo ausência de credenciais em arquivos físicos no código-fonte.

---

## 5. Conformidade com a LGPD (Lei 13.709/2018)

O Spektr RMM cumpre integralmente os requisitos da legislação brasileira de proteção de dados:

1. **Princípio da Finalidade e Necessidade**: O software atua estritamente sobre a telemetria técnica e inventário corporativo, sem realizar varreduras em documentos pessoais, histórico web ou registros sensíveis.
2. **Transparência e Auditoria**: Cada acesso visual remoto ou comando de terminal gera um registro imutável com carimbo de data/hora, operador e IP, permitindo auditoria completa pelos órgãos reguladores e encarregados de dados (DPO).
3. **Segurança e Criptografia**: Dados em repouso e em trânsito são protegidos com padrões da indústria (TLS 1.3, SHA-256, bcrypt).

---

## 6. Procedimentos de Build e Implantação

- **Agente Windows**: Compilado com Go nativo via script [`scripts/bump-version.ps1`](file:///h:/00%20-%20HTML/SPEKTR-RMM/scripts/bump-version.ps1) com strip de símbolos (`-ldflags="-s -w"`), gerando binário estático sem dependências de runtime.
- **Backend**: Compilado com `tsc --project tsconfig.json` e executado sobre Node.js 20 LTS na Hostinger.
- **Frontend**: Compilado com `next build --webpack`, otimizado para produção e servido via proxy reverso com compressão HTTP/2 e HTTP/3.

---

*Spektr RMM — Documentação Técnica Oficial para Diretoria e Equipe de Engenharia.*
