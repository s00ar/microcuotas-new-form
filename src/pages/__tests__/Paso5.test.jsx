import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Paso5 from "../Paso5";

jest.mock("../../services/solicitudes", () => ({
  saveAceptada: jest.fn().mockResolvedValue("solicitud-test-id"),
  savePendiente: jest.fn().mockResolvedValue(null),
  isCuilRegistrable: jest.fn().mockResolvedValue(true),
}));

const { saveAceptada, savePendiente, isCuilRegistrable } = require("../../services/solicitudes");

describe("Paso5: edad y titularidad", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.alert = jest.fn();
    isCuilRegistrable.mockResolvedValue(true);
    saveAceptada.mockResolvedValue("solicitud-test-id");
    savePendiente.mockResolvedValue(null);
    window.dataLayer = [];
  });

  const dateForAge = (age) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date()).reduce((result, part) => {
      if (part.type !== "literal") result[part.type] = part.value;
      return result;
    }, {});
    return `${Number(parts.year) - age}-${parts.month}-${parts.day}`;
  };

  const renderPaso5 = (state) =>
    render(
      <MemoryRouter initialEntries={[{ pathname: "/paso5", state }]}>
        <Paso5 />
      </MemoryRouter>
    );

  const completeContactForm = ({ confirm = true, age = 31, bcraDeudaActualVerificada = true } = {}) => {
    renderPaso5({
      cuil: "20123456789",
      cuotas: "12",
      monto: 100000,
      birthdate: dateForAge(age),
      nombre: "Juan Perez",
      bcraDeudaActualVerificada,
      bcraDeudaHistoricaVerificada: true,
      bcraNoVerificado: false,
    });
    if (confirm) fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText(/^Tel/i), { target: { value: "1123456789" } });
    fireEvent.change(screen.getByLabelText(/^Correo/i), { target: { value: "test@example.com" } });
    fireEvent.submit(document.querySelector("form.verification__form"));
  };

  test.each([29, 71])("rechaza una solicitud de %i años", (age) => {
    renderPaso5({
      cuil: "20123456789",
      cuotas: "12",
      monto: 100000,
      birthdate: dateForAge(age),
      nombre: "Juan Perez",
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText(/^Tel/i), { target: { value: "1123456789" } });
    fireEvent.change(screen.getByLabelText(/^Correo/i), { target: { value: "test@example.com" } });
    fireEvent.submit(document.querySelector("form.verification__form"));
    expect(window.alert).toHaveBeenCalledWith("Debe tener entre 30 y 70 años inclusive para continuar.");
    expect(saveAceptada).not.toHaveBeenCalled();
    expect(savePendiente).not.toHaveBeenCalled();
  });

  test("muestra la advertencia y requiere confirmación antes de continuar", () => {
    renderPaso5({
      cuil: "20123456789",
      cuotas: "12",
      monto: 100000,
      birthdate: dateForAge(30),
      nombre: "Juan Perez",
    });
    expect(screen.getByText(/el teléfono y el correo electrónico que indique deben pertenecer/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Tel/i), { target: { value: "1123456789" } });
    fireEvent.change(screen.getByLabelText(/^Correo/i), { target: { value: "test@example.com" } });
    fireEvent.submit(document.querySelector("form.verification__form"));
    expect(window.alert).toHaveBeenCalledWith(
      "Confirme que los datos de contacto pertenecen a la persona titular de la solicitud."
    );
    expect(saveAceptada).not.toHaveBeenCalled();
  });

  test.each([30, 70])("permite una solicitud de %i años con titularidad confirmada", async (age) => {
    completeContactForm({ age });
    await waitFor(() => expect(saveAceptada).toHaveBeenCalledTimes(1));
    expect(saveAceptada).toHaveBeenCalledWith(expect.objectContaining({
      fechaNacimiento: dateForAge(age),
      titularidadConfirmada: true,
    }));
    expect(savePendiente).not.toHaveBeenCalled();
    expect(window.dataLayer).toHaveLength(1);
  });

  test("guarda como pendiente y no emite el evento de preaprobación si BCRA no está verificado", async () => {
    completeContactForm({ age: 70, bcraDeudaActualVerificada: false });
    await waitFor(() => expect(savePendiente).toHaveBeenCalledTimes(1));
    expect(savePendiente).toHaveBeenCalledWith(expect.objectContaining({ titularidadConfirmada: true }));
    expect(saveAceptada).not.toHaveBeenCalled();
    expect(window.dataLayer).toEqual([]);
  });

  test("evita envíos duplicados por doble submit", async () => {
    let resolveSave;
    saveAceptada.mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve; }));
    renderPaso5({
      cuil: "20123456789",
      cuotas: "12",
      monto: 100000,
      birthdate: dateForAge(31),
      nombre: "Juan Perez",
      bcraDeudaActualVerificada: true,
      bcraDeudaHistoricaVerificada: true,
      bcraNoVerificado: false,
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText(/^Tel/i), { target: { value: "1123456789" } });
    fireEvent.change(screen.getByLabelText(/^Correo/i), { target: { value: "test@example.com" } });
    const form = document.querySelector("form.verification__form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(saveAceptada).toHaveBeenCalledTimes(1));
    resolveSave("solicitud-unica-id");
    await waitFor(() => expect(window.dataLayer).toHaveLength(1));
  });
});
