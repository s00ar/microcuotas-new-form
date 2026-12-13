import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import BlockedContacts, { IDENTIFIER_TYPES, formatEventDate, getIdentifierTypeLabels, matchesSearch } from "../BlockedContacts";

const mockList = jest.fn();
const mockManage = jest.fn();

jest.mock("firebase/functions", () => ({
  httpsCallable: (_functions, name) => (name === "listBlockedContacts" ? mockList : mockManage),
}));
jest.mock("../../firebase", () => ({ functions: {} }));
jest.mock("../../components/Header-Loged", () => () => <div />);

describe("BlockedContacts", () => {
  beforeEach(() => {
    mockList.mockReset();
    mockManage.mockReset();
    window.confirm = jest.fn().mockReturnValue(true);
    mockList.mockResolvedValue({ data: [
      {
        id: "one",
        nombre: "Ana Pérez",
        email: "ana@example.com",
        telefono: "11223344",
        cuil: "20123456789",
        eventAt: 1760000000000,
        updatedAt: 1760000300000,
        reason: "Email asociado a otro CUIL",
        origin: "automatic",
        source: "report",
        active: true,
      },
      {
        id: "two",
        nombre: "Luis Gómez",
        email: "luis@example.com",
        telefono: "11998877",
        cuil: "20987654321",
        eventAt: null,
        updatedAt: null,
        reason: "Bloqueo manual",
        origin: "manual",
        source: "admin",
        active: false,
      },
    ] });
  });

  it("filters by identity fields and displays original and update dates, reason and source", async () => {
    render(<BlockedContacts />);
    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getByText("Email asociado a otro CUIL")).toBeInTheDocument();
    expect(screen.getByText(formatEventDate(1760000000000))).toBeInTheDocument();
    expect(screen.getByText(formatEventDate(1760000300000))).toBeInTheDocument();
    expect(screen.getByText("Automático desde Reportes")).toBeInTheDocument();
    expect(screen.getAllByText("Revocado")).toHaveLength(2);
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "gomez" } });
    expect(screen.getByText("Luis Gómez")).toBeInTheDocument();
    expect(screen.queryByText("Ana Pérez")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "20987654321" } });
    expect(screen.getByText("Luis Gómez")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "11998877" } });
    expect(screen.getByText("Luis Gómez")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "luis@example.com" } });
    expect(screen.getByText("Luis Gómez")).toBeInTheDocument();
  });

  it("uses Agregar bloqueo as the dropdown and lets the administrator select the identifier type", async () => {
    render(<BlockedContacts />);
    await screen.findByText("Ana Pérez");
    const dropdown = screen.getByText("Agregar bloqueo");
    fireEvent.click(dropdown);
    const typeSelect = screen.getByLabelText("Tipo de identificador a bloquear");
    expect(within(typeSelect).getAllByRole("option").map((option) => option.textContent))
      .toEqual(IDENTIFIER_TYPES.map((item) => item.label));

    fireEvent.change(typeSelect, { target: { value: "email" } });
    fireEvent.change(screen.getByLabelText("Correo electrónico", { selector: "input" }), {
      target: { value: "nuevo@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Motivo específico", { selector: "input" }), {
      target: { value: "Revisión manual por identidad" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar bloqueo" }));

    await waitFor(() => expect(mockManage).toHaveBeenCalledWith({
      action: "create",
      contact: { email: "nuevo@example.com", reason: "Revisión manual por identidad" },
    }));
  });

  it("revokes the block and preserves the audit record", async () => {
    render(<BlockedContacts />);
    await screen.findByText("Ana Pérez");
    fireEvent.click(screen.getAllByRole("button", { name: "Revocar bloqueo" })[0]);
    await waitFor(() => expect(mockManage).toHaveBeenCalledWith({ action: "revoke", id: "one" }));
  });

  it("shows all linked identifier types and searches without accents or letter case", () => {
    expect(getIdentifierTypeLabels({ nombre: "Ana", email: "ana@example.com", cuil: "20123456789" }))
      .toBe("CUIL, Nombre, Correo electrónico");
    expect(matchesSearch({ nombre: "Teléfono Pérez" }, "telefono perez")).toBe(true);
    expect(matchesSearch({ email: "ana@example.com" }, "ANA@EXAMPLE")).toBe(true);
    expect(matchesSearch({ cuil: "20123456789" }, "111")).toBe(false);
    expect(matchesSearch({ cuil: "20123456789" }, "20-12345678-9")).toBe(true);
    expect(matchesSearch({ telefono: "11223344" }, "+54 11 2233-44")).toBe(true);
  });
});
