// Pluggable transactional email seam + localized OTP wording (en, es).
// Keeping email delivery behind EmailSender lets us plug in the chosen provider
// (Resend, Postmark, etc.) once decided in docs/TODO.md.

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
      subject: 'Your f-light sign-in code',
      body: (otp) => `Your f-light sign-in code is: ${otp}\n\nIt expires in 10 minutes. If you did not ask for this code, you can ignore this email.`,
    },
    'email-verification': {
      subject: 'Verify your f-light email',
      body: (otp) => `Your f-light verification code is: ${otp}\n\nIt expires in 10 minutes.`,
    },
    'forget-password': {
      subject: 'Reset your f-light password',
      body: (otp) => `Your f-light password reset code is: ${otp}\n\nIt expires in 10 minutes. If you did not request a password reset, you can ignore this email.`,
    },
    'change-email': {
      subject: 'Confirm your new f-light email',
      body: (otp) => `Your f-light email change code is: ${otp}\n\nIt expires in 10 minutes.`,
    },
  },
  es: {
    'sign-in': {
      subject: 'Tu código de acceso para f-light',
      body: (otp) => `Tu código para iniciar sesión en f-light es: ${otp}\n\nCaduca en 10 minutos. Si no pediste este código, puedes ignorar este correo.`,
    },
    'email-verification': {
      subject: 'Verifica tu correo de f-light',
      body: (otp) => `Tu código de verificación de f-light es: ${otp}\n\nCaduca en 10 minutos.`,
    },
    'forget-password': {
      subject: 'Restablece tu contraseña de f-light',
      body: (otp) => `Tu código para restablecer la contraseña de f-light es: ${otp}\n\nCaduca en 10 minutos. Si no lo solicitaste, puedes ignorar este correo.`,
    },
    'change-email': {
      subject: 'Confirma tu nuevo correo de f-light',
      body: (otp) => `Tu código para cambiar tu correo en f-light es: ${otp}\n\nCaduca en 10 minutos.`,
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
