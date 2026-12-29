import assert from "node:assert/strict";
import { test } from "vitest";
import { findD1DatabaseId } from "../scripts/d1-database-id.mjs";

const config = { d1_databases: [{ binding: "DB", database_name: "argus-email" }] };
const listed = [
  { uuid: "33333333-3333-4333-8333-333333333333", name: "other-worker" },
  { uuid: "00000000-0000-4000-8000-000000000001", name: "argus-email" },
];

test("finds the id of the database named by the DB binding", () => {
  assert.equal(findD1DatabaseId(listed, config), "00000000-0000-4000-8000-000000000001");
});

test("matches the name exactly, not by prefix", () => {
  const prefixed = [{ uuid: "11111111-1111-4111-8111-111111111111", name: "argus-email-staging" }];
  assert.throws(() => findD1DatabaseId(prefixed, config), /No D1 database named "argus-email"/);
});

test("a duplicate name is ambiguous and stops the deploy", () => {
  const duplicated = [...listed, { uuid: "22222222-2222-4222-8222-222222222222", name: "argus-email" }];
  assert.throws(() => findD1DatabaseId(duplicated, config), /More than one D1 database named "argus-email"/);
});

test("a config with no named DB binding is refused", () => {
  assert.throws(() => findD1DatabaseId(listed, { d1_databases: [] }), /no D1 binding named DB with a database_name/);
  assert.throws(() => findD1DatabaseId(listed, { d1_databases: [{ binding: "DB" }] }), /no D1 binding named DB with a database_name/);
});

test("a list that is not an array of databases is refused", () => {
  assert.throws(() => findD1DatabaseId({ result: [] }, config), /Unexpected D1 database list/);
  assert.throws(() => findD1DatabaseId([{ name: "argus-email" }], config), /Unexpected D1 database list/);
});
