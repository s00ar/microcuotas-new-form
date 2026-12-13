import React from "react";
import { Link, useNavigate } from "react-router-dom";

import Logo from '../assets/logo_textoblanco_fondotransp.png';
import '../css/Header.css';
import { auth, logout } from "../firebase";
import { useAuthState } from 'react-firebase-hooks/auth'

import { AccessRole } from "./RequireAdmin";

function Header() {
  const role = React.useContext(AccessRole);
  const [user] = useAuthState(auth);
  const navigate = useNavigate();

  const handleLogout = async () => {
      try {
      await logout();
      navigate("/login", { replace: true });
      } catch (err) {
      console.error("Error al cerrar sesión:", err);
      }
  };
  return (
    <div className="header admin-header">
      <img className="admin__logo" src={Logo} alt="Micro Cuotas" />
      <nav className="barra-navegacion" aria-label="Administración">
        {user && !user.isAnonymous ? (
          <>
            {role && <Link to="/report">Reportes</Link>}
            {role && <Link to="/logs-bcra">Logs BCRA</Link>}
            {role === "admin" && (
              <>
                <Link to="/blocked-contacts">Bloqueados</Link>
                <Link to="/options">Opciones del sistema</Link>
              </>
            )}
            <button type="button" onClick={handleLogout}>Salir</button>
          </>
        ) : <Link to="/login">Ingresar al sistema</Link>}
      </nav>
    </div>
  );
}

export default Header;
