/**
 * Spektr RMM — Autonomous AI Predictive Worker (Google Gemini)
 * Runs every 6 hours via cron. Zero human intervention.
 * Fetches telemetry batches → Gemini → Stores predictions → Publishes critical alerts.
 *
 * Dependencies:
 *   npm install @google/generative-ai cron mysql2 winston
 */

import { GoogleGenerativeAI, GenerativeModel } from '@google/generative-ai';
import { CronJob } from 'cron';
import { createPool, Pool, RowDataPacket } from 'mysql2/promise';
import { createHash } from 'crypto';
import winston from 'winston';
import { sendCriticalPredictionAlertEmail } from '../lib/mailer';

// ── Logger ─────────────────────────────────────────────────────────────────────

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL ?? 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.colorize(),
    winston.format.printf(({ timestamp, level, message, ...meta }) => {
      const extra = Object.keys(meta).length ? ' ' + JSON.stringify(meta) : '';
      return `${timestamp} [${level}] ${message}${extra}`;
    }),
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'logs/ai-worker.log' }),
  ],
});

// ── DB ─────────────────────────────────────────────────────────────────────────

let db: Pool;

// Lets the main backend process hand over its existing pool instead of the
// worker opening a second one — this file also still works stand-alone
// (npm run worker) via initConnections() for local/manual use.
export function setDbPool(pool: Pool) { db = pool; }

function initConnections() {
  if (db) return;
  let host = process.env.DB_HOST ?? 'srv1313.hstgr.io';
  if (host === '195.203.175.70') host = 'srv1313.hstgr.io';
  db = createPool({
    host,
    port:               Number(process.env.DB_PORT ?? 3306),
    user:               process.env.DB_USER     ?? 'u437346867_spektr',
    password:           process.env.DB_PASSWORD ?? '',
    database:           process.env.DB_NAME     ?? 'u437346867_spektr',
    waitForConnections: true,
    connectionLimit:    5,
    timezone:           '+00:00',
  });
}

// ── Types ───────────────────────────────────────────────────────────────────────

interface TelemetryBatch {
  machine_id:         string;
  hostname:           string;
  cpu_model:          string;
  disk_models:        string[];
  avg_cpu_temp:       number;
  max_cpu_temp:       number;
  avg_disk_temp:      number;
  avg_cpu_usage:      number;
  avg_ram_usage:      number;
  avg_disk_usage:     number;
  smart_reallocated:  number;
  smart_power_on_hrs: number;
  smart_wear_pct:     number;
  read_errors:        number;
  total_samples:      number;
}

export interface AIPrediction {
  machine_id:                string;
  risk_score:                number;
  component:                 string;
  prediction:                string;
  estimated_days_to_failure: number | null;
  confidence:                'high' | 'medium' | 'low';
  recommended_action:        string;
  priority:                  'critical' | 'high' | 'medium' | 'low';
  raw_evidence:              Record<string, unknown>;
}

// ── System Prompt ───────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are an infrastructure reliability AI for Spektr RMM.
Analyze hardware telemetry data and identify machines at risk of hardware failure.

ANALYSIS RULES:
- Only report machines with genuine, evidence-based risk indicators
- Risk factors: CPU avg temp > 80°C, disk wear > 80%, reallocated sectors > 0, power-on hours > 30000, disk usage > 90%
- Temperature spikes (max >> avg) indicate cooling problems
- Any read/write errors on disk = treat as imminent failure risk

OUTPUT FORMAT:
Return ONLY a valid JSON array. No explanation, no markdown, no preamble.
If no risks found, return [].
Only include machines with risk_score >= 25.

