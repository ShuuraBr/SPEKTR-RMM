# Plano de Lançamento (Launch Plan): Spektr RMM

Planejamento tático de lançamento, contendo teste de validação pré-gasto, cronograma regressivo detalhado, roteiro hora a hora do Dia D e plano de acompanhamento dos primeiros 30 dias.

---

## 1. Teste no Mundo Real Antes de Gastar (The Pre-Spend Test)

Antes de realizar os investimentos principais de mídia paga e infraestrutura de alta densidade, executamos o teste mais rápido e barato para comprovar se compradores reais confirmam a intenção do painel:

* **O Formato do Teste**: **"Programa Beta Fundador — 5 Pilotos Fechados"**.
  * Abordagem 1-a-1 de 10 a 15 consultorias de TI e MSPs conhecidos no Brasil.
  * Oferta: Instalação do agente em até 15 computadores em ambiente de laboratório/produção por 14 dias gratuitos, com o script *Spektr Switch* e suporte direto do fundador.
* **Linha de Sucesso Pré-Definida (Success Metric)**:
  * **Pelo menos 2 dos 5 MSPs participantes do piloto assinarem o plano anual ou mensal** ao término dos 14 dias (taxa de conversão de 40%).
* **Critério de Decisão**:
  * Se 2 ou mais assinarem: O modelo comercial e a tecnologia estão validados no mundo real. Libera-se o orçamento de marketing.
  * Se menos de 2 assinarem: Entrevistar os técnicos para identificar exatamente qual atrito impediu a compra e calibrar a oferta (`founder-offer`) antes de colocar dinheiro em anúncios.

---

## 2. A Contagem Regressiva para o Lançamento (The Countdown)

Cronograma estruturado em 4 semanas até o Dia D:

```
[D-28 a D-21] Semana 1: Fundação Jurídica, Certificados e Infraestrutura
      │
[D-20 a D-14] Semana 2: Assinatura de Código e Homologação do Agente Go
      │
[D-13 a D-07] Semana 3: Aquecimento de Marketing e Campanha de Teaser Técnico
      │
[D-06 a D-01] Semana 4: Abertura das Vagas do Lote Fundador e Ensaios Técnicos
      │
   [DIA D]    LANÇAMENTO OFICIAL E ATIVAÇÃO PÚBLICA
```

### Semana 1 (D-28 ao D-21) — Base Legal e Infraestrutura
- [x] **Jurídico**: Revisão final de Termos de Serviço, EULA e DPA LGPD. *(Responsável: Fundador + Assessoria Jurídica)*
- [x] **Certificado Digital**: Emissão e validação do certificado de *Code Signing Windows* para assinatura de executáveis. *(Caminho Crítico)*
- [x] **Financeiro**: Homologação da conta Asaas para cobrança recorrente via PIX, boleto e emissão automática de NFS-e.
- [x] **Infraestrutura**: Configuração de produção na Hostinger (VPS KVM) com Cloudflare WSS Proxy e banco MySQL particionado.

### Semana 2 (D-20 ao D-14) — Homologação Técnica do Produto
- [x] **Compilação e Assinatura**: Geração do binário oficial `spektr-agent.exe` assinado digitalmente, com hash SHA-256 publicado.
- [x] **Validação do Script de Migração**: Testes práticos do script `spektr-switch.ps1` desinstalando NinjaOne, Datto e AnyDesk em estações de teste. *(Caminho Crítico)*
- [x] **Dashboard Administrativo**: Validação do fluxo de geração de tokens de instalação e autenticação 2FA.

### Semana 3 (D-13 ao D-07) — Aquecimento e Comunicação
- [x] **Publicação do Benchmark**: Post no LinkedIn comparando o consumo de RAM do Spektr (<15MB em Go) contra agentes legados de 180MB.
- [x] **Google Ads**: Configuração das campanhas de pesquisa de alta intenção (`alternativa rmm brasil`, `rmm faturamento em reais`).
- [x] **Primeira Onda Outbound**: Disparo da mensagem de aquecimento para 50 donos de MSPs selecionados.

