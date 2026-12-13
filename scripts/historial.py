"""Offline viewer for the 2026-12-13 Microcuotas archive. Windows + Python 3.12."""
import ctypes as ct
import gzip
import hashlib
import json
import os
import re
import sys
import unicodedata
from datetime import datetime, date
from pathlib import Path
import tkinter as tk
from tkinter import ttk, messagebox

BASE = Path(os.environ["LOCALAPPDATA"]) / "Microcuotas" / "Historial"
FILE = BASE / "Solicitudes-20261213.mc"
SOURCES = {
    "formulario-reactjs-f7217": ("5632d0514b83b7b4573223fc858b1a46a6ddfc4bbd5e5bd8cd338bf80f9cb00e", 14218, 1),
    "microcuotas-e86ba": ("87b84eb9f9bdb433fadbef9aa498f740f8b97a692260bb1c190f26aafb27631e", 42, 0)
}
CHOICES = ["Todos los registros", "Formulario", "Microcuotas", "Fecha por revisar"]
PAGE = 50


class Blob(ct.Structure):
    _fields_ = [("length", ct.c_uint32), ("data", ct.c_void_p)]


def protect(data, decrypt=False):
    """Use current-user DPAPI; never permit UI prompts or machine scope."""
    raw = ct.create_string_buffer(data)
    source, dest = Blob(len(data), ct.addressof(raw)), Blob()
    lib = ct.WinDLL("crypt32", use_last_error=True)
    fn = lib.CryptUnprotectData if decrypt else lib.CryptProtectData
    if not fn(ct.byref(source), None, None, None, None, 1, ct.byref(dest)):
        raise OSError("DPAPI")
    try:
        return ct.string_at(dest.data, dest.length)
    finally:
        ct.memset(dest.data, 0, dest.length)
        ct.windll.kernel32.LocalFree(ct.c_void_p(dest.data))


def check(ok):
    if not ok:
        raise ValueError("Archivo no válido")


def split_path(doc):
    prefix, route = doc["name"].split("/documents/")
    project = prefix.split("/")[1]
    check(prefix == "projects/" + project + "/databases/(default)" and project in SOURCES)
    return project, route


def extract(paths):
    check(len(paths) == len(SOURCES))
    lines = []
    for path, (project, (digest, _, _)) in zip(paths, SOURCES.items()):
        raw = Path(path).read_bytes()
        check(hashlib.sha256(raw).hexdigest() == digest)
        for line in gzip.decompress(raw).splitlines():
            doc = json.loads(line)
            source, route = split_path(doc)
            check(source == project)
            if re.fullmatch(r"(clientes|solicitudes)/[^/]+", route):
                lines.append(line)
    return b"\n".join(lines) + b"\n"


def field(doc, key):
    value = doc["fields"].get(key, {})
    for kind in ("stringValue", "integerValue", "doubleValue", "timestampValue"):
        if kind in value:
            return str(value[kind]).strip()
    return ""


def fold(value):
    return "".join(ch for ch in unicodedata.normalize("NFKD", value.casefold())
                   if not unicodedata.combining(ch))


def digits(value):
    return re.sub(r"\D", "", value)


def row(doc):
    project, route = split_path(doc)
    collection, uid = route.split("/")
    check(collection in ("clientes", "solicitudes") and uid)
    review = collection == "solicitudes"
    origin = 3 if review else 1 + list(SOURCES).index(project)
    stamp = doc["createTime"] if review else field(doc, "timestamp")
    day = datetime.fromisoformat(stamp).date().isoformat()
    name = field(doc, "nombreCompleto") or " ".join(
        field(doc, k) for k in ("nombre", "apellido")).strip()
    mail = field(doc, "email") or field(doc, "mail")
    return dict(doc=doc, uid=uid, origin=origin, day=day, name=name,
                cuil=digits(field(doc, "cuil")), phone=digits(field(doc, "telefono")),
                search=fold(" ".join((name, mail, route, field(doc, "estado")))))


def read(data):
    rows = [row(json.loads(line)) for line in data.splitlines()]
    check(len({r["doc"]["name"] for r in rows}) == len(rows))
    for project, (_, count, extra) in SOURCES.items():
        subset = [r for r in rows if split_path(r["doc"])[0] == project]
        check(len(subset) == count + extra and sum(r["origin"] == 3 for r in subset) == extra)
    return sorted(rows, key=lambda r: r["day"], reverse=True)


def load():
    return gzip.decompress(protect(FILE.read_bytes(), True))


