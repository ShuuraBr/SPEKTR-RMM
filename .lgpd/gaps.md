# Matriz Priorizada de Gaps e Plano de AÃ§Ã£o LGPD

**Projeto**: `SPEKTR-RMM`  
**CritÃ©rio de PriorizaÃ§Ã£o**: Risco Regulatório Ã— Esforço de Engenharia  

---

## 🔴 P0 â€” CrÃ­tico / AÃ§Ã£o Imediata (MitigaÃ§Ã£o de Risco ReguladÃ³rio e Incidentes)
- [ ] **P0**: Monitoramento de usuário logado e processos do Windows sem termo formal de ciência de uso de TI assinado pelo colaborador.

---

## 🟡 P1 â€” Alto / Fundamentos de GovernanÃ§a e Contratos
- [ ] **P1**: Elaborar RIPD específico fundamentando a proporcionalidade e limites do RMM (não coletar histórico de navegação privada nem capturas de tela indiscriminadas).
- [ ] **P1**: Definir janela estrita de retenção de telemetria bruta (máximo de 90 dias) e arquivamento apenas de incidentes de segurança.

---

## 🟢 P2 â€” MÃ©dio / Melhoria ContÃ­nua e SeguranÃ§a em Profundidade
- [ ] **P2**: Criptografia ponta a ponta mTLS entre o agente Go e o backend Node.js com rotação de certificados.

---

## DivisÃ£o de Responsabilidades
* **AÃ§Ãµes de Engenharia de Software (Squad DevSecOps)**: Criptografia de colunas, sanitização de logs, expurgo programado e testes de segurança.
* **AÃ§Ãµes JurÃ­dicas e Administrativas (DPO / Diretoria)**: Termos de ciência com colaboradores, aditivos contratuais (DPAs) com fornecedores e publicação das políticas externas.
