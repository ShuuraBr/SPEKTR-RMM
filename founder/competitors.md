# Análise Competitiva: Spektr RMM

Mapeamento do cenário de mercado, concorrentes diretos, indiretos e substitutos, com dados reais de preços públicos, avaliações no G2/Reddit e as principais queixas dos compradores.

---

## 1. Tabela de Concorrentes

| Nome | Tipo | Canal / Origem | Preço de Item Comparável (por endpoint/mês) | O que Vende | Linha de Posicionamento Oficial | Avaliação / Reviews |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **NinjaOne** | Direto | Nuvem Global / Vendas Diretas | R$ 15,00 – R$ 25,00 / endpoint (US$ 3.00 – US$ 4.50) | RMM completo, patches, backup, acesso remoto | *"The unified IT operations platform built to simplify how you manage and secure endpoints"* | 4.8 / 5 ([G2](https://www.g2.com/products/ninjaone/reviews)) (1.600+ reviews) |
| **Action1** | Direto | Nuvem Global / Self-Serve | Grátis até 100/200 endpoints; R$ 10,00 – R$ 15,00 por endpoint adicional | Gestão de patches e vulnerabilidades em nuvem | *"Cloud-based Patch Management & Vulnerability Management"* | 4.9 / 5 ([G2](https://www.g2.com/products/action1/reviews)) (550+ reviews) |
| **Atera** | Direto | Nuvem Global / Self-Serve | R$ 750,00 – R$ 1.200,00 / técnico / mês (US$ 129 – US$ 209/tech) | RMM integrado com PSA (Helpdesk) e IA | *"The all-in-one IT management platform powered by Action AI"* | 4.6 / 5 ([G2](https://www.g2.com/products/atera/reviews)) (1.200+ reviews) |
| **ManageEngine Endpoint Central** | Direto | Global / Brasil Corporativo | R$ 8,00 – R$ 16,00 / endpoint (mínimo pacote anual 50 máquinas) | Gestão completa de endpoints, patches, inventário | *"Complete endpoint management and security from a single console"* | 4.3 / 5 ([G2](https://www.g2.com/products/manageengine-endpoint-central/reviews)) (850+ reviews) |
| **AnyDesk / TeamViewer** | Indireto | Global Desktop | R$ 170,00 – R$ 450,00 / técnico / mês | Apenas acesso remoto visual e transferência de arquivos | *"The fast remote desktop software for remote work and support"* | 4.5 / 5 ([G2](https://www.g2.com/products/anydesk/reviews)) (2.500+ reviews) |
| **Tactical RMM** | Substituto | GitHub / Self-Hosted | R$ 0,00 software (custos de infra VPS R$ 150/mês + Certificado CodeSign R$ 1.800/ano) | RMM open-source baseado em Django, Go e MeshCentral | *"Open-source remote monitoring & management platform for MSPs"* | 4.7 / 5 (4.200+ stars no [GitHub](https://github.com/amidaware/tacticalrmm)) |
| **Suporte Reativo Avulso** | Substituto | Local / WhatsApp / Balcão | R$ 120,00 – R$ 200,00 / hora técnica ou visita | Atendimento presencial sob demanda após a quebra | *"Chame o técnico quando parar de funcionar"* | N/A (Descentralizado) |

---

## 2. Faixa de Preços no Mercado

Para um parque típico de **100 a 200 máquinas** (base do plano Intermediário do Spektr):
- **Menor Preço**: **R$ 0,00** (Tactical RMM auto-hospedado ou primeiros 100 endpoints no Action1).
- **Mediana de Mercado**: **R$ 12,00 a R$ 16,00 / endpoint / mês**.
- **Maior Preço**: **R$ 25,00 a R$ 35,00 / endpoint / mês** (NinjaOne com add-ons de backup e EDR, ou Atera para consultorias com muitos técnicos e poucas máquinas).
- **Posição do Spektr RMM**: **R$ 12,00 / máquina / mês** no plano Intermediário (R$ 2.400 / 200 máquinas) e no plano Básico (R$ 1.200 / 100 máquinas). **Está perfeitamente alinhado com a mediana de mercado**, com a vantagem de não oscilar com a taxa cambial do dólar.

---

## 3. Mapa de Posicionamento

```
                            Soberania Local & Faturamento R$ Previsível
                                                ▲
                                                │
                                                │          ⭐ SPEKTR RMM
                                                │          (Go ultraleve, NF-e em R$,
                                                │           LGPD nativa, IA preditiva)
                                                │
                        ManageEngine            │
                        (Faturamento local,     │
                         porém pesado e legado) │
                                                │
Agente Pesado / Lento ──────────────────────────┼──────────────────────────► Agente Ultraleve (<15MB Go)
(>100MB RAM, scripts legados)                   │                            (Zero lag, sub-segundo)
                                                │          Action1
                         NinjaOne               │          (Foco em patch, gratuito até
                         (Excelente UI, porém   │           100/200, porém USD opaco)
                          preços em USD opacos) │
                                                │          Tactical RMM
                         Atera                  │          (Open source, Go/MeshCentral,
                         (Por técnico, limitado │           porém sem suporte/SLA)
                          em relatórios)        │
                                                ▼
                            Dependência de Dólar / Precificação Opaca
```

---

## 4. O que os Clientes Mais Reclamam nos Concorrentes (G2 & Reddit r/msp)

Análise de queixas reais em fóruns especializados e avaliações de 1 a 3 estrelas:

### 1. Precificação Oculta, "Ligue para um Vendedor" e Faturamento de Máquinas Fantasma (NinjaOne & Action1)
- **Queixa Recorrente**: Falta de transparência total nos preços. O técnico é obrigado a passar por reuniões comerciais agressivas para conseguir um orçamento. Além disso, se um computador for desativado ou ficar offline, continuam cobrando por ele a menos que o técnico gaste tempo abrindo chamado para descontar os endpoints.
- *Citação verbatim (G2/Reddit)*: *"I hate having to talk to sales reps to negotiate volume thresholds. And you have to manually coordinate to get agent counts updated so you aren't paying for dead devices."*

### 2. Suporte Técnico Lento e Burocrático de Nível 1 (ManageEngine & Atera)
- **Queixa Recorrente**: Quando o agente quebra ou uma atualização falha, o suporte inicial é terceirizado e despreparado. Conseguir falar com um engenheiro de nível 2 ou 3 leva dias ou semanas de frustração com scripts pré-fabricados.
- *Citação verbatim (Reddit r/sysadmin)*: *"Getting past tier-1 support to someone who can actually solve deep architectural or database bugs is a grueling, slow process."*

### 3. Acesso Remoto Fraco que Obriga a Pagar Outra Ferramenta por Fora (Action1 & Atera)
- **Queixa Recorrente**: O acesso remoto integrado é lento, engasga ou carece de suporte a múltiplos monitores, forçando a empresa a continuar pagando assinaturas extras caras de Splashtop, ScreenConnect ou AnyDesk.
- *Citação verbatim (Reddit r/msp)*: *"Action1's remote access is great for quick triage, but keep a secondary standalone tool handy for real remote desktop work."*

### 4. Peso do Agente e Degradação de Desempenho nas Estações (ManageEngine & Legados)
- **Queixa Recorrente**: Agentes que consomem centenas de megabytes de memória, disparam consumo de CPU em segundo plano e geram lentidão visível na máquina do usuário final corporativo.

---

## 5. The Gap (A Lacuna Que Ninguém Ocupa Bem)

> **A Grande Lacuna de Mercado:**  
> **Não existe hoje no Brasil uma plataforma de RMM moderna, de alto desempenho com agente nativo em Go (<15MB RAM), que entregue acesso remoto fluido + patches + telemetria preditiva com faturamento transparente em Reais (R$), sem pegadinha de cotação cambial e com trilha de conformidade LGPD nativa (SHA-256).**

- **Por que os concorrentes não cobrem essa lacuna?**
  - Os líderes globais (NinjaOne, Datto, Atera) são empresas americanas/israelenses com sede e custos em dólar; eles não têm incentivo nem estrutura para emitir NF-e brasileira flexível para MSPs locais nem para focar especificamente na LGPD.
  - O ManageEngine atende em R$, mas sua arquitetura é legada, pesada e seu suporte técnico é amplamente criticado.
  - O Action1 foca quase que exclusivamente em patch management e tem acesso remoto secundário.
  - O Tactical RMM é gratuito, mas exige manutenção contínua de servidor Linux, certificados caros e não oferece garantias contratuais de SLA.

---

## 6. A Ameaça Competitiva Mais Imediata

- **Quem pode copiar mais rápido**: Uma distribuidora brasileira de TI criar um empacotamento gerenciado em nuvem do *Tactical RMM* com suporte em português, ou a *Action1* lançar precificação formal em moeda local e aprimorar seu motor de tela remota.
- **Como o Spektr se protege**: Construindo uma experiência de integração de frotas tão rápida (instalação em menos de 5 segundos via script único de migração) e um algoritmo de IA preditiva de hardware tão afinado com histórico acumulado que a barreira de saída do cliente se torne intransponível.
