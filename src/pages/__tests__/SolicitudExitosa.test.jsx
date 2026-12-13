import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SolicitudExitosa from "../SolicitudExitosa";
import { SOLICITUD_ESTADOS } from "../../config/solicitud";

jest.mock("../../components/Header", () => () => <div data-testid="mock-banner" />);
jest.mock("../../components/LottieAnim", () => () => <div data-testid="mock-lottie" />);

const renderResult = (estado) =>
  render(
    <MemoryRouter
      initialEntries={[{ pathname: "/solicitud-exitosa", state: { nombre: "Demo", estado } }]}
    >
      <SolicitudExitosa />
    </MemoryRouter>
  );

test("preaprobada muestra el WhatsApp centralizado y el tratamiento formal", () => {
  renderResult(SOLICITUD_ESTADOS.PREAPROBADA);
  expect(screen.getByRole("heading", { name: "Su solicitud fue preaprobada" })).toBeInTheDocument();
  const link = screen.getByRole("link", { name: /Continuar por WhatsApp/i });
  expect(link).toHaveAttribute("href", expect.stringContaining("https://wa.me/5491123214014?text="));
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

test.each([
  [SOLICITUD_ESTADOS.PENDIENTE, /quedó pendiente/i],
  [SOLICITUD_ESTADOS.RECHAZADA, /fue rechazada/i],
])("%s no ofrece derivación a WhatsApp", (estado, title) => {
  renderResult(estado);
  expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Continuar por WhatsApp/i })).not.toBeInTheDocument();
});
test("no confirma una solicitud sin estado", () => {
  renderResult(undefined);
  expect(screen.getByText("Sin resultado disponible")).toBeInTheDocument();
  expect(screen.queryByText(/Guardamos su solicitud/)).not.toBeInTheDocument();
});
