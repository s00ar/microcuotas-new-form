import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

jest.mock("../../components/Header", () => () => <div data-testid="mock-banner" />);
jest.mock("../../components/LottieAnim", () => () => <div data-testid="mock-lottie" />);
jest.mock("../../components/GlobalLoadingProvider", () => ({
  useGlobalLoadingEffect: jest.fn(),
}));

const mockSaveRechazo = jest.fn();

jest.mock("../../services/solicitudes", () => ({
  __esModule: true,
  saveRechazo: mockSaveRechazo,
  mapReasonToResultado: () => ({
    codigo: 4,
    descripcion: "Productos históricos alcanzan situación 3.",
  }),
}));

const makeResponse = (body) => ({
  ok: true,
  status: 200,
  headers: { get: () => "application/json" },
  text: async () => JSON.stringify(body),
});

const Paso5StateProbe = () => {
  const location = useLocation();
  return <pre data-testid="paso5-state">{JSON.stringify(location.state)}</pre>;
};

test("envia las verificaciones BCRA aprobadas a Paso5", async () => {
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/paso4",
          state: {
            cuil: "20-30394809-1",
            cuotas: "12",
            monto: 100000,
            birthdate: "1990-01-01",
          },
        },
      ]}
    >
      <Routes>
        <Route path="/paso4" element={React.createElement(require("../Paso4").default)} />
        <Route path="/paso5" element={<Paso5StateProbe />} />
      </Routes>
    </MemoryRouter>
  );

  await screen.findByText(/CLIENTE DE PRUEBA/i);
  fireEvent.click(screen.getByRole("button", { name: /Sí, confirmo que soy esa persona/i }));

  const stateProbe = await screen.findByTestId("paso5-state");
  const navigationState = JSON.parse(stateProbe.textContent);
  expect(navigationState).toMatchObject({
    bcraDeudaActualVerificada: true,
    bcraDeudaHistoricaVerificada: true,
    bcraNoVerificado: false,
  });
});

test("registra el rechazo personal sin ofrecer contacto por tarjeta", async () => {
  const now = new Date();
  const currentPeriod = String(now.getFullYear() * 100 + now.getMonth() + 1);
  mockSaveRechazo.mockResolvedValue({ id: "rechazo-1" });
  global.fetch = jest.fn((url) =>
    Promise.resolve(
      makeResponse({
        results: {
          identificacion: 11111111111,
          denominacion: "CLIENTE DE PRUEBA",
          periodos: String(url).includes("historico=1")
            ? [{ periodo: currentPeriod, entidades: [{ entidad: "Entidad", situacion: 5 }] }]
            : [{ periodo: currentPeriod, entidades: [{ entidad: "Entidad", situacion: 1 }] }],
        },
      })
    )
  );

  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/paso4",
          state: {
            cuil: "11111111111",
            cuotas: "12",
            monto: 100000,
            birthdate: "1990-01-01",
          },
        },
      ]}
    >
      {React.createElement(require("../Paso4").default)}
    </MemoryRouter>
  );

  await screen.findByText(/CLIENTE DE PRUEBA/i);
  fireEvent.click(screen.getByRole("button", { name: /Sí, confirmo que soy esa persona/i }));

  await screen.findByText(/préstamo personal fue rechazada/i);
  await waitFor(() => expect(mockSaveRechazo).toHaveBeenCalled());
  expect(screen.queryByPlaceholderText(/11 2345 6789/i)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Enviar/i })).not.toBeInTheDocument();
});
