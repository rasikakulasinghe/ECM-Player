import { describe, expect, it } from 'vitest'
import { isAllowedExternalUrl, isOwnPage } from './navGuard'

describe('isAllowedExternalUrl', () => {
  it('allows https and mailto only', () => {
    expect(isAllowedExternalUrl('https://example.com/a')).toBe(true)
    expect(isAllowedExternalUrl('mailto:a@b.c')).toBe(true)
    for (const bad of ['http://example.com', 'file:///C:/x.exe', 'javascript:alert(1)', 'ms-msdt:/x', 'not a url', '']) {
      expect(isAllowedExternalUrl(bad)).toBe(false)
    }
  })
})

describe('isOwnPage', () => {
  const index = 'file:///C:/app/out/renderer/index.html'
  it('accepts the packaged page with a query', () => {
    expect(isOwnPage(`${index}?projector=1&recordingId=3`, undefined, index)).toBe(true)
  })
  it('rejects other files and web pages', () => {
    expect(isOwnPage('file:///C:/Users/x/evil.html', undefined, index)).toBe(false)
    expect(isOwnPage('https://example.com/', undefined, index)).toBe(false)
  })
  it('accepts the dev server origin only while one is configured', () => {
    expect(isOwnPage('http://localhost:5173/?projector=1', 'http://localhost:5173', index)).toBe(true)
    expect(isOwnPage('http://localhost:5173/', undefined, index)).toBe(false)
    expect(isOwnPage('http://localhost:9999/', 'http://localhost:5173', index)).toBe(false)
  })
})
