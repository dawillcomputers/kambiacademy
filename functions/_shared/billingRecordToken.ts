// Ndovera Hosting records payments made outside the site (bank transfer, cash)
// with a private token it sets as the Cloudflare secret
// NDOVERA_BILLING_RECORD_TOKEN. The token is sent in the X-Billing-Record-Token
// header. Kambi Academy's own accounts can't record payments.

export interface RecordTokenEnv {
  NDOVERA_BILLING_RECORD_TOKEN?: string;
}

export function hasValidRecordToken(request: Request, env: RecordTokenEnv) {
  const expected = env.NDOVERA_BILLING_RECORD_TOKEN || '';
  const given = request.headers.get('X-Billing-Record-Token') || '';
  if (expected.length < 24 || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
