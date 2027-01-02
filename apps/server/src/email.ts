// Pluggable transactional email seam + localized OTP wording (en, es).
// The Worker selects a sender using server-only configuration.
import { GAME_SHORT } from '@f-light/core/gameName';

export type AuthEmailType = 'sign-in' | 'email-verification' | 'forget-password' | 'change-email';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  otp: string;
  type: AuthEmailType;
  locale: EmailLocale;
}

export type EmailSender = (message: EmailMessage) => Promise<void>;

export type EmailLocale = 'en' | 'es';

const TEMPLATES: Record<EmailLocale, Record<AuthEmailType, { subject: string; body: (otp: string) => string }>> = {
  en: {
    'sign-in': {
      subject: `Your ${GAME_SHORT} sign-in code`,
      body: (otp) => `Your ${GAME_SHORT} sign-in code is: ${otp}\n\nIt expires in 10 minutes. If you did not ask for this code, you can ignore this email.`,
    },
    'email-verification': {
      subject: `Verify your ${GAME_SHORT} email`,
      body: (otp) => `Your ${GAME_SHORT} verification code is: ${otp}\n\nIt expires in 10 minutes.`,
    },
    'forget-password': {
      subject: `Reset your ${GAME_SHORT} password`,
      body: (otp) => `Your ${GAME_SHORT} password reset code is: ${otp}\n\nIt expires in 10 minutes. If you did not request a password reset, you can ignore this email.`,
    },
    'change-email': {
      subject: `Confirm your new ${GAME_SHORT} email`,
      body: (otp) => `Your ${GAME_SHORT} email change code is: ${otp}\n\nIt expires in 10 minutes.`,
    },
  },
  es: {
    'sign-in': {
      subject: `Tu código de acceso para ${GAME_SHORT}`,
      body: (otp) => `Tu código para iniciar sesión en ${GAME_SHORT} es: ${otp}\n\nCaduca en 10 minutos. Si no pediste este código, puedes ignorar este correo.`,
    },
    'email-verification': {
      subject: `Verifica tu correo de ${GAME_SHORT}`,
      body: (otp) => `Tu código de verificación de ${GAME_SHORT} es: ${otp}\n\nCaduca en 10 minutos.`,
    },
    'forget-password': {
      subject: `Restablece tu contraseña de ${GAME_SHORT}`,
      body: (otp) => `Tu código para restablecer la contraseña de ${GAME_SHORT} es: ${otp}\n\nCaduca en 10 minutos. Si no lo solicitaste, puedes ignorar este correo.`,
    },
    'change-email': {
      subject: `Confirma tu nuevo correo de ${GAME_SHORT}`,
      body: (otp) => `Tu código para cambiar tu correo en ${GAME_SHORT} es: ${otp}\n\nCaduca en 10 minutos.`,
    },
  },
};

/** Picks a supported mail locale from an Accept-Language header (defaults to English). */
export function emailLocaleFromHeader(acceptLanguage: string | null | undefined): EmailLocale {
  if (!acceptLanguage) return 'en';
  for (const part of acceptLanguage.split(',')) {
    const lang = part.trim().split(';')[0]?.trim().toLowerCase();
    if (lang === 'es' || lang?.startsWith('es-')) return 'es';
    if (lang === 'en' || lang?.startsWith('en-')) return 'en';
  }
  return 'en';
}

export function buildOtpEmail(
  to: string,
  otp: string,
  type: AuthEmailType,
  locale: EmailLocale = 'en',
): EmailMessage {
  const tpl = TEMPLATES[locale][type];
  return { to, subject: tpl.subject, text: tpl.body(otp), otp, type, locale };
}

/** Local dev fallback: prints OTP codes to the Worker terminal (never enabled in production). */
export const consoleEmailSender: EmailSender = async (msg) => {
  console.log(`[f-light dev email] to=${msg.to} type=${msg.type} locale=${msg.locale} otp=${msg.otp}`);
};

export interface MailConfig {
  EMAIL_PROVIDER?: string;
  EMAIL_FROM?: string;
  EMAIL_API_KEY?: string;
}

/** Missing or partial live configuration disables delivery. Never log provider bodies or codes. */
export function emailSender(config: MailConfig, local: boolean, send: typeof fetch = fetch): EmailSender | undefined {
  const provider = config.EMAIL_PROVIDER?.trim();
  if (!provider) return local ? consoleEmailSender : undefined;
  const from = config.EMAIL_FROM?.trim();
  const key = config.EMAIL_API_KEY?.trim();
  if (!from || !key || (provider !== 'resend' && provider !== 'postmark')) return undefined;

  return async ({ to, subject, text }) => {
    const resend = provider === 'resend';
    const url = resend ? 'https://api.resend.com/emails' : 'https://api.postmarkapp.com/email';
    const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'application/json' });
    if (resend) headers.set('Authorization', 'Bearer ' + key);
    else headers.set('X-Postmark-Server-Token', key);
    // Postmark accepts a comma-separated recipient list. Codes must go to one mailbox only.
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(to)) throw new Error('invalid_recipient');
    const body = resend ? { from, to: [to], subject, text }
      : { From: from, To: to, Subject: subject, TextBody: text };
    try {
      const response = await send(url, {
        method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const result = await response.json() as { id?: string; ErrorCode?: number; MessageID?: string };
        if (resend ? result.id : result.ErrorCode === 0 && result.MessageID) return;
      }
    } catch {
      // Neither upstream errors nor response text are safe to include in auth logs.
    }
    throw new Error('email_delivery_failed');
  };
}
