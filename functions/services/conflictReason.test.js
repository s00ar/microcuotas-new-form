const test = require("node:test");
const assert = require("node:assert/strict");
const { deriveConflictReason } = require("./conflictReason");

test("describes the conflicting identity pair from the shared identifier", () => {
  assert.equal(deriveConflictReason(
    { nombre: "ana perez", email: "ana@new.test", telefono: "11223344", cuil: "20123456789" },
    [{ id: "telefono_match", type: "telefono" }],
    [{ matchedId: "telefono_match", values: { nombre: "luis gomez", email: "ana@new.test", telefono: "11223344", cuil: "20123456789" } }]
  ), "Teléfono asociado a otro nombre");

  assert.equal(deriveConflictReason(
    { nombre: "ana perez", email: "ana@new.test", telefono: "11223344", cuil: "20123456789" },
    [{ id: "email_match", type: "email" }],
    [{ matchedId: "email_match", values: { nombre: "ana perez", email: "ana@new.test", telefono: "11223344", cuil: "20987654321" } }]
  ), "Email asociado a otro CUIL");

  assert.equal(deriveConflictReason(
    { nombre: "ana perez", email: "ana@new.test", telefono: "11223344", cuil: "20123456789" },
    [{ id: "cuil_match", type: "cuil" }],
    [{ matchedId: "cuil_match", values: { nombre: "ana perez", email: "ana@old.test", telefono: "11223344", cuil: "20123456789" } }]
  ), "CUIL asociado a otro email");
});

test("uses a safe generic detail when no linked field differs", () => {
  assert.equal(deriveConflictReason(
    { email: "ana@example.com" },
    [{ id: "email_match", type: "email" }],
    [{ matchedId: "email_match", values: { email: "ana@example.com" } }]
  ), "Otro conflicto de identidad");
});
