// backend/src/lib/mailer.ts
// Spektr RMM — Shared SMTP Mailer
import nodemailer from 'nodemailer';

const mailer = process.env.SMTP_HOST ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT ?? 465),
  secure: Number(process.env.SMTP_PORT ?? 465) === 465,
  auth: {
    user: process.env.SMTP_USER ?? '',
    pass: process.env.SMTP_PASSWORD ?? '',
  },
}) : null;

export async function sendMail(to: string | string[], subject: string, html: string): Promise<boolean> {
  const recipients = Array.isArray(to) ? to.join(', ') : to;
  if (!mailer) {
    console.warn(`[MAIL] SMTP não configurado — email "${subject}" não enviado para ${recipients}`);
    return false;
  }
  try {
    await mailer.sendMail({
      from: process.env.SMTP_FROM ?? 'no-reply@spektr-rmm.com',
      to: recipients,
      subject,
      html,
    });
    console.log(`[MAIL] Email "${subject}" enviado com sucesso para ${recipients}`);
    return true;
  } catch (err) {
    console.error('[MAIL] Falha ao enviar email:', err);
    return false;
  }
}

export function welcomeEmailHtml(clientName: string, email: string, password: string): string {
  const loginUrl = (process.env.CORS_ORIGIN ?? 'https://spektrpanel.objetivaatacadista.com.br').split(',')[0].trim();
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Bem-vindo à Spektr RMM</title>
    </head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0A0F1E; margin: 0; padding: 24px; color: #F8FAFC;">
      <div style="max-width: 560px; margin: 0 auto; background-color: #111827; border-radius: 12px; border: 1px solid #1E293B; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
        <div style="background-color: #0A0F1E; padding: 24px 32px; border-bottom: 2px solid #185FA5;">
          <h1 style="margin: 0; font-size: 20px; font-weight: 700; color: #F8FAFC; letter-spacing: 0.5px;">
            SPEKTR <span style="color: #EF9F27; font-size: 14px; font-weight: 500; text-transform: uppercase;">| Acesso à Plataforma</span>
          </h1>
        </div>
        <div style="padding: 32px;">
          <h2 style="margin-top: 0; font-size: 18px; color: #FFFFFF;">Olá, equipe da ${clientName}</h2>
          <p style="color: #94A3B8; font-size: 14px; line-height: 1.6;">
            Sua organização foi cadastrada com sucesso na plataforma <strong>Spektr RMM</strong>.
            Abaixo estão as suas credenciais para o primeiro acesso administrativo:
          </p>
          <div style="background-color: #0A0F1E; border: 1px solid #1E293B; border-radius: 8px; padding: 20px; margin: 24px 0;">
            <p style="margin: 0 0 12px 0; font-size: 14px; color: #CBD5E1;">
              <strong>URL de Acesso:</strong> <a href="${loginUrl}" style="color: #38BDF8; text-decoration: none;">${loginUrl}</a>
            </p>
            <p style="margin: 0 0 12px 0; font-size: 14px; color: #CBD5E1;">
              <strong>E-mail:</strong> <span style="color: #F8FAFC; font-family: monospace;">${email}</span>
            </p>
            <p style="margin: 0; font-size: 14px; color: #CBD5E1;">
              <strong>Senha Temporária:</strong> <span style="color: #EF9F27; font-family: monospace; font-weight: bold; background: #1E293B; padding: 2px 8px; border-radius: 4px;">${password}</span>
            </p>
          </div>
          <p style="color: #94A3B8; font-size: 13px; line-height: 1.5;">
            Por segurança, você será solicitado a redefinir sua senha no primeiro login.
          </p>
        </div>
        <div style="background-color: #0A0F1E; padding: 16px 24px; text-align: center; border-top: 1px solid #1E293B; font-size: 12px; color: #64748B;">
          Spektr RMM Platform — Monitoramento & Gestão Autônoma de Infraestrutura
        </div>
      </div>
    </body>
    </html>
  `;
}

export interface CriticalPredictionAlert {
  machine_id: string;
  hostname?: string;
  component: string;
  risk_score: number;
  prediction: string;
  estimated_days_to_failure: number | null;
  priority: string;
  recommended_action: string;
}

export async function sendCriticalPredictionAlertEmail(
  recipients: string[],
  alerts: CriticalPredictionAlert[]
): Promise<boolean> {
  if (!recipients.length || !alerts.length) return false;

  const subject = `🚨 [SPEKTR ALERTA CRÍTICO] Falha de Hardware Iminente Detectada (${alerts.length} máquinas)`;

  const rowsHtml = alerts.map((a) => `
    <tr style="border-bottom: 1px solid #1E293B;">
      <td style="padding: 12px; font-weight: bold; color: #F0F6FF;">${a.hostname ?? a.machine_id}</td>
      <td style="padding: 12px; text-transform: uppercase; color: #EF9F27; font-weight: bold;">${a.component}</td>
      <td style="padding: 12px; color: #EF4444; font-weight: bold;">${a.risk_score}%</td>
      <td style="padding: 12px; color: #F0F6FF;">${a.estimated_days_to_failure !== null ? `${a.estimated_days_to_failure} dias` : 'Imediato'}</td>
      <td style="padding: 12px; color: #94A3B8;">${a.prediction}</td>
      <td style="padding: 12px; color: #10B981; font-weight: 500;">${a.recommended_action}</td>
    </tr>
  `).join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>${subject}</title>
    </head>
    <body style="margin: 0; padding: 24px; background-color: #0A0F1E; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #F0F6FF;">
      <div style="max-width: 800px; margin: 0 auto; background-color: #0F172A; border-radius: 12px; border: 1px solid #1E293B; overflow: hidden;">
        <div style="background-color: #185FA5; padding: 20px 24px; display: flex; align-items: center; justify-content: space-between;">
          <h2 style="margin: 0; color: #FFFFFF; font-size: 20px; letter-spacing: 1px;">SPEKTR RMM — Alerta Preditivo de Hardware</h2>
        </div>
        <div style="padding: 24px;">
          <p style="font-size: 15px; line-height: 1.6; color: #CBD5E1;">
            O motor de <strong>Inteligência Artificial Preditiva</strong> identificou anomalias térmicas e de desgaste de disco com risco crítico de parada não programada nas seguintes estações de trabalho:
          </p>
          <div style="overflow-x: auto; margin-top: 20px;">
            <table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13px;">
              <thead>
                <tr style="background-color: #1E293B; color: #94A3B8;">
                  <th style="padding: 10px 12px;">Máquina</th>
                  <th style="padding: 10px 12px;">Componente</th>
                  <th style="padding: 10px 12px;">Risco</th>
                  <th style="padding: 10px 12px;">Est. Falha</th>
                  <th style="padding: 10px 12px;">Diagnóstico</th>
                  <th style="padding: 10px 12px;">Ação Recomendada</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>
          <div style="margin-top: 30px; padding: 16px; background-color: #1E293B; border-radius: 8px; border-left: 4px solid #EF9F27;">
            <p style="margin: 0; font-size: 13px; color: #E2E8F0;">
              <strong>Recomendação do Sistema:</strong> Acesse o painel Spektr RMM imediatamente para agendar a manutenção preventiva antes da falha total dos componentes indicados.
            </p>
          </div>
        </div>
        <div style="background-color: #0A0F1E; padding: 16px 24px; text-align: center; border-top: 1px solid #1E293B; font-size: 12px; color: #64748B;">
          Spektr RMM Platform — Monitoramento & Gestão Autônoma de Infraestrutura
        </div>
      </div>
    </body>
    </html>
  `;

  return sendMail(recipients, subject, html);
}
