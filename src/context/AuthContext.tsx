import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db, googleProvider } from '../lib/firebase';
import type { CmsUser, RoleAssignment, UserRole } from '../types/cms';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  cmsUser: CmsUser | null;
  authReady: boolean;
  authError: string | null;
  isAuthorizedTeamMember: boolean;
  role: UserRole | null;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [cmsUser, setCmsUser] = useState<CmsUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const syncCmsProfile = useCallback(async (user: FirebaseUser | null) => {
    if (!user) {
      setCmsUser(null);
      return;
    }

    const email = (user.email || '').toLowerCase();
    const userRef = doc(db, 'users', user.uid);
    try {
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        const data = userSnap.data() as CmsUser;
        if (data.status === 'active') {
          setCmsUser(data);
          setAuthError(null);
        } else {
          setCmsUser(null);
          setAuthError('Your CMS account has been disabled by an administrator.');
        }
        return;
      }

      // Check bootstrapped Super Admin
      if (email === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified) {
        const newProfile: CmsUser = {
          uid: user.uid,
          email,
          displayName: user.displayName || 'Editorial Director',
          role: 'super_admin',
          status: 'active',
          bio: 'Founder & Editorial Director at SoftLifePicks.',
          avatarUrl: user.photoURL || '',
        };
        await setDoc(userRef, {
          ...newProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setCmsUser(newProfile);
        setAuthError(null);
        return;
      }

      // Check role assignment invitation by email
      if (email && user.emailVerified) {
        const assignSnap = await getDoc(doc(db, 'roleAssignments', email));
        if (assignSnap.exists()) {
          const assignment = assignSnap.data() as RoleAssignment;
          if (assignment.status === 'active') {
            const newProfile: CmsUser = {
              uid: user.uid,
              email,
              displayName: user.displayName || assignment.displayName,
              role: assignment.role,
              status: 'active',
              bio: '',
              avatarUrl: user.photoURL || '',
            };
            await setDoc(userRef, {
              ...newProfile,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            setCmsUser(newProfile);
            setAuthError(null);
            return;
          }
        }
      }

      setCmsUser(null);
      setAuthError('Your email is not authorized for the SoftLifePicks Admin CMS. Ask a Super Admin to invite your email under Users & Roles.');
    } catch (err) {
      console.error('Failed to resolve CMS profile:', err);
      setCmsUser(null);
      setAuthError('Unable to verify CMS permissions. Please ensure you signed in with a verified email.');
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await syncCmsProfile(user);
      setAuthReady(true);
    });
    return unsub;
  }, [syncCmsProfile]);

  const loginWithGoogle = useCallback(async () => {
    setAuthError(null);
    const cred = await signInWithPopup(auth, googleProvider);
    await syncCmsProfile(cred.user);
  }, [syncCmsProfile]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (!cred.user.emailVerified) {
        setAuthError('Please verify your email address before accessing the CMS.');
        await signOut(auth);
        return;
      }
      await syncCmsProfile(cred.user);
    },
    [syncCmsProfile]
  );

  const sendResetEmail = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
    setCmsUser(null);
    setAuthError(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    await syncCmsProfile(auth.currentUser);
  }, [syncCmsProfile]);

  const isAuthorizedTeamMember = Boolean(
    cmsUser && cmsUser.status === 'active' && ['super_admin', 'editor', 'author'].includes(cmsUser.role)
  );

  const value = useMemo(
    () => ({
      firebaseUser,
      cmsUser,
      authReady,
      authError,
      isAuthorizedTeamMember,
      role: cmsUser?.role || null,
      loginWithGoogle,
      loginWithEmail,
      sendResetEmail,
      logout,
      refreshProfile,
    }),
    [
      firebaseUser,
      cmsUser,
      authReady,
      authError,
      isAuthorizedTeamMember,
      loginWithGoogle,
      loginWithEmail,
      sendResetEmail,
      logout,
      refreshProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
