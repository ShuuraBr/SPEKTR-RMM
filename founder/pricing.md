# Estratégia de Precificação: Spektr RMM

Relatório gerado a partir do modelo econométrico **Van Westendorp** (100 compradores do painel), análise dos custos reais de infraestrutura e comparação com os concorrentes de mercado.

---

## 1. O Preço Recomendado e a Justificativa

* **Preço Central Recomendado**: **R$ 2.400,00 / mês** (Plano Intermediário — até 200 endpoints, equivalente a **R$ 12,00 / máquina / mês**).
* **Posição no Corredor de Sensibilidade (Van Westendorp)**:
  * **Ponto de Barateza Marginal (PMC)**: R$ 1.107,88 (Abaixo disso, compradores desconfiam da estabilidade e segurança do agente).
  * **Ponto Ótimo de Preço (OPP)**: R$ 1.254,96 (Ponto de menor resistência para o plano de entrada / Básico).
  * **Ponto de Indiferença (IPP)**: **R$ 2.304,09** (Onde tantos acham uma pechincha quanto acham caro — alinhamento cirúrgico com os R$ 2.400 planejados).
  * **Ponto de Preço Excessivo (PME)**: R$ 3.500,30 (Teto psicológico para MSPs médios).
  * *O preço de R$ 2.400/mês situa-se exatamente no coração do corredor aceitável (R$ 1.107 a R$ 3.500).*
* **Contra a Concorrência**:
  * É **30% a 50% mais barato** que o NinjaOne (R$ 3.000 a R$ 5.000 para 200 máquinas em dólar).
  * É competitivo com o Atera (R$ 2.250 a R$ 3.600 para equipes de 3 técnicos), com a vantagem de não cobrar por técnico adicional.
  * Protege o MSP contra a variação cambial com faturamento 100% em Reais e NF-e dedutível.
* **Margem Financeira Real**:
  * Com custo variável médio de ~R$ 220/mês por cliente (infraestrutura, consumo de APIs e tributos), a **margem de contribuição é de ~85% (R$ 2.180 por cliente)**.
  * O ponto de equilíbrio da empresa é atingido com apenas **6 a 7 clientes ativos**.

---

## 2. A Escada de Valor (Price Ladder: Good / Better / Best)

| Plano | Preço Mensal | Setup Inicial | Escopo | Por que Fazer o Upgrade? (Razão do Degrau) |
| :--- | :---: | :---: | :--- | :--- |
| **Básico (Good)** | R$ 1.200/mês | + R$ 2.500 | Até 100 máquinas | Entrada para quem só precisa de inventário e saúde da frota. *Alinhado com o OPP de R$ 1.254*. |
| **Intermediário (Better - Carro-Chefe)** | **R$ 2.400/mês** | **+ R$ 4.500** | **Até 200 máquinas** | **O salto de valor real**: inclui acesso remoto (RDP/Terminal), deploy silencioso, bloqueio de USB e patch management. Elimina deslocamentos físicos. |
| **Premium (Best)** | R$ 4.200/mês | + R$ 7.000 | Até 300 máquinas | Para clientes com alta exigência de compliance: adiciona IA preditiva de hardware, retenção estendida de 10TB e SLA de 4 horas. |
| **Empresarial (Custom)** | Sob consulta | Custom | Ilimitado | Grandes corporações: multi-tenant para filiais/CNPJs múltiplos, white-label, SSO (Azure AD/Okta) e opção on-premise. |

---

## 3. Oferta de Abertura / Lançamento (Opening Offer)

Para neutralizar a maior objeção levantada no painel (**a taxa de setup de R$ 4.500 como barreira de entrada**) sem desvalorizar o software com descontos predatórios na mensalidade:

1. **Bônus de Lançamento (Contrato Anual)**:
   - **Isenção 100% da Taxa de Setup (Economia de R$ 4.500)** para os primeiros 20 clientes que optarem pelo faturamento anual (com 10% de desconto na mensalidade: R$ 2.160/mês).
2. **Piloto Sem Risco (Proof of Value - 14 Dias)**:
   - Instalação gratuita em até 15 endpoints por 14 dias para o MSP comprovar a velocidade do agente Go e o acesso remoto antes de pagar qualquer valor.
3. **Garantia de Deslocamento Zero (30 Dias)**:
   - *"Se o Spektr RMM não evitar pelo menos 5 visitas técnicas presenciais nos primeiros 30 dias de uso, devolvemos 100% do valor pago."*

---

## 4. O Que Testar no Mundo Real (A/B Test de Preços)

Duas hipóteses para testar nas landing pages e abordagens comerciais:
- **Hipótese A (Preço em Bloco por Parque)**: R$ 2.400/mês para até 200 máquinas (modelo atual). Vence pela simplicidade de faturamento fixo.
- **Hipótese B (Preço Unitário Transparente com Mínimo)**: R$ 12,00 / máquina / mês (mínimo de 100 máquinas = R$ 1.200). Testar se reduz a fricção psicológica para MSPs em crescimento que possuem 120 ou 140 máquinas.

---

## 5. Principais Objeções de Preço do Painel (Para o Marketing Resolver)

1. *"R$ 4.500 de taxa de setup é muito pesado para arriscar logo de cara sem ter certeza de que o agente vai rodar liso."* (P004)
   - **Resposta**: Oferecer o piloto gratuito de 14 dias e isenção do setup no plano anual.
2. *"Para quem tem 50 máquinas, R$ 2.400 fica desproporcional por endpoint (R$ 48/máquina)."* (P031)
   - **Resposta**: Direcionar o pequeno consultor para o plano Básico ou habilitar acesso remoto add-on em parques pequenos.
3. *"O preço de R$ 12 a máquina é ótimo, mas e se eu tiver 15 máquinas paradas/desligadas no cliente?"* (P058)
   - **Resposta**: Garantir expurgo automático de endpoints inativos há mais de 30 dias sem cobrança de máquinas fantasma.
