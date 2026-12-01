import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { syncUserAccount, updateUserProfile } from '../services/firestoreService';
import type { UserProfile } from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isAdmin: boolean;
  isVerified: boolean;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  signupWithEmail: (name: string, email: string, password: string) => Promise<{ needsVerification: boolean }>;
  resendVerification: () => Promise<void>;
  refreshAuthState: () => Promise<boolean>;
  saveInterests: (name: string, interests: string[]) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const BOOTSTRAPPED_ADMIN_EMAIL = 'mlpranati2008@gmail.com';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  const syncUserState = async (firebaseUser: User | null) => {
    setUser(firebaseUser);
    if (!firebaseUser) {
      setProfile(null);
      setIsAdmin(false);
      setLoading(false);
      return;
    }

    if (firebaseUser.emailVerified) {
      const isBootstrapped = firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
      try {
        const synced = await syncUserAccount(
          firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Student'
        );
        setProfile(synced.profile);
        setIsAdmin(isBootstrapped || synced.isAdmin);
      } catch (err) {
        console.warn('MongoDB user profile sync pending:', err instanceof Error ? err.message : err);
        setProfile({
          uid: firebaseUser.uid,
          name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Student',
          email: firebaseUser.email || '',
          targetInterests: [],
        });
        setIsAdmin(isBootstrapped);
      }
    } else {
      setProfile({
        uid: firebaseUser.uid,
        name: firebaseUser.displayName || 'Unverified User',
        email: firebaseUser.email || '',
        targetInterests: [],
      });
      setIsAdmin(false);
    }
    setLoading(false);
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      void syncUserState(firebaseUser);
    });
    return () => unsubscribe();
  }, []);

  const loginWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const loginWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const signupWithEmail = async (name: string, email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(cred.user, { displayName: name.trim() });
    if (!cred.user.emailVerified) {
      await sendEmailVerification(cred.user);
    }
    return { needsVerification: !cred.user.emailVerified };
  };

  const resendVerification = async () => {
    if (auth.currentUser && !auth.currentUser.emailVerified) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const refreshAuthState = async () => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    await syncUserState(auth.currentUser);
    return Boolean(auth.currentUser.emailVerified);
  };

  const saveInterests = async (name: string, interests: string[]) => {
    if (!user || !user.emailVerified) return;
    await updateUserProfile(user.uid, name, interests);
    setProfile((prev) =>
      prev ? { ...prev, name, targetInterests: interests } : null
    );
  };

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        isAdmin,
        isVerified: Boolean(user?.emailVerified),
        loginWithGoogle,
        loginWithEmail,
        signupWithEmail,
        resendVerification,
        refreshAuthState,
        saveInterests,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
