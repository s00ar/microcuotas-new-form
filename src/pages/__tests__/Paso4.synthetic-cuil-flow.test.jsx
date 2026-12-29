import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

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

test.each([
  {
    cuil: "20303948092",
    reason: "bcra_demasiados_activos",
    message: /muchos productos activos/i,
  },
  {
    cuil: "20303948093",
    reason: "bcra_mora_activa",
    message: /mora activa/i,
  },
  {
    cuil: "20303948094",
    reason: "bcra_sin_productos",
    message: /no registra productos históricos/i,
  },
  {
    cuil: "20303948095",
    reason: "bcra_mora_historica",
    message: /atrasos recientes/i,
  },
])("preserva el motivo BCRA determinístico para $cuil", async ({ cuil, reason, message }) => {
  mockSaveRechazo.mockClear();
  mockSaveRechazo.mockResolvedValue({ id: "synthetic-rejection" });
  global.fetch = jest.fn();

  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/paso4",
          state: {
            cuil,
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

  await screen.findByText(/BCRA TEST/i);
  fireEvent.click(screen.getByRole("button", { name: /Sí, confirmo que soy esa persona/i }));

  expect(
    await screen.findByText(message, { selector: ".rejection-modal__message" })
  ).toBeInTheDocument();
  await waitFor(() =>
    expect(mockSaveRechazo).toHaveBeenCalledWith(
      expect.objectContaining({ cuil, motivoRechazoCodigo: reason })
    )
  );
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each([
  ["identidad", "20303948091", /No, los datos/i],
  ["evaluación", "20303948092", /Sí, confirmo/i],
])("reintenta el rechazo por %s sin avanzar ni enviar dos veces", async (tipo, cuil, accion) => {
  mockSaveRechazo.mockReset().mockRejectedValueOnce({ code: "duplicate_fields" });
  global.fetch = jest.fn();
  render(
    <MemoryRouter initialEntries={[{
      pathname: "/paso4",
      state: { cuil, cuotas: "12", monto: 100000, birthdate: "1990-01-01" },
    }]}>
      <Routes>
        <Route path="/paso4" element={React.createElement(require("../Paso4").default)} />
        <Route path="/rechazo-nombre" element={<p>Identidad rechazada</p>} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByText(tipo === "identidad" ? /CLIENTE DE PRUEBA/i : /BCRA TEST/i);
  fireEvent.click(screen.getByRole("button", { name: accion }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/No pudimos confirmar/i);
  expect(screen.queryByText("Identidad rechazada")).toBeNull();
  expect(screen.queryByRole("button", { name: "Cerrar" })).toBeNull();
  let resolveSave;
  mockSaveRechazo.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }));
  const retry = screen.getByRole("button", { name: "Reintentar" });
  fireEvent.click(retry);
  fireEvent.click(retry);
  expect(mockSaveRechazo).toHaveBeenCalledTimes(2);
  expect(mockSaveRechazo.mock.calls[1]).toEqual(mockSaveRechazo.mock.calls[0]);
  resolveSave({ id: "local" });
  if (tipo === "identidad") {
    await screen.findByText("Identidad rechazada");
  } else {
    fireEvent.click(await screen.findByRole("button", { name: "Cerrar" }));
    expect(screen.queryByText("Cerrar")).toBeNull();
  }
  expect(mockSaveRechazo).toHaveBeenCalledTimes(2);
  expect(global.fetch).not.toHaveBeenCalled();
});
