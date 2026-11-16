# Manual de Operações (Ops Plan): Spektr RMM

Detalhamento da operação diária, fornecedores críticos, dimensionamento de equipe, procedimentos operacionais padrão (SOPs), conformidade legal e matriz de riscos.

---

## 1. O Ciclo Diário da Operação (Daily Operational Cycle)

Como a plataforma funciona na prática, das 07h00 às 20h00:

```
[07h00] Verificação de Heartbeats & Gateways WSS (Automático)
   │
[08h30] Análise dos Relatórios do Lote Noturno de IA Preditiva (SMART/Discos)
   │
[09h00] Abertura do Canal de Suporte Técnico a MSPs (Nível 1 e 2)  [Visível ao Cliente]
   │
[10h30] Sessões de Onboarding Técnico Assistido e Homologação de Pilotos [Visível ao Cliente]
   │
[14h00] Monitoramento de Execução de Patches e Scripts Agendados
   │
[17h30] Reconciliação Financeira: Liquidação de Faturas, PIX e Envio de NFS-e
   │
[19h00] Encerramento do Suporte Comercial e Ativação do Regime de Plantão Crítico
   │
[23h00] Disparo do Lote Noturno de Backup e IA Heurística (Off-peak)
```

---

## 2. Relação de Fornecedores e Custos Reais

Pilha de fornecedores verificada e contratável no Brasil e no exterior:

