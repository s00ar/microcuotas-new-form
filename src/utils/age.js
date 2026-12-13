const MIN_ALLOWED_AGE = 30;
const MAX_ALLOWED_AGE = 70;
const TIME_ZONE = "America/Argentina/Buenos_Aires";

const parseDateOnly = (value) => {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (
    date.getUTCFullYear() !== parts.year ||
    date.getUTCMonth() + 1 !== parts.month ||
    date.getUTCDate() !== parts.day
  ) return null;
  return parts;
};

const getReferenceParts = (referenceDate) => {
  if (typeof referenceDate === "string") return parseDateOnly(referenceDate);
  if (!(referenceDate instanceof Date) || Number.isNaN(referenceDate.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(referenceDate).reduce((result, part) => {
    if (part.type !== "literal") result[part.type] = Number(part.value);
    return result;
  }, {});
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
  };
};

export const calculateAge = (birthDate, referenceDate = new Date()) => {
  const birth = parseDateOnly(birthDate);
  const today = getReferenceParts(referenceDate);
  if (!birth || !today) return null;
  let age = today.year - birth.year;
  if (today.month < birth.month || (today.month === birth.month && today.day < birth.day)) age -= 1;
  return age;
};

export const isAgeAllowed = (birthDate, referenceDate = new Date()) => {
  const age = calculateAge(birthDate, referenceDate);
  return { age, allowed: age !== null && age >= MIN_ALLOWED_AGE && age <= MAX_ALLOWED_AGE };
};

export const ageBounds = Object.freeze({ min: MIN_ALLOWED_AGE, max: MAX_ALLOWED_AGE });
