import app from './app.js';
import env from './config/env.js';
import { connectDB } from './config/db.js';

const startServer = async () => {
  try {
    await connectDB();
  } catch (error) {
    console.warn('Starting server without an active MongoDB connection.');
  }

  app.listen(env.port, () => {
    console.log(`Server running in ${env.nodeEnv} mode on port ${env.port}`);
  });
};

startServer();
