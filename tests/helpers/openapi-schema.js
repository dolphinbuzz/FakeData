// Valida um documento contra o JSON Schema oficial do OpenAPI 3.0 (tests/fixtures), com o ajv
// que o projeto já usa no manifest. O esquema é draft-04; só `id` e o `exclusiveMinimum`
// booleano mudaram de lá para cá.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Ajv from "ajv";

const raw = JSON.parse(readFileSync(resolve("tests/fixtures/openapi-3.0-schema.json"), "utf8"), (key, value) => {
  if (value && typeof value === "object" && value.exclusiveMinimum === true) {
    const { minimum, exclusiveMinimum: _flag, ...rest } = value;
    return { ...rest, exclusiveMinimum: minimum };
  }
  return value;
});
const { id: _id, $schema: _schema, ...schema } = raw;
const validate = new Ajv({ strict: false, validateFormats: false, allErrors: true }).compile(schema);

export function openApiErrors(document) {
  return validate(document) ? [] : validate.errors.map((error) => `${error.instancePath} ${error.message}`);
}
