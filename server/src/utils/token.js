import jwt from 'jsonwebtoken';
import env, { getJwtSecret } from '../config/env.js';

export const signAuthToken = (userId) => {
  const secret = getJwtSecret();
  const expiresIn = process.env.JWT_EXPIRES_IN || env.jwtExpiresIn;

  return jwt.sign({ sub: String(userId) }, secret, { expiresIn });
};

export const verifyAuthToken = (token) => {
  const secret = getJwtSecret();
  return jwt.verify(token, secret);
};
