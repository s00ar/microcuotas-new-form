const TYPES = ["nombre", "email", "telefono", "cuil"];
const TYPE_LABELS = { nombre: "Nombre", email: "Email", telefono: "Teléfono", cuil: "CUIL" };
const RELATED_LABELS = { nombre: "nombre", email: "email", telefono: "teléfono", cuil: "CUIL" };

const deriveConflictReason = (current, identifiers, priorIdentities) => {
  for (const prior of priorIdentities) {
    const sharedType = identifiers.find((item) =>
      (!prior.matchedId || prior.matchedId === item.id) &&
      prior.values[item.type] && prior.values[item.type] === current[item.type]
    )?.type;
    if (!sharedType) continue;
    const differentType = TYPES.find((type) =>
      prior.values[type] && current[type] && prior.values[type] !== current[type]
    );
    if (differentType) return `${TYPE_LABELS[sharedType]} asociado a otro ${RELATED_LABELS[differentType]}`;
  }
  return "Otro conflicto de identidad";
};

module.exports = { deriveConflictReason };
