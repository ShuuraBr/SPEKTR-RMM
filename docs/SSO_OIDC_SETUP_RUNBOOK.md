# Guia de Ativação — SSO Corporativo OIDC (Microsoft Entra ID & Google Workspace)

O **Spektr RMM** suporta Single Sign-On corporativo via **OpenID Connect (OAuth 2.0 + PKCE `S256` + `state` + `nonce`)** sem exigir nenhuma variável de ambiente nova — toda a configuração é feita por organização em **`/settings` → SSO Corporativo**.

> **Pré-requisito único no Backend (Hostinger):** confirmar que `FRONTEND_URL=https://spektr.objetivaatacadista.com.br` está definida para o redirect pós-login.

---

## Opção A — Microsoft Entra ID (Azure AD / Microsoft 365)

1. Acesse o [Microsoft Entra Admin Center](https://entra.microsoft.com) → **Identity** → **Applications** → **App registrations** → **New registration**:
   - **Name:** `Spektr RMM`
   - **Supported account types:** *Accounts in this organizational directory only (Single tenant)*
   - **Redirect URI:** deixe em branco por 1 minuto (vamos copiar a URI exata gerada pelo Spektr no passo 4) → clique em **Register**.
2. Na tela **Overview** do app criado, copie:
   - **Application (client) ID** → vai em `OAuth Client ID`
   - **Directory (tenant) ID** → vai em `Tenant ID (GUID)`
3. Vá em **Certificates & secrets** → **Client secrets** → **New client secret**:
   - Descrição: `Spektr RMM Prod`, validade `12` ou `24 meses`.
   - Copie o **Value** (não o Secret ID) → vai em `OAuth Client Secret`.
4. No **Spektr RMM**, abra **`/settings` → SSO Corporativo**:
   - **Provedor:** `Microsoft Entra ID (Azure AD)`
   - **Nome no botão:** `Entrar com Microsoft`
   - **Tenant ID:** cole o *Directory (tenant) ID*
   - **OAuth Client ID / Secret:** cole os valores copiados
   - **Domínios autorizados:** `objetivaatacadista.com.br` *(todos os domínios corporativos permitidos)*
   - **JIT Provisioning:** marque se quiser criar novos usuários automaticamente no 1º login (perfil padrão recomendado: `Técnico` ou `Visualizador`)
   - Clique em **Salvar Provedor SSO**.
5. Copie a **Redirect URI** exibida no card do provedor salvo (`https://api-spektr.objetivaatacadista.com.br/api/auth/sso/<ID>/callback`).
6. Volte ao **Microsoft Entra** → **Authentication** → **Add a platform** → **Web** → cole a **Redirect URI** → **Configure**.
7. Em **API permissions**, garanta que `Microsoft Graph` → `openid`, `email`, `profile` estejam presentes (já vêm por padrão).
8. Clique em **Testar** no card do Spektr (ou digite seu e-mail corporativo em `/login` — o botão **Entrar com Microsoft** aparecerá automaticamente).

---

## Opção B — Google Workspace

1. Acesse [Google Cloud Console](https://console.cloud.google.com) → **APIs & Services** → **OAuth consent screen**:
   - **User Type:** `Internal` *(restringe apenas aos usuários do seu Google Workspace)*
   - **App name:** `Spektr RMM`, e-mail de suporte e domínios autorizados (`objetivaatacadista.com.br`).
   - **Scopes:** `openid`, `userinfo.email`, `userinfo.profile`.
2. Vá em **Credentials** → **Create Credentials** → **OAuth client ID**:
   - **Application type:** `Web application`
   - **Name:** `Spektr RMM`
   - Copie **Client ID** e **Client Secret**.
3. No **Spektr RMM** (`/settings` → **SSO Corporativo**):
   - **Provedor:** `Google Workspace`
   - **Issuer URL:** `https://accounts.google.com`
   - Cole **Client ID**, **Client Secret** e **Domínios autorizados** → **Salvar Provedor SSO**.
4. Copie a **Redirect URI** gerada (`https://api-spektr.objetivaatacadista.com.br/api/auth/sso/<ID>/callback`) e adicione em **Authorized redirect URIs** no Google Cloud Console → **Save**.

---

## Segurança & Troubleshooting
- **Tokens no callback:** o backend redireciona via *hash fragment* (`/auth#_t=...&_rt=...`), impedindo que JWTs fiquem gravados em logs de proxy/CDN.
- **`Domínio não autorizado`:** adicione o domínio do e-mail no campo **Domínios autorizados** em `/settings` → SSO Corporativo.
- **`E-mail vinculado a outra organização`:** o usuário já existe em outro tenant; use o e-mail corporativo vinculado à organização correta.
