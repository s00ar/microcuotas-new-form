"""Local smoke tests for the Microcuotas archive. Uses synthetic records only."""
import unittest
from historial import SOURCES, protect, row, detail, select, masked, tk, ttk, viewer


def fixture(index=0, review=False):
    project = next(iter(SOURCES))
    route = "solicitudes" if review else "clientes"
    doc = {"name": f"projects/{project}/databases/(default)/documents/{route}/qa{index}",
           "createTime": "2025-08-21T00:00:00Z",
           "fields": {"nombre": {"stringValue": "Prueba Ámbar"},
                      "cuil": {"stringValue": "00-00000000-1"},
                      "telefono": {"stringValue": "1110001234"},
                      "mail": {"stringValue": "qa@example.invalid"},
                      "timestamp": {"timestampValue": "2020-02-01T10:17:00Z"},
                      "dniFrente": {"stringValue": "NO_MOSTRAR"}}}
    return row(doc)


class Historial(unittest.TestCase):
    def test_search(self):
        rows = [fixture()]
        for query in ("ambar", "QA0", "00-00000000-1", "111 000 1234", "qa@example.invalid"):
            self.assertEqual(select(rows, query), rows)
        self.assertEqual(select(rows, origin=2), [])
        self.assertEqual(select(rows, start="2020-02-01", end="2020-02-01"), rows)
        self.assertEqual(select(rows, end="2020-01-31"), [])
        with self.assertRaises(ValueError):
            select(rows, start="2022-01-01", end="2020-01-01")

    def test_review(self):
        r = fixture(review=True)
        self.assertEqual(r["day"], "2025-08-21")
        self.assertEqual(select([r], origin=3), [r])
        self.assertNotIn("NO_MOSTRAR", detail(r))
        self.assertNotIn(r["cuil"], masked(r["cuil"]))

    def test_seal(self):
        data = b"synthetic"
        encrypted = bytearray(protect(data))
        self.assertEqual(protect(bytes(encrypted), True), data)
        encrypted[-1] ^= 1
        with self.assertRaises(OSError):
            protect(bytes(encrypted), True)

    def test_ui(self):
        root = tk.Tk()
        root.withdraw()
        self.addCleanup(root.destroy)
        viewer(root, [fixture(i) for i in range(52)])
        root.update_idletasks()
        widgets = [w for frame in root.winfo_children() for w in frame.winfo_children()]
        buttons = {w.cget("text"): w for w in widgets if isinstance(w, ttk.Button)}
        grid = next(w for w in widgets if isinstance(w, ttk.Treeview))
        self.assertEqual(len(grid.get_children()), 50)
        buttons["Siguiente"].invoke()
        self.assertEqual(len(grid.get_children()), 2)
        buttons["Anterior"].invoke()
        entry = next(w for w in widgets if type(w) is ttk.Entry)
        entry.insert(0, "qa51")
        buttons["Buscar"].invoke()
        self.assertEqual(len(grid.get_children()), 1)
        grid.selection_set(grid.get_children()[0])
        buttons["Ver detalle"].invoke()
        win = next(w for w in root.winfo_children() if isinstance(w, tk.Toplevel))
        self.assertIn("qa51", next(w for w in win.winfo_children() if isinstance(w, tk.Text)).get("1.0", "end"))
        win.destroy()
        buttons["Limpiar"].invoke()
        self.assertEqual(len(grid.get_children()), 50)


if __name__ == "__main__":
    unittest.main()
