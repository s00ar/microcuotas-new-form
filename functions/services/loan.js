"use strict";

const validLoan = ({ monto, cuotas }) =>
  Number.isInteger(cuotas) && cuotas >= 3 && cuotas <= 12 &&
  Number.isInteger(monto) && monto >= 100000 && monto <= 500000 && monto % 5000 === 0;

module.exports = { validLoan };
