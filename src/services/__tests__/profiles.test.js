import { ensureUserProfileDocument } from "../../firebase";
import { doc, getDoc, getDocs, setDoc } from "firebase/firestore";

jest.mock("firebase/app", () => ({ initializeApp: jest.fn(() => ({})) }));
jest.mock("firebase/auth", () => ({ getAuth: jest.fn(() => ({})) }));
jest.mock("firebase/storage", () => ({ getStorage: jest.fn(() => ({})) }));
jest.mock("firebase/functions", () => ({ getFunctions: jest.fn(() => ({})) }));
jest.mock("firebase/firestore", () => ({
  initializeFirestore: jest.fn(() => ({})),
  doc: jest.fn((db, collection, id) => ({ collection, id })),
  getDoc: jest.fn(), getDocs: jest.fn(), setDoc: jest.fn(),
  query: jest.fn(), collection: jest.fn(), where: jest.fn(), limit: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  doc.mockImplementation((db, collection, id) => ({ collection, id }));
  setDoc.mockResolvedValue();
});

test.each(["admin", "report", "user"])("no escribe ni altera el perfil canonico existente %s", async (role) => {
  const profile = { uid: "existing", role, name: "Original", extra: "conservar" };
  getDoc.mockResolvedValue({ id: "existing", exists: () => true, data: () => profile });
  expect(await ensureUserProfileDocument({ uid: "existing" })).toEqual({ id: "existing", ...profile });
  expect(getDocs).not.toHaveBeenCalled();
  expect(setDoc).not.toHaveBeenCalled();
});

test.each(["admin", "report", "user"])("migra el rol legacy %s con referencia verificable sin escribir la fuente", async (role) => {
  getDoc.mockResolvedValue({ exists: () => false });
  getDocs.mockResolvedValue({ docs: [{ id: "old-id", data: () => ({ uid: "existing", role, name: "Original" }) }] });
  const profile = await ensureUserProfileDocument({ uid: "existing" });
  expect(profile).toMatchObject({ uid: "existing", role, name: "Original", legacyProfileId: "old-id" });
  expect(setDoc).toHaveBeenCalledTimes(1);
  expect(setDoc).toHaveBeenCalledWith({ collection: "users", id: "existing" }, profile, { merge: true });
});

test("crea un perfil nuevo sin privilegios ni referencia legacy", async () => {
  getDoc.mockResolvedValue({ exists: () => false });
  getDocs.mockResolvedValue({ docs: [] });
  const profile = await ensureUserProfileDocument({ uid: "new-user", email: "demo@example.com" });
  expect(profile.role).toBe("user");
  expect(profile).not.toHaveProperty("legacyProfileId");
});
