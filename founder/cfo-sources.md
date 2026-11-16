# Fontes e Premissas dos Números: Spektr RMM

Detalhamento da origem de cada dado financeiro utilizado na modelagem do CFO:

---

## 1. Receita e Preço Unitário
* **Preço do Plano Intermediário (R$ 2.400,00/mês)**: Retirado da tabela oficial do site institucional (`spektr-site/index.html` e `Spektr_RMM_Documentacao_Completa_v4.docx`). Válido para até 200 endpoints (~R$ 12,00 por máquina).

## 2. Custos Variáveis por Cliente-Mês (Total: R$ 220,00)
* **Infraestrutura Cloud & Conectividade WSS (R$ 50,00)**: Servidores Fastify na Hostinger com Cloudflare Enterprise Proxy. Estimativa baseada em consumo de banda WSS por cliente com 150 a 200 conexões ativas.
* **Processamento de IA Preditiva (R$ 26,00)**: Lotes noturnos via OpenAI API para análise heurística de falhas de disco e memória SMART. Custo baseado no consumo de tokens em lote.
* **Gateway de Pagamento e Emissão de NF-e (R$ 24,00)**: Taxa de processamento bancário (Asaas / Iugu / Cora) a ~1% por transação de boleto/PIX com integração de emissão de nota fiscal eletrônica de serviços (NFS-e).
* **Tributos (R$ 120,00)**: Enquadramento fiscal no Simples Nacional (Anexo III - CNAE 6203-1/00 para desenvolvimento e licenciamento de software), alíquota inicial de ~5% sobre a receita bruta.

## 3. Custos Fixos Mensais (Total: R$ 12.280,00)
* **Pró-Labore / Remuneração Técnica (R$ 8.000,00)**: Definido na seção 8.4 da documentação oficial (`Spektr_RMM_Documentacao_Completa_v4.docx`) para sustentar a dedicação integral do fundador/liderança de engenharia.
* **Servidores Dedicados, Redis e Banco Particionado (R$ 1.480,00)**: VPS Hostinger de alta densidade + instância Redis gerenciada para brokers de telemetria em tempo real.
* **Contabilidade, Assessoria Jurídica e Administrativo (R$ 1.300,00)**: Honorários contábeis para gestão fiscal de Simples Nacional + sistemas de gestão.
* **Ferramentas de Marketing, Telefonia e Atendimento (R$ 1.500,00)**: Softwares de helpdesk (Chat de suporte), automação de e-mails, hospedagem estática e linha corporativa.

## 4. Investimento Inicial de Startup (Total: R$ 13.500,00)
* **Certificado de Code Signing Windows (R$ 2.800,00)**: Certificado digital (DigiCert / Sectigo OV ou EV) obrigatório para evitar telas de aviso do Windows SmartScreen na instalação do `spektr-agent.exe`.
* **Assessoria Jurídica Especializada (R$ 3.500,00)**: Redação e revisão de Termos de Serviço (ToS), EULA (End User License Agreement), Contrato de Licença de Software e Aditivo de Proteção de Dados (DPA LGPD).
* **Ativos de Marketing e Documentação (R$ 2.200,00)**: Registro de marcas e domínios, design de materiais de apresentação para MSPs.
* **Reserva de Contingência Inicial (R$ 5.000,00)**: Fundo de reserva operacional de caixa para cobrir eventuais imprevistos no primeiro trimestre.

## 5. Rampa de Vendas e Capacidade Operacional
* **Rampa do Ano 1 ([1, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20 clientes])**: Baseada na taxa de conversão de 77% apurada no painel de compradores do `founder-consumer`, iniciando de forma conservadora no Mês 1 com 1 cliente piloto e escalando até 20 clientes ativos ao final do 12º mês.
* **Capacidade Máxima da Estrutura Inicial (100 clientes)**: 100 clientes = 20.000 máquinas monitoradas, limite para a configuração de cluster inicial de servidores sem necessidade de expansão de equipe de suporte.
