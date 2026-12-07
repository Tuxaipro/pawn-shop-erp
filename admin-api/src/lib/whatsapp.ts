import { env } from './env.js';

/**
 * Messages from Cyberzio to shop owners on the shared platform number (Meta Cloud API):
 * signup codes, pre-debit notices, payment reminders. Templates must be approved in
 * WhatsApp Manager under these names. Without a number set up, messages are logged in development.
 */
export const OWNER_TEMPLATES = {
  otp: 'pe_signup_otp', // authentication: {{1}} = code
  preDebit: 'pe_predebit_notice', // {{1}} amount, {{2}} date
  paymentFailed: 'pe_payment_failed', // {{1}} amount, {{2}} pay link
  resume: 'pe_signup_resume', // {{1}} shop, {{2}} link
  mandateRevoked: 'pe_mandate_revoked', // {{1}} link
} as const;

export async function sendOwnerWhatsApp(mobile: string, template: string, params: string[]) {
  const id = process.env.WA_PLATFORM_PHONE_NUMBER_ID;
  const token = process.env.WA_PLATFORM_ACCESS_TOKEN;
  const to = `91${mobile.replace(/\D/g, '').slice(-10)}`;
  if (!id || !token) {
    if (!env.production) console.log(`[whatsapp] ${template} to ${to}: ${params.join(' | ')} (WhatsApp not set up; development log)`);
    return { ok: false, error: 'not configured' };
  }
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: template,
          language: { code: 'en' },
          components: [
            { type: 'body', parameters: params.map((p) => ({ type: 'text', text: p })) },
            ...(template === OWNER_TEMPLATES.otp
              ? [{ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: params[0] }] }]
              : []),
          ],
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false, error: `Meta ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
