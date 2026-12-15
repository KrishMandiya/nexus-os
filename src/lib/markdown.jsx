import { Fragment } from 'react'

/**
 * Minimal, safe Markdown renderer.
 *
 * It builds React elements directly — no HTML strings and no
 * dangerouslySetInnerHTML — so note content can never inject markup or
 * scripts. Links are only rendered for http(s) and mailto URLs.
 *
 * Supported: # headings (1–3), paragraphs, **bold**, *italic*, `code`,
 * ``` fenced code ```, - / * bullet lists, 1. numbered lists, - [ ] / - [x]
 * task items, > quotes, --- rules and [text](https://link).
 */

const SAFE_URL = /^(https?:\/\/|mailto:)/i

export function safeUrl(url) {
  const u = String(url || '').trim()
  return SAFE_URL.test(u) ? u : null
}

function inline(text, keyPrefix = 'i') {
  const out = []
  // Order matters: code first so its content is not formatted.
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))/g
  let last = 0
  let m
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const token = m[0]
    const key = `${keyPrefix}-${i++}`
    if (m[1]) out.push(<code key={key} className="rounded bg-line/10 px-1 py-0.5 font-mono text-[0.85em]">{token.slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={key} className="font-semibold text-ink">{inline(token.slice(2, -2), key)}</strong>)
    else if (m[3]) out.push(<em key={key}>{inline(token.slice(1, -1), key)}</em>)
    else if (m[4]) {
      const [, label, href] = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)
      const url = safeUrl(href)
      out.push(
        url ? (
          <a key={key} href={url} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
            {label}
          </a>
        ) : (
          <span key={key}>{label}</span>
        ),
      )
    }
    last = m.index + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function Markdown({ source, className = '' }) {
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  let k = 0
  const key = () => `b${k++}`

  while (i < lines.length) {
    const line = lines[i]

    if (/^```/.test(line)) {
      const code = []
      i += 1
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++])
      i += 1
      blocks.push(
        <pre key={key()} className="overflow-x-auto rounded-xl border hairline bg-sunken/70 p-3 font-mono text-[0.75rem] leading-relaxed text-ink">
          <code>{code.join('\n')}</code>
        </pre>,
      )
      continue
    }
    if (/^\s*$/.test(line)) {
      i += 1
      continue
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/)
    if (h) {
      const level = h[1].length
      const cls = level === 1 ? 'text-lg font-semibold' : level === 2 ? 'text-base font-semibold' : 'text-[0.875rem] font-semibold'
      const Tag = `h${level + 1}`
      blocks.push(
        <Tag key={key()} className={`${cls} mt-4 tracking-tight text-ink first:mt-0`}>
          {inline(h[2])}
        </Tag>,
      )
      i += 1
      continue
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push(<hr key={key()} className="my-4 border-line/15" />)
      i += 1
      continue
    }
    if (/^>\s?/.test(line)) {
      const quote = []
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''))
      blocks.push(
        <blockquote key={key()} className="border-l-2 border-accent/50 pl-3 italic text-muted">
          {quote.map((q, j) => (
            <Fragment key={j}>
              {j > 0 && <br />}
              {inline(q)}
            </Fragment>
          ))}
        </blockquote>,
      )
      continue
    }
    if (/^\s*([-*])\s+/.test(line)) {
      const items = []
      while (i < lines.length && /^\s*([-*])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*]\s+/, ''))
      blocks.push(
        <ul key={key()} className="list-disc space-y-1 pl-5 marker:text-faint">
          {items.map((it, j) => {
            const task = it.match(/^\[( |x|X)\]\s+(.*)$/)
            return task ? (
              <li key={j} className="list-none -ml-5 flex items-start gap-2">
                <input type="checkbox" checked={task[1] !== ' '} readOnly disabled className="mt-1 h-3.5 w-3.5 accent-[rgb(var(--c-accent))]" aria-label={task[1] !== ' ' ? 'Done' : 'Not done'} />
                <span className={task[1] !== ' ' ? 'text-muted line-through' : ''}>{inline(task[2])}</span>
              </li>
            ) : (
              <li key={j}>{inline(it)}</li>
            )
          })}
        </ul>,
      )
      continue
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ''))
      blocks.push(
        <ol key={key()} className="list-decimal space-y-1 pl-5 marker:text-faint">
          {items.map((it, j) => (
            <li key={j}>{inline(it)}</li>
          ))}
        </ol>,
      )
      continue
    }
    const para = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|```|>|\s*[-*]\s|\s*\d+[.)]\s|-{3,}\s*$)/.test(lines[i])) para.push(lines[i++])
    blocks.push(
      <p key={key()}>
        {para.map((p, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {inline(p, `p${k}-${j}`)}
          </Fragment>
        ))}
      </p>,
    )
  }

  return <div className={`space-y-3 text-[0.8125rem] leading-relaxed text-muted ${className}`}>{blocks}</div>
}

const LINK_CLASS =
  'text-accent underline decoration-accent/40 underline-offset-2 [overflow-wrap:anywhere] hover:decoration-accent focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent/60'

// A Markdown-style [label](url) link, or a bare http(s):// / www. address.
const LINK_RE = /\[([^\]\n]+)\]\(([^)\s]+)\)|((?:https?:\/\/|www\.)[^\s<>"'`]+)/gi

/**
 * Trailing punctuation usually belongs to the sentence, not the address:
 * "see https://a.com/x." or "(https://a.com/x)". Closing brackets are kept
 * when the address itself opened them, e.g. Wikipedia's ..._(film).
 */
function trimUrl(raw) {
  let url = raw
  for (;;) {
    const last = url.slice(-1)
    if (/[.,;:!?'"*]/.test(last)) {
      url = url.slice(0, -1)
      continue
    }
    const pairs = { ')': '(', ']': '[', '}': '{' }
    if (pairs[last]) {
      const opens = url.split(pairs[last]).length - 1
      const closes = url.split(last).length - 1
      if (closes > opens) {
        url = url.slice(0, -1)
        continue
      }
    }
    return url
  }
}

/**
 * Plain text with clickable links, for fields that are not full Markdown
 * (task descriptions, goal descriptions). Everything else stays literal
 * text, line breaks included, and is rendered as React text nodes — never
 * as HTML. Only http(s) addresses become links; they open in a new tab.
 */
export function Linkify({ text }) {
  const source = String(text || '')
  const out = []
  let last = 0
  let i = 0
  let m
  LINK_RE.lastIndex = 0
  while ((m = LINK_RE.exec(source))) {
    let label
    let href
    let length = m[0].length
    if (m[1] !== undefined) {
      label = m[1]
      href = safeUrl(m[2])
    } else {
      const raw = trimUrl(m[3])
      length = raw.length
      label = raw
      href = safeUrl(/^www\./i.test(raw) ? `https://${raw}` : raw)
    }
    if (!href || href.startsWith('mailto:') || length === 0) continue
    if (m.index > last) out.push(source.slice(last, m.index))
    out.push(
      <a
        key={`l${i++}`}
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={LINK_CLASS}
      >
        {label}
      </a>,
    )
    last = m.index + length
    LINK_RE.lastIndex = last
  }
  if (last < source.length) out.push(source.slice(last))
  return <>{out}</>
}

/** Plain-text excerpt (Markdown syntax stripped) for lists and search results. */
export function excerpt(source, max = 160) {
  const text = String(source || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*`_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
