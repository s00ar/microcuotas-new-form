export const validLoan = ({ monto, cuotas }) =>
  Number.isInteger(cuotas) && cuotas >= 3 && cuotas <= 12 &&
  Number.isInteger(monto) && monto >= 100000 && monto <= 500000 && monto % 5000 === 0;

export const loanTerms = [
  "Plazo: 3–12 meses",
  "TNA fija 225,26%",
  "CFT máximo 688,06%",
];

export const loanExample = "Ejemplo: $250.000 en 12 cuotas mensuales de $53.750, total $645.000 sin otros gastos.";
