import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import { verifyAuthToken } from '../utils/token.js';

export const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication required.', 401);
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError('Authentication required.', 401);
    }

    const decoded = verifyAuthToken(token);
    if (!decoded?.sub) {
      throw new AppError('Invalid authentication token.', 401);
    }

    const user = await User.findById(decoded.sub).select('-password');
    if (!user) {
      throw new AppError('User account no longer exists.', 401);
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return next(new AppError('Authentication token has expired.', 401));
    }
    if (error.name === 'JsonWebTokenError') {
      return next(new AppError('Invalid authentication token.', 401));
    }
    return next(error);
  }
};
