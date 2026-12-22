# Versioned SQL Migrations — Spektr RMM

Novas alterações incrementais de banco devem ser criadas aqui seguindo o padrão:

```text
NNNN_descricao_curta_snake_case.sql
```

Exemplos:
- `0001_add_uptime_alert_flag.sql`
- `0002_add_idx_audit_client_time.sql`

## Regras
1. **Imutabilidade:** nunca edite uma migração já aplicada em homologação/produção — o runner valida checksum SHA-256 na tabela `schema_migrations` e aborta em caso de drift.
2. **Idempotência:** prefira DDL seguro (`ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS` / índices explícitos) sempre que possível.
3. **Execução manual e controlada:** o runner **não** roda automaticamente no startup. Use via CLI em `backend/`:
   - `npm run migrate:status` — lista aplicadas, pendentes e verifica drift.
   - `npm run migrate:dry-run` — simula quantos statements seriam executados.
   - `npm run migrate:up` — aplica migrações pendentes.
   - `npm run migrate:baseline` — marca versões já aplicadas manualmente sem reexecutar DDL.

> Arquivos legados `db/migration_*.sql` na pasta pai permanecem apenas como histórico (já aplicados no bootstrap anterior).
