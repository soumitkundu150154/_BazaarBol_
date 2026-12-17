import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  fetchCurrentUser,
  getStoredToken,
  loginUser,
  registerUser,
  setStoredToken,
} from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => getStoredToken());
  const [loading, setLoading] = useState(Boolean(getStoredToken()));

  useEffect(() => {
    let isMounted = true;

    const hydrateUser = async () => {
      const existingToken = getStoredToken();
      if (!existingToken) {
        if (isMounted) {
          setLoading(false);
        }
        return;
      }

      try {
        const currentUser = await fetchCurrentUser(existingToken);
        if (isMounted) {
          setUser(currentUser);
          setToken(existingToken);
        }
      } catch {
        setStoredToken('');
        if (isMounted) {
          setUser(null);
          setToken('');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    hydrateUser();

    return () => {
      isMounted = false;
    };
  }, []);

  const applySession = useCallback((authData) => {
    setStoredToken(authData.token);
    setToken(authData.token);
    setUser(authData.user);
    return authData.user;
  }, []);

  const register = useCallback(
    async (credentials) => {
      const data = await registerUser(credentials);
      return applySession(data);
    },
    [applySession]
  );

  const login = useCallback(
    async (credentials) => {
      const data = await loginUser(credentials);
      return applySession(data);
    },
    [applySession]
  );

  const logout = useCallback(() => {
    setStoredToken('');
    setToken('');
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(user && token),
        register,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
