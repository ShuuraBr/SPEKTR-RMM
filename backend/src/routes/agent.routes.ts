// backend/src/routes/agent.routes.ts
// Spektr RMM — Agent Binaries, Embedded Configurations & Version Management
import { FastifyPluginAsync } from 'fastify';
import { existsSync, readFileSync, createReadStream, statSync, writeFileSync } from 'fs';
import { createHash } from 'crypto';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  db,
  requireAuth,
  validate,
  AgentUpdateNotifySchema,
  AGENT_VERSION,
  AGENT_EXE_PATH,
  DESKTOP_EXE_PATH,
} from '../lib/context';

export const agentRoutes: FastifyPluginAsync = async (app) => {
  // ══════════════════════════════════════════════════════════════
  // AGENT KEYS & REGISTRATION
  // ══════════════════════════════════════════════════════════════
  app.get('/api/agent/keys', { preHandler: requireAuth }, async (req: any) => {
    const cols = 'id, client_id, key_value, name, is_active, created_at';
    if (req.user.role === 'superadmin' && !req.user.client_id) {
      const [rows] = await db.execute(`SELECT ${cols} FROM agent_keys WHERE is_active=1 ORDER BY created_at DESC`) as any;
      return rows;
    }
    const cid = req.user.client_id;
    if (!cid) return [];
    const [rows] = await db.execute(`SELECT ${cols} FROM agent_keys WHERE client_id=? AND is_active=1`, [cid]) as any;
    return rows;
  });

  app.get('/api/my/keys', { preHandler: requireAuth }, async (req: any, reply: any) => {
    if (req.user.role === 'superadmin' && !req.user.client_id) {
      const [keys] = await db.execute(
        `SELECT ak.id, ak.name, ak.key_value, ak.is_active, ak.created_at, c.name as client_name, ak.client_id
         FROM agent_keys ak
         LEFT JOIN clients c ON c.id=ak.client_id
         ORDER BY ak.created_at DESC`
      ) as any;
      return keys;
    }
    const cid = req.user.client_id;
    if (!cid) return reply.code(403).send({ error: 'Not a client user' });
    const [keys] = await db.execute(
      `SELECT ak.id, ak.name, ak.key_value, ak.is_active, ak.created_at, c.name as client_name, ak.client_id
       FROM agent_keys ak
       LEFT JOIN clients c ON c.id=ak.client_id
       WHERE ak.client_id=? ORDER BY ak.created_at DESC`,
      [cid]
    ) as any;
    return keys;
  });

  // Cache de hash/tamanho do binário indexado por mtime para resposta instantânea
  let cachedBinaryMeta: { mtimeMs: number; size: number; sha256: string } | null = null;
  function getAgentBinaryMeta(): { size: number; sha256: string } | null {
    if (!existsSync(AGENT_EXE_PATH)) return null;
    try {
      const st = statSync(AGENT_EXE_PATH);
      if (cachedBinaryMeta && cachedBinaryMeta.mtimeMs === st.mtimeMs && cachedBinaryMeta.size === st.size) {
        return { size: cachedBinaryMeta.size, sha256: cachedBinaryMeta.sha256 };
      }
      const buf = readFileSync(AGENT_EXE_PATH);
      const sha256 = createHash('sha256').update(buf).digest('hex');
      cachedBinaryMeta = { mtimeMs: st.mtimeMs, size: st.size, sha256 };
      return { size: st.size, sha256 };
    } catch {
      return null;
    }
  }

  // Suporte a hospedagem externa de binários (GitHub Releases / R2 / S3) para retirar .exe/.apk do Git
  const AGENT_RELEASE_URL = process.env.AGENT_RELEASE_URL?.trim() || null;
  const AGENT_RELEASE_SHA256 = process.env.AGENT_RELEASE_SHA256?.trim().toLowerCase() || null;
  const DESKTOP_RELEASE_URL = process.env.DESKTOP_RELEASE_URL?.trim() || null;
  const REMOTE_CACHE_PATH = join(tmpdir(), `spektr-agent-${AGENT_VERSION}.exe`);

  async function resolveAgentBinaryBuffer(): Promise<Buffer | null> {
    if (existsSync(AGENT_EXE_PATH)) {
      return readFileSync(AGENT_EXE_PATH);
    }
    if (!AGENT_RELEASE_URL) return null;

    if (existsSync(REMOTE_CACHE_PATH)) {
      const cached = readFileSync(REMOTE_CACHE_PATH);
      const hash = createHash('sha256').update(cached).digest('hex');
      if (!AGENT_RELEASE_SHA256 || hash === AGENT_RELEASE_SHA256) {
        return cached;
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const resp = await fetch(AGENT_RELEASE_URL, { signal: controller.signal });
      if (!resp.ok) return null;
      const buf = Buffer.from(await resp.arrayBuffer());
      const hash = createHash('sha256').update(buf).digest('hex');
      if (AGENT_RELEASE_SHA256 && hash !== AGENT_RELEASE_SHA256) {
        app.log.error(`[AGENT] SHA-256 mismatch from AGENT_RELEASE_URL (expected=${AGENT_RELEASE_SHA256}, got=${hash})`);
        return null;
      }
      try { writeFileSync(REMOTE_CACHE_PATH, buf); } catch {}
      return buf;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // ══════════════════════════════════════════════════════════════
  // VERSION CHECK
  // ══════════════════════════════════════════════════════════════
  app.get('/api/agent/version', async (req: any) => {
    let host = (req.headers['host'] as string) ?? `localhost:${process.env.PORT ?? 3001}`;
    if (host.includes('objetivaatacadista.com.br')) {
      host = 'api-spektr.objetivaatacadista.com.br';
    }
    const proto = host.includes('objetivaatacadista.com.br') ? 'https' : ((req.headers['x-forwarded-proto'] as string) ?? req.protocol ?? 'http');
    const meta = getAgentBinaryMeta();
    return {
      version: AGENT_VERSION,
      download_url: meta ? `${proto}://${host}/api/agent/download` : (AGENT_RELEASE_URL ?? `${proto}://${host}/api/agent/download`),
      sha256: meta?.sha256 ?? AGENT_RELEASE_SHA256 ?? null,
      size_bytes: meta?.size ?? null,
    };
  });

  // Notificação de atualização disponível enviada pelo agente
  app.post('/api/machines/:id/agent-update', { preHandler: requireAuth }, async (req: any, reply) => {
    const v = validate(AgentUpdateNotifySchema, req.body);
    if ('error' in v) return reply.status(400).send({ error: v.error });
    const { current } = v.data;
    const machineId = req.params.id;
    await db.execute('UPDATE machines SET agent_version=? WHERE id=?', [current, machineId]);
    return { ok: true };
  });

  // ══════════════════════════════════════════════════════════════
  // BINARY DOWNLOADS & CONFIG INJECTION
  // ══════════════════════════════════════════════════════════════
  // GET /api/agent/download/:keyId — serve o exe com config da chave embutida no final
  app.get('/api/agent/download/:keyId', async (req: any, reply) => {
    const { keyId } = req.params;

    const exeBase = await resolveAgentBinaryBuffer();
    if (!exeBase) {
      return reply.status(404).send({ error: 'Agent binary não encontrado (configure AGENT_EXE_PATH ou AGENT_RELEASE_URL).' });
    }

    const [keys] = await db.execute(`
      SELECT ak.key_value, ak.name, c.name as client_name
      FROM agent_keys ak
      JOIN clients c ON c.id = ak.client_id
      WHERE ak.id = ? AND ak.is_active = 1 AND c.is_active = 1
    `, [keyId]) as any;

    if (!(keys as any[]).length) {
      return reply.status(404).send({ error: 'Chave não encontrada ou inativa' });
    }

    const key = (keys as any[])[0];
    const rawHost = (req.headers['host'] as string) ?? `localhost:${process.env.PORT ?? 3001}`;
    const safeHost = rawHost.includes('objetivaatacadista.com.br') ? 'api-spektr.objetivaatacadista.com.br' : rawHost;
    const proto = rawHost.includes('objetivaatacadista.com.br') ? 'https' : ((req.headers['x-forwarded-proto'] as string) ?? req.protocol ?? 'http');
    const wsURL = `${proto}://${safeHost}`.replace('https://', 'wss://').replace('http://', 'ws://') + '/ws';

    // Config JSON que será embutida no binário
    const embeddedCfg = JSON.stringify({
      server_url: wsURL,
      api_key: key.key_value,
      machine_id: '',
    });

    // Marcador: \x00SPEKTR: (null byte + "SPEKTR:")
    const MARKER = Buffer.from([0x00, 0x53, 0x50, 0x45, 0x4B, 0x54, 0x52, 0x3A]);
    const configBuf = Buffer.from(embeddedCfg, 'utf8');
    const output = Buffer.concat([exeBase, MARKER, configBuf]);

    const safeName = (key.client_name as string || 'Empresa').replace(/[^a-zA-Z0-9_-]/g, '_');
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Content-Disposition', `attachment; filename="Spektr-Agent-v${AGENT_VERSION}-${safeName}.exe"`);
    reply.header('X-Agent-Version', AGENT_VERSION);
    reply.header('Access-Control-Expose-Headers', 'Content-Disposition, X-Agent-Version');
    reply.header('Content-Length', String(output.length));
    return reply.send(output);
  });

  // GET /api/agent/download — download genérico (sem config embutida)
  app.get('/api/agent/download', async (req: any, reply) => {
    if (!existsSync(AGENT_EXE_PATH)) {
      if (AGENT_RELEASE_URL) return reply.redirect(AGENT_RELEASE_URL, 302);
      return reply.status(404).send({ error: 'Agent binary not found' });
    }
    const meta = getAgentBinaryMeta();
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Content-Disposition', `attachment; filename="spektr-agent-v${AGENT_VERSION}.exe"`);
    reply.header('X-Agent-Version', AGENT_VERSION);
    reply.header('Access-Control-Expose-Headers', 'Content-Disposition, X-Agent-Version');
    if (meta?.size) reply.header('Content-Length', String(meta.size));
    return reply.send(createReadStream(AGENT_EXE_PATH));
  });

  // GET /download/spektr-agent.exe e /spektr-agent.exe — URLs diretas para o agente
  const serveAgentExe = async (req: any, reply: any) => {
    if (!existsSync(AGENT_EXE_PATH)) {
      if (AGENT_RELEASE_URL) return reply.redirect(AGENT_RELEASE_URL, 302);
      return reply.status(404).send({ error: 'Agent binary not found' });
    }
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Content-Disposition', 'attachment; filename="spektr-agent.exe"');
    return reply.send(createReadStream(AGENT_EXE_PATH));
  };
  app.get('/download/spektr-agent.exe', serveAgentExe);
  app.get('/spektr-agent.exe', serveAgentExe);

  // GET /download/spektr-desktop.exe, /api/desktop/download e /spektr-desktop.exe — URLs diretas para o app desktop
  const serveDesktopExe = async (req: any, reply: any) => {
    const candidates = [
      DESKTOP_EXE_PATH,
      join(process.cwd(), 'desktop-binary', 'spektr-desktop.exe'),
      join(process.cwd(), '..', 'frontend', 'public', 'spektr-desktop.exe'),
      join(process.cwd(), '..', 'spektr-site', 'spektr-desktop.exe'),
      join(process.cwd(), 'spektr-desktop.exe'),
    ];
    for (const p of candidates) {
      if (existsSync(p)) {
        reply.header('Content-Type', 'application/octet-stream');
        reply.header('Content-Disposition', 'attachment; filename="spektr-desktop.exe"');
        return reply.send(createReadStream(p));
      }
    }
    if (DESKTOP_RELEASE_URL) return reply.redirect(DESKTOP_RELEASE_URL, 302);
    return reply.status(404).send({ error: 'Desktop application binary not found' });
  };
  app.get('/download/spektr-desktop.exe', serveDesktopExe);
  app.get('/api/desktop/download', serveDesktopExe);
  app.get('/spektr-desktop.exe', serveDesktopExe);

  // GET /download/spektr-switch.ps1, /spektr-switch.ps1 e /api/scripts/switch — script oficial de migração
  const serveSwitchScript = async (req: any, reply: any) => {
    const candidates = [
      join(process.cwd(), 'scripts', 'spektr-switch.ps1'),
      join(process.cwd(), '..', 'scripts', 'spektr-switch.ps1'),
      join(process.cwd(), '..', 'frontend', 'public', 'spektr-switch.ps1'),
      join(process.cwd(), '..', 'spektr-site', 'spektr-switch.ps1'),
      join(process.cwd(), 'spektr-switch.ps1'),
    ];
    for (const p of candidates) {
      if (existsSync(p)) {
        reply.header('Content-Type', 'text/plain; charset=utf-8');
        reply.header('Content-Disposition', 'inline; filename="spektr-switch.ps1"');
        return reply.send(createReadStream(p));
      }
    }
    return reply.status(404).send({ error: 'Spektr Switch migration script not found' });
  };
  app.get('/download/spektr-switch.ps1', serveSwitchScript);
  app.get('/spektr-switch.ps1', serveSwitchScript);
  app.get('/api/scripts/switch', serveSwitchScript);

  // ══════════════════════════════════════════════════════════════
  // MULTIPLATAFORMA — BINÁRIOS LINUX / MACOS & INSTALADOR 1-LINHA
  // ══════════════════════════════════════════════════════════════
  app.get('/download/spektr-agent-:os-:arch', async (req: any, reply: any) => {
    const osName = String(req.params?.os || '').toLowerCase();
    const arch = String(req.params?.arch || '').toLowerCase();
    if (!['linux', 'darwin'].includes(osName) || !['amd64', 'arm64'].includes(arch)) {
      return reply.status(400).send({ error: 'Plataforma inválida (suportados: linux/darwin + amd64/arm64)' });
    }
    const fname = `spektr-agent-${osName}-${arch}`;
    const binPath = join(process.cwd(), 'agent-binary', fname);
    if (!existsSync(binPath)) {
      return reply.status(404).send({ error: `Binário ${fname} ainda não publicado. Aguarde a compilação do CI.` });
    }
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Content-Disposition', `attachment; filename="${fname}"`);
    return reply.send(createReadStream(binPath));
  });

  app.get('/api/agent/install.sh', async (req: any, reply: any) => {
    const keyId = String(req.query?.keyId || '').trim();
    if (!keyId) {
      return reply.status(400).type('text/plain').send('# Erro: informe ?keyId=<ID_DA_CHAVE>\nexit 1\n');
    }
    const [keys]: any = await db.execute(
      `SELECT ak.key_value, c.name as client_name
       FROM agent_keys ak
       JOIN clients c ON c.id = ak.client_id
       WHERE ak.id = ? AND ak.is_active = 1 AND c.is_active = 1`,
      [keyId]
    );
    if (!keys?.length) {
      return reply.status(404).type('text/plain').send('# Erro: chave inativa ou não encontrada\nexit 1\n');
    }
    const keyValue = String(keys[0].key_value).replace(/[^a-zA-Z0-9_-]/g, '');
    const rawHost = (req.headers['host'] as string) ?? `localhost:${process.env.PORT ?? 3001}`;
    const safeHost = rawHost.includes('objetivaatacadista.com.br') ? 'api-spektr.objetivaatacadista.com.br' : rawHost;
    const proto = rawHost.includes('objetivaatacadista.com.br') ? 'https' : ((req.headers['x-forwarded-proto'] as string) ?? req.protocol ?? 'http');
    const baseURL = `${proto}://${safeHost}`;
    const wsURL = baseURL.replace(/^https:\/\//, 'wss://').replace(/^http:\/\//, 'ws://') + '/ws';

    const script = `#!/usr/bin/env bash
set -euo pipefail

echo "========================================================"
echo " [SPEKTR RMM] Instalador Oficial Linux / macOS v${AGENT_VERSION}"
echo "========================================================"

if [ "$(id -u)" -ne 0 ]; then
  echo "[ERRO] Execute com sudo: curl -sSL ... | sudo bash"
  exit 1
fi

RAW_OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
RAW_ARCH="$(uname -m)"

case "$RAW_OS" in
  linux)  OS="linux" ;;
  darwin) OS="darwin" ;;
  *) echo "[ERRO] Sistema nao suportado: $RAW_OS"; exit 1 ;;
esac

case "$RAW_ARCH" in
  x86_64|amd64)  ARCH="amd64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) echo "[ERRO] Arquitetura nao suportada: $RAW_ARCH"; exit 1 ;;
esac

BIN_URL="${baseURL}/download/spektr-agent-\${OS}-\${ARCH}"
TMP_BIN="/tmp/spektr-agent-install-$$"

echo "[1/3] Baixando binario nativo (\${OS}/\${ARCH})..."
curl -fSL "$BIN_URL" -o "$TMP_BIN"
chmod +x "$TMP_BIN"

echo "[2/3] Registrando servico nativo..."
"$TMP_BIN" -install -server="${wsURL}" -key="${keyValue}"
rm -f "$TMP_BIN"

echo "[3/3] Spektr Agent instalado e conectado com sucesso!"
`;
    reply.header('Content-Type', 'text/x-shellscript; charset=utf-8');
    return reply.send(script);
  });
};
