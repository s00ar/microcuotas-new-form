import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import Paso1 from "../Paso1";

jest.mock("../../components/Header", () => () => null);
jest.mock("../../components/LottieAnim", () => () => null);

function NextPage() {
  const { state } = useLocation();
  return <div data-testid="next-state">{JSON.stringify(state)}</div>;
}

function renderForm(url) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/" element={<Paso1 />} />
        <Route path="/paso1" element={<Paso1 />} />
        <Route path="/paso2" element={<NextPage />} />
      </Routes>
    </MemoryRouter>
  );
}

test("inicializa desde la URL y envía los valores seleccionados al paso siguiente", () => {
  renderForm("/?monto=130000&cuotas=3&utm_source=test");
  const [monto, cuotas] = screen.getAllByRole("slider");
  expect(monto).toHaveValue("130000");
  expect(cuotas).toHaveValue("3");
  fireEvent.change(monto, { target: { value: "135000" } });
  fireEvent.click(screen.getByRole("button", { name: /solicitar préstamo/i }));
  expect(JSON.parse(screen.getByTestId("next-state").textContent)).toEqual({ monto: 135000, cuotas: 3 });
});

test.each([
  ["/?monto=250000&cuotas=12", "250000", "12"],
  ["/?monto=250000&cuotas=3.0", "250000", "12"],
  ["/?monto=250000&monto=100000&cuotas=3", "500000", "3"],
  ["/?cuotas=5&cuotas=2", "500000", "12"],
  ["/?cuotas=1", "500000", "12"],
  ["/?cuotas=-4", "500000", "12"],
  ["/?cuotas=3.5", "500000", "12"],
  ["/?cuotas=11", "500000", "11"],
  ["/paso1", "500000", "12"],
  ["/?monto=100000&cuotas=2", "100000", "12"],
  ["/?monto=130001&cuotas=13", "500000", "12"],
  ["/?monto=abc&cuotas=3x", "500000", "12"],
  ["/?monto=350000&cuotas=", "350000", "12"],
])("valida los parámetros de %s", (url, expectedMonto, expectedCuotas) => {
  renderForm(url);
  const [monto, cuotas] = screen.getAllByRole("slider");
  expect(cuotas).toHaveAttribute("min", "3");
  expect(monto).toHaveValue(expectedMonto);
  expect(cuotas).toHaveValue(expectedCuotas);
});
