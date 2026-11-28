// Errors services throw; the HTTP layer maps `status` to the response code, CLIs just print the message.
export class AppError extends Error {
  constructor(message, status = 500) { super(message); this.status = status; }
}
export const badRequest = (message) => new AppError(message, 400);
export const notFound = (message = 'not found') => new AppError(message, 404);
export const tooLarge = (message) => new AppError(message, 413);
export const unsupported = (message) => new AppError(message, 415);
export const unavailable = (message) => new AppError(message, 503);