| Fornecedor / Serviço | Finalidade no Spektr | Custo Mensal Estimado | SLA / Condições de Pagamento | Link Oficial |
| :--- | :--- | :---: | :--- | :--- |
| **Hostinger Brasil** | VPS KVM Dedicado (Backend Fastify, Redis e MySQL 8 Particionado). | R$ 180,00 – R$ 350,00 / mês | 99.9% Uptime, faturamento em R$ via cartão/PIX. | [hostinger.com.br/vps](https://www.hostinger.com.br/vps) |
| **Cloudflare Inc.** | Edge Proxy, mitigação DDoS, túneis Zero Trust e terminação TLS/WSS. | R$ 120,00 / mês (Plano Pro + WSS) | Conectividade global de sub-segundo, faturamento em USD. | [cloudflare.com](https://www.cloudflare.com) |
| **OpenAI Inc.** | API para análise heurística noturna de falhas de hardware (Batch API). | R$ 26,00 por cliente/mês (~R$ 260/mês para 10 contas) | Processamento noturno com 50% de desconto no endpoint Batch. | [openai.com/api](https://openai.com/api) |
| **Sectigo / DigiCert** | Certificado digital Code Signing para assinatura de executáveis Windows. | R$ 2.800,00 / ano (~R$ 233,00/mês) | Certificado OV/EV emitido anualmente para evitar alertas SmartScreen. | [sectigo.com](https://www.sectigo.com) |
| **Asaas Gestão Financeira** | Cobrança recorrente de assinaturas, split, PIX, boleto e emissão de NFS-e. | ~1% por transação de boleto/PIX | Liquidação em D+1, emissão automática de NF-e na prefeitura. | [asaas.com](https://www.asaas.com) |
| **Assessoria Contábil** | Gestão fiscal, cálculo de Simples Nacional (Anexo III) e folha pró-labore. | R$ 800,00 / mês | Atendimento contábil mensal para empresas de SaaS. | Empresa local credenciada |

*Nota de Alinhamento com o CFO: Todos os valores acima estão perfeitamente cobertos pelas rubricas do `numbers.json` (R$ 1.480 de cloud e R$ 220 de variável por cliente).*

---

## 3. Estrutura de Pessoal e Escala de Trabalho (Staffing)

O dimensionamento da equipe acompanha a rampa financeira do Ano 1:

### Fase 1: Fundação (Mês 1 ao Mês 4 · 1 a 4 clientes)
* **Equipe**: 1x Fundador / Tech Lead (Dedicação integral).
* **Atribuições**: Manutenção do código, suporte técnico nível 1/2 e demonstrações comerciais de vendas.

### Fase 2: Ponto de Equilíbrio (Mês 5 ao Mês 8 · 6 a 12 clientes)
* **Contratação 1**: 1x Analista de Suporte Técnico & Onboarding (CLT ou PJ — R$ 3.500/mês).
* **Atribuições**: Atendimento de primeiro nível aos MSPs via chat/WhatsApp, condução das sessões de homologação de pilotos e apoio na execução do script *Spektr Switch*.

### Fase 3: Escala Sustentável (Mês 9 ao Mês 12 · 14 a 20 clientes)
* **Contratação 2**: 1x Especialista em Vendas B2B Outbound (SDR — R$ 3.000 fixo + comissão por conta fechada).
* **Estrutura Total**: 1 Fundador/CTO, 1 Analista de Suporte e 1 SDR de vendas, mantendo a empresa com margem líquida acima de 60%.

---

## 4. Procedimentos Operacionais Padrão (SOPs Críticos)

### SOP 01: Ativação de Piloto Gratuito (14 Dias em 15 Máquinas)
1. Receber solicitação no formulário do site ou via abordagem comercial.
2. Criar a conta do MSP no painel Spektr com status `PILOT_ACTIVE` (limite automático de 15 máquinas e validade de 14 dias).
3. Gerar o token exclusivo de instalação da empresa.
4. Enviar e-mail de boas-vindas com o binário assinado `spektr-agent.exe` e o script PowerShell de 1 linha.
5. No D+2, verificar se pelo menos 3 máquinas conectaram. Caso não, agendar suporte de 15 minutos para destravar a instalação.

### SOP 02: Execução da Migração Automática (Spektr Switch)
1. Solicitar ao MSP qual ferramenta ele utiliza atualmente (NinjaOne, Datto, Atera ou AnyDesk).
2. Fornecer o script parametrizado `spektr-switch.ps1` com o token da empresa embutido.
3. Recomendar teste inicial em uma unidade organizacional (OU) de teste com 5 máquinas.
4. Validar o log de desinstalação silenciosa e a entrada imediata dos endpoints no console Spektr.
5. Autorizar o disparo na GPO do Active Directory para as demais máquinas da rede.

### SOP 03: Resposta a Incidentes de Conectividade (Queda de WSS)
1. Alerta automático de heartbeat disparado no canal de engenharia (Telegram/Slack).
2. Verificar status dos proxies de borda da Cloudflare e certificados TLS.
3. Testar a rota do WebSocket gateway (`wss://api.spektr.com.br/ws/agent`).
4. Se o serviço Fastify travar, reiniciar container Docker via `pm2` / `systemctl` (tempo de recuperação < 60 segundos).
5. Publicar status transparente na página de status oficial para os MSPs.

### SOP 04: Fechamento Mensal e Emissão de Notas Fiscais
1. Todo dia 1º, o Asaas processa a cobrança automática da mensalidade dos MSPs ativos via cartão, boleto ou PIX.
2. Após a confirmação de liquidação financeira, a NFS-e correspondente é emitida automaticamente pelo conector fiscal.
3. Verificar clientes com atraso superior a 5 dias para contato amigável do suporte financeiro.

---

## 5. Ferramentas Essenciais de Apoio

* **Repositório e Versionamento**: GitHub Organization privado com GitHub Actions para compilação estática do binário em Go.
* **Atendimento ao Cliente**: Chat integrado no dashboard Next.js + canal direto via WhatsApp Business para urgências de Nível 2.
* **Monitoramento e Alertas**: Uptime Kuma / Grafana Cloud monitorando a latência dos WebSockets e do banco de dados 24/7.
* **Gestão Fiscal e Bancária**: Conta digital PJ no Asaas com emissão de boletos registrados e NFS-e automatizada.

---

## 6. Checklist de Conformidade Legal, Licenças e LGPD

- [x] **Enquadramento Tributário**: CNAE 6203-1/00 (Desenvolvimento de software de prateleira / SaaS) no Simples Nacional.
- [x] **Certificado Code Signing Windows**: Certificado OV/EV anual para assinar digitalmente todos os executáveis, garantindo que o Windows Defender e SmartScreen reconheçam o instalador como seguro e confiável.
- [x] **Termos de Uso e EULA**: Contrato de adesão formal que estabelece que o Spektr atua como *Operador de Dados* e o cliente/MSP como *Controlador de Dados* nos termos da LGPD.
- [x] **DPA (Data Processing Agreement)**: Documento formal descrevendo a finalidade exclusiva de telemetria técnica e manutenção preventiva de ativos, com trilha imutável SHA-256 e proibição de leitura de arquivos pessoais de usuários.

---

## 7. Matriz de Riscos Operacionais (Risk Register)

| # | Risco Operacional | Probabilidade | Impacto | Plano de Contingência / Mitigação |
| :-: | :--- | :---: | :---: | :--- |
| **1** | **Falso Positivo de Antivírus** (Defender/Kaspersky bloquear o agente). | Média | Alto | Assinatura com certificado Code Signing EV, submissão preventiva às bases da Microsoft (Windows Defender Security Intelligence) e VirusTotal. |
| **2** | **Indisponibilidade do Gateway WSS** (Perda de telemetria em tempo real). | Baixa | Alto | Redundância com LiteSpeed/Cloudflare Load Balancer e reconexão automática do agente com *Exponential Backoff*. |
| **3** | **Churn por Resistência do Técnico do MSP** (Preferir a ferramenta antiga). | Média | Médio | Sessão de onboarding técnico assistido e interface ultra-simples que requer zero treinamento. |
| **4** | **Falha de Execução em Firewall / Proxy Restrito**. | Média | Médio | Comunicação estritamente pela porta padrão 443 HTTPS/WSS, que passa por 99,9% dos firewalls corporativos sem regras especiais. |
| **5** | **Inadimplência de Cliente**. | Baixa | Médio | Cobrança antecipada de mensalidades via boleto/cartão e incentivo ao plano anual pré-pago com 10% de desconto. |
| **6** | **Ataque Cibernético ou Tentativa de Invasão**. | Baixa | Crítico | Arquitetura Zero Trust com HMAC SHA-256 em cada mensagem, autenticação multifator (2FA) mandatória e semáforos de rate-limit. |
| **7** | **Lentidão com o Aumento da Frota de Máquinas**. | Baixa | Médio | Banco MySQL com particionamento nativo por mês e cache distribuído Redis para presença em memória. |
| **8** | **Reajuste ou Instabilidade na API da OpenAI**. | Baixa | Baixo | Processamento em lote noturno (Batch API) com fila assíncrona; possibilidade de fallback para modelos locais abertos (Llama). |
| **9** | **Sobrecarga de Chamados de Suporte**. | Média | Médio | Criação de base de conhecimento pública de autoatendimento e contratação do 1º analista de suporte ao atingir 6 clientes. |
| **10**| **Ataque de Preço por Concorrente Internacional**. | Baixa | Baixo | Proteção natural da moeda: enquanto concorrentes operam em dólar, o Spektr oferece estabilidade orçamentária fixa em Reais. |
