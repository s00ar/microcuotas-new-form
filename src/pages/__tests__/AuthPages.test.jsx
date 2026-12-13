import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import Login from "../Login";
import Register from "../Register";
import Reset from "../Reset";

const mockNavigate = jest.fn();
const mockUseAuthState = jest.fn();
const mockLogInWithEmailAndPassword = jest.fn();
const mockRegisterWithEmailAndPassword = jest.fn(() => Promise.resolve());
const mockSendPasswordResetEmail = jest.fn(() => Promise.resolve());
const mockFetchContactsData = jest.fn(() => Promise.resolve([]));
const mockGetDocs = jest.fn();
const mockOnSnapshot = jest.fn();

jest.mock("react-router-dom", () => {
  const actual = jest.requireActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

jest.mock("react-firebase-hooks/auth", () => ({
  useAuthState: (...args) => mockUseAuthState(...args),
}));

jest.mock("../../firebase", () => ({
  auth: { signOut: jest.fn() },
  db: {},
  logInWithEmailAndPassword: (...args) => Promise.resolve(mockLogInWithEmailAndPassword(...args)),
  registerWithEmailAndPassword: (...args) =>
    Promise.resolve(mockRegisterWithEmailAndPassword(...args)),
  sendPasswordResetEmail: (...args) => mockSendPasswordResetEmail(...args),
  fetchContactsData: (...args) => Promise.resolve(mockFetchContactsData(...args)),
}));

jest.mock("firebase/firestore", () => ({
  collection: jest.fn(() => ({})),
  orderBy: jest.fn(() => ({})),
  query: jest.fn(() => ({})),
  where: jest.fn(() => ({})),
  getDocs: (...args) => mockGetDocs(...args),
  onSnapshot: (...args) => mockOnSnapshot(...args),
}));

describe("Auth related pages", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSendPasswordResetEmail.mockResolvedValue(undefined);
    mockUseAuthState.mockReturnValue([null, false]);
  });

  const renderWithRouter = (ui) =>
    render(<MemoryRouter initialEntries={["/"]}>{ui}</MemoryRouter>);

  it("redirects to the report when Login already has an authenticated user", async () => {
    mockUseAuthState.mockReturnValue([{ uid: "demo" }, false]);

    renderWithRouter(<Login />);

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/report", { replace: true }));
  });

  it.each([{ isAnonymous: true }, { isAnonymous: false }])("keeps login accessible after denial %#", flags => {
    mockUseAuthState.mockReturnValue([{ uid: "visitor", ...flags }, false]);
    render(<MemoryRouter initialEntries={[{ pathname: "/login", state: { deniedUid: flags.isAnonymous ? undefined : "visitor" } }]}>
      <Login />
    </MemoryRouter>);
    expect(screen.getByPlaceholderText(/Correo/i)).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("allows logging in by calling the firebase helper", async () => {
    renderWithRouter(<Login />);

    await userEvent.type(screen.getByPlaceholderText(/Correo electrónico/i), "demo@mail.com");
    await userEvent.type(screen.getByPlaceholderText(/Contraseña/i), "Secret123!");
    await userEvent.click(screen.getByRole("button", { name: /Ingresar/i }));

    expect(mockLogInWithEmailAndPassword).toHaveBeenCalledWith("demo@mail.com", "Secret123!");
  });

  it("sends the reset email with the provided address", async () => {
    renderWithRouter(<Reset />);

    await userEvent.type(screen.getByPlaceholderText(/Correo electrónico/i), "reset@mail.com");
    await userEvent.click(
      screen.getByRole("button", { name: /Enviar correo de restablecimiento/i })
    );

    expect(mockSendPasswordResetEmail).toHaveBeenCalledWith(
      expect.anything(),
      "reset@mail.com"
    );
    expect(await screen.findByRole("status")).toHaveTextContent(/recibirá un enlace/i);
  });

  it("does not submit an empty reset address", async () => {
    renderWithRouter(<Reset />);

    await userEvent.click(
      screen.getByRole("button", { name: /Enviar correo de restablecimiento/i })
    );

    expect(mockSendPasswordResetEmail).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/Ingrese su correo/i);
  });

  it("shows a useful error when Firebase rejects the reset request", async () => {
    mockSendPasswordResetEmail.mockRejectedValueOnce({ code: "auth/too-many-requests" });
    renderWithRouter(<Reset />);

    await userEvent.type(screen.getByPlaceholderText(/Correo electrónico/i), "reset@mail.com");
    await userEvent.click(
      screen.getByRole("button", { name: /Enviar correo de restablecimiento/i })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/No pudimos enviar el correo/i);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("prevents duplicate reset submissions while Firebase is responding", async () => {
    let resolveReset;
    mockSendPasswordResetEmail.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveReset = resolve;
      })
    );
    renderWithRouter(<Reset />);

    await userEvent.type(screen.getByPlaceholderText(/Correo electrónico/i), "reset@mail.com");
    await userEvent.click(
      screen.getByRole("button", { name: /Enviar correo de restablecimiento/i })
    );

    expect(screen.getByRole("button", { name: /Enviando/i })).toBeDisabled();
    expect(mockSendPasswordResetEmail).toHaveBeenCalledTimes(1);

    resolveReset();
    expect(await screen.findByRole("status")).toHaveTextContent(/recibirá un enlace/i);
  });

  it("creates users only when the password policy is satisfied", async () => {
    mockUseAuthState.mockReturnValue([{ uid: "admin" }, false]);
    mockGetDocs.mockResolvedValue({
      forEach: (cb) => cb({ data: () => ({ role: "admin" }) }),
    });

    renderWithRouter(<Register />);

    await userEvent.type(screen.getByPlaceholderText(/Nombre completo/i), "Administrador Demo");
    await userEvent.type(screen.getByPlaceholderText(/Correo electrónico/i), "admin@mail.com");
    await userEvent.selectOptions(screen.getByRole("combobox"), ["admin"]);
    await userEvent.type(screen.getByPlaceholderText(/Contrase/i), "Clave123!");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Crear usuario/i })).not.toBeDisabled()
    );

    await userEvent.click(screen.getByRole("button", { name: /Crear usuario/i }));

    expect(mockRegisterWithEmailAndPassword).toHaveBeenCalledWith(
      "Administrador Demo",
      "admin@mail.com",
      "Clave123!",
      "admin"
    );
  });
});
