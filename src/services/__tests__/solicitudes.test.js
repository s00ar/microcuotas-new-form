import saveSolicitud, {
  RESULTADOS_EVALUACION,
  getCuilRecency,
  isCuilRegistrable,
  isFieldUnique,
  mapReasonToResultado,
  normalizeFieldValue,
  saveAceptada,
  savePendiente,
  saveRechazo,
} from "../solicitudes";
import * as solicitudesModule from "../solicitudes";
import { signInAnonymously } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import {
  addDoc,
  collection,
  getDocs,
  query,
  where,
  serverTimestamp,
} from "firebase/firestore";

jest.mock("firebase/firestore", () => ({
  addDoc: jest.fn(),
  collection: jest.fn((dbArg, name) => ({ dbArg, name })),
  getDocs: jest.fn(),
  query: jest.fn((...parts) => ({ type: "query", parts })),
  where: jest.fn((field, op, value) => ({ field, op, value })),
  serverTimestamp: jest.fn(() => "server-timestamp"),
}));

jest.mock("firebase/auth", () => ({
  signInAnonymously: jest.fn(),
}));

jest.mock("firebase/functions", () => ({
  httpsCallable: jest.fn(() => async (payload) => {
    const { addDoc: mockedAddDoc } = require("firebase/firestore");
    const ref = await mockedAddDoc(null, payload);
    return { data: { applicationId: ref.id } };
  }),
}));

jest.mock("../../firebase", () => {
  const auth = { currentUser: { uid: "demo-user" } };
  return { db: { projectId: "demo-project" }, functions: {}, auth };
});

const { auth: mockAuth } = require("../../firebase");

const buildSnapshot = (docs) => {
  const docSnaps = docs.map((data) => ({
    data: () => data,
  }));
  return {
    empty: docSnaps.length === 0,
    docs: docSnaps,
    forEach: (callback) => docSnaps.forEach((doc) => callback(doc)),
  };
};