def build(paths):
    original = extract(paths)
    read(original)
    sealed = protect(gzip.compress(original, mtime=0))
    check(gzip.decompress(protect(sealed, True)) == original)
    with FILE.open("xb") as out:
        out.write(sealed)
    check(load() == original)


def select(rows, query="", origin=0, start="", end=""):
    for day in (start, end):
        if day and date.fromisoformat(day).isoformat() != day:
            raise ValueError
    if start and end and start > end:
        raise ValueError
    text = fold(query.strip())
    number = digits(text) if re.fullmatch(r"[0-9+(). -]+", text) else ""
    return [r for r in rows if (not origin or origin == r["origin"])
            and start <= r["day"] <= (end or "9999-12-31")
            and (text in r["search"] or (number and (number in r["cuil"] or number in r["phone"])))]


def masked(text):
    return "•••• " + text[-4:] if len(text) > 4 else "—"


def detail(r):
    doc = r["doc"]
    project, path = split_path(doc)
    info = [("Proyecto", project), ("Documento", path), ("Creación UTC", doc.get("createTime")),
            ("Última edición UTC", doc.get("updateTime")), ("Titular", r["name"])]
    for key, label in [("timestamp", "Fecha registrada"), ("fechaSolicitud", "Fecha declarada"),
                       ("cuil", "CUIL"), ("telefono", "Teléfono"), ("email", "Correo"),
                       ("mail", "Correo histórico"), ("monto", "Monto"), ("cuotas", "Cuotas"),
                       ("estado", "Estado original"), ("origen", "Origen"),
                       ("motivoRechazo", "Motivo"), ("motivoRechazoCodigo", "Código")]:
        if field(doc, key):
            info.append((label, field(doc, key)))
    return "\n\n".join(f"{key}    {val}" for key, val in info if val)


