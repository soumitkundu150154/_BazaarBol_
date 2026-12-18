import dotenv from 'dotenv';

dotenv.config();

const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  mongodbUri: process.env.MONGODB_URI || '',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
};

export const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET || env.jwtSecret;
  if (!secret) {
    const error = new Error('Server configuration error: JWT_SECRET is not set.');
    error.statusCode = 500;
    throw error;
  }
  return secret;
};

export const getAiConfig = () => ({
  provider: (process.env.AI_PROVIDER || 'groq').trim().toLowerCase(),
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
});

export const getAiRateLimitConfig = () => {
  const windowMs = Number(process.env.AI_RATE_LIMIT_WINDOW_MS);
  const maxRequests = Number(process.env.AI_RATE_LIMIT_MAX_REQUESTS);

  return {
    windowMs: Number.isFinite(windowMs) && windowMs >= 1000 ? windowMs : 60000,
    maxRequests: Number.isFinite(maxRequests) && maxRequests >= 1 ? Math.floor(maxRequests) : 10,
  };
};

export const getMarketPricingConfig = () => {
  const timeoutMs = Number(process.env.LIVE_MARKET_TIMEOUT_MS);
  const cacheTtlMs = Number(process.env.PRICE_CACHE_TTL_MS);

  return {
    provider: (process.env.MARKET_PRICE_PROVIDER || 'none').trim().toLowerCase(),
    dataGovInApiKey: (process.env.DATA_GOV_IN_API_KEY || '').trim(),
    dataGovInResourceId: (
      process.env.DATA_GOV_IN_RESOURCE_ID || '9ef84268-d588-465a-a308-a864a43d0070'
    ).trim(),
    customRetailApiUrl: (process.env.LIVE_MARKET_API_URL || '').trim(),
    customRetailApiKey: (process.env.LIVE_MARKET_API_KEY || '').trim(),
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs >= 500 ? timeoutMs : 5000,
    cacheTtlMs:
      Number.isFinite(cacheTtlMs) && cacheTtlMs >= 60000 ? cacheTtlMs : 12 * 60 * 60 * 1000,
  };
};

export default env;
