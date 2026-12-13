import { evaluateBcraEligibility } from "../Paso4";

describe("evaluateBcraEligibility", () => {
  const referenceDate = new Date(2026, 7, 15);

  it("permite continuar cuando solo hay situacion 2 en historico", () => {
    const bcraData = {
      periodos: [
        {
          periodo: "202608",
          entidades: [{ entidad: "Banco Actual", situacion: 1 }],
        },
      ],
    };
    const bcraHistorico = {
      periodos: [
        {
          periodo: "202509",
          entidades: [{ entidad: "Banco Historico", situacion: 2 }],
        },
      ],
    };

    const evaluation = evaluateBcraEligibility(bcraData, bcraHistorico, undefined, referenceDate);

    expect(evaluation.ok).toBe(true);
  });

  it("rechaza cuando el historico tiene situacion mayor a 2", () => {
    const evaluation = evaluateBcraEligibility(
      {
        periodos: [
          {
            periodo: "202608",
            entidades: [{ entidad: "Banco Actual", situacion: 1 }],
          },
        ],
      },
      {
        periodos: [
          {
            periodo: "202509",
            entidades: [{ entidad: "Banco Historico", situacion: 3 }],
          },
        ],
      },
      undefined,
      referenceDate
    );

    expect(evaluation).toMatchObject({ ok: false, reason: "bcra_mora_historica" });
  });

  it("rechaza cuando falta el historico aunque el actual venga OK", () => {
    const evaluation = evaluateBcraEligibility(
      {
        periodos: [
          {
            periodo: "202602",
            entidades: [{ entidad: "Banco Actual", situacion: 1 }],
          },
        ],
      },
      null,
      undefined,
      referenceDate
    );

    expect(evaluation).toMatchObject({ ok: false, reason: "bcra_sin_datos" });
  });

  it("ignora la mora anterior a los ultimos 12 meses", () => {
    const evaluation = evaluateBcraEligibility(
      { periodos: [{ periodo: "202608", entidades: [{ entidad: "Banco Actual", situacion: 1 }] }] },
      {
        periodos: [
          { periodo: "202509", entidades: [{ entidad: "Banco Reciente", situacion: 1 }] },
          { periodo: "202508", entidades: [{ entidad: "Banco Antiguo", situacion: 5 }] },
        ],
      },
      undefined,
      referenceDate
    );

    expect(evaluation).toEqual({ ok: true });
  });

  it("rechaza por falta de informacion si el historico solo tiene periodos anteriores al rango", () => {
    const evaluation = evaluateBcraEligibility(
      { periodos: [{ periodo: "202608", entidades: [{ entidad: "Banco Actual", situacion: 1 }] }] },
      { periodos: [{ periodo: "202508", entidades: [{ entidad: "Banco Antiguo", situacion: 1 }] }] },
      undefined,
      referenceDate
    );

    expect(evaluation).toMatchObject({ ok: false, reason: "bcra_sin_datos" });
  });
});
