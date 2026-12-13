import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import RequireAdmin, { AccessRole } from "../RequireAdmin";

const mockUseAuthState = jest.fn();
const mockGetUserRole = jest.fn();
const mockEnsureUserProfileDocument = jest.fn();

jest.mock("react-firebase-hooks/auth", () => ({
  useAuthState: (...args) => mockUseAuthState(...args),
}));

jest.mock("../../firebase", () => ({
  auth: {},
  ensureUserProfileDocument: (...args) => mockEnsureUserProfileDocument(...args),
  getUserRole: (...args) => mockGetUserRole(...args),
}));

const renderProtectedRoute = (allowedRoles = ["admin"]) => render(
  <MemoryRouter initialEntries={["/options"]}>
    <Routes>
      <Route path="/login" element={<p>Login requerido</p>} />
      <Route
        path="/options"
        element={<RequireAdmin allowedRoles={allowedRoles}><p>Opciones privadas</p></RequireAdmin>}
      />
    </Routes>
  </MemoryRouter>
);

beforeEach(() => {
  mockUseAuthState.mockReset();
  mockGetUserRole.mockReset();
  mockEnsureUserProfileDocument.mockReset();
  mockEnsureUserProfileDocument.mockResolvedValue({});
});

test("redirige al login cuando no hay una sesión autenticada", () => {
  mockUseAuthState.mockReturnValue([null, false]);
  renderProtectedRoute();
  expect(screen.getByText("Login requerido")).toBeInTheDocument();
  expect(screen.queryByText("Opciones privadas")).not.toBeInTheDocument();
});

test("permite acceder solamente a un usuario administrador", async () => {
  mockUseAuthState.mockReturnValue([{ uid: "admin-user" }, false]);
  mockGetUserRole.mockResolvedValue("admin");
  renderProtectedRoute();
  await waitFor(() => expect(screen.getByText("Opciones privadas")).toBeInTheDocument());
  expect(mockEnsureUserProfileDocument).toHaveBeenCalledWith({ uid: "admin-user" });
  expect(mockGetUserRole).toHaveBeenCalledWith("admin-user");
});

test("deniega el acceso a un usuario sin rol administrador", async () => {
  mockUseAuthState.mockReturnValue([{ uid: "report-user" }, false]);
  mockGetUserRole.mockResolvedValue("user");
  renderProtectedRoute();
  expect(screen.getByText("Cargando...")).toBeInTheDocument();
  expect(await screen.findByText("Login requerido")).toBeInTheDocument();
  expect(screen.queryByText("Opciones privadas")).not.toBeInTheDocument();
});

test("permite a los roles admin y report acceder a Reportes", async () => {
  mockUseAuthState.mockReturnValue([{ uid: "report-user" }, false]);
  mockGetUserRole.mockResolvedValue("report");
  renderProtectedRoute(["admin", "report"]);
  await waitFor(() => expect(screen.getByText("Opciones privadas")).toBeInTheDocument());
});

test("espera la autenticacion antes de consultar permisos", () => {
  mockUseAuthState.mockReturnValue([null, true]);
  renderProtectedRoute();
  expect(screen.getByText("Cargando...")).toBeInTheDocument();
  expect(mockEnsureUserProfileDocument).not.toHaveBeenCalled();
  expect(mockGetUserRole).not.toHaveBeenCalled();
});

test("deniega el acceso si falla la consulta del perfil", async () => {
  mockUseAuthState.mockReturnValue([{ uid: "demo-user" }, false]);
  mockEnsureUserProfileDocument.mockRejectedValue(new Error("offline"));
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    renderProtectedRoute();
    expect(await screen.findByText("Login requerido")).toBeInTheDocument();
    expect(mockGetUserRole).not.toHaveBeenCalled();
    expect(screen.queryByText("Opciones privadas")).not.toBeInTheDocument();
  } finally {
    error.mockRestore();
  }
});

test.each(["admin", "report"])("expone el rol validado %s al menú", async role => {
  mockUseAuthState.mockReturnValue([{ uid: "qa" }, false]);
  mockGetUserRole.mockResolvedValue(role);
  render(
    <MemoryRouter>
      <RequireAdmin allowedRoles={["admin", "report"]}>
        <AccessRole.Consumer>{value => <span>{value}</span>}</AccessRole.Consumer>
      </RequireAdmin>
    </MemoryRouter>
  );
  expect(await screen.findByText(role)).toBeInTheDocument();
});
