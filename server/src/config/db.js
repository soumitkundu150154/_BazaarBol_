import mongoose from 'mongoose';
import env from './env.js';

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export const getDatabaseStatus = () => {
  return READY_STATE_LABELS[mongoose.connection.readyState] || 'unknown';
};

export const connectDB = async () => {
  if (!env.mongodbUri) {
    console.warn('MONGODB_URI is not configured. Skipping MongoDB connection.');
    return false;
  }

  try {
    const conn = await mongoose.connect(env.mongodbUri);
    console.log(`MongoDB connected: ${conn.connection.host}`);
    return true;
  } catch (error) {
    console.error(`MongoDB connection error: ${error.message}`);
    throw error;
  }
};
