# DiagnÃ³stico TÃ©cnico e Discovery de Privacidade (LGPD)

**Projeto**: `SPEKTR-RMM`  
**ResponsÃ¡vel TÃ©cnico**: Renata Lima (AppSec) & Gabriel Santos (Software Architect)  
**CoordenaÃ§Ã£o**: Henrique Silva (Chief Coordinator)  
**Data**: 17 de Novembro de 2026  

---

## 1. Mapeamento de Modelos de Dados e Schemas
O exame reverso do código-fonte e das estruturas de dados identificou os seguintes pontos de coleta e persistência de dados pessoais (PII):

- **Tabela/Modelo `endpoints`**: Campos mapeados: `hostname, ip_interno, ip_externo, mac_address, usuario_windows_logado, os_version`. *Base legal indicada*: Art. 7º, IX (Legítimo Interesse para Segurança da Informação e Art. 46 LGPD).
- **Tabela/Modelo `heartbeats_telemetria`**: Campos mapeados: `endpoint_id, cpu_usage, ram_usage, uptime, processos_ativos, timestamp`. *Base legal indicada*: Art. 7º, IX (Segurança e Integridade da Infraestrutura de TI).
- **Tabela/Modelo `software_inventory`**: Campos mapeados: `endpoint_id, software_nome, versao, data_instalacao`. *Base legal indicada*: Art. 7º, IX (Gestão de Licenças e Proteção Contra Softwares Maliciosos).
- **Tabela/Modelo `incident_alerts`**: Campos mapeados: `endpoint_id, tipo_alerta, gravidade, descricao, resolvido, timestamp`. *Base legal indicada*: Art. 7º, IX e Res. CD/ANPD nº 15/2024 (Mitigação de Incidentes Cibernéticos).

---

## 2. SuperfÃ­cie de Ataque e Fluxos de Dados
* **AutenticaÃ§Ã£o e SessÃµes**: Fluxos de login, tokens de autenticação, senhas e chaves de sessão corporativas.
* **SeguranÃ§a em Repouso**: Dados persistidos no MySQL/PostgreSQL/SQLite gerenciado.
* **SeguranÃ§a em TrÃ¢nsito**: Toda comunicação web opera sob HTTPS/TLS 1.3 nos domínios da Objetiva Atacadista na Hostinger.
* **IntegraÃ§Ãµes com Terceiros**:
  - Servidores gerenciados de hospedagem na Hostinger;
  - APIs de serviços externos vinculadas às operações do sistema.

---

## 3. PrÃ¡ticas Recomendadas Observadas
* Uso de variáveis de ambiente gerenciadas no servidor, sem exposição de credenciais em repositórios públicos.
* Controle de sessões e perfis de usuário segregados por função na organização.