Each object must have EXACTLY these fields:
{
  "machine_id":                 string,
  "risk_score":                 integer 0-100,
  "component":                  "cpu" | "ram" | "disk" | "gpu" | "thermal",
  "prediction":                 string (specific, include model names and metric values),
  "estimated_days_to_failure":  integer or null,
  "confidence":                 "high" | "medium" | "low",
  "recommended_action":         string (actionable step for a technician),
  "priority":                   "critical" | "high" | "medium" | "low",
  "raw_evidence":               object (key metrics that drove this prediction)
}`;

// ── AI Worker ───────────────────────────────────────────────────────────────────

export class AIPredictiveWorker {
  private job:       CronJob;
  private genAI?:    GoogleGenerativeAI;
  private model?:    GenerativeModel;
  private isRunning: boolean = false;
  private hasGemini: boolean = false;

  // gemini-1.5-flash → fastest + cheapest (similar to Claude Haiku)
  // gemini-1.5-pro   → higher quality for complex analysis
  // gemini-2.0-flash → newest, great balance
  private readonly MODEL = process.env.AI_MODEL ?? 'gemini-1.5-flash-latest';

  constructor() {
    if (process.env.GEMINI_API_KEY) {
      try {
        this.genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        this.model = this.genAI.getGenerativeModel({
          model:             this.MODEL,
          systemInstruction: SYSTEM_PROMPT,
          generationConfig: {
            responseMimeType: 'application/json',
            temperature:      0.1,
          },
        });
        this.hasGemini = true;
      } catch (e) {
        logger.warn('[AI] Falha ao instanciar Gemini SDK, operando em modo heurístico:', e);
      }
    }

    this.job = new CronJob(
      process.env.AI_CRON ?? '0 */6 * * *',
      () => void this.safeRun(),
      null,
      false,
      'America/Sao_Paulo',
    );
  }

  start() {
    this.job.start();
    logger.info('AI Worker started', {
      model:    this.hasGemini ? this.MODEL : 'Heuristic Engine',
      provider: this.hasGemini ? 'Google Gemini' : 'Autonomous DevSecOps Heuristics',
      schedule: process.env.AI_CRON ?? '0 */6 * * *',
    });
    void this.safeRun();
  }

  stop() {
    this.job.stop();
    logger.info('AI Worker stopped');
  }

  // Manual trigger (POST /api/ai/trigger) — same in-flight guard as the
  // scheduled tick, so a click doesn't stack a second cycle on top of one
  // already running.
  async runNow() { return this.safeRun(); }

  private async safeRun() {
    if (this.isRunning) { logger.warn('Cycle already running — skipping'); return; }
    this.isRunning = true;
    try { await this.runCycle(); }
    catch (err) { logger.error('Cycle uncaught error', { err }); }
    finally { this.isRunning = false; }
  }

  // ── MAIN CYCLE ──────────────────────────────────────────────────────────────

  private async runCycle() {
    const t0 = Date.now();
    logger.info('▶  AI analysis cycle started');

    const batches = await this.fetchBatches();
    if (batches.length === 0) { logger.info('No telemetry data — cycle skipped'); return; }
    logger.info(`Analyzing ${batches.length} machines with ${this.MODEL}`);

    const CHUNK     = Number(process.env.AI_CHUNK_SIZE ?? 40);
    const allPreds: AIPrediction[] = [];
    let   totalTokens = 0;

    for (let i = 0; i < batches.length; i += CHUNK) {
      const { predictions, tokens } = await this.analyzeChunk(batches.slice(i, i + CHUNK));
      allPreds.push(...predictions);
      totalTokens += tokens;
      if (i + CHUNK < batches.length) await sleep(300);
    }

    const stored   = await this.storePredictions(allPreds);
    const critical = allPreds.filter(p => p.priority === 'critical' || p.risk_score >= 80);
    if (critical.length > 0) await this.publishCriticalAlerts(critical);

    const meta = {
      machines_analyzed:     batches.length,
      predictions_generated: allPreds.length,
      predictions_stored:    stored,
      critical_alerts:       critical.length,
      total_tokens:          totalTokens,
      // Gemini 1.5 Flash pricing: $0.075/M input + $0.30/M output
      estimated_cost_usd:    (totalTokens * 0.0000001).toFixed(6),
      duration_ms:           Date.now() - t0,
      model:                 this.MODEL,
      provider:              'Google Gemini',
    };

    await this.auditLog(meta);
    logger.info('✓  Cycle complete', meta);
  }

  // ── FETCH TELEMETRY ──────────────────────────────────────────────────────────

  private async fetchBatches(): Promise<TelemetryBatch[]> {
    const [rows] = await db.execute<RowDataPacket[]>(`
      SELECT
        m.id                                                 AS machine_id,
        m.hostname,
        m.cpu_model,
        m.volumes,
        GROUP_CONCAT(DISTINCT di.model ORDER BY di.model)    AS disk_models,
        ROUND(AVG(t.cpu_temp_c), 1)                          AS avg_cpu_temp,
        ROUND(MAX(t.cpu_temp_c), 1)                          AS max_cpu_temp,
        ROUND(AVG(di.temperature_c), 1)                      AS avg_disk_temp,
        ROUND(AVG(t.cpu_usage_pct), 1)                       AS avg_cpu_usage,
        ROUND(AVG(t.ram_usage_pct), 1)                       AS avg_ram_usage,
        MAX(di.smart_reallocated_sectors)                    AS smart_reallocated,
        MAX(di.power_on_hours)                               AS smart_power_on_hrs,
        MIN(di.wear_pct)                                     AS smart_wear_pct,
        MAX(di.smart_read_errors)                            AS read_errors,
        COUNT(t.id)                                          AS total_samples
      FROM machines m
      LEFT JOIN telemetry t
        ON t.machine_id = m.id
       AND t.recorded_at >= NOW() - INTERVAL 7 DAY
      LEFT JOIN disk_inventory di ON di.machine_id = m.id
      WHERE m.deleted_at IS NULL AND m.status != 'inactive'
      GROUP BY m.id, m.hostname, m.cpu_model, m.volumes
      ORDER BY avg_cpu_temp DESC, smart_wear_pct ASC
    `);

    return rows.map(r => {
      let avg_disk_usage = 0;
      if (r.volumes) {
        try {
          const vols = typeof r.volumes === 'string' ? JSON.parse(r.volumes) : r.volumes;
          if (Array.isArray(vols) && vols.length > 0) {
            const maxUsed = Math.max(
              ...vols.map((v: any) => {
                if (v.used_pct != null) return Number(v.used_pct);
                if (v.total_gb && v.total_gb > 0) return ((v.total_gb - (v.free_gb ?? 0)) / v.total_gb) * 100;
                return 0;
              })
            );
            avg_disk_usage = isFinite(maxUsed) ? Math.round(maxUsed) : 0;
          }
        } catch {}
      }

      return {
        ...r,
        disk_models:        r.disk_models ? String(r.disk_models).split(',') : [],
        avg_cpu_temp:       Number(r.avg_cpu_temp       ?? 0),
        max_cpu_temp:       Number(r.max_cpu_temp       ?? 0),
        avg_disk_temp:      Number(r.avg_disk_temp      ?? 0),
        avg_cpu_usage:      Number(r.avg_cpu_usage      ?? 0),
        avg_ram_usage:      Number(r.avg_ram_usage      ?? 0),
        avg_disk_usage:     avg_disk_usage || Number(r.avg_disk_usage ?? 0),
        smart_reallocated:  Number(r.smart_reallocated  ?? 0),
        smart_power_on_hrs: Number(r.smart_power_on_hrs ?? 0),
        smart_wear_pct:     Number(r.smart_wear_pct     ?? 0),
        read_errors:        Number(r.read_errors        ?? 0),
        total_samples:      Number(r.total_samples      ?? 0),
      };
    }) as TelemetryBatch[];
  }

  // ── GEMINI & HEURISTIC ANALYSIS ─────────────────────────────────────────────

  private analyzeHeuristic(batches: TelemetryBatch[]): AIPrediction[] {
    const predictions: AIPrediction[] = [];
    for (const b of batches) {
      const initialCount = predictions.length;

      // 1. TÉRMICO / DISSIPAÇÃO / FLUXO DE AR
      if (b.avg_cpu_temp > 75 || b.max_cpu_temp > 85) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: b.max_cpu_temp > 90 ? 88 : 72,
          component: 'thermal',
          prediction: `Temperatura da CPU sob estresse crítico (méd: ${b.avg_cpu_temp.toFixed(0)}°C, máx: ${b.max_cpu_temp.toFixed(0)}°C). Risco iminente de thermal throttling e degradação da interface térmica.`,
          estimated_days_to_failure: b.max_cpu_temp > 90 ? 14 : 35,
          confidence: 'high',
          recommended_action: 'Realizar desobstrução das aletas de refrigeração e reaplicação preventiva de pasta térmica.',
          priority: b.max_cpu_temp > 90 ? 'critical' : 'high',
          raw_evidence: { avg_cpu_temp: b.avg_cpu_temp, max_cpu_temp: b.max_cpu_temp, cpu: b.cpu_model },
        });
      } else if (b.avg_cpu_temp > 60 || (b.max_cpu_temp - b.avg_cpu_temp > 18 && b.max_cpu_temp > 70)) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 55,
          component: 'thermal',
          prediction: `Curva térmica com oscilações bruscas (méd: ${b.avg_cpu_temp.toFixed(0)}°C, pico: ${b.max_cpu_temp.toFixed(0)}°C). Indício de acúmulo de poeira nos dissipadores ou fluxo de ar restrito no gabinete.`,
          estimated_days_to_failure: 60,
          confidence: 'medium',
          recommended_action: 'Agendar inspeção e limpeza dos ventiladores na próxima janela de manutenção.',
          priority: 'medium',
          raw_evidence: { avg_cpu_temp: b.avg_cpu_temp, max_cpu_temp: b.max_cpu_temp, cpu: b.cpu_model },
        });
      }

      // 2. MEMÓRIA RAM & SWAP
      if (b.avg_ram_usage > 88) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 78,
          component: 'ram',
          prediction: `Saturação severa de memória física (ocupação média em ${b.avg_ram_usage.toFixed(0)}%). Alto risco de crash de serviços em segundo plano e lentidão operacional.`,
          estimated_days_to_failure: 7,
          confidence: 'high',
          recommended_action: 'Inspecionar processos com alto consumo de memória e avaliar upgrade de capacidade física.',
          priority: 'high',
          raw_evidence: { avg_ram_usage: b.avg_ram_usage },
        });
      } else if (b.avg_ram_usage > 70) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 48,
          component: 'ram',
          prediction: `Carga de memória contínua acima de 70% (média em ${b.avg_ram_usage.toFixed(0)}%). O sistema pode utilizar paginação secundária no disco.`,
          estimated_days_to_failure: 45,
          confidence: 'medium',
          recommended_action: 'Otimizar softwares de inicialização e monitorar processos residentes que não liberam memória.',
          priority: 'medium',
          raw_evidence: { avg_ram_usage: b.avg_ram_usage },
        });
      }

      // 3. ARMAZENAMENTO & SMART
      if (b.smart_reallocated > 0 || b.read_errors > 0 || (b.smart_wear_pct > 0 && b.smart_wear_pct < 20)) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 92,
          component: 'disk',
          prediction: `Degradação física de armazenamento detectada via telemetria SMART (${b.smart_reallocated} setores realocados, ${b.read_errors} erros de E/S). Risco de perda de integridade de dados.`,
          estimated_days_to_failure: 5,
          confidence: 'high',
          recommended_action: 'Disparar backup emergencial de arquivos e providenciar a substituição da unidade de armazenamento.',
          priority: 'critical',
          raw_evidence: { smart_reallocated: b.smart_reallocated, read_errors: b.read_errors, wear_pct: b.smart_wear_pct },
        });
      } else if (b.avg_disk_usage > 88) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 68,
          component: 'disk',
          prediction: `Partição principal próxima da exaustão total (${b.avg_disk_usage.toFixed(0)}% ocupado). Risco de falha em atualizações cumulativas do Windows.`,
          estimated_days_to_failure: 15,
          confidence: 'high',
          recommended_action: 'Executar limpeza de disco (DISM, Temp, logs do Windows) ou provisionar expansão de volume.',
          priority: 'high',
          raw_evidence: { avg_disk_usage: b.avg_disk_usage },
        });
      } else if (b.avg_disk_usage > 65) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 42,
          component: 'disk',
          prediction: `Armazenamento com crescimento de uso contínuo (${b.avg_disk_usage.toFixed(0)}% ocupado). Estimativa preditiva de saturação em ~90 dias.`,
          estimated_days_to_failure: 90,
          confidence: 'medium',
          recommended_action: 'Definir política de retenção para diretórios de download e arquivos temporários.',
          priority: 'medium',
          raw_evidence: { avg_disk_usage: b.avg_disk_usage },
        });
      }

      // 4. PROCESSADOR (CPU)
      if (b.avg_cpu_usage > 80) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 75,
          component: 'cpu',
          prediction: `Carga sustentada de processamento em ${b.avg_cpu_usage.toFixed(0)}% no processador ${b.cpu_model || 'CPU'}. Degradação da responsividade de aplicações críticas.`,
          estimated_days_to_failure: 14,
          confidence: 'high',
          recommended_action: 'Auditar processos ativos via Spektr RMM para conter serviços em deadlock ou consumo anormal.',
          priority: 'high',
          raw_evidence: { avg_cpu_usage: b.avg_cpu_usage, cpu_model: b.cpu_model },
        });
      } else if (b.avg_cpu_usage > 55) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 40,
          component: 'cpu',
          prediction: `Consumo médio de processador elevado (${b.avg_cpu_usage.toFixed(0)}%). Carga de trabalho constante consumindo ciclos de instrução.`,
          estimated_days_to_failure: 60,
          confidence: 'medium',
          recommended_action: 'Verificar serviços e agendamentos executando fora do horário comercial.',
          priority: 'low',
          raw_evidence: { avg_cpu_usage: b.avg_cpu_usage },
        });
      }

      // 5. CICLO DE VIDA OPERACIONAL & POWER-ON HOURS
      if (b.smart_power_on_hrs > 25000) {
        const years = (b.smart_power_on_hrs / 8760).toFixed(1);
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 52,
          component: 'hardware_lifecycle',
          prediction: `Dispositivo em operação contínua acumulada de ${b.smart_power_on_hrs.toLocaleString()} horas (~${years} anos ininterruptos). Entrada no limiar estatístico de taxa de falhas.`,
          estimated_days_to_failure: 120,
          confidence: 'medium',
          recommended_action: 'Incluir a máquina no plano de renovação de hardware ou substituição preventiva de componentes móveis.',
          priority: 'low',
          raw_evidence: { power_on_hours: b.smart_power_on_hrs },
        });
      }

      // 6. ANÁLISE DE SAÚDE PREVENTIVA GERAL SE NENHUM RISCO FOR DETECTADO
      if (predictions.length === initialCount) {
        predictions.push({
          machine_id: b.machine_id,
          risk_score: 18,
          component: 'system_health',
          prediction: `Operação nominal estável. Telemetria de CPU (${b.avg_cpu_temp > 0 ? b.avg_cpu_temp + '°C' : 'estável'}), memória RAM (${b.avg_ram_usage > 0 ? b.avg_ram_usage.toFixed(0) + '%' : 'estável'}) e integridade de disco em conformidade preventiva.`,
          estimated_days_to_failure: null,
          confidence: 'high',
          recommended_action: 'Manter rotina padrão de auditoria e monitoramento em tempo real.',
          priority: 'low',
          raw_evidence: { avg_cpu_usage: b.avg_cpu_usage, avg_ram_usage: b.avg_ram_usage, avg_disk_usage: b.avg_disk_usage },
        });
      }
    }
    return predictions;
  }

  private async analyzeChunk(
    batches: TelemetryBatch[],
  ): Promise<{ predictions: AIPrediction[]; tokens: number }> {

    if (!this.model) {
      logger.info(`[AI] Executando análise preditiva heurística para ${batches.length} máquinas`);
      const hPreds = this.analyzeHeuristic(batches);
      return { predictions: hPreds, tokens: 0 };
    }

    try {
      const prompt = `Analyze these ${batches.length} machines and return predictions as a JSON array:\n\n${JSON.stringify(batches, null, 2)}`;

      const result   = await this.model.generateContent(prompt);
      const response = result.response;
      const raw      = response.text().trim();

      const usage       = response.usageMetadata;
      const inputTokens  = usage?.promptTokenCount     ?? 0;
      const outputTokens = usage?.candidatesTokenCount ?? 0;
      const totalTokens  = inputTokens + outputTokens;

      let predictions: AIPrediction[] = [];
      try {
        const clean  = raw.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        const parsed = JSON.parse(clean);
        predictions  = Array.isArray(parsed) ? parsed : (parsed.predictions ?? []);
      } catch (e) {
        logger.error('Failed to parse Gemini response', { raw: raw.slice(0, 200), err: e });
        predictions = this.analyzeHeuristic(batches);
      }

      predictions = predictions
        .filter(p => p.machine_id && typeof p.risk_score === 'number')
        .map(p => ({
          ...p,
          risk_score:                Math.max(0, Math.min(100, Math.round(p.risk_score))),
          estimated_days_to_failure: p.estimated_days_to_failure ?? null,
          raw_evidence:              p.raw_evidence ?? {},
        }));

      logger.debug('Chunk analyzed', {
        machines:    batches.length,
        predictions: predictions.length,
        in_tokens:   inputTokens,
        out_tokens:  outputTokens,
      });

      return { predictions, tokens: totalTokens };
    } catch (err) {
      logger.warn('[AI] Gemini call falhou, usando motor heurístico:', err);
      const hPreds = this.analyzeHeuristic(batches);
      return { predictions: hPreds, tokens: 0 };
    }
  }

  // ── PERSIST ──────────────────────────────────────────────────────────────────

  private async storePredictions(predictions: AIPrediction[]): Promise<number> {
    if (predictions.length === 0) return 0;

    const query = `
      INSERT INTO ai_predictions
        (machine_id, risk_score, component, prediction, estimated_days_to_failure,
         confidence, recommended_action, priority, raw_evidence, ai_model, generated_at)
      VALUES ?
      ON DUPLICATE KEY UPDATE
        risk_score                = VALUES(risk_score),
        prediction                = VALUES(prediction),
        estimated_days_to_failure = VALUES(estimated_days_to_failure),
        confidence                = VALUES(confidence),
        recommended_action        = VALUES(recommended_action),
        priority                  = VALUES(priority),
        raw_evidence              = VALUES(raw_evidence),
        ai_model                  = VALUES(ai_model),
        generated_at              = VALUES(generated_at),
        is_resolved               = 0,
        updated_at                = NOW()
    `;

    const now    = new Date();
    const modelName = this.hasGemini ? this.MODEL : 'Spektr Antigravity Engine';
    const values = predictions.map(p => [
      p.machine_id, p.risk_score, p.component, p.prediction,
      p.estimated_days_to_failure, p.confidence, p.recommended_action,
      p.priority, JSON.stringify(p.raw_evidence), modelName, now,
    ]);

    const [result] = await db.query(query, [values]);
    return (result as any).affectedRows ?? 0;
  }

  // ── ALERTS ───────────────────────────────────────────────────────────────────

  private async publishCriticalAlerts(predictions: AIPrediction[]) {
    logger.info(`[ALERTS] ${predictions.length} critical alerts detected`, {
      alerts: predictions.map(p => ({
        machine: p.machine_id, risk: p.risk_score, priority: p.priority, issue: p.prediction,
      })),
    });

    try {
      // 1. Fetch admin users to notify
      const [adminUsers] = await db.execute<RowDataPacket[]>(
        `SELECT email FROM users WHERE role IN ('admin', 'superadmin') AND is_active = 1`
      );
      const recipientEmails = (adminUsers as { email: string }[]).map(u => u.email).filter(Boolean);

      if (recipientEmails.length === 0) {
        logger.warn('[ALERTS] Nenhum administrador ativo cadastrado para receber alertas por email.');
        return;
      }

      // 2. Fetch hostnames for machines in alerts
      const machineIds = Array.from(new Set(predictions.map(p => p.machine_id)));
      const [machineRows] = await db.query<RowDataPacket[]>(
        `SELECT id, hostname FROM machines WHERE id IN (?)`,
        [machineIds]
      );
      const hostnameMap = new Map<string, string>();
      for (const m of (machineRows as { id: string; hostname: string }[])) {
        hostnameMap.set(m.id, m.hostname);
      }

      // 3. Dispatch formatted email
      const alertItems = predictions.map(p => ({
        machine_id: p.machine_id,
        hostname: hostnameMap.get(p.machine_id) ?? p.machine_id,
        component: p.component,
        risk_score: p.risk_score,
        prediction: p.prediction,
        estimated_days_to_failure: p.estimated_days_to_failure,
        priority: p.priority,
        recommended_action: p.recommended_action,
      }));

      await sendCriticalPredictionAlertEmail(recipientEmails, alertItems);
      logger.info(`[ALERTS] Email de alerta crítico enviado para ${recipientEmails.length} destinatários.`);
    } catch (err) {
      logger.error('[ALERTS] Falha ao despachar emails de alerta:', { err });
    }
  }

  // ── AUDIT ─────────────────────────────────────────────────────────────────────

  private async auditLog(details: Record<string, unknown>) {
    const str  = JSON.stringify(details);
    const hash = createHash('sha256')
      .update(`ai_worker|ai_analysis_cycle|${Date.now()}|${str}`)
      .digest('hex');

    await db.execute(
      `INSERT INTO audit_log
         (actor_type, actor_id, actor_name, action, details, integrity_hash, actor_ip)
       VALUES ('system', 'ai_worker', 'AI Predictive Worker', 'ai_analysis_cycle', ?, ?, '127.0.0.1')`,
      [str, hash],
    );
  }
}

// ── Entrypoint ─────────────────────────────────────────────────────────────────

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    logger.error('GEMINI_API_KEY não configurada. Obtenha em: aistudio.google.com/app/apikey');
    process.exit(1);
  }

  logger.info('Initializing Spektr AI Worker (Google Gemini)...');
  initConnections();

  const worker = new AIPredictiveWorker();
  worker.start();

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received — shutting down`);
    worker.stop();
    await db.end();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT',  () => void shutdown('SIGINT'));
}

// Only auto-run when executed directly (`npm run worker`) — when index.ts
// imports AIPredictiveWorker to run in-process instead, this must stay
// inert, or importing the module would open a second DB pool and exit(1)
// the whole backend the moment GEMINI_API_KEY was unset.
if (require.main === module) void main();