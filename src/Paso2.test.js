import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Paso2 from './pages/Paso2';

jest.mock('./services/solicitudes', () => ({
  RESULTADOS_EVALUACION: { MENOR_21: { codigo: 1, descripcion: "Rechazo por menor de 30 a?os." } },
  saveRechazo: jest.fn().mockResolvedValue(null),
}));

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

const renderPaso2 = () => {
  const initialEntries = [{ pathname: "/paso2", state: { cuotas: "12", monto: 100000 } }];
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <Paso2 />
    </MemoryRouter>
  );
};

test.each([29, 71])("rechaza una edad de %i años", async (age) => {
  renderPaso2();
  fireEvent.change(screen.getByLabelText(/Fecha de nacimiento/i), {
    target: { value: dateForAge(age) },
  });
  fireEvent.click(screen.getByRole("button", { name: /Continuar/i }));
  expect(await screen.findByText(/Debe tener entre 30 y 70 años inclusive/i)).toBeInTheDocument();
});

test.each([30, 31, 69, 70])("permite una edad de %i años", async (age) => {
  const { container } = renderPaso2();
  fireEvent.change(screen.getByLabelText(/Fecha de nacimiento/i), {
    target: { value: dateForAge(age) },
  });
  fireEvent.click(screen.getByRole("button", { name: /Continuar/i }));
  expect(container.querySelector(".error-message_body")).toBeNull();
});
