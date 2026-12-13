"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateAge, isAgeAllowed } = require("./age");

test("enforces the inclusive 30 to 70 year range", () => {
  const referenceDate = "2026-12-12";
  const birthForAge = (age) => `${Number(referenceDate.slice(0, 4)) - age}-${referenceDate.slice(5)}`;
  for (const [age, allowed] of [[29, false], [30, true], [31, true], [69, true], [70, true], [71, false]]) {
    assert.deepEqual(isAgeAllowed(birthForAge(age), referenceDate), { age, allowed });
  }
});

test("checks birthdays on the exact calendar day", () => {
  assert.equal(calculateAge("1996-12-13", "2026-12-12"), 29);
  assert.equal(calculateAge("1996-12-12", "2026-12-12"), 30);
});

test("uses the Buenos Aires calendar date for timestamp references", () => {
  assert.equal(calculateAge("1996-12-13", new Date("2026-12-13T01:00:00.000Z")), 29);
});

test("treats a February 29 birthday as reaching the next age on March 1 in non-leap years", () => {
  assert.equal(calculateAge("1996-02-29", "2026-02-28"), 29);
  assert.equal(calculateAge("1996-02-29", "2026-03-01"), 30);
});

test("rejects malformed, impossible and future dates", () => {
  assert.equal(isAgeAllowed("2000-02-30", "2026-12-12").allowed, false);
  assert.equal(isAgeAllowed("2027-01-01", "2026-12-12").allowed, false);
});
