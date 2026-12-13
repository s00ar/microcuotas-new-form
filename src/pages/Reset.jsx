import React, { useEffect, useState } from "react";
import { useAuthState } from "react-firebase-hooks/auth";
import { useNavigate } from "react-router-dom";
import { auth, sendPasswordResetEmail } from "../firebase";
import "../css/Reset.css";
function Reset() {
const [email, setEmail] = useState("");
const [submitting, setSubmitting] = useState(false);
const [message, setMessage] = useState("");
const [error, setError] = useState("");
const [user, loading] = useAuthState(auth);
const navigate = useNavigate();
useEffect(() => {
    if (loading) return;
    if (user && !user.isAnonymous) navigate("/report");
}, [user, loading, navigate]);

const handleReset = async (event) => {
    event.preventDefault();
    const normalizedEmail = email.trim();
    setMessage("");
    setError("");

    if (!normalizedEmail) {
        setError("Ingrese su correo electrónico.");
        return;
    }

    setSubmitting(true);
    try {
        await sendPasswordResetEmail(auth, normalizedEmail);
        setMessage("Si el correo está registrado, recibirá un enlace para restablecer la contraseña.");
    } catch (resetError) {
        console.error("No se pudo solicitar el restablecimiento de contraseña:", resetError);
        setError("No pudimos enviar el correo. Verifique la dirección e intente nuevamente.");
    } finally {
        setSubmitting(false);
    }
};
return (
    <div className="reset">
    <form className="reset__container" onSubmit={handleReset}>
        <input
        type="email"
        className="reset__textBox"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Correo electrónico"
        autoComplete="email"
        disabled={submitting}
        />
        <button
        type="submit"
        className="reset__btn"
        disabled={submitting}
        >
        {submitting ? "Enviando…" : "Enviar correo de restablecimiento"}
        </button>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
    </form>
    </div>
);
}
export default Reset;
