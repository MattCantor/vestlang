// The `default` of a switch that handles every member of a union. A new member
// makes the call a type error; the throw catches a bad value that got past the
// types.
export function assertNever(x: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(x)}`);
}
