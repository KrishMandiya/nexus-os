import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown, excerpt, safeUrl } from '../../src/lib/markdown.jsx'

const html = (src) => renderToStaticMarkup(<Markdown source={src} />)

describe('markdown renderer', () => {
  it('renders the supported syntax', () => {
    const out = html('# Title\n\nSome **bold** and *italic* and `code`.\n\n- one\n- [x] done\n\n1. first\n\n> quote\n\n```\nconst a = 1\n```')
    expect(out).toContain('<h2')
    expect(out).toContain('<strong')
    expect(out).toContain('<em>italic</em>')
    expect(out).toContain('<code')
    expect(out).toContain('<ul')
    expect(out).toContain('type="checkbox"')
    expect(out).toContain('<ol')
    expect(out).toContain('<blockquote')
    expect(out).toContain('<pre')
  })

  it('never emits raw HTML from content', () => {
    const out = html('<script>alert(1)</script><img src=x onerror=alert(1)>')
    expect(out).not.toContain('<script')
    expect(out).not.toContain('<img')
    expect(out).toContain('&lt;script&gt;')
  })

  it('drops unsafe link schemes', () => {
    const out = html('[click](javascript:alert(1)) [data](data:text/html,x) [ok](https://example.com)')
    expect(out).not.toContain('javascript:')
    expect(out).not.toContain('href="data:')
    expect(out).toContain('href="https://example.com"')
    expect(out).toContain('rel="noopener noreferrer nofollow"')
    expect(safeUrl('JAVASCRIPT:alert(1)')).toBeNull()
    expect(safeUrl('mailto:a@b.c')).toBe('mailto:a@b.c')
  })

  it('makes plain excerpts', () => {
    expect(excerpt('# Hello\n\n**world** [link](https://x.y)', 50)).toBe('Hello world link')
  })
})
