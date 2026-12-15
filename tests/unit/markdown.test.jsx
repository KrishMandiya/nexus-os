import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Linkify, Markdown, excerpt, safeUrl } from '../../src/lib/markdown.jsx'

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

const linked = (text) => renderToStaticMarkup(<p><Linkify text={text} /></p>)

describe('Linkify (plain text with clickable links)', () => {
  it('turns bare http(s) addresses into new-tab links', () => {
    const out = linked('Watch https://www.youtube.com/watch?v=abc&t=10 then read http://example.com/docs')
    expect(out).toContain('<a href="https://www.youtube.com/watch?v=abc&amp;t=10" target="_blank" rel="noopener noreferrer nofollow"')
    expect(out).toContain('>https://www.youtube.com/watch?v=abc&amp;t=10</a>')
    expect(out).toContain('href="http://example.com/docs"')
    expect(out).toContain('Watch ')
    expect(out).toContain(' then read ')
  })

  it('keeps sentence punctuation and wrapping brackets out of the link', () => {
    const out = linked('See https://a.com/x. Also (https://b.com/y), and https://en.wikipedia.org/wiki/Heat_(film)!')
    expect(out).toContain('href="https://a.com/x"')
    expect(out).toContain('</a>. Also (')
    expect(out).toContain('href="https://b.com/y"')
    expect(out).toContain('</a>), and ')
    expect(out).toContain('href="https://en.wikipedia.org/wiki/Heat_(film)"')
    expect(out).toContain('</a>!')
  })

  it('links www. addresses over https and keeps their text', () => {
    const out = linked('Docs: www.example.com/guide')
    expect(out).toContain('href="https://www.example.com/guide"')
    expect(out).toContain('>www.example.com/guide</a>')
  })

  it('supports [label](url) links and keeps line breaks as text', () => {
    const out = linked('Resources:\n[Course](https://course.dev/start)\nhttps://two.dev')
    expect(out).toContain('Resources:\n<a href="https://course.dev/start"')
    expect(out).toContain('>Course</a>\n<a href="https://two.dev"')
  })

  it('never links unsafe schemes or emits raw HTML', () => {
    const out = linked('[x](javascript:alert(1)) javascript:alert(1) <img src=x onerror=alert(1)> data:text/html,hi')
    expect(out).not.toContain('<a')
    expect(out).not.toContain('<img')
    expect(out).toContain('&lt;img')
  })

  it('leaves text without links untouched', () => {
    expect(linked('Just a plain note.')).toBe('<p>Just a plain note.</p>')
    expect(linked('')).toBe('<p></p>')
  })
})
