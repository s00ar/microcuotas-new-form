import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Options from "../Options";

const mockGetSimulationParams = jest.fn();
const mockUpdateSimulationParams = jest.fn();
const mockSetWhatsappPhone = jest.fn();
jest.mock("../../firebase", () => ({
  getSimulationParams: (...args) => mockGetSimulationParams(...args),
  updateSimulationParams: (...args) => mockUpdateSimulationParams(...args),
}));
jest.mock("../../components/ContactSettingsProvider", () => ({
  useContactSettings: () => ({ setWhatsappPhone: mockSetWhatsappPhone }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockGetSimulationParams.mockResolvedValue({ minCuotas: 2, maxCuotas: 3, minMonto: 50000, maxMonto: 500000, whatsappPhone: "5491123214014", interesesPorCuota: { 2: 10, 3: 15 } });
  mockUpdateSimulationParams.mockResolvedValue();
});

test("guarda el telefono normalizado y conserva los parametros de simulacion", async () => {
  render(<MemoryRouter><Options /></MemoryRouter>);
  const phone = await screen.findByRole("textbox", { name: /WhatsApp y del footer/i });
  await userEvent.clear(phone);
  await userEvent.type(phone, "+54 (9) 11 5555-1234");
  await userEvent.click(screen.getByRole("button", { name: "Guardar Cambios" }));
  await waitFor(() => expect(mockUpdateSimulationParams).toHaveBeenCalledWith({ minCuotas: 2, maxCuotas: 3, minMonto: 50000, maxMonto: 500000, whatsappPhone: "5491155551234", interesesPorCuota: { 2: 10, 3: 15 } }));
  expect(mockSetWhatsappPhone).toHaveBeenCalledWith("5491155551234");
});

test("informa permisos insuficientes y no actualiza el contacto si falla el guardado", async () => {
  mockUpdateSimulationParams.mockRejectedValue({ code: "permission-denied" });
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    render(<MemoryRouter><Options /></MemoryRouter>);
    const save = await screen.findByRole("button", { name: "Guardar Cambios" });
    await userEvent.click(save);
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith(expect.stringMatching(/permisos para guardar/i)));
    expect(mockSetWhatsappPhone).not.toHaveBeenCalled();
    expect(save).toBeEnabled();
  } finally {
    error.mockRestore();
  }
});

test("no guarda un contacto con pocos dígitos", async () => {
  render(<MemoryRouter><Options /></MemoryRouter>);
  const phone = await screen.findByRole("textbox", { name: /WhatsApp y del footer/i });
  await userEvent.clear(phone);
  await userEvent.type(phone, "12");
  await userEvent.click(screen.getByRole("button", { name: "Guardar Cambios" }));
  expect(mockUpdateSimulationParams).not.toHaveBeenCalled();
});