def viewer(root, rows):
    root.title("Microcuotas · Archivo histórico")
    root.geometry("1050x690")
    root.minsize(890, 560)
    root.configure(bg="#f1f5f9")
    style = ttk.Style(root)
    style.theme_use("clam")
    style.configure("Treeview", rowheight=32, background="white", font=("Segoe UI", 10))
    style.configure("Treeview.Heading", padding=8, font=("Segoe UI", 10, "bold"))
    style.configure("TButton", padding=(12, 7), font=("Segoe UI", 10))
    style.configure("Go.TButton", foreground="white", background="#1266a4")
    style.map("Go.TButton", background=[("active", "#174b78")])
    top = tk.Frame(root, bg="#102f4c", padx=24, pady=14)
    top.pack(fill="x")
    tk.Label(top, text="Microcuotas    /    Solicitudes históricas", font=("Segoe UI", 17, "bold"),
             fg="white", bg="#102f4c").pack(side="left")
    tk.Label(top, text="SOLO LECTURA    ·    13 DIC 2026", fg="#a6e5ea", bg="#102f4c",
             font=("Segoe UI", 10, "bold")).pack(side="right")
    controls = tk.Frame(root, bg="#f1f5f9")
    controls.pack(fill="x", padx=20, pady=16)
    controls.columnconfigure(0, weight=1)
    query = ttk.Entry(controls, width=30)
    category = ttk.Combobox(controls, state="readonly", values=CHOICES, width=20)
    category.current(0)
    start, end = [ttk.Entry(controls, width=13) for _ in range(2)]
    for i, (w, label) in enumerate([(query, "Nombre, CUIL, teléfono, correo o ID"),
                                     (category, "Grupo"), (start, "Desde · AAAA-MM-DD"),
                                     (end, "Hasta · AAAA-MM-DD")]):
        tk.Label(controls, text=label, bg="#f1f5f9", fg="#243c55").grid(row=0, column=i, sticky="w")
        w.grid(row=1, column=i, sticky="ew", padx=(0, 9), ipady=5)
    footer = tk.Frame(root, bg="#f1f5f9")
    footer.pack(side="bottom", fill="x", padx=20, pady=14)
    status = tk.Label(footer, bg="#f1f5f9", fg="#243c55", font=("Segoe UI", 10))
    status.pack(side="left")
    frame = tk.Frame(root)
    frame.pack(fill="both", expand=True, padx=20)
    grid = ttk.Treeview(frame, columns=("day", "group", "person", "cuil", "state"),
                        show="headings", selectmode="browse")
    for col, title, size in zip(grid["columns"], ("Fecha UTC", "Grupo", "Titular", "CUIL", "Estado original"),
                                (120, 165, 250, 118, 195)):
        grid.heading(col, text=title, anchor="w")
        grid.column(col, width=size)
    scroll = ttk.Scrollbar(frame, command=grid.yview)
    scroll.pack(side="right", fill="y")
    grid.configure(yscrollcommand=scroll.set)
    grid.pack(fill="both", expand=True)
    grid.tag_configure("even", background="#f3f8fc")
    grid.tag_configure("review", background="#fff2ce")
    subset, offset = [], 0

    def show(delta=0):
        nonlocal offset
        offset = max(0, offset + delta)
        grid.delete(*grid.get_children())
        for i, r in enumerate(subset[offset:offset+PAGE], offset):
            initials = " ".join(w[0]+"." for w in r["name"].split()[:4])
            tag = "review" if r["origin"] == 3 else ("even" if i % 2 == 0 else "odd")
            grid.insert("", "end", iid=str(i), tags=(tag,), values=(r["day"], CHOICES[r["origin"]],
                        initials, masked(r["cuil"]), field(r["doc"], "estado") or "Sin registrar"))
        grid.yview_moveto(0)
        status.config(text=f"{offset+1 if subset else 0} – {min(offset+PAGE,len(subset))} de {len(subset)} registros")
        prev.config(state="normal" if offset else "disabled")
        nxt.config(state="normal" if offset+PAGE<len(subset) else "disabled")

    def search(event=None):
        nonlocal subset, offset
        try:
            subset = select(rows, query.get(), category.current(), start.get().strip(), end.get().strip())
        except ValueError:
            messagebox.showwarning("Fechas", "Revise el rango de fechas. Use AAAA-MM-DD.", parent=root)
            return
        offset = 0
        show()

    def reset():
        for w in (query, start, end):
            w.delete(0, "end")
        category.current(0)
        search()

    def open_one(event=None):
        if not grid.selection():
            return
        r = subset[int(grid.selection()[0])]
        win = tk.Toplevel(root)
        win.title("Solicitud histórica · Solo lectura")
        win.geometry("670x560")
        win.transient(root)
        win.grab_set()
        if r["origin"] == 3:
            tk.Label(win, text="Fechas inconsistentes. Se ordenó por creación del documento.",
                     bg="#fff2ce", pady=12).pack(fill="x")
        ttk.Button(win, text="Cerrar", command=win.destroy).pack(side="bottom", pady=8)
        text = tk.Text(win, wrap="word", padx=20, pady=14, font=("Segoe UI", 11))
        bar = ttk.Scrollbar(win, command=text.yview)
        bar.pack(side="right", fill="y")
        text.configure(yscrollcommand=bar.set)
        text.pack(fill="both", expand=True)
        text.insert("1.0", detail(r))
        text.configure(state="disabled")
        win.bind("<Escape>", lambda e: win.destroy())

    ttk.Button(controls, text="Buscar", command=search, style="Go.TButton").grid(row=1, column=4)
    ttk.Button(controls, text="Limpiar", command=reset).grid(row=1, column=5, padx=5)
    prev = ttk.Button(footer, text="Anterior", command=lambda: show(-PAGE))
    nxt = ttk.Button(footer, text="Siguiente", command=lambda: show(PAGE))
    for button in (ttk.Button(footer, text="Ver detalle", command=open_one, style="Go.TButton"), nxt, prev):
        button.pack(side="right", padx=4)
    grid.bind("<Double-1>", open_one)
    grid.bind("<Return>", open_one)
    controls.bind_all("<Return>", lambda e: search() if e.widget in (query, start, end, category) else None)
    root.bind("<Control-f>", lambda e: query.focus_set())
    search()
    query.focus_set()


def main():
    if len(sys.argv) > 1:
        if sys.argv[1] == "--build":
            build(sys.argv[2:])
        elif sys.argv[1] == "--verify":
            check(load() == extract(sys.argv[2:]))
        else:
            raise ValueError
        rows = read(load())
        print("Verified", len(rows), [len(select(rows, origin=i)) for i in (1, 2, 3)])
        return
    root = tk.Tk()
    root.withdraw()
    try:
        viewer(root, read(load()))
    except Exception:
        messagebox.showerror("Microcuotas", "No se pudo abrir la copia. Verifique el archivo y la cuenta de Windows.")
        root.destroy()
        return
    root.deiconify()
    root.mainloop()


if __name__ == "__main__":
    main()
