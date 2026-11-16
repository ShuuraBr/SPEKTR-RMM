# Parecer do CFO: Spektr RMM

Modelagem financeira e viabilidade econômica baseada em dados reais de custos operacionais e na taxa de conversão validada pelo painel de consumidores.

---

## 📌 Nota Estratégica do CFO

### 1. A Margem
* **Margem de Contribuição**: **91% (R$ 2.180,00 por cliente/mês)**. Cada cliente adicional no plano Intermediário deixa R$ 2.180 limpos no caixa após pagar infraestrutura, IA e impostos.
* **Margem Líquida no Plano (20 clientes)**: **65% de margem líquida**, gerando **R$ 31.320,00 de lucro líquido mensal recorrente** (após pagar R$ 12.280 de custos fixos incluindo o pró-labore do fundador).

### 2. A Linha Crítica para Monitorar (The Line to Watch)
* **O Ritmo da Rampa de Vendas (Mês 1 ao Mês 5)**: O ponto de virada da empresa é o **Mês 5 (6 clientes ativos)**, onde a operação atinge o *break-even* e para de queimar caixa. O maior risco financeiro não é o custo de servidores, mas a velocidade de fechamento das primeiras 6 contas.
  * No cenário de estresse com **volume -20%**, o lucro do primeiro ano ainda é de **R$ 51.456,00**, comprovando a resiliência do modelo.

### 3. Capital Necessário (Cash Needed)
* **Caixa Mínimo Necessário**: **R$ 40.820,00**.
  * R$ 13.500,00 para o investimento inicial de startup (Code Signing, jurídico, EULA e contingência).
  * R$ 27.320,00 para sustentar os custos fixos nos primeiros 4 meses antes do break-even operacional.
* **Prazo de Retorno do Capital (Payback)**: **Mês 9**. A partir do 9º mês, todo o dinheiro colocado na empresa é 100% recuperado com lucro líquido acumulado de R$ 87.660,00 ao final do Ano 1.

### 4. Três Alavancas Concretas para Melhorar a Margem
1. **Contratos Anuais Pré-Pagos (Incentivo de 10% off com Setup Isento)**:
   * Cada contrato anual antecipado coloca **R$ 25.920,00 à vista no caixa**, permitindo que apenas **2 clientes anuais financiem 100% do capital de giro inicial**, eliminando a necessidade de desembolso próprio.
2. **Upsell para o Plano Premium (R$ 4.200/mês)**:
   * A migração de apenas 3 dos 20 clientes para o plano Premium no segundo semestre eleva a margem anual de contribuição em R$ 43.200,00 adicionais.
3. **Escalar no Varejo e Logística (Parques Acima de 200 Máquinas)**:
   * O custo marginal de servidor por máquina adicional é próximo de zero (menos de R$ 0,25/máquina em Go). Adicionar endpoints adicionais a R$ 10/máquina entrega margem bruta superior a 95%.

### 5. Atendimento às Condições Financeiras do Conselho (`founder/board.md`)
* **Condição 1 (Garantia de 30 dias e Piloto Grátis de 14 dias em 15 máquinas)**: **Aprovada pelo CFO**. O custo marginal de manter 15 máquinas em laboratório por 14 dias é de menos de R$ 8,00 por prospect. A garantia incondicional é 100% suportável pelo caixa.
* **Condição 4 (Posicionamento do Intermediário como Carro-Chefe)**: **Aprovada**. Com 91% de contribuição, o Intermediário carrega a empresa para o lucro com apenas 6 contas ativas.

---

## 📊 Relatório Detalhado de Economia Unitária (Unit Economics)

Todos os números abaixo foram calculados matematicamente a partir de `founder/numbers.json`:

### 1. Economia por Unidade (1 Cliente-Mês — Plano Intermediário R$ 2.400)

| Linha de Receita / Custo | Valor por Cliente-Mês | % da Receita |
| :--- | ---: | ---: |
| **Receita Bruta (Preço Mensal)** | **R$ 2.400,00** | 100% |
| Infraestrutura cloud por cliente (Fastify / WSS / Hostinger) | -R$ 50,00 | 2,1% |
| Processamento de IA preditiva (Lotes noturnos) | -R$ 26,00 | 1,1% |
| Gateway de pagamento e emissão de NF-e | -R$ 24,00 | 1,0% |
| Tributos (Simples Nacional Anexo III ~5%) | -R$ 120,00 | 5,0% |
| **Margem de Contribuição Líquida** | **R$ 2.180,00** | **91%** |