### Semana 4 (D-06 ao D-01) — Pré-Lançamento e Lote Fundador
- [x] **Abertura Exclusiva do Lote Fundador**: Anúncio das **20 contas pioneiras** com isenção total dos R$ 4.500 de setup no plano anual.
- [x] **Simulação Completa (Ensaio Geral)**: Fluxo ponta a ponta: cadastro no site -> download do agente -> máquina conectada no dashboard em < 5 segundos -> emissão de relatório PDF.
- [x] **Página de Status Ativa**: Publicação do monitor de uptime dos gateways de telemetria.

---

## 3. A Folha de Execução do Dia D (Launch-Day Run Sheet)

Roteiro hora a hora do dia do lançamento público:

| Horário | Responsável | Ação Operacional | Canal / Ferramenta |
| :---: | :--- | :--- | :--- |
| **07h00** | Tech Lead | Verificação de integridade dos containers Docker, túneis WSS e latência do banco de dados. | Terminal / Grafana |
| **08h00** | Operações | Virada da landing page oficial para versão pública com o formulário do Lote Fundador ativo. | Cloudflare / Hostinger |
| **08h30** | Financeiro | Teste transacional de emissão de cobrança piloto de R$ 1,00 via PIX no Asaas. | Asaas Sandbox/Prod |
| **09h00** | Marketing | Publicação do post oficial de lançamento no LinkedIn e início da campanha no Google Ads. | LinkedIn / Google Ads |
| **09h30** | Fundador | Mensagem personalizada para os 15 contatos estratégicos de MSPs aquecidos no pré-lançamento. | WhatsApp / E-mail |
| **11h00** | Suporte | Primeiro monitoramento de novos cadastros de pilotos; envio imediato de tokens e scripts. | Dashboard Spektr |
| **14h00** | Técnico | Demonstração técnica ao vivo (Live Stream / Gravação de tela) do script de migração em 1 clique. | YouTube / LinkedIn |
| **16h30** | Operações | Checagem de telemetria das primeiras máquinas conectadas na nuvem; suporte ativo a dúvidas. | Chat Web |
| **18h30** | Equipe | Reunião de alinhamento do primeiro dia: total de pilotos ativados, máquinas online e feedbacks. | Interno |
| **Plano de Contingência** | Se o gateway WSS oscilar, ativar balanceador Cloudflare imediatamente (conforme SOP 03). |

---

## 4. O Acompanhamento dos Primeiros 30 Dias (First 30 Days)

### Metas por Semana:

* **Semana 1 (D+1 a D+7) — Foco em Ativação de Pilotos**:
  * **Meta**: Pelo menos 10 MSPs ativarem o piloto gratuito de 14 dias (mínimo de 50 máquinas conectadas no total).
  * **Ação Crítica**: Contato no D+2 com qualquer usuário cadastrado que não conectou uma máquina em 24h.
* **Semana 2 (D+8 a D+14) — Foco nas Primeiras Vendas Anuais**:
  * **Meta**: Fechar os primeiros **2 contratos anuais (R$ 2.160/mês pré-pagos)** do Lote Fundador.
  * **Impacto**: Geração de mais de **R$ 50.000,00 à vista no caixa**, cobrindo 100% da necessidade de capital de giro inicial.
* **Semana 3 (D+15 a D+21) — Foco em Retenção e Garantia Anti-Risco**:
  * **Meta**: Zero acionamentos da *Garantia Deslocamento Zero*.
  * **Ação Crítica**: Envio do primeiro relatório automatizado de conformidade LGPD para os clientes utilizarem perante suas diretorias.
* **Semana 4 (D+22 a D+30) — Encerramento do Lote Fundador**:
  * **Meta**: Atingir de 2 a 3 clientes pagantes ativos, cumprindo com folga a meta do Mês 1 projetada pelo CFO (meta: 1 cliente no Mês 1).
  * **Ação Crítica**: Transição das 20 vagas de lançamento para o modelo comercial padrão.

### Os Três Marcos de Revisão:
* **Dia 7**: *Os técnicos estão realmente usando a tela remota e o terminal? Qual é o tempo médio de resposta do agente?*
* **Dia 14**: *Dos pilotos ativos, quantos estão prontos para virar anuais? Alguma objeção de segurança ainda trava?*
* **Dia 30**: *O faturamento cobriu os custos variáveis? O script de migração foi aprovado sem reclamações?*
