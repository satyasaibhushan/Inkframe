import { z } from 'zod';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const id = z.uuid();
export const inputError = 'Check the submitted fields and try again.';
