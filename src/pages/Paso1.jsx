import { validLoan, loanTerms, loanExample } from "../config/loan";
import "../css/Pasos.css";
import { useLocation, useNavigate } from "react-router";
import React, { useState } from "react";
import Banner from "../components/Header";
import LottieAnim from "../components/LottieAnim";

function initialValue(params, name, min, max, step, fallback) {
  const [raw, duplicate] = params.getAll(name);
  if (duplicate !== undefined || !raw || !/^\d+$/.test(raw)) return fallback;
  const value = Number(raw);
  return value >= min && value <= max && (value - min) % step === 0
    ? value
    : fallback;
}

function Paso1() {
  const navigate = useNavigate();
  const { search } = useLocation();
  const [cuotas, setCuotas] = useState(() =>
    initialValue(new URLSearchParams(search), "cuotas", 3, 12, 1, 12)
  );
  const [monto, setMonto] = useState(() =>
    initialValue(new URLSearchParams(search), "monto", 100000, 500000, 5000, 500000)
  );

  const handleCuotasChange = (e) => {
    const newValue = Number(e.target.value);
    if (validLoan({ monto, cuotas: newValue })) {
      setCuotas(newValue);
    }
  };

  const handleMontoChange = (e) => {
    const newValue = Number(e.target.value);
    if (validLoan({ monto: newValue, cuotas })) {
      setMonto(newValue);
    }
  };

  const handleNext = () => {
    if (!validLoan({ monto, cuotas })) return;
    navigate("/paso2", { state: { cuotas, monto } });
  };

  return (
    <div>
      <div className="banner__container">
        <Banner />
      </div>
      <div className="verification__container">
        <div className="verification__container__panel">
          <div className="verification__container__panel_left">
            <div className="verification__container__image_img-container">
              <LottieAnim width={600} height={600} />
            </div>
          </div>
          <div className="verification__container__panel_right">
            <h2 htmlFor="monto">Monto Solicitado:</h2>
            <input
              className="verification__input"
              id="monto"
              type="range"
              min="100000"
              max="500000"
              step="5000"
              value={monto}
              onChange={handleMontoChange}
              />
              <span>{`Monto: $${monto}`}</span>
            <h2 htmlFor="cuotas">Cantidad de Cuotas:</h2>
            <input
              className="verification__input"
              id="cuotas"
              type="range"
              min="3"
              step="1"
              max="12"
              value={cuotas}
              onChange={handleCuotasChange}
              />
              <span>{`Cantidad de cuotas: ${cuotas}`}</span>
              <section className="loan-terms" aria-label="Condiciones del préstamo">
                <strong>{loanTerms.join(" · ")}</strong>
                <p>{loanExample}</p>
                <p>Microcuotas es una marca comercial de Viviana Emilce Katz, CUIT 27-20095810-7.</p>
                <p>Domicilio: Belgrano 75, primer piso, Morón, Provincia de Buenos Aires.</p>
              </section>
          </div>
        </div>
      </div>
      <div className="btn__container">
        <button className="verification__btn" onClick={handleNext}>
          Solicitar préstamo personal
        </button>
      </div>
    </div>
  );
}

export default Paso1;
