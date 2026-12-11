export class ActionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
