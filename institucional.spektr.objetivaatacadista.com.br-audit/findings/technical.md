# Auditoria Técnica (Technical SEO) — Spektr Institucional

## Resultados Principais
- **Protocolo**: HTTPS obrigatório (redirecionamento 301 de HTTP funcional).
- **robots.txt**: ❌ 404 Not Found (Crítico).
- **sitemap.xml**: ❌ 404 Not Found (Crítico).
- **Canonical**: ❌ Ausente no index e em seguranca.html.
- **Segurança HTTP**:
  - HSTS (`Strict-Transport-Security`): Ausente.
  - `X-Content-Type-Options`: Ausente.
  - `Referrer-Policy`: Ausente.
- **Cache**: `.htaccess` força `no-cache, no-store, must-revalidate` para todos os HTMLs.

## Recomendações Técnicas
1. Criar `robots.txt` permitindo indexação e referenciando `sitemap.xml`.
2. Criar `sitemap.xml` padronizado.
3. Adicionar `<link rel="canonical" href="...">`.
4. Atualizar `.htaccess` com headers de proteção e cache eficiente de assets.
