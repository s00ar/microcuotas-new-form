import React, { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth, ensureUserProfileDocument, getUserRole } from "../firebase";

export const AccessRole = React.createContext(null);

const DEFAULT_ALLOWED_ROLES = ["admin"];

export default function RequireAdmin({ children, allowedRoles = DEFAULT_ALLOWED_ROLES }) {
  const [user, authLoading] = useAuthState(auth);
  const [access, setAccess] = useState(null);
  const location = useLocation();
  const rolesKey = (Array.isArray(allowedRoles) ? allowedRoles : DEFAULT_ALLOWED_ROLES).join("|");

  useEffect(() => {
    let active = true;

    if (authLoading) return () => { active = false; };
    if (!user || user.isAnonymous) {
      setAccess({ uid: user?.uid, role: null });
      return () => { active = false; };
    }

    setAccess(null);
    ensureUserProfileDocument(user)
      .then(() => getUserRole(user.uid))
      .then((role) => {
        if (active) setAccess({ uid: user.uid, role });
      })
      .catch((error) => {
        console.error("No se pudo validar el acceso:", error);
        if (active) setAccess({ uid: user?.uid, role: null });
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, rolesKey]);

  if (authLoading || (user && !user.isAnonymous && access?.uid !== user.uid)) {
    return <p>Cargando...</p>;
  }

  if (!user || user.isAnonymous || !rolesKey.split("|").includes(access?.role)) {
    return <Navigate to="/login" replace state={{ from: location.pathname, deniedUid: user?.uid }} />;
  }

  return <AccessRole.Provider value={access.role}>{children}</AccessRole.Provider>;
}
