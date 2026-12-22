# Runbook Operacional — Cloudflare WAF Rate Limit & mTLS Progressivo

**Alvo:** `api-spektr.objetivaatacadista.com.br`  
**Escopo:** Proteção de borda contra força bruta em `/api/auth/login` e ativação progressiva de mTLS nos WebSockets dos agentes (`MTLS_MODE=optional` → `required`).

---

## 1. Cloudflare WAF — Rate Limit em `POST /api/auth/login`

### Opção A — Automatizada via API (Recomendado)
1. Gere um API Token na Cloudflare com permissão mínima: `Zone` → `Zone WAF` → `Edit` (restrito à zona `objetivaatacadista.com.br`).
2. Pré-visualize o payload sem alterar produção:
   ```powershell
   .\infra\cloudflare\apply-waf-rate-limit.ps1 -DryRun -Plan Free
   ```
3. Aplique na borda:
   ```powershell
   $env:CLOUDFLARE_API_TOKEN = "<SEU_TOKEN>"
   $env:CLOUDFLARE_ZONE_ID   = "<SEU_ZONE_ID>"
   .\infra\cloudflare\apply-waf-rate-limit.ps1 -Plan Free
   ```
   *(Se a zona for Pro/Business/Enterprise, use `-Plan Pro` para janela de 60s / 10 req com `managed_challenge`.)*

### Opção B — Painel Cloudflare Dashboard (Manual)
1. Acesse **Cloudflare Dashboard** → zona `objetivaatacadista.com.br` → **Security → WAF → Rate limiting rules → Create rule**.
2. Preencha:
   - **Rule name:** `Spektr RMM - Auth Login Rate Limit`
   - **Field / Operator / Value:**
     - `Hostname` equals `api-spektr.objetivaatacadista.com.br` **AND**
     - `Request Method` equals `POST` **AND**
     - `URI Path` equals `/api/auth/login`
   - **Characteristics:** `IP`
   - **When rate exceeds:** `5` requests per `10 seconds` *(Free)* ou `10` requests per `60 seconds` *(Pro+)*
   - **Then take action:** `Block` (10s no Free) ou `Managed Challenge` (60s no Pro+)
3. Clique em **Deploy**.

### Validação rápida
Dispare 6 requisições `POST` consecutivas com senha inválida em `https://api-spektr.objetivaatacadista.com.br/api/auth/login` e confirme retorno **HTTP 429** servido pela Cloudflare (`cf-ray` presente).

---

## 2. mTLS Progressivo na Borda (Cloudflare + Hostinger)

O backend (`backend/src/lib/mtls.ts`) suporta dois modos: TLS direto ou headers mTLS confiáveis injetados pela Cloudflare (`MTLS_TRUST_PROXY_HEADERS=true`).

### Passo 2.1 — Provisionar CA e Certificados
Use o gerador zero-dependência em `infra/mtls/gen-mtls-certs.go` (ver [infra/mtls/README.md](../mtls/README.md)):
1. Gere a CA privada em `infra/mtls/pki/` (diretório gitignored).
2. Suba a CA na Cloudflare (**SSL/TLS → Client Certificates → Hosts** → habilite `api-spektr.objetivaatacadista.com.br`, ou use Cloudflare Managed CA).
3. Em **Rules → Transform Rules → Modify Request Header**, crie uma regra para `http.host eq "api-spektr.objetivaatacadista.com.br"` injetando:
   - `cf-client-cert-verified` = `cf.tls_client_auth.cert_verified`
   - `cf-client-cert-subject-dn` = `cf.tls_client_auth.cert_subject_dn`
   - `cf-client-cert-sha256` = `cf.tls_client_auth.cert_fingerprint_sha256`
   *(Nota: se usar Cloudflare mTLS nativo no plano Enterprise/Access, esses headers podem ser encaminhados diretamente via Transform Rule dinâmica.)*

### Passo 2.2 — Fase 1 (Auditoria sem queda: `MTLS_MODE=optional`)
1. No painel da **Hostinger** (variáveis de ambiente do backend), configure:
   ```env
   MTLS_MODE=optional
   MTLS_TRUST_PROXY_HEADERS=true
   MTLS_BIND_MACHINE_ID=false
   ```
2. Reinicie o backend. Agentes **sem** certificado continuam conectando normalmente, mas conexões sem cert geram alerta nos logs (`[mTLS]`) e conexões com cert válido são auditadas.
3. Distribua os certificados nos endpoints usando `infra/mtls/install-agent-mtls.ps1` (Windows) ou `infra/mtls/install-agent-mtls.sh` (Linux/macOS). O agente recarrega `SPEKTR_TLS_CERT` / `SPEKTR_TLS_KEY` automaticamente a cada reconexão.

### Passo 2.3 — Fase 2 (Enforcement: `MTLS_MODE=required`)
1. Após confirmar no painel **Saúde & NOC** que 100% da frota ativa está conectando com certificado válido, altere na Hostinger:
   ```env
   MTLS_MODE=required
   MTLS_TRUST_PROXY_HEADERS=true
   MTLS_BIND_MACHINE_ID=true
   ```
2. Para revogar imediatamente um endpoint comprometido sem girar a CA:
   - Adicione o fingerprint SHA-256 (sem `:`) em `MTLS_REVOKED_FINGERPRINTS=fp1,fp2` e reinicie o backend.
