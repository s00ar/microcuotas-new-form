import "../css/Pasos.css";
import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Banner from "../components/Header";
import LottieAnim from "../components/LottieAnim";

function RechazoNombre() {
  const navigate = useNavigate();
  const location = useLocation();
  const { cuil, cuotas, monto, birthdate } = location.state || {};

  const handleModificar = () => {
    navigate("/paso3", { state: { cuil, cuotas, monto, birthdate } });
  };

  const handleReiniciar = () => navigate("/paso1");

  return (
    <div>
      <div className="banner__container"><Banner /></div>
      <div className="verification__container">
        <div className="verification__container__panel">
          <div className="verification__container__panel_left">
            <div className="verification__container__image_img-container">
              <LottieAnim width={600} height={600} />
            </div>
          </div>
          <div className="verification__container__panel_right">
            <h2 className="rejection-title">No pudimos confirmar la identidad de la persona titular de la solicitud.</h2>
            <div className="rejection-message">
              <p>Revise que el CUIL ingresado sea correcto. Puede modificarlo o iniciar una nueva solicitud.</p>
            </div>
            <div className="verification__actions">
              <button className="verification__btn" onClick={handleModificar}>Modificar CUIL</button>
              <button className="verification__btn" onClick={handleReiniciar}>Iniciar una nueva solicitud</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default RechazoNombre;