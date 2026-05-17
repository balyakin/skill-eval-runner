import Ajv, { type AnySchema } from 'ajv';
import addFormats from 'ajv-formats';
import type { AssertionHandler } from '../types';
import { expectString, result, safeReadFile } from './helpers';

export const jsonSchemaAssertion: AssertionHandler = {
  type: 'json_schema',
  async evaluate(assertion, sandbox) {
    const filePath = expectString(assertion, 'path');
    const read = await safeReadFile(
      assertion,
      () => sandbox.readFile(filePath),
      `Cannot validate JSON: file ${filePath} does not exist`,
    );
    if (!read.ok) {
      return read.result;
    }
    try {
      const data = JSON.parse(read.content);
      const ajv = new Ajv({ allErrors: true, strict: false });
      addFormats(ajv);
      const validate = ajv.compile(assertion.schema as AnySchema);
      const passed = validate(data);
      return result(
        assertion,
        Boolean(passed),
        passed ? `JSON schema valid: ${filePath}` : `JSON schema invalid: ${filePath}`,
        {
          expected: assertion.schema,
          actual: passed ? 'valid' : validate.errors,
        },
      );
    } catch (error) {
      return result(
        assertion,
        false,
        `Cannot validate JSON schema: ${error instanceof Error ? error.message : String(error)}`,
        {
          expected: 'valid JSON matching schema',
          actual: 'invalid JSON or schema',
        },
      );
    }
  },
};
