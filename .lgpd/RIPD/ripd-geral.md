# RelatÃ³rio de Impacto Ã  ProteÃ§Ã£o de Dados Pessoais (RIPD - Art. 38)

**Projeto**: `SPEKTR-RMM`  
**NÃ­vel de Risco Cumulativo**: Alto Risco (Monitoramento contínuo de endpoints corporativos e estações de trabalho de colaboradores)  
**Data de ElaboraÃ§Ã£o**: 17/11/2026  
**Encarregado / Auditoria**: Equipe DevSecOps & DPO  

---

## 1. DescriÃ§Ã£o do Tratamento de Alto Risco
O sistema `SPEKTR-RMM` realiza operações essenciais para a Spektr RMM Tecnologia / Controlador Contratante (MSP), envolvendo dados pessoais que demandam salvaguardas rigorosas de confidencialidade, integridade e disponibilidade.

---

## 2. Metodologia de AvaliaÃ§Ã£o de AmeaÃ§as (LINDDUN / OWASP)
* **L â€” Linkability (Vinculabilidade)**: Risco de correlação cruzada indevida de dados cadastrais.
* **I â€” Identifiability (Identificabilidade)**: Risco de identificação direta de indivíduos sem anonimização.
* **N â€” Non-repudiation (Não repúdio indevido)**: Risco de ações atribuídas sem consentimento ou rito comprovado.
* **D â€” Detectability (Detectabilidade)**: Risco de terceiros identificarem o status do titular.
* **D â€” Disclosure of Information (Vazamento de Informação)**: Ameaça de extração indevida por falha de controle de acesso.
* **U â€” Unawareness (Desconhecimento do Titular)**: Falta de transparência na coleta.
* **N â€” Non-compliance (Não conformidade normativa)**: Risco de penalidades administrativas da ANPD (Res. 4/2023).

---

## 3. Riscos Identificados e AÃ§Ãµes de MitigaÃ§Ã£o
- **Risco Elevado**: Monitoramento de usuário logado e processos do Windows sem termo formal de ciência de uso de TI assinado pelo colaborador.

---

## 4. Medidas Mitigadoras e Controles Técnicos
1. **Controle de Acesso RBAC**: Apenas colaboradores autorizados e com perfil estrito têm acesso às telas de dados sensíveis.
2. **Criptografia em Trânsito**: HTTPS forçado com HSTS em todas as rotas e APIs.
3. **Registro de Auditoria**: Log de acessos e ações administrativas para rastreabilidade de acessos indevidos.
4. **Isolamento de Credenciais**: Injeção segura de segredos via variáveis de servidor Hostinger.

---

## 5. Parecer Conclusivo do Encarregado (DPO)
O tratamento de dados pessoais no projeto `SPEKTR-RMM` é legítimo, necessário para os fins da organização e opera com medidas preventivas de segurança. A implementação das melhorias priorizadas na matriz de gaps assegura conformidade robusta perante a ANPD.
