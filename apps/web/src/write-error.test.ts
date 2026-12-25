import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './api'
import { copy } from './i18n'
import { resetWriteStatus, writeStatus } from './write-status'
import { errorCodeFromBody, fieldErrorsFromErrorBody, messageFromErrorBody, reportWriteError, writeErrorMessage } from './write-error'

afterEach(() => {
  resetWriteStatus()
})

describe('messageFromErrorBody', () => {
  it('reads the problem detail before a validation line', () => {
    expect(messageFromErrorBody({
      title: 'Unprocessable Entity',
      detail: 'key already exists',
      errors: [{ message: 'name is required' }],
    })).toBe('key already exists')
  })

  it('uses the first validation message when detail is missing', () => {
    expect(messageFromErrorBody({ errors: [{ code: 'required', message: 'name is required' }] })).toBe('name is required')
  })

  it('prefers the field reason over the generic validation detail', () => {
    expect(messageFromErrorBody({
      detail: 'the write failed validation',
      errors: [{ attribute: 'sort-attr', code: 'not_integer', message: 'sort order must be a whole number' }],
    })).toBe(copy.serverErrors.not_integer)
  })

  it('explains a cardinality conflict in plain language', () => {
    expect(errorCodeFromBody({ code: 'link_cardinality', detail: 'technical text' })).toBe('link_cardinality')
    expect(messageFromErrorBody({ code: 'link_cardinality', detail: 'technical text' })).toBe(copy.linkCardinalityFailed)
  })

  it('keeps blocking object keys in a translated link-type error', () => {
    expect(messageFromErrorBody({
      code: 'link_type_blocked',
      detail: 'Cannot set link type pairs_with to one on the from side: Cheddar (SYN-000065) already have multiple links of this type.',
      params: { type: 'pairs_with', side: 'from', objects: 'Cheddar (SYN-000065)' },
    })).toBe('pairs_with is blocked by Cheddar (SYN-000065)')
  })

  it('translates a known code even when the server detail is custom', () => {
    expect(messageFromErrorBody({
      code: 'invalid_object',
      detail: 'row 238 forced save failure',
    })).toBe(copy.serverErrors.invalid_object)
  })

  it('shows an invalid layout detail in the status bar', () => {
    const error = new ApiError(422, 'Unprocessable Entity', {
      code: 'invalid_layout',
      detail: 'the layout is invalid: missing field `views`',
      status: 422,
      title: 'Unprocessable Entity',
    })
    expect(writeErrorMessage(error)).toBe(copy.serverErrors.invalid_layout)
    expect(reportWriteError(error)).toBe(copy.serverErrors.invalid_layout)
    expect(writeStatus().error).toBe(copy.serverErrors.invalid_layout)
  })

  it('keeps the attribute so a caller can place the error at its field', () => {
    expect(messageFromErrorBody({ code: 'type_required', detail: 'a catalog requires an object type' })).toBe(copy.catalogTypeRequired)

    expect(fieldErrorsFromErrorBody({
      errors: [{ attribute: 'sort-attr', code: 'not_integer', message: 'Enter a number.' }],
    })).toEqual([{ attribute: 'sort-attr', code: 'not_integer', message: copy.serverErrors.not_integer }])
  })
})

describe('writeErrorMessage', () => {
  it('prefers the error body over the status text', () => {
    const error = new ApiError(422, 'Unprocessable Entity', { detail: 'the write failed validation' })
    expect(writeErrorMessage(error)).toBe('the write failed validation')
  })

  it('falls back to the status text when the body has no message', () => {
    const error = new ApiError(500, 'Internal Server Error', { status: 500 })
    expect(writeErrorMessage(error)).toBe('Internal Server Error')
  })

  it('stays quiet for an aborted request', () => {
    const error = new DOMException('The operation was aborted', 'AbortError')
    expect(writeErrorMessage(error)).toBeNull()
  })

  it('stays quiet for a status the caller already handled', () => {
    const error = new ApiError(404, 'Not Found', { detail: 'missing' })
    expect(writeErrorMessage(error, { ignoreStatus: [404] })).toBeNull()
  })
})

describe('reportWriteError', () => {
  it('records the server message on the write status', () => {
    const error = new ApiError(422, 'Unprocessable Entity', { detail: 'the write failed validation' })
    expect(reportWriteError(error)).toBe('the write failed validation')
    expect(writeStatus().error).toBe('the write failed validation')
  })

  it('does not record an aborted request or an expected 404', () => {
    expect(reportWriteError(new DOMException('aborted', 'AbortError'))).toBeNull()
    expect(reportWriteError(new ApiError(404, 'Not Found', { detail: 'gone' }), { ignoreStatus: [404] })).toBeNull()
    expect(writeStatus().error).toBeNull()
  })
})
