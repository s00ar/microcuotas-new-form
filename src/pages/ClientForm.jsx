import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Banner from "../components/Header";
import "../css/ClientForm.css";
import { savePendiente } from "../services/solicitudes";
import { useGlobalLoadingEffect } from "../components/GlobalLoadingProvider";
import { SOLICITUD_ESTADOS, SOLICITUD_TIPO } from "../config/solicitud";
import { isAgeAllowed } from "../utils/age";

const formatFechaSolicitud = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
};

const MIN_MESES_ANTIGUEDAD = 6;
const TELEFONO_EJEMPLO = "1142681704";

function ClientForm() {
  const [nombre, setNombre] = useState("");
  const [apellido, setApellido] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [fechaNacimiento, setFechaNacimiento] = useState("");
  const [titularidadConfirmada, setTitularidadConfirmada] = useState(false);
  const [ingresoMensual, setIngresoMensual] = useState("");
  const [fechaIngreso, setFechaIngreso] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSpinner, setShowSpinner] = useState(false);
  useGlobalLoadingEffect(isSubmitting);

  const location = useLocation();
  const navigate = useNavigate();
  const { cuil, monto, cuotas } = location.state || {};

  const handleTelefonoChange = (event) => {
    setTelefono(event.target.value.replace(/\D/g, ""));
  };

  const handleAntiguedadChange = (event) => {
    const startDate = new Date(event.target.value);
    const today = new Date();
    const monthsDiff = Math.floor(
      (today.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24 * 30)
    );
    if (Number.isFinite(monthsDiff) && monthsDiff < MIN_MESES_ANTIGUEDAD) {
      window.alert("Debe contar con una antigüedad laboral mínima de 6 meses para enviar el formulario.");
      event.target.value = "";
      setFechaIngreso("");
      return;
    }
    setFechaIngreso(event.target.value);
  };

  const resetForm = () => {
    setNombre("");
    setApellido("");
    setEmail("");
    setTelefono("");
    setFechaNacimiento("");
    setTitularidadConfirmada(false);
    setIngresoMensual("");
    setFechaIngreso("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting) return;

    if (!nombre || !apellido || !email || !cuil || !telefono || !fechaNacimiento || !monto || !cuotas || !ingresoMensual || !fechaIngreso) {
      window.alert("Complete todos los campos requeridos.");
      return;
    }
    if (!isAgeAllowed(fechaNacimiento).allowed) {
      window.alert("Debe tener entre 30 y 70 años inclusive para solicitar.");
      return;
    }
    if (!titularidadConfirmada) {
      window.alert("Confirme que los datos de contacto pertenecen a la persona titular de la solicitud.");
      return;
    }

    const today = new Date();
    const startDate = new Date(fechaIngreso);
    const monthsDiff = Math.floor(
      (today.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24 * 30)
    );
    if (!Number.isFinite(monthsDiff) || monthsDiff < MIN_MESES_ANTIGUEDAD) {
      window.alert("Debe contar con una antigüedad laboral mínima de 6 meses para enviar el formulario.");
      return;
    }

    const telefonoNormalizado = telefono.replace(/\D/g, "");
    if (telefonoNormalizado.length !== 10) {
      window.alert("Ingrese un teléfono argentino de 10 dígitos. Ejemplo: " + TELEFONO_EJEMPLO + ".");
      return;
    }

    const emailNormalizado = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalizado)) {
      window.alert("Ingrese un correo electrónico válido.");
      return;
    }

    setIsSubmitting(true);
    setShowSpinner(true);
    try {
      const cuilNormalizado = String(cuil || "").replace(/\D/g, "");
      await savePendiente({
        nombre,
        apellido,
        nombreCompleto: (nombre + " " + apellido).trim(),
        email: emailNormalizado,
        cuil: cuilNormalizado,
        monto,
        cuotas,
        telefono: telefonoNormalizado,
        ingresoMensual,
        fechaIngreso,
        fechaNacimiento,
        titularidadConfirmada: true,
        fechaSolicitud: formatFechaSolicitud(today),
        estado: SOLICITUD_ESTADOS.PENDIENTE,
        tipoPrestamo: SOLICITUD_TIPO.PERSONAL,
        resultadoEvaluacionCodigo: null,
        resultadoEvaluacionDescripcion: null,
      });
      resetForm();
      window.alert("Sus datos se registraron correctamente.");
      navigate("/");
    } catch (error) {
      console.error("Error submitting data:", error);
      if (error?.code === "blocked_contact") {
        window.alert("No pudimos procesar la solicitud con los datos ingresados.");
      } else if (error?.code === "age_out_of_range") {
        window.alert("Debe tener entre 30 y 70 años inclusive para solicitar.");
      } else if (error?.code === "ownership_not_confirmed") {
        window.alert("Confirme que los datos de contacto pertenecen a la persona titular de la solicitud.");
      } else if (error?.code === "invalid_contact_data") {
        window.alert("Revise que su nombre, correo electrónico y teléfono sean correctos.");
      } else {
        window.alert("Ocurrió un error al guardar la solicitud. Intente nuevamente.");
      }
    } finally {
      setIsSubmitting(false);
      setShowSpinner(false);
    }
  };

  return (
    <div className="main">
      <div className="banner__container"><Banner /></div>
      <h1 className="firsth1">Solicite su crédito</h1>
      <form onSubmit={handleSubmit}>
        <p className="verification__ownership-notice">
          Por su seguridad, el teléfono y el correo electrónico que indique deben pertenecer a la persona titular de esta solicitud.
          Si los datos no corresponden a su titular, no podremos procesarla.
        </p>
        <label className="verification__ownership-confirmation">
          <input
            type="checkbox"
            checked={titularidadConfirmada}
            onChange={(event) => setTitularidadConfirmada(event.target.checked)}
            disabled={isSubmitting}
          />
          Confirmo que el teléfono, el correo electrónico y los demás datos corresponden a la persona titular de la solicitud.
        </label>
        <div className="form__container">
          <div className="form__container__leftpanel">
            <h3 className="user__data"><label>CUIL: <span>{cuil}</span></label></h3>
            <h3 className="user__data"><label>Monto: <span>{monto}</span></label></h3>
            <h3 className="user__data"><label>Cuotas: <span>{cuotas}</span></label></h3>
            <label>
              Nombre:
              <input required type="text" value={nombre} onChange={(event) => setNombre(event.target.value)} />
            </label>
            <label>
              Apellido:
              <input required type="text" value={apellido} onChange={(event) => setApellido(event.target.value)} />
            </label>
            <label>
              Fecha de nacimiento:
              <input required type="date" value={fechaNacimiento} onChange={(event) => setFechaNacimiento(event.target.value)} />
            </label>
            <label>
              Correo electrónico:
              <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="correo@ejemplo.com" />
            </label>
          </div>
          <div className="form__container__rightpanel">
            <label>
              Teléfono:
              <input required type="tel" value={telefono} onChange={handleTelefonoChange} placeholder="1123456789" />
            </label>
            <label>
              Ingreso mensual:
              <input required type="number" value={ingresoMensual} onChange={(event) => setIngresoMensual(event.target.value)} />
            </label>
            <label>
              Fecha de ingreso a su empleo actual (antigüedad):
              <input required type="date" value={fechaIngreso} onChange={handleAntiguedadChange} />
            </label>
          </div>
        </div>
        <button className="form__btn" type="submit" disabled={isSubmitting || !titularidadConfirmada}>
          {showSpinner ? "Enviando..." : "Enviar solicitud"}
        </button>
        <div className="statement__text">
          <p>
            Una vez que el equipo de evaluación apruebe su solicitud, un representante comercial de Microcuotas se comunicará con usted para solicitar la documentación adicional necesaria.
            La transferencia se realizará en una sucursal de Microcuotas, previa firma del solicitante. Allí recibirá la carpeta de crédito con los detalles del préstamo.
          </p>
        </div>
      </form>
    </div>
  );
}

export default ClientForm;
