import { getDatabaseStatus } from '../config/db.js';

export const getHealthStatus = (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'bazaarbol-api',
    timestamp: new Date().toISOString(),
    database: {
      status: getDatabaseStatus(),
    },
  });
};
