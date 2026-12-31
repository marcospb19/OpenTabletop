import assert from "node:assert/strict";
import { test } from "node:test";
import { tidyCode } from "./seats.ts";

test("a code is read however it's typed", () => {
  for (const typed of ["BIKI-DOZO", "biki-dozo", "bikidozo", " BIKI DOZO "]) {
    assert.equal(tidyCode(typed), "BIKI-DOZO", typed);
  }
});

test("a code is read from a room's link, whatever its address", () => {
  for (const link of [
    "http://p2.localhost:5190/#BIKI-DOZO",
    "http://127.0.0.1:5190/#BIKI-DOZO",
    "https://example.com/#biki-dozo\n",
    "localhost:5190/#BIKI-DOZO",
    "#BIKI-DOZO",
  ]) {
    assert.equal(tidyCode(link), "BIKI-DOZO", link);
  }
});

test("what has no code has none", () => {
  for (const typed of ["", "BIKI", "BIKI-DOZOS", "http://localhost:5190/", "http://localhost:5190/#", "http://localhost:5190/#BIKI"]) {
    assert.equal(tidyCode(typed), null, typed);
  }
});