describe("solicitudes service helpers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    httpsCallable.mockImplementation(() => async (payload) => {
      const ref = await addDoc(null, payload);
      return { data: { applicationId: ref.id } };
    });
    getDocs.mockResolvedValue(buildSnapshot([]));
    addDoc.mockResolvedValue({ id: "mock-doc" });
    serverTimestamp.mockReturnValue("server-timestamp");
    mockAuth.currentUser = { uid: "demo-user" };
    signInAnonymously.mockResolvedValue({ user: { uid: "anon-user" } });
  });

  it("maps known rejection reasons", () => {
    expect(mapReasonToResultado("menor_21")).toEqual(RESULTADOS_EVALUACION.MENOR_21);
    expect(mapReasonToResultado("bcra_mora_activa")).toEqual(RESULTADOS_EVALUACION.MORA_ACTIVA);
    expect(mapReasonToResultado("inexistente")).toBeNull();
  });

  it("normalizes field values consistently", () => {
    expect(normalizeFieldValue("email", " Demo@MAIL.com ")).toBe("demo@mail.com");
    expect(normalizeFieldValue("cuil", "20-12345678-9")).toBe("20123456789");
    expect(normalizeFieldValue("telefono", "(011) 4000-1234")).toBe("01140001234");
    expect(normalizeFieldValue("otro", " valor ")).toBe("valor");
  });

  it("confirms uniqueness when Firestore returns no documents", async () => {
    getDocs.mockResolvedValueOnce(buildSnapshot([]));
    await expect(isFieldUnique("telefono", "1140000000")).resolves.toBe(true);
    expect(where).toHaveBeenCalledWith("telefono", "==", "1140000000");
  });

  it("ignores rejected states and same CUIL when testing uniqueness", async () => {
    getDocs.mockResolvedValueOnce(
      buildSnapshot([
        { estado: "rechazada", telefono: "1140000000" },
        { estado: "pendiente", telefono: "1140000000", cuil: "20123456789" },
        { estado: "pendiente", telefono: "1140000000", cuil: "20999999999" },
      ])
    );

    await expect(
      isFieldUnique("telefono", "1140000000", {
        ignoreEstados: ["rechazada"],
        sameCuilValue: "20-12345678-9",
      })
    ).resolves.toBe(false);
  });

  it("treats permission errors in uniqueness checks as non-blocking", async () => {
    getDocs.mockRejectedValueOnce({ code: "permission-denied" });
    await expect(isFieldUnique("email", "demo@mail.com")).resolves.toBe(true);
  });

  it("calculates CUIL recency returning the latest timestamp", async () => {
    const today = Date.now();
    const oldDate = new Date(today - 40 * 24 * 60 * 60 * 1000);
    const recentDate = new Date(today - 5 * 24 * 60 * 60 * 1000);
    getDocs.mockResolvedValueOnce(
      buildSnapshot([
        { timestamp: { toDate: () => oldDate } },
        { timestamp: recentDate },
      ])
    );

    const result = await getCuilRecency("20-12345678-9", 30);
    expect(result.canRegister).toBe(false);
    expect(result.lastDate).toEqual(recentDate);
  });

  it("allows registration when no documents or old timestamps exist", async () => {
    const older = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    getDocs.mockResolvedValueOnce(buildSnapshot([{ fechaSolicitud: older.toISOString() }]));

    const result = await getCuilRecency("20123456789", 30);
    expect(result.canRegister).toBe(true);
    expect(result.lastDate).toEqual(older);
  });

  it("treats permission-denied recency queries as registrable", async () => {
    getDocs.mockRejectedValueOnce({ code: "permission-denied" });
    await expect(getCuilRecency("20123456789")).resolves.toEqual({
      canRegister: true,
      lastDate: null,
    });
  });

  it("delegates isCuilRegistrable to getCuilRecency", async () => {
    const recent = new Date();
    getDocs.mockResolvedValueOnce(buildSnapshot([{ timestamp: recent }]));
    const registrable = await isCuilRegistrable("20123456789", 30);
    expect(registrable).toBe(false);
  });

  it("saves rechazos with mapped evaluation data", async () => {
    addDoc.mockResolvedValueOnce({ id: "rechazo-1" });
    await saveRechazo({
      motivoRechazo: null,
      motivoRechazoCodigo: "bcra_mora_activa",
      cuil: "20-12345678-9",
    });
    expect(addDoc).toHaveBeenCalled();
    const payload = addDoc.mock.calls[0][1];
    expect(payload.estado).toBe("rechazada");
    expect(payload.resultadoEvaluacionCodigo).toBe(RESULTADOS_EVALUACION.MORA_ACTIVA.codigo);
  });

  it("omite guardar rechazos por menor de 30 años", async () => {
    await saveRechazo({
      motivoRechazo: "Rechazo por menor de 30 años.",
      motivoRechazoCodigo: "menor_21",
      cuil: "20-12345678-9",
    });

    expect(addDoc).toHaveBeenCalled();
    expect(addDoc.mock.calls[0][1]).toMatchObject({
      estado: "rechazada",
      tipoPrestamo: "personal",
    });
  });

  it("omite guardar rechazos por menor de 30 años aun sin codigo", async () => {
    await saveRechazo({
      motivoRechazo: "Rechazo por menor de 30 años.",
      motivoRechazoCodigo: "",
      resultadoEvaluacionCodigo: null,
      resultadoEvaluacionDescripcion: null,
      cuil: "20-12345678-9",
    });

    expect(addDoc).toHaveBeenCalled();
    expect(addDoc.mock.calls[0][1]).toMatchObject({
      estado: "rechazada",
      tipoPrestamo: "personal",
    });
  });

  it("saves solicitudes aceptadas normalizando campos", async () => {
    addDoc.mockResolvedValueOnce({ id: "aceptada-1" });
    const uniqueSpy = jest.spyOn(solicitudesModule, "isFieldUnique").mockResolvedValue(true);
    const applicationId = await saveAceptada({
      nombre: "Demo",
      apellido: "Test",
      cuil: "20-12345678-9",
      telefono: "(011) 4000-1234",
      email: " DEMO@MAIL.COM ",
      monto: 100000,
      cuotas: 12,
    });
    const payload = addDoc.mock.calls[0][1];
    expect(payload.telefono).toBe("01140001234");
    expect(payload.email).toBe("demo@mail.com");
    expect(payload.estado).toBe("aceptada");
    expect(applicationId).toBe("aceptada-1");
    uniqueSpy.mockRestore();
  });

  it("saves pending requests with BCRA verification flags", async () => {
    addDoc.mockResolvedValueOnce({ id: "pendiente-1" });
    const uniqueSpy = jest.spyOn(solicitudesModule, "isFieldUnique").mockResolvedValue(true);
    await savePendiente({
      nombre: "Demo",
      apellido: "Test",
      cuil: "20-12345678-9",
      telefono: "1140000000",
      email: "demo@mail.com",
      monto: 100000,
      cuotas: 10,
      bcraDeudaActualVerificada: true,
      bcraDeudaHistoricaVerificada: false,
      bcraNoVerificado: true,
    });
    const payload = addDoc.mock.calls[0][1];
    expect(payload.estado).toBe("pendiente");
    expect(payload.bcraDeudaActualVerificada).toBe(true);
    expect(payload.bcraDeudaHistoricaVerificada).toBe(false);
    expect(payload.bcraNoVerificado).toBe(true);
    expect(payload.telefono).toBe("1140000000");
    expect(payload.email).toBe("demo@mail.com");
    uniqueSpy.mockRestore();
  });

  it("permite repetir el CUIL de prueba aprobado sin omitir la unicidad de contacto", async () => {
    addDoc.mockResolvedValueOnce({ id: "aceptada-test-repetida" });
    getDocs
      .mockResolvedValueOnce(buildSnapshot([]))
      .mockResolvedValueOnce(buildSnapshot([]));

    await expect(
      saveAceptada({
        monto: 250000,
        cuotas: 3,
        nombre: "Cliente",
        apellido: "Prueba",
        cuil: "20-30394809-1",
        telefono: "1140000001",
        email: "prueba-repetida@mail.com",
      })
    ).resolves.toBe("aceptada-test-repetida");

    expect(getDocs).not.toHaveBeenCalled();
  });

  it("omite el limite del CUIL de prueba incluso si la solicitud queda pendiente", async () => {
    addDoc.mockResolvedValueOnce({ id: "pendiente-test-repetida" });
    getDocs
      .mockResolvedValueOnce(buildSnapshot([]))
      .mockResolvedValueOnce(buildSnapshot([]));

    await expect(
      savePendiente({
        monto: 250000,
        cuotas: 3,
        nombre: "Cliente",
        apellido: "Prueba",
        cuil: "20-30394809-1",
        telefono: "1140000002",
        email: "prueba-pendiente@mail.com",
      })
    ).resolves.toMatchObject({ id: "pendiente-test-repetida" });

    expect(getDocs).not.toHaveBeenCalled();
  });

  it("autentica anónimamente antes de invocar el backend", async () => {
    mockAuth.currentUser = null;
    addDoc.mockResolvedValueOnce({ id: "aceptada-retry" });
    signInAnonymously.mockImplementation(async () => {
      mockAuth.currentUser = { uid: "anon-user" };
      return { user: mockAuth.currentUser };
    });

    await expect(
      saveAceptada({
        monto: 250000,
        cuotas: 3,
        nombre: "Retry",
        apellido: "Flow",
        cuil: "20-12345678-9",
        telefono: "1140000000",
        email: "retry@mail.com",
      })
    ).resolves.toBeDefined();

    expect(signInAnonymously).toHaveBeenCalledTimes(1);
    expect(addDoc).toHaveBeenCalledTimes(1);
  });

  it("maps backend identity conflicts to blocked_contact", async () => {
    httpsCallable.mockReturnValueOnce(async () => {
      throw { details: { reason: "blocked_contact" } };
    });

    await expect(
      saveSolicitud({
        monto: 250000,
        cuotas: 3,
        telefono: "1140000000",
        email: "demo@mail.com",
      })
    ).rejects.toMatchObject({ code: "blocked_contact" });
    expect(addDoc).not.toHaveBeenCalled();
  });

  it("evita guardar solicitudes con CUIL ya existente", async () => {
    httpsCallable.mockReturnValueOnce(async () => {
      throw { details: { reason: "recent_cuil" } };
    });

    await expect(
      saveAceptada({
        monto: 250000,
        cuotas: 3,
        nombre: "Demo",
        apellido: "Test",
        cuil: "20-12345678-9",
        telefono: "1140000000",
        email: "demo@mail.com",
      })
    ).rejects.toMatchObject({ code: "duplicate_fields", fields: ["cuil"] });
    expect(addDoc).not.toHaveBeenCalled();
  });

  it("guarda rechazos aunque el CUIL tenga solicitudes históricas", async () => {
    getDocs.mockResolvedValueOnce(buildSnapshot([{ cuil: "20123456789", estado: "rechazada" }]));

    await expect(
      saveRechazo({
        motivoRechazo: "mora activa",
        motivoRechazoCodigo: "bcra_mora_activa",
        cuil: "20-12345678-9",
      })
    ).resolves.toBeDefined();
    expect(addDoc).toHaveBeenCalled();
  });
});

it.each([1, 2, -3, 3.5, 13, "3", null])("impide enviar %p cuotas", async (cuotas) => {
  await expect(saveSolicitud({ estado: "pendiente", monto: 250000, cuotas })).rejects.toThrow(/plazo/);
});
