/** Only public-safe messages belong here. Unexpected errors become generic 500s. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    if (!Number.isInteger(status) || status < 400 || status > 599)
      throw new RangeError('Invalid status');
  }
}
