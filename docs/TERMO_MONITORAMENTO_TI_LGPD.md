# Termo de Ciência e Política de Monitoramento de TI (LGPD)

**Plataforma / Operador**: Spektr RMM — *Full Spectrum Control*  
**Empresa Contratante (Controlador)**: `[Razão Social da Empresa Contratante]`  
**Versão / Data de Emissão**: v1.1 — 22 de Dezembro de 2026  
**Fundamentação Legal**: Lei nº 13.709/2018 (LGPD), Art. 7º, IX (Legítimo Interesse) e Art. 46 (Segurança da Informação e Prevenção de Incidentes Cibernéticos)

---

## 1. Objetivo e Escopo
O presente Termo estabelece as diretrizes de transparência, limites técnicos e direitos do colaborador quanto ao monitoramento operacional das estações de trabalho, computadores, notebooks e dispositivos corporativos de propriedade ou sob custódia da **Empresa Contratante (Controlador)**, gerenciados por meio da plataforma **Spektr RMM**.

O escopo restringe-se estritamente à segurança cibernética, prevenção contra intrusões, controle de inventário de hardware e software corporativo, aplicação de atualizações de segurança e garantia da continuidade dos serviços de tecnologia.

---

## 2. Dados Coletados pelo Agente Spektr RMM
O agente corporativo opera em segundo plano no sistema operacional e coleta exclusivamente:
1. **Identificadores de Hardware e Rede**: Hostname do computador, endereços IP (local e público), endereço MAC e versão do sistema operacional;
2. **Telemetria de Desempenho**: Percentual de utilização de CPU, memória RAM, disco, saúde SMART e tempo de atividade da máquina (uptime);
3. **Inventário de Softwares**: Relação de softwares e programas instalados no equipamento corporativo para conformidade de licenciamento e detecção de vulnerabilidades ou ferramentas não autorizadas;
4. **Usuário Corporativo Ativo**: Nome do usuário do sistema operacional em sessão para fins de atribuição do equipamento e suporte técnico.

---

## 3. Limites Estritos e Salvaguardas de Privacidade (Garantias do Titular)
Em estrito cumprimento aos princípios da **Finalidade**, **Necessidade**, **Proporcionalidade** e **Não Discriminação** (Art. 6º da LGPD):
* ❌ **Proibição de Captura de Teclas (Keylogger)**: O Spektr RMM não intercepta dados digitados, senhas ou mensagens pessoais;
* ❌ **Proibição de Monitoramento de Tráfego Pessoal**: O agente não grava conversas privadas, conteúdo de e-mails pessoais ou histórico de navegação privada;
* ❌ **Sem Gravação Indiscriminada de Tela**: Não são realizadas gravações contínuas de tela dos colaboradores; acessos remotos de suporte ocorrem sob demanda técnica com registro auditável;
* 🔒 **Criptografia em Trânsito**: Todos os dados telemétricos viajam criptografados via protocolo TLS/HTTPS com autenticação HMAC-SHA256 e suporte mTLS;
* 🔒 **Controle Restrito de Acesso (RBAC) e Auditoria Imutável**: O acesso ao painel é restrito à equipe técnica designada, com trilha de auditoria encadeada em SHA-256.

---

## 4. Política de Retenção e Descarte (Art. 16 da LGPD)
* **Telemetria de Rotina (CPU/RAM/Heartbeats)**: Expurgo automático em até **90 dias**;
* **Inventário de Software e Alertas Críticos**: Retenção durante a vigência do ativo e até **1 ano** para fins de auditoria de segurança da informação;
* **Logs de Conexão e Auditoria**: Retenção mínima de **6 meses** conforme Art. 15 da Lei nº 12.965/2014 (Marco Civil da Internet).

---

## 5. Ciência e Declaração do Colaborador
O colaborador declara ter ciência de que:
1. O equipamento de informática fornecido é ferramenta de trabalho de propriedade corporativa;
2. A utilização destina-se ao cumprimento de suas funções profissionais na Empresa Contratante;
3. O monitoramento telemétrico tem finalidade exclusiva de segurança patrimonial, técnica e cibernética.

---

## 6. Direitos do Titular e Canal do Encarregado (DPO — Art. 18 da LGPD)
O titular poderá solicitar, a qualquer tempo, confirmação da existência de tratamento, acesso aos dados vinculados ao seu usuário corporativo, correção de informações incompletas ou esclarecimentos sobre este Termo mediante contato com o Encarregado pelo Tratamento de Dados Pessoais (DPO):
* **Canal Oficial LGPD / DPO (Spektr RMM)**: `privacidade@spektr.com.br`
* **Canal Interno do Controlador**: `[e-mail DPO/RH da Empresa Contratante]`
* **Prazo de Atendimento**: até 15 (quinze) dias corridos, nos termos do Art. 19, II da LGPD.

---

## 7. Termo de Ciência e Assinatura Formal

Declaro que li, compreendi e recebi cópia deste **Termo de Ciência e Política de Monitoramento de TI (v1.1)**, estando ciente das regras de uso e monitoramento dos ativos corporativos gerenciados pelo **Spektr RMM**.

| Campo | Preenchimento |
|---|---|
| **Empresa (Controlador)** | ____________________________________________________ |
| **Nome Completo do Colaborador** | ____________________________________________________ |
| **CPF** | ______.______.______-____ |
| **Cargo / Setor** | ____________________________________________________ |
| **E-mail Corporativo** | ____________________________________________________ |
| **Patrimônio / Hostname do Equipamento** | ____________________________________________________ |
| **Local e Data** | ______________________________, ____ / ____ / 20____ |

<br/>

______________________________________________________  
**Assinatura do Colaborador** *(física ou eletrônica — Gov.br / ICP-Brasil / Clicksign / DocuSign)*

<br/>

______________________________________________________  
**Validação RH / TI — Empresa Contratante**

> *Controle de registro: arquivar via assinada digitalmente ou digitalizada e lançar em `docs/LGPD_REGISTRO_CIENCIA_TEMPLATE.csv` para comprovação perante auditoria/ANPD.*
