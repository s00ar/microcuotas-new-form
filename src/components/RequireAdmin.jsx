import React, { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth, ensureUserProfileDocument, getUserRole } from "../firebase";

const DEFAULT_ALLOWED_ROLES = ["admin"];

export default function RequireAdmin({ children, allowedRoles = DEFAULT_ALLOWED_ROLES }) {
  const [user, authLoading] = useAuthState(auth);
  const [roleAllowed, setRoleAllowed] = useState(null);
  const location = useLocation();
  const rolesKey = (Array.isArray(allowedRoles) ? allowedRoles : DEFAULT_ALLOWED_ROLES).join("|");

  useEffect(() => {
    let active = true;

    if (authLoading) return () => { active = false; };
    if (!user || user.isAnonymous) {
      setRoleAllowed(false);
      return () => { active = false; };
    }

    setRoleAllowed(null);
    ensureUserProfileDocument(user)
      .then(() => getUserRole(user.uid))
      .then((role) => {
        if (active) setRoleAllowed(rolesKey.split("|").includes(role));
      })
      .catch((error) => {
        console.error("No se pudo validar el acceso:", error);
        if (active) setRoleAllowed(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, rolesKey]);

  if (authLoading || (user && roleAllowed === null)) {
    return <p>Cargando...</p>;
  }

  if (!user || user.isAnonymous || !roleAllowed) {
    return <Navigate to="/login" replace state={{ from: location.pathname, deniedUid: user?.uid }} />;
  }

  return children;
}
