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

export default env;
