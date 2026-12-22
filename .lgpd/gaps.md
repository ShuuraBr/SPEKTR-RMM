# Matriz Priorizada de Gaps e Plano de Ação LGPD

**Projeto**: `SPEKTR-RMM`  
**Critério de Priorização**: Risco Regulatório × Esforço de Engenharia  

---

## 🔴 P0 — Crítico / Ação Imediata (Mitigação de Risco Regulatório e Incidentes)
- [ ] **P0**: Operacionalizar coleta e assinatura pelos colaboradores do termo formal de ciência de uso de TI (minuta pronta em `docs/TERMO_MONITORAMENTO_TI_LGPD.md`).

---

## 🟡 P1 — Alto / Fundamentos de Governança e Contratos
- [ ] **P1**: Validar e aprovar formalmente com jurídico/DPO o RIPD específico de RMM já estruturado em `.lgpd/RIPD/ripd-geral.md` (limites e proporcionalidade).
- [x] **P1**: Janela estrita de retenção de telemetria bruta (máximo de 90 dias, configurável via `TELEMETRY_RETENTION_DAYS`) implementada em `backend/src/lib/schedulers.ts` com trilha em `audit_log` (`lgpd_telemetry_purge`).

---

## 🟢 P2 — Médio / Melhoria Contínua e Segurança em Profundidade
- [x] **P2 (Engenharia — Opt-in):** Suporte mTLS dual-mode implementado no backend (`backend/src/lib/mtls.ts`, `MTLS_MODE=off|optional|required`, revogação por fingerprint SHA-256, suporte a TLS direto e headers mTLS Cloudflare/proxy) e nos agentes Go Windows/Unix (`agent/mtls.go`, `agent-unix/mtls.go`, recarga automática a cada reconexão). *Ativação progressiva em produção pendente de provisionamento da CA/certificados via Cloudflare/Hostinger (`optional` → `required`).*

---

## Divisão de Responsabilidades
* **Ações de Engenharia de Software (Squad DevSecOps)**: Criptografia de colunas, sanitização de logs, expurgo programado e testes de segurança.
* **Ações Jurídicas e Administrativas (DPO / Diretoria)**: Termos de ciência com colaboradores, aditivos contratuais (DPAs) com fornecedores e publicação das políticas externas.
