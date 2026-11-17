# Termo de Ciência e Política de Monitoramento de TI (LGPD)

**Empresa**: Objetiva Atacadista da Construção  
**Sistema de Telemetria**: Spektr-RMM  
**Data de Emissão**: 17 de Novembro de 2026  
**Fundamentação Legal**: Lei nº 13.709/2018 (LGPD), Art. 7º, IX (Legítimo Interesse) e Art. 46 (Segurança da Informação e Prevenção de Incidentes Cibernéticos)  

---

## 1. Objetivo e Escopo
O presente Termo estabelece as diretrizes de transparência, limites técnicos e direitos do colaborador quanto ao monitoramento operacional das estações de trabalho, computadores, laptops e dispositivos corporativos de propriedade ou sob custódia da **Objetiva Atacadista da Construção**, gerenciados por meio da solução interna **Spektr-RMM**.

O escopo restringe-se estritamente à segurança cibernética, prevenção contra intrusões, controle de inventário de hardware e software corporativo, e garantia da continuidade dos serviços de tecnologia.

---

## 2. Dados Coletados pelo Agente Spektr-RMM
O agente corporativo opera em segundo plano no sistema operacional e coleta exclusivamente:
1. **Identificadores de Hardware e Rede**: Hostname do computador, endereços IP (local e público), endereço MAC e versão do sistema operacional;
2. **Telemetria de Desempenho**: Percentual de utilização de CPU, memória RAM, disco e tempo de atividade da máquina (uptime);
3. **Inventário de Softwares**: Relação de softwares e programas instalados no equipamento corporativo para conformidade de licenciamento e detecção de ferramentas maliciosas ou não autorizadas;
4. **Usuário Corporativo Ativo**: Nome do usuário do sistema operacional em sessão para fins de atribuição do equipamento e suporte técnico.

---

## 3. Limites Estritos e Salvaguardas de Privacidade (Garantias do Titular)
Em estrito cumprimento aos princípios da **Finalidade**, **Necessidade**, **Proporcionalidade** e **Não Discriminação** (Art. 6º da LGPD):
* ❌ **Proibição de Captura de Teclas (Keylogger)**: O Spektr-RMM não intercepta dados digitados, senhas ou mensagens pessoais;
* ❌ **Proibição de Monitoramento de Tráfego Pessoal**: O agente não grava conversas privadas, conteúdo de e-mails pessoais ou histórico de navegação privada;
* ❌ **Sem Gravação Indiscriminada de Tela**: Não são realizadas gravações contínuas de tela dos colaboradores;
* 🔒 **Criptografia em Trânsito**: Todos os dados telemétricos viajam criptografados via protocolo TLS/HTTPS;
* 🔒 **Controle Restrito de Acesso (RBAC)**: O acesso ao painel de telemetria é restrito exclusivamente aos administradores e equipe de segurança da informação formalmente designados.

---

## 4. Política de Retenção e Descarte (Art. 16 da LGPD)
* **Telemetria de Rotina (CPU/RAM/Heartbeats)**: Expurgo automático em **90 dias**;
* **Inventário de Software e Alertas Críticos**: Retenção durante a vigência do inventário e até **1 ano** para fins de auditoria de segurança da informação;
* **Logs de Conexão**: Retenção obrigatória de **6 meses** conforme Art. 15 da Lei nº 12.965/2014 (Marco Civil da Internet).

---

## 5. Ciência e Declaração do Colaborador
O colaborador declara ter ciência de que:
1. O equipamento de informática fornecido é ferramenta de trabalho de propriedade corporativa;
2. A utilização destina-se ao cumprimento de suas funções profissionais na Objetiva Atacadista da Construção;
3. O monitoramento telemétrico tem finalidade exclusiva de segurança patrimonial, técnica e cibernética.
