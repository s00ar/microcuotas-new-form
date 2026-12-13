// Legacy migration disabled: the previous script overwrote production records
// without comparing timestamps, tombstones, or related identity indexes.
// Use a reviewed, read-only migration simulation and an explicit allowlist
// before implementing any future migration writes.
console.error(
  "Migración bloqueada: este script legado puede sobrescribir datos de producción. No se realizaron conexiones ni escrituras."
);
process.exitCode = 1;
