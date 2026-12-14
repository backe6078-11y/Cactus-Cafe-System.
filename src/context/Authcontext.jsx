import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";

import { auth, db } from "../services/firebase";
import { normalizeEmailAddress } from "../utils/email";
import { getEffectiveRole } from "../utils/userRole";
import {
  clearPendingEmailVerificationReturnTo,
  getPendingEmailVerificationReturnTo,
} from "../utils/emailVerificationFlow";

const getSafeErrorCode = (error) =>
  typeof error?.code === "string" && /^[a-z0-9/_-]+$/i.test(error.code)
    ? error.code
    : "unknown";

/**
 * AuthContext
 *
 * This context manages user authentication for the entire app.
 * It tracks:
 * - Whether a user is currently logged in
 * - The user's email and ID
 * - Whether the app is still checking the login status
 *
 * Usage:
 * 1. Wrap your app with AuthProvider (done in App.jsx)
 * 2. Use the useAuth hook in any component to get user info
 */
const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);
  const [roleError, setRoleError] = useState("");
  const [customerPageNotifications, setCustomerPageNotifications] = useState({});

  const clearVerificationReturnTo = useCallback(() => {
    setUser((currentUser) => currentUser
      ? { ...currentUser, emailVerificationReturnTo: "" }
      : currentUser);
  }, []);

  const setCustomerPageNotification = useCallback(
    (userId, section, isActive) => {
      if (
        typeof userId !== "string"
        || !userId
        || !["account", "reviews"].includes(section)
      ) {
        return;
      }

      setCustomerPageNotifications((currentNotifications) => {
        const userNotifications = currentNotifications[userId] || {};
        if (isActive) {
          if (userNotifications[section]) return currentNotifications;
          return {
            ...currentNotifications,
            [userId]: { ...userNotifications, [section]: true },
          };
        }

        if (!userNotifications[section]) return currentNotifications;
        const nextUserNotifications = { ...userNotifications };
        delete nextUserNotifications[section];
        const nextNotifications = { ...currentNotifications };
        if (Object.keys(nextUserNotifications).length) {
          nextNotifications[userId] = nextUserNotifications;
        } else {
          delete nextNotifications[userId];
        }
        return nextNotifications;
      });
    },
    [],
  );

  useEffect(() => {
    let isMounted = true;
    let authCheckId = 0;
    let lastUid = null;
    let unsubscribeProfile = null;

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      const currentCheckId = ++authCheckId;
      if (lastUid && currentUser?.uid !== lastUid) {
        clearPendingEmailVerificationReturnTo();
      }
      lastUid = currentUser?.uid || null;
      unsubscribeProfile?.();
      unsubscribeProfile = null;
      setLoading(true);
      setRole(null);
      setRoleError("");

      if (!currentUser) {
        clearPendingEmailVerificationReturnTo();
        setUser(null);
        setLoading(false);
        return;
      }

      setUser({
        uid: currentUser.uid,
        email: normalizeEmailAddress(currentUser.email),
        displayName:
          typeof currentUser.displayName === "string"
            ? currentUser.displayName
            : "",
        name: "",
        photoURL:
          typeof currentUser.photoURL === "string"
            ? currentUser.photoURL
            : "",
      });

      unsubscribeProfile = onSnapshot(
        doc(db, "users", currentUser.uid),
        { includeMetadataChanges: true },
        (userSnapshot) => {
          if (!isMounted || currentCheckId !== authCheckId) return;

          if (userSnapshot.metadata?.fromCache) return;

          setLoading(false);

          if (!userSnapshot.exists()) {
            setRole(null);
            setRoleError("Your account role could not be verified.");
            return;
          }

          const profile = userSnapshot.data();
          const profileName =
            typeof profile.Name === "string" && profile.Name.trim()
              ? profile.Name.trim()
              : typeof profile.fullName === "string" && profile.fullName.trim()
              ? profile.fullName.trim()
              : typeof profile.name === "string"
                ? profile.name.trim()
                : "";
          const verifiedEmail = typeof profile.verifiedEmail === "string"
            ? normalizeEmailAddress(profile.verifiedEmail)
            : "";
          const currentEmail = normalizeEmailAddress(currentUser.email);
          const emailOtpVerified = profile.emailOtpVerified === true
            && Boolean(currentEmail)
            && verifiedEmail === currentEmail;
          const verificationReturnTo = emailOtpVerified
            ? getPendingEmailVerificationReturnTo(currentUser.uid)
            : "";

          if (emailOtpVerified) {
            clearPendingEmailVerificationReturnTo();
          }

          setUser((previousUser) => ({
            uid: currentUser.uid,
            email: normalizeEmailAddress(currentUser.email),
            emailOtpVerified,
            verifiedEmail,
            emailVerificationReturnTo: emailOtpVerified
              ? previousUser?.uid === currentUser.uid
                && previousUser.emailVerificationReturnTo
                ? previousUser.emailVerificationReturnTo
                : verificationReturnTo
              : "",
            name: profileName,
            displayName:
              typeof currentUser.displayName === "string"
                && currentUser.displayName.trim()
                ? currentUser.displayName
                : profileName,
            photoURL:
              typeof currentUser.photoURL === "string"
                && currentUser.photoURL.trim()
                ? currentUser.photoURL
                : typeof profile.photoURL === "string"
                  ? profile.photoURL
                  : "",
          }));

          const userRole = getEffectiveRole(profile);

          if (!userRole) {
            setRole(null);
            setRoleError("Your account role could not be verified.");
            return;
          }

          setRole(userRole);
          setRoleError("");
        },
        (error) => {
          console.error("Authenticated profile lookup failed:", {
            stage: "profile-load",
            code: getSafeErrorCode(error),
          });

          if (isMounted && currentCheckId === authCheckId) {
            setRole(null);
            setRoleError("Your account role could not be verified.");
            setLoading(false);
          }
        }
      );
    });

    return () => {
      isMounted = false;
      unsubscribeProfile?.();
      unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        loading,
        roleError,
        clearVerificationReturnTo,
        customerPageNotifications,
        setCustomerPageNotification,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}
