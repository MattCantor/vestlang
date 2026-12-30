/** The error text for a schedule that expands to more installments than allowed.
 *  The limit is an argument because this package doesn't depend on
 *  `@vestlang/vesting-math`, where `MAX_INSTALLMENTS` is defined. */
export const installmentCapMessage = (total: number, limit: number): string =>
  `schedule expands to ${total} installments, exceeds the limit of ${limit}`;
