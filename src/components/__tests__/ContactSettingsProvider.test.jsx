import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContactSettingsProvider, useContactSettings } from "../ContactSettingsProvider";
import WhatsAppButton from "../WhatsAppButton";
import { WHATSAPP_PHONE, WHATSAPP_MESSAGES, buildWhatsAppUrl } from "../../config/whatsapp";

const mockGetSimulationParams = jest.fn();
jest.mock("../../firebase", () => ({
  getSimulationParams: (...args) => mockGetSimulationParams(...args),
}));

function UpdateContact() {
  const { setWhatsappPhone } = useContactSettings();
  return <button onClick={() => setWhatsappPhone("+54 (9) 11 5555-1234")}>Actualizar contacto</button>;
}

beforeEach(() => mockGetSimulationParams.mockReset());

test("carga el telefono configurado y actualiza el enlace sin recargar", async () => {
  mockGetSimulationParams.mockResolvedValue({ whatsappPhone: "+54 9 11 4444-5678" });
  render(<ContactSettingsProvider><WhatsAppButton /><UpdateContact /></ContactSettingsProvider>);
  const link = screen.getByRole("link", { name: "Abrir WhatsApp" });
  await waitFor(() => expect(link).toHaveAttribute("href", buildWhatsAppUrl(undefined, "5491144445678")));
  await userEvent.click(screen.getByRole("button", { name: "Actualizar contacto" }));
  expect(link).toHaveAttribute("href", buildWhatsAppUrl(undefined, "5491155551234"));
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

test("mantiene el contacto por defecto si falla la lectura de configuracion", async () => {
  mockGetSimulationParams.mockRejectedValue(new Error("offline"));
  const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(<ContactSettingsProvider><WhatsAppButton /></ContactSettingsProvider>);
    await waitFor(() => expect(warning).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: "Abrir WhatsApp" })).toHaveAttribute("href", buildWhatsAppUrl());
  } finally {
    warning.mockRestore();
  }
});

test.each([undefined, null, "", "sin telefono"])("usa el contacto por defecto para %s", (phone) => {
  const url = new URL(buildWhatsAppUrl(WHATSAPP_MESSAGES.PREAPROBADA, phone));
  expect(url.pathname).toBe(`/${WHATSAPP_PHONE}`);
  expect(url.searchParams.get("text")).toBe(WHATSAPP_MESSAGES.PREAPROBADA);
});