### 2. Custos Fixos Mensais (Total: R$ 12.280,00 / mês)
* Pró-labore e remuneração técnica da liderança: R$ 8.000,00
* Servidores dedicados de borda, Redis e banco MySQL: R$ 1.480,00
* Assessoria contábil, jurídica e ferramentas administrativas: R$ 1.300,00
* Softwares de suporte, domínio, telefonia e infraestrutura: R$ 1.500,00

* **Ponto de Equilíbrio (Break-even)**: **6 clientes ativos** (5,63 clientes).
* **Margem Líquida no Plano (20 clientes)**: **65%** de margem líquida.
* **Capacidade Máxima da Estrutura Atual**: 100 clientes (~20.000 máquinas).

---

### 3. Demonstrativo do Ano 1 (Mês a Mês)

| Mês | Clientes Ativos | Receita Bruta | Custos Variáveis | Custos Fixos | Lucro do Mês | Saldo Acumulado (após R$ 13.500 startup) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **1** | 1 | R$ 2.400 | -R$ 220 | -R$ 12.280 | -R$ 10.100 | -R$ 23.600 |
| **2** | 2 | R$ 4.800 | -R$ 440 | -R$ 12.280 | -R$ 7.920 | -R$ 31.520 |
| **3** | 3 | R$ 7.200 | -R$ 660 | -R$ 12.280 | -R$ 5.740 | -R$ 37.260 |
| **4** | 4 | R$ 9.600 | -R$ 880 | -R$ 12.280 | -R$ 3.560 | **-R$ 40.820 (Ponto mais baixo)** |
| **5** | 6 | R$ 14.400 | -R$ 1.320 | -R$ 12.280 | **+R$ 800** | -R$ 40.020 *(Break-even operacional)* |
| **6** | 8 | R$ 19.200 | -R$ 1.760 | -R$ 12.280 | +R$ 5.160 | -R$ 34.860 |
| **7** | 10 | R$ 24.000 | -R$ 2.200 | -R$ 12.280 | +R$ 9.520 | -R$ 25.340 |
| **8** | 12 | R$ 28.800 | -R$ 2.640 | -R$ 12.280 | +R$ 13.880 | -R$ 11.460 |
| **9** | 14 | R$ 33.600 | -R$ 3.080 | -R$ 12.280 | +R$ 18.240 | **+R$ 6.780 (Payback Atingido)** |
| **10** | 16 | R$ 38.400 | -R$ 3.520 | -R$ 12.280 | +R$ 22.600 | +R$ 29.380 |
| **11** | 18 | R$ 43.200 | -R$ 3.960 | -R$ 12.280 | +R$ 26.960 | +R$ 56.340 |
| **12** | 20 | R$ 48.000 | -R$ 4.400 | -R$ 12.280 | **+R$ 31.320** | **+R$ 87.660** |

* **Faturamento Bruto Ano 1**: **R$ 273.600,00**
* **Lucro Operacional Ano 1**: **R$ 101.160,00**
* **Lucro Líquido Final (Após Amortizar Startup)**: **R$ 87.660,00**

---

### 4. Análise de Sensibilidade (Cenários "E Se?")

| Cenário de Teste | Margem Líquida no Plano | Break-even em Clientes | Lucro Líquido no Ano 1 | Veredito do CFO |
| :--- | :---: | :---: | ---: | :--- |
| **Plano Base (R$ 2.400)** | **65%** | **6** | **R$ 101.160** | Altamente lucrativo e sustentável. |
| **Preço -10% (R$ 2.160)** | **61%** | **7** | **R$ 73.800** | Mantém excelente saúde e margem acima de 60%. |
| **Volume -20% (16 clientes)** | **59%** | **6** | **R$ 51.456** | Sobrevive com folga mesmo com atraso comercial. |
| **Custos Variáveis +15%** | **64%** | **6** | **R$ 97.398** | Impacto quase irrelevante no resultado final. |

> **Nota Fiscal**: Valores antes de eventuais retenções municipais de ISS dependendo do domicílio fiscal da empresa. Recomenda-se validação da estrutura tributária (Simples Nacional vs Lucro Presumido) ao ultrapassar faturamento de R$ 360.000/ano com a assessoria contábil.
