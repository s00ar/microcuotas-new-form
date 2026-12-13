// Legacy rollback disabled: the previous script deleted production records
// based only on migration marker fields and could not restore overwritten data.
// Restore through a separately reviewed recovery procedure from verified backups.
console.error(
  "Rollback bloqueado: este script legado elimina datos de producción. No se realizaron conexiones ni escrituras."
);
process.exitCode = 1;
