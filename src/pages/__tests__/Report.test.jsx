import React from "react";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Report from "../Report";
import { GlobalLoadingProvider } from "../../components/GlobalLoadingProvider";

const mockFetchContactsData = jest.fn();
const mockEnsureUserProfileDocument = jest.fn();
const mockUseAuthState = jest.fn();
const mockUpdateDoc = jest.fn();
const mockDoc = jest.fn();
const mockBlockSolicitudes = jest.fn();

jest.mock("../../firebase", () => ({
  auth: {},
  db: {},
  functions: {},
  fetchContactsData: (...args) => mockFetchContactsData(...args),
  ensureUserProfileDocument: (...args) => mockEnsureUserProfileDocument(...args),
  logout: jest.fn(),
}));

jest.mock("react-firebase-hooks/auth", () => ({
  useAuthState: (...args) => mockUseAuthState(...args),
}));

jest.mock("firebase/firestore", () => ({
  doc: (...args) => mockDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
}));

jest.mock("firebase/functions", () => ({
  httpsCallable: (_functions, name) => name === "blockSolicitudesFromReport" ? mockBlockSolicitudes : jest.fn(),
}));

const buildRows = (count) =>
  Array.from({ length: count }, (_, index) => ({
    id: `doc-${index + 1}`,
    cuil: `20${index.toString().padStart(9, "0")}`,
    nombre: `Persona ${index + 1}`,
    apellido: `Apellido ${index + 1}`,
    telefono: `1140000${index.toString().padStart(3, "0")}`,
    timestamp: { seconds: 1700000000 + index, nanoseconds: 0 },
    estado: index % 2 === 0 ? "aceptada" : "rechazada",
    motivoRechazo: index % 2 === 0 ? null : "Falta de documentación",
    resultadoEvaluacionDescripcion: index % 2 === 0 ? "Procesamiento satisfactorio" : null,
  }));

const renderReport = () =>
  render(
    <GlobalLoadingProvider>
      <MemoryRouter>
        <Report />
      </MemoryRouter>
    </GlobalLoadingProvider>
  );

