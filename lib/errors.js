/** A safe, typed failure that can cross the Host/Client API boundary. */
export class MosaicError extends Error {
  constructor(code, message, { status = 400, details = undefined, cause = undefined } = {}) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'MosaicError'
    this.code = code
    this.status = status
    this.details = details
  }
}

export function validationError(message, code = 'VALIDATION') {
  return new MosaicError(code, message, { status: 400 })
}

export function notFoundError(message, code = 'NOT_FOUND') {
  return new MosaicError(code, message, { status: 404 })
}

export function conflictError(code, message, details = undefined) {
  return new MosaicError(code, message, { status: 409, details })
}
