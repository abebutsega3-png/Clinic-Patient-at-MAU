import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'clinic-auth-user';
const TOKEN_KEY = 'clinic-auth-token';
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const savedUser = localStorage.getItem(STORAGE_KEY);
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [loading, setLoading] = useState(Boolean(localStorage.getItem(TOKEN_KEY)));

  useEffect(() => {
    if (!user) {
      localStorage.removeItem(STORAGE_KEY);
      return;
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
  }, [user]);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return undefined;
    }
    let active = true;
    const validateSession = async () => {
      try {
        const response = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) {
          if (active && [401, 403, 404].includes(response.status)) {
            setUser(null);
            setToken(null);
            localStorage.removeItem(STORAGE_KEY);
            localStorage.removeItem(TOKEN_KEY);
          } else if (active) {
            console.error(`Session validation temporarily failed (${response.status}).`);
          }
          return;
        }
        const result = await response.json().catch(() => null);
        const currentUser = result?.user || result?.data;
        if (active && result?.success && currentUser) {
          setUser(currentUser);
        }
      } catch (error) {
        if (active) console.error('Unable to validate the current session:', error);
      } finally {
        if (active) setLoading(false);
      }
    };
    void validateSession();
    return () => {
      active = false;
    };
  }, [token]);

  const login = (userData, accessToken) => {
    setUser(userData);
    setToken(accessToken);
    localStorage.setItem(TOKEN_KEY, accessToken);
  };

  const expireSession = useCallback(() => {
    setUser(null);
    setToken(null);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(TOKEN_KEY);
  }, []);

  const logout = () => {
    if (token) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).then((response) => {
        if (!response.ok) console.error(`Sign-out audit request failed (${response.status}).`);
      }).catch((error) => {
        console.error('Unable to record sign-out:', error);
      });
    }
    expireSession();
  };

  const updateUser = useCallback((userData) => {
    setUser((current) => ({ ...current, ...userData }));
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout, expireSession, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);