describe("Report page", () => {
  beforeEach(() => {
    jest.useRealTimers();
    mockUseAuthState.mockReturnValue([{ uid: "demo-user" }, false]);
    mockFetchContactsData.mockResolvedValue({ rows: buildRows(12), lastDoc: null });
    mockBlockSolicitudes.mockResolvedValue({ data: { results: [] } });
    mockEnsureUserProfileDocument.mockResolvedValue({ uid: "demo-user", role: "report" });
    mockDoc.mockImplementation((...args) => ({ _args: args }));
    mockUpdateDoc.mockResolvedValue();
    window.prompt = jest.fn().mockReturnValue("Inconsistencia confirmada por el equipo");
    window.confirm = jest.fn().mockReturnValue(true);
    window.alert = jest.fn();
    localStorage.clear();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("discards only the old report cache and does not persist rows", async () => {
    localStorage.setItem("reportCache_v1:none:none", JSON.stringify({ rows: buildRows(2) }));
    localStorage.setItem("keep", "value");
    renderReport();
    await screen.findByRole("cell", { name: "Persona 1" });
    expect(localStorage.getItem("reportCache_v1:none:none")).toBeNull();
    expect(localStorage.getItem("keep")).toBe("value");
  });

  it("fetches data and updates pagination when the page size changes", async () => {
    renderReport();

    await waitFor(() => expect(mockFetchContactsData).toHaveBeenCalled());

    const table = await screen.findByRole("table");
    await within(table).findByRole("cell", { name: "Persona 1" });
    const dataRows = within(table)
      .getAllByRole("row")
      .filter((row) => row.querySelectorAll("td").length > 0);
    expect(dataRows).toHaveLength(12);
    expect(screen.getByText(/Pagina 1 de 1/)).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText(/Elementos por página/i), "10");

    await waitFor(() => expect(screen.getByText(/Pagina 1 de 2/)).toBeInTheDocument());
    const paginatedRows = within(table)
      .getAllByRole("row")
      .filter((row) => row.querySelectorAll("td").length > 0);
    expect(paginatedRows).toHaveLength(10);
  });

  it("shows and hides the global spinner around initial fetch", async () => {
    jest.useFakeTimers();
    let resolveFetch;

    mockFetchContactsData.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );

    renderReport();

    await act(async () => {
      jest.advanceTimersByTime(450);
    });
    expect(await screen.findByRole("status")).toBeInTheDocument();

    act(() => {
      resolveFetch({ rows: buildRows(1), lastDoc: null });
    });

    const table = await screen.findByRole("table");
    await within(table).findByRole("cell", { name: "Persona 1" });
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());

    jest.useRealTimers();
  });

  it("blocks a solicitud from the report and keeps the original row visible", async () => {
    mockFetchContactsData.mockResolvedValue({ rows: buildRows(1), lastDoc: null });
    mockBlockSolicitudes.mockResolvedValue({ data: { results: [
      { solicitudId: "doc-1", blockedContactId: "report_doc-1", status: "blocked" },
    ] } });
    renderReport();

    const table = await screen.findByRole("table");
    const personaCell = await within(table).findByRole("cell", { name: "Persona 1" });
    const row = personaCell.closest("tr");
    await userEvent.click(within(row).getByRole("button", { name: "Bloquear" }));

    await waitFor(() => expect(mockBlockSolicitudes).toHaveBeenCalledWith({
      solicitudIds: ["doc-1"],
      reason: "Inconsistencia confirmada por el equipo",
    }));
    expect(await within(row).findByRole("button", { name: "Bloqueada" })).toBeDisabled();
    expect(within(table).getByRole("cell", { name: "Persona 1" })).toBeInTheDocument();
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it("allows editing a pending solicitud to Preaprobada", async () => {
    mockFetchContactsData.mockResolvedValue({
      rows: [
        {
          id: "doc-1",
          cuil: "20303948092",
          nombre: "Persona 1",
          apellido: "Apellido 1",
          telefono: "1140000001",
          timestamp: { seconds: 1700000000, nanoseconds: 0 },
          estado: "pendiente",
        },
      ],
      lastDoc: null,
    });

    renderReport();

    const table = await screen.findByRole("table");
    const personaCell = await within(table).findByRole("cell", { name: "Persona 1" });
    const row = personaCell.closest("tr");
    expect(row).not.toBeNull();

    const estadoCell = within(row).getByText("Pendiente").closest("td");
    expect(estadoCell).not.toBeNull();

    await userEvent.click(estadoCell);
    const select = within(row).getByRole("combobox");
    await userEvent.selectOptions(select, "aceptada");

    await waitFor(() =>
      expect(mockUpdateDoc).toHaveBeenCalledWith(expect.any(Object), { estado: "aceptada" })
    );
  });

  it("allows editing 'Pendiente (deuda verificada)' to Rechazada", async () => {
    mockFetchContactsData.mockResolvedValue({
      rows: [
        {
          id: "doc-1",
          cuil: "20000000002",
          nombre: "Persona 1",
          apellido: "Apellido 1",
          telefono: "1140000002",
          timestamp: { seconds: 1700000000, nanoseconds: 0 },
          estado: "pendiente",
          bcraDeudaActualVerificada: true,
        },
      ],
      lastDoc: null,
    });

    renderReport();

    const table = await screen.findByRole("table");
    const personaCell = await within(table).findByRole("cell", { name: "Persona 1" });
    const row = personaCell.closest("tr");
    expect(row).not.toBeNull();

    const estadoCell = within(row).getByText(/Pendiente \(deuda verificada\)/i).closest("td");
    expect(estadoCell).not.toBeNull();

    await userEvent.click(estadoCell);
    const select = within(row).getByRole("combobox");
    await userEvent.selectOptions(select, "rechazada");

    await waitFor(() =>
      expect(mockUpdateDoc).toHaveBeenCalledWith(expect.any(Object), { estado: "rechazada" })
    );
  });

  it("shows a clear error when Firestore denies permissions", async () => {
    mockUpdateDoc.mockRejectedValue({ code: "permission-denied", message: "Missing or insufficient permissions" });
    mockFetchContactsData.mockResolvedValue({
      rows: [
        {
          id: "doc-1",
          cuil: "20000000003",
          nombre: "Persona 1",
          apellido: "Apellido 1",
          telefono: "1140000003",
          timestamp: { seconds: 1700000000, nanoseconds: 0 },
          estado: "pendiente",
        },
      ],
      lastDoc: null,
    });

    renderReport();

    const table = await screen.findByRole("table");
    const personaCell = await within(table).findByRole("cell", { name: "Persona 1" });
    const row = personaCell.closest("tr");
    expect(row).not.toBeNull();

    const estadoCell = within(row).getByText("Pendiente").closest("td");
    expect(estadoCell).not.toBeNull();

    await userEvent.click(estadoCell);
    const select = within(row).getByRole("combobox");
    await userEvent.selectOptions(select, "aceptada");

    await waitFor(() => expect(window.alert).toHaveBeenCalled());
    expect(String(window.alert.mock.calls[0][0] || "")).toMatch(/permission-denied/i);
  });

  it("shows solicitudes even if both external BCRA checks are down", async () => {
    const previousEnv = process.env.NODE_ENV;
    const previousFetch = global.fetch;
    process.env.NODE_ENV = "development";
    global.fetch = jest.fn().mockRejectedValue(new Error("bcra-down"));

    try {
      renderReport();
      await waitFor(() => expect(mockFetchContactsData).toHaveBeenCalled());

      const table = await screen.findByRole("table");
      await within(table).findByRole("cell", { name: "Persona 1" });
    } finally {
      process.env.NODE_ENV = previousEnv;
      global.fetch = previousFetch;
    }
  });
});
