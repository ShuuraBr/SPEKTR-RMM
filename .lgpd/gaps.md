# Matriz Priorizada de Gaps e Plano de Ação LGPD

**Projeto**: `SPEKTR-RMM`  
**Critério de Priorização**: Risco Regulatório × Esforço de Engenharia  

---

## 🔴 P0 — Crítico / Ação Imediata (Mitigação de Risco Regulatório e Incidentes)
- [ ] **P0**: Operacionalizar coleta e assinatura pelos colaboradores do termo formal de ciência de uso de TI (versão `v1.1` pronta para impressão/PDF/Gov.br/Clicksign em `docs/TERMO_MONITORAMENTO_TI_LGPD.html` + planilha de controle em `docs/LGPD_REGISTRO_CIENCIA_TEMPLATE.csv`).

---

## 🟡 P1 — Alto / Fundamentos de Governança e Contratos
- [ ] **P1**: Coletar assinaturas formais de aprovação da Diretoria, DPO e Jurídico no quadro da Seção 6 de `.lgpd/RIPD/ripd-geral.md` (`v1.1`).
- [x] **P1**: Janela estrita de retenção de telemetria bruta (máximo de 90 dias, configurável via `TELEMETRY_RETENTION_DAYS`) implementada em `backend/src/lib/schedulers.ts` com trilha em `audit_log` (`lgpd_telemetry_purge`).

---

## 🟢 P2 — Médio / Melhoria Contínua e Segurança em Profundidade
- [x] **P2 (Engenharia + PKI — Opt-in):** Suporte mTLS dual-mode implementado no backend (`backend/src/lib/mtls.ts`, `MTLS_MODE=off|optional|required`, revogação por fingerprint SHA-256), agentes Go Windows/Unix (`agent/mtls.go`, `agent-unix/mtls.go`) e toolkit PKI/rollout pronto (`infra/mtls/gen-mtls-certs.go`, `install-agent-mtls.ps1/.sh`, runbook Cloudflare em `infra/cloudflare/CLOUDFLARE_WAF_MTLS_RUNBOOK.md`). *Pendente apenas ativação das variáveis na Cloudflare/Hostinger (`optional` → `required`).*

---

## Divisão de Responsabilidades
* **Ações de Engenharia de Software (Squad DevSecOps)**: Criptografia de colunas, sanitização de logs, expurgo programado e testes de segurança.
* **Ações Jurídicas e Administrativas (DPO / Diretoria)**: Termos de ciência com colaboradores, aditivos contratuais (DPAs) com fornecedores e publicação das políticas externas.
