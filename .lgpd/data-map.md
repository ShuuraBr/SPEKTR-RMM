# InventÃ¡rio de Dados Pessoais (Data Mapping)

**RepositÃ³rio**: `SPEKTR-RMM`  
**Controladora**: Spektr RMM Tecnologia / Controlador Contratante (MSP)  
**VersÃ£o do Mapeamento**: 1.0 (Novembro/2026)  

---

## Matriz de Entidades e Atributos PII

| Entidade / Tabela | Dados Pessoais Tratados | Categoria de Titulares | Tipo de Dado | Destino / Compartilhamento |
|---|---|---|---|---|
| `endpoints` | `hostname, ip_interno, ip_externo, mac_address, usuario_windows_logado, os_version` | Colaboradores / Terceiros | Direto | Interno / Operadores |
| `heartbeats_telemetria` | `endpoint_id, cpu_usage, ram_usage, uptime, processos_ativos, timestamp` | Colaboradores / Terceiros | Direto | Interno / Operadores |
| `software_inventory` | `endpoint_id, software_nome, versao, data_instalacao` | Colaboradores / Terceiros | Direto | Interno / Operadores |
| `incident_alerts` | `endpoint_id, tipo_alerta, gravidade, descricao, resolvido, timestamp` | Colaboradores / Terceiros | Direto | Interno / Operadores |

---

## Ciclo de Vida do Dado Pessoal
1. **Coleta / RecepÃ§Ã£o**: Entrada via interface do usuário, upload de documentos ou sincronização via API.
2. **Processamento / Uso**: Consultas, regras de negócio operacionais, validação cadastral e geração de relatórios de gestão.
3. **Armazenamento**: Bancos de dados relacionais e sistemas de arquivos locais/nuvem.
4. **Compartilhamento**: Restrito a operadores essenciais para o cumprimento do contrato ou exigência regulatória.
5. **EliminaÃ§Ã£o / Descarte**: Conforme prazos estabelecidos na matriz de retenção legal (`.lgpd/retention.md`).
