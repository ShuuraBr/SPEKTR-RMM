# Relatório de Impacto à Proteção de Dados Pessoais (RIPD - Art. 38)

**Projeto**: `SPEKTR-RMM`  
**Versão**: `v1.1`  
**Nível de Risco Cumulativo**: Alto Risco (Monitoramento contínuo de endpoints corporativos e estações de trabalho de colaboradores)  
**Data de Elaboração / Atualização**: 17/11/2026 · Atualizado em 22/12/2026  
**Encarregado / Auditoria**: Equipe DevSecOps & DPO  

---

## 1. Descrição do Tratamento de Alto Risco
O sistema `SPEKTR-RMM` realiza operações essenciais para a Spektr RMM Tecnologia / Controlador Contratante (MSP), envolvendo dados pessoais que demandam salvaguardas rigorosas de confidencialidade, integridade e disponibilidade.

---

## 2. Metodologia de Avaliação de Ameaças (LINDDUN / OWASP)
* **L — Linkability (Vinculabilidade)**: Risco de correlação cruzada indevida de dados cadastrais.
* **I — Identifiability (Identificabilidade)**: Risco de identificação direta de indivíduos sem anonimização.
* **N — Non-repudiation (Não repúdio indevido)**: Risco de ações atribuídas sem consentimento ou rito comprovado.
* **D — Detectability (Detectabilidade)**: Risco de terceiros identificarem o status do titular.
* **D — Disclosure of Information (Vazamento de Informação)**: Ameaça de extração indevida por falha de controle de acesso.
* **U — Unawareness (Desconhecimento do Titular)**: Falta de transparência na coleta.
* **N — Non-compliance (Não conformidade normativa)**: Risco de penalidades administrativas da ANPD (Res. 4/2023).

---

## 3. Riscos Identificados e Ações de Mitigação
- **Risco Elevado**: Monitoramento de usuário logado e processos do Windows sem termo formal de ciência de uso de TI assinado pelo colaborador.

---

## 4. Medidas Mitigadoras e Controles Técnicos
1. **Controle de Acesso RBAC e Projeção Estrita**: Apenas colaboradores autorizados têm acesso às telas de dados sensíveis; zero consultas `SELECT *` garantido em CI (`sql-hygiene.test.ts`), protegendo `pwd_hash` e `totp_secret`.
2. **Criptografia em Trânsito & mTLS Opt-in**: HTTPS forçado com HSTS, verificação HMAC-SHA256 com anti-replay nos comandos de agente e suporte a autenticação mútua mTLS (`backend/src/lib/mtls.ts`, `agent/mtls.go`, `agent-unix/mtls.go`) com revogação por fingerprint SHA-256.
3. **Registro de Auditoria Imutável & Suporte Auditado**: `audit_log` encadeado via SHA-256 (`integrity_hash`/`prev_hash`), incluindo trilha obrigatória com motivo e TTL de 30 min para acessos de suporte (`admin_impersonate`, `admin_reset_2fa`, `admin_reset_password`).
4. **Retenção e Expurgo Programado (Art. 16 LGPD)**: Cron diário `lgpd_telemetry_purge` (`backend/src/lib/schedulers.ts`) com janela estrita de 90 dias (`TELEMETRY_RETENTION_DAYS`) e endpoint LGPD de anonimização (`POST /api/admin/users/:id/forget`).
5. **Proteção de Borda e Anti-SSRF**: Validação anti-SSRF IPv4/IPv6 (`backend/src/lib/url-safety.ts`), proteção Turnstile/rate-limit no login e isolamento de segredos em variáveis de ambiente Hostinger.

---

## 5. Parecer Conclusivo do Encarregado (DPO)
O tratamento de dados pessoais no projeto `SPEKTR-RMM` é legítimo, necessário e proporcional aos fins de segurança cibernética e continuidade operacional da organização, operando com controles técnicos verificados em CI. Com a operacionalização da coleta do Termo de Ciência (`docs/TERMO_MONITORAMENTO_TI_LGPD.html`) e aprovação formal abaixo, o sistema atende integralmente às exigências da LGPD (Lei nº 13.709/2018) e diretrizes da ANPD.

---

## 6. Quadro de Validação e Aprovação Formal (Diretoria, DPO & Jurídico)

| Papel | Nome Completo | Parecer / Status | Data | Assinatura (Física / Digital) |
|---|---|---|---|---|
| **Controlador / Diretoria** | Breno Vilela | [ ] Aprovado · [ ] Com ressalvas | ____/____/20____ | ___________________________ |
| **Encarregado (DPO)** | ________________________ | [ ] Aprovado · [ ] Com ressalvas | ____/____/20____ | ___________________________ |
| **Jurídico / Compliance** | ________________________ | [ ] Aprovado · [ ] Com ressalvas | ____/____/20____ | ___________________________ |

> **Atenção:** Após coleta das assinaturas acima, registrar a data de aprovação e atualizar o checkbox P1 em `.lgpd/gaps.md`.
