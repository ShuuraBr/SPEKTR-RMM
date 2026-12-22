# Matriz de Retenção, Temporalidade e Descarte Legal de Dados

**Projeto**: `SPEKTR-RMM`  
**Controladora**: Spektr RMM Tecnologia / Controlador Contratante (MSP)  
**Base Legal**: LGPD Art. 16, CLT, Código Civil e Código Tributário Nacional  

---

## Prazos Legais Obrigatórios de Retenção

| Categoria do Dado | Finalidade do Tratamento | Prazo de Guarda | Fundamentação Legal | Ação ao Fim do Prazo |
|---|---|---|---|---|
| **Dados Contratuais e de RH** | Registro de empregados, holerites, controle de jornada | **5 a 30 anos** | CLT Art. 11, CF/88 Art. 7º, XXIX e FGTS | Arquivamento histórico seguro ou expurgo permanente |
| **Saúde Ocupacional (ASO, PCMSO)** | Exames admissionais, periódicos e demissionais | **20 anos** após o desligamento | NR-7 (Portaria MTP nº 6.734) | Eliminação segura |
| **Dados Fiscais e Financeiros** | Notas fiscais, lançamentos de pagamentos, tributos | **5 anos** | Código Tributário Nacional (Art. 173 CTN) | Descarte dos dados de apoio / expurgo de logs |
| **Logs de Aplicação e Acesso** | Rastreabilidade e combate a crimes cibernéticos | **6 meses** | Marco Civil da Internet (Lei 12.965/2014 Art. 15) | Expurgo automático com rotação |
| **Dados de Candidatos (Vagas)** | Banco de talentos e processos seletivos | **6 a 12 meses** | Art. 7º, V e Art. 16, II da LGPD | Expurgo automatizado após o encerramento do processo |
| **Dados Operacionais de Logística** | Agendamentos, romaneios e rotas de entrega concluídas | **5 anos** | Código Civil (Prescrição de cobrança e transporte) | Eliminação das fotos/documentos de motoristas |

---

## Procedimento Seguro de Eliminação
* **Dados em Banco Relacional**: Remoção lógica via `deleted_at` com exclusão física definitiva (`HARD DELETE`) em rotinas agendadas (Cron jobs de expurgo).
* **Arquivos em Disco/Bucket**: Remoção irreversível dos arquivos físicos de uploads temporários e comprovantes expirados.
