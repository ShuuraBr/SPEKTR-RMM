# Unit economics: Spektr RMM (Plataforma corporativa de gestão e monitoramento remoto)

Every number below comes from the input file. Nothing is looked up or guessed.

## One client-month

| line | per client-month |
| --- | ---: |
| Price | $2,400.00 |
| Infraestrutura cloud por cliente (Fastify/WSS/Hostinger) | -$50.00 |
| Processamento de IA preditiva (Lotes noturnos) | -$26.00 |
| Gateway de pagamento e emissão de NF-e | -$24.00 |
| Tributos (Simples Nacional Anexo III ~5%) | -$120.00 |
| **Contribution** (what each client-month leaves to pay the fixed costs) | **$2,180.00** (91%) |

## The margin that matters

Fixed costs: $12,280 a month (Pró-labore e remuneração técnica da liderança $8,000, Servidores dedicados de borda, Redis e banco MySQL $1,480, Assessoria contábil, jurídica e ferramentas administrativas $1,300, Softwares de suporte, domínio, telefonia e infraestrutura $1,500).

- **Break-even: 6 client-months a day.** Below that you lose money every month.
- **Profit margin at your plan** (20 a day): **65%** of every sale, after every cost.
- Capacity: 100 a day.

## Year 1, month by month

| month | client-months a day | revenue | profit | cumulative (after $13,500 startup) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | $2,400 | -$10,100 | -$23,600 |
| 2 | 2 | $4,800 | -$7,920 | -$31,520 |
| 3 | 3 | $7,200 | -$5,740 | -$37,260 |
| 4 | 4 | $9,600 | -$3,560 | -$40,820 |
| 5 | 6 | $14,400 | $800 | -$40,020 |
| 6 | 8 | $19,200 | $5,160 | -$34,860 |
| 7 | 10 | $24,000 | $9,520 | -$25,340 |
| 8 | 12 | $28,800 | $13,880 | -$11,460 |
| 9 | 14 | $33,600 | $18,240 | $6,780 |
| 10 | 16 | $38,400 | $22,600 | $29,380 |
| 11 | 18 | $43,200 | $26,960 | $56,340 |
| 12 | 20 | $48,000 | $31,320 | $87,660 |

- **Year 1 operating profit: $101,160** on $273,600 of revenue.
- After the $13,500 startup spend: $87,660.
- Startup money earned back: month 9.
- Cash you need before it pays for itself: **$40,820**.

## What if

| scenario | margin at plan | break-even a day | year 1 profit |
| --- | ---: | ---: | ---: |
| Base plan | 65% | 6 | $101,160 |
| Price -10% | 61% | 7 | $73,800 |
| Volume -20% | 59% | 6 | $51,456 |
| Unit costs +15% | 64% | 6 | $97,398 |

No red flags in these numbers. They are only as good as the inputs: check every cost against a real quote.
