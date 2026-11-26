# Registro de OperaÃ§Ãµes de Tratamento de Dados Pessoais (ROPA - Art. 37)

**Empresa Controladora**: Spektr RMM Tecnologia / Controlador Contratante (MSP)  
**Sistema**: `SPEKTR-RMM` (Spektr-RMM (Remote Monitoring & Management))  
**Data da EmissÃ£o**: 17/11/2026  
**RevisÃ£o**: Anual ou mediante alteração de arquitetura  

---

## Tabela Consolidada de OperaÃ§Ãµes (ROPA)

| ID | OperaÃ§Ã£o de Tratamento | Titulares Afetados | Dados Pessoais Envolvidos | Base Legal (Art. 7º/11) | Prazo de RetenÃ§Ã£o | Medidas de SeguranÃ§a Aplicadas |
|---|---|---|---|---|---|---|
| ROPA-01 | Tratamento de dados em `endpoints` | Colaboradores / Clientes / Fornecedores | `hostname, ip_interno, ip_externo, mac_address, usuario_windows_logado, os_version` | Art. 7º, IX (Legítimo Interesse para Segurança da Informação e Art. 46 LGPD) | Prazos legais da matriz de retenção | Criptografia, controle de perfil e HTTPS |
| ROPA-02 | Tratamento de dados em `heartbeats_telemetria` | Colaboradores / Clientes / Fornecedores | `endpoint_id, cpu_usage, ram_usage, uptime, processos_ativos, timestamp` | Art. 7º, IX (Segurança e Integridade da Infraestrutura de TI) | Prazos legais da matriz de retenção | Criptografia, controle de perfil e HTTPS |
| ROPA-03 | Tratamento de dados em `software_inventory` | Colaboradores / Clientes / Fornecedores | `endpoint_id, software_nome, versao, data_instalacao` | Art. 7º, IX (Gestão de Licenças e Proteção Contra Softwares Maliciosos) | Prazos legais da matriz de retenção | Criptografia, controle de perfil e HTTPS |
| ROPA-04 | Tratamento de dados em `incident_alerts` | Colaboradores / Clientes / Fornecedores | `endpoint_id, tipo_alerta, gravidade, descricao, resolvido, timestamp` | Art. 7º, IX e Res. CD/ANPD nº 15/2024 (Mitigação de Incidentes Cibernéticos) | Prazos legais da matriz de retenção | Criptografia, controle de perfil e HTTPS |

---

## Compartilhamento e TransferÃªncias
* **Operadores Subcontratados**: Servidores em nuvem Hostinger (ambiente seguro em datacenter com certificação ISO 27001/SOC 2).
* **TransferÃªncias Internacionais**: Caso ocorram para infraestrutura externa de nuvem, são respaldadas pela Resolução CD/ANPD nº 32/2026 (Adequação UE/EEE) ou Cláusulas-Padrão Contratuais da Resolução CD/ANPD nº 19/2024.
