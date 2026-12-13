import { calculateAge, isAgeAllowed } from "../age";

describe("validación de edad de la solicitud", () => {
  const referenceDate = "2026-12-12";
  const birthForAge = (age) => `${referenceDate.slice(0, 4) - age}-${referenceDate.slice(5)}`;

  test.each([
    [29, false],
    [30, true],
    [31, true],
    [69, true],
    [70, true],
    [71, false],
  ])("%i años: permitido=%s", (age, allowed) => {
    expect(isAgeAllowed(birthForAge(age), referenceDate)).toEqual({ age, allowed });
  });

  test("respeta el cumpleaños antes y después de la fecha exacta", () => {
    expect(calculateAge("1996-12-13", referenceDate)).toBe(29);
    expect(calculateAge("1996-12-12", referenceDate)).toBe(30);
  });

  test("usa el día de Buenos Aires aunque el dispositivo esté en otra zona horaria", () => {
    expect(calculateAge("1996-12-13", new Date("2026-12-13T01:00:00.000Z"))).toBe(29);
  });

  test("considera el 1 de marzo como aniversario de nacimiento del 29 de febrero en años no bisiestos", () => {
    expect(calculateAge("1996-02-29", "2026-02-28")).toBe(29);
    expect(calculateAge("1996-02-29", "2026-03-01")).toBe(30);
  });

  test("rechaza fechas inválidas o futuras", () => {
    expect(isAgeAllowed("2000-02-30", referenceDate).allowed).toBe(false);
    expect(isAgeAllowed("2027-01-01", referenceDate).allowed).toBe(false);
  });
});
