import { csvRow, parseDateInput } from "../report";

test("ambos límites corresponden al día seleccionado en hora local", () => {
  expect(parseDateInput("2026-12-13")).toEqual(new Date(2026, 11, 13));
  expect(parseDateInput("2026-12-13", {endOfDay: true})).toEqual(new Date(2026, 11, 13, 23, 59, 59, 999));
  expect(parseDateInput("2025-02-29")).toBeNull();
  expect(parseDateInput("")).toBeNull();
});

test("CSV respeta separadores, ceros, comillas y saltos de línea sin agregar campos", () => {
  expect(csvRow(["uno", 'dos,"tres"', 0, "x\ny", null, "fin"])).toBe('uno,"dos,""tres""",0,"x\ny",,fin\r\n');
  expect(csvRow(["=1+1", " @dato", -5])).toBe("'=1+1,' @dato,-5\r\n");
});
