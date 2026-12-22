# Provisionamento mTLS Progressivo — Spektr RMM

Toolkit zero-dependência para gerar a Autoridade Certificadora (CA) privada do Spektr RMM, emitir certificados cliente por endpoint (`CN=<machine_id>`) e ativar mTLS progressivamente sem derrubar a frota.

> ⚠️ **Segurança:** O diretório `infra/mtls/pki/` e arquivos `*.key` estão protegidos no `.gitignore`. **Nunca** commite chaves privadas.

## 1. Gerar CA Privada (executar 1 vez)
```powershell
go run infra/mtls/gen-mtls-certs.go -action init-ca -out infra/mtls/pki
```
Gera `infra/mtls/pki/ca.crt` (público — subir na Cloudflare/proxy) e `infra/mtls/pki/ca.key` (guardar em cofre seguro).

## 2. Emitir Certificado por Endpoint
```powershell
go run infra/mtls/gen-mtls-certs.go -action issue -cn "<machine_id>" -out infra/mtls/pki
```
Gera `infra/mtls/pki/agents/<machine_id>.crt` e `.key`, além do **fingerprint SHA-256** pronto para revogação.

## 3. Instalar no Endpoint
- **Windows (Admin):**
  ```powershell
  .\infra\mtls\install-agent-mtls.ps1 -CertPath infra\mtls\pki\agents\<id>.crt -KeyPath infra\mtls\pki\agents\<id>.key
  ```
- **Linux / macOS (root):**
  ```bash
  sudo ./infra/mtls/install-agent-mtls.sh infra/mtls/pki/agents/<id>.crt infra/mtls/pki/agents/<id>.key
  ```

## 4. Rollout Progressivo no Backend (Hostinger)
1. **Fase 1 (Auditoria sem bloqueio):** `MTLS_MODE=optional` + `MTLS_TRUST_PROXY_HEADERS=true`
2. **Fase 2 (Obrigatório após 100% da frota com cert):** `MTLS_MODE=required` + `MTLS_BIND_MACHINE_ID=true`
3. **Revogação instantânea:**
   ```powershell
   go run infra/mtls/gen-mtls-certs.go -action fingerprint -cert infra/mtls/pki/agents/<id>.crt
   ```
   Cole o SHA-256 retornado em `MTLS_REVOKED_FINGERPRINTS` na Hostinger.

Consulte o passo a passo da Cloudflare em [infra/cloudflare/CLOUDFLARE_WAF_MTLS_RUNBOOK.md](../cloudflare/CLOUDFLARE_WAF_MTLS_RUNBOOK.md).
