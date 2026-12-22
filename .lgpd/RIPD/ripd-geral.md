# Relatório de Impacto à Proteção de Dados Pessoais (RIPD - Art. 38)

**Projeto**: `SPEKTR-RMM`  
**Nível de Risco Cumulativo**: Alto Risco (Monitoramento contínuo de endpoints corporativos e estações de trabalho de colaboradores)  
**Data de Elaboração**: 17/11/2026  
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
1. **Controle de Acesso RBAC**: Apenas colaboradores autorizados e com perfil estrito têm acesso às telas de dados sensíveis.
2. **Criptografia em Trânsito**: HTTPS forçado com HSTS em todas as rotas e APIs.
3. **Registro de Auditoria**: Log de acessos e ações administrativas para rastreabilidade de acessos indevidos.
4. **Isolamento de Credenciais**: Injeção segura de segredos via variáveis de servidor Hostinger.

---

## 5. Parecer Conclusivo do Encarregado (DPO)
O tratamento de dados pessoais no projeto `SPEKTR-RMM` é legítimo, necessário para os fins da organização e opera com medidas preventivas de segurança. A implementação das melhorias priorizadas na matriz de gaps assegura conformidade robusta perante a ANPD.
