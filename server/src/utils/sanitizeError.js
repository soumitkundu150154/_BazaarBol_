const SECRET_ENV_KEYS = [
  'GROQ_API_KEY',
  'GEMINI_API_KEY',
  'JWT_SECRET',
  'MONGODB_URI',
];

export const redactSensitiveText = (input) => {
  if (typeof input !== 'string') {
    return '';
  }

  let output = input;

  for (const key of SECRET_ENV_KEYS) {
    const secret = process.env[key];
    if (typeof secret === 'string' && secret.trim().length >= 6) {
      output = output.split(secret).join('[REDACTED]');
    }
  }

  output = output
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\bgsk_[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/\bAIza[A-Za-z0-9_-]{10,}\b/g, '[REDACTED]')
    .replace(/mongodb(?:\+srv)?:\/\/[^\s'"]+/gi, '[REDACTED_URI]')
    .replace(/(x-goog-api-key\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]');

  return output;
};

export const sanitizeValidationDetails = (details) => {
  if (!Array.isArray(details) || details.length === 0) {
    return undefined;
  }

  const sanitized = details
    .slice(0, 20)
    .map((item) => {
      if (!item || typeof item !== 'object') {
        return null;
      }
      const path = redactSensitiveText(String(item.path ?? '')).slice(0, 120);
      const message = redactSensitiveText(String(item.message ?? 'Invalid value.')).slice(0, 300);
      return { path, message };
    })
    .filter(Boolean);

  return sanitized.length > 0 ? sanitized : undefined;
};
