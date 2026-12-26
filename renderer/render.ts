import MarkdownIt from 'markdown-it'
import {renderMermaidSVG} from 'beautiful-mermaid'
import purify from 'dompurify'

const parser = new MarkdownIt({html: false, linkify: false, breaks: true, maxNesting: 20})
parser.renderer.rules.image = (tokens, i) => parser.utils.escapeHtml(tokens[i].content)
parser.renderer.rules.link_open = parser.renderer.rules.link_close = () => ''

// Keep the subset of SVG needed by diagrams. Local marker references get
// private IDs so that multiple diagrams can share one document.
const shapes = ['svg', 'g', 'path', 'polyline', 'polygon', 'rect', 'line', 'defs', 'marker',
  'circle', 'text', 'tspan', 'ellipse', 'title', 'desc']
let counter = 0

function diagram(source: string) {
  const prefix = 'diagram' + ++counter + '-'
  const raw = renderMermaidSVG(source, {
    font: 'Outfit', transparent: true, padding: 6, nodeSpacing: 16, layerSpacing: 26,
    bg: '#002f34', fg: '#dbfff4', accent: '#63f4bf', line: '#73d2b4', muted: '#a4c9c4',
    surface: '#17494c', border: '#317068',
  })
  const markup = raw.replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/id="([^"]+)"/g, 'id="' + prefix + '$1"').replaceAll('url(#', 'url(#' + prefix)
  const fragment = purify.sanitize(markup, {
    ALLOWED_TAGS: shapes, FORBID_ATTR: ['style', 'href', 'xlink:href', 'src'],
    ALLOW_DATA_ATTR: false, RETURN_DOM_FRAGMENT: true,
  })
  const svg = fragment?.querySelector('svg')
  if (!svg || !svg.querySelector('text')) throw new Error('Empty diagram')
  for (const el of [svg, ...svg.querySelectorAll('*')]) {
    for (const attr of Array.from(el.attributes)) {
      if (/url\s*\(/i.test(attr.value) && !/^url\(#diagram\d+-[\w-]+\)$/.test(attr.value)) {
        el.removeAttribute(attr.name)
      }
    }
  }
  const {width, height} = svg.viewBox.baseVal
  if (!(width > 0 && height > 0 && width <= 5000 && height <= 5000)) throw new Error('Invalid diagram size')
  svg.removeAttribute('width')
  svg.removeAttribute('height')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', Array.from(svg.querySelectorAll('text'), t => t.textContent).join(', '))
  return '<div class="diagram">' + svg.outerHTML + '</div>'
}

const code = parser.renderer.rules.fence!
parser.renderer.rules.fence = (tokens, i, ...rest) => {
  const {info, content} = tokens[i]
  if (info.trim().toLowerCase() === 'mermaid' && content.length <= 4000 && counter < 8 &&
      content.split(/[\n;]/).length <= 80) {
    try { return diagram(content) } catch { /* Keep the original source readable. */ }
  }
  return code(tokens, i, ...rest)
}

declare global {
  interface Window {
    renderStudy: (markdown: string, size: number) => Promise<number>
    webkit: {messageHandlers: {studyHeight: {postMessage(height: number): void}}}
  }
}

const content = document.querySelector('main')!
window.renderStudy = async (markdown, size) => {
  counter = 0
  content.style.fontSize = size + 'px'
  content.innerHTML = parser.render(markdown)
  await document.fonts.ready
  for (const svg of content.querySelectorAll('svg')) {
    // Trim the diagram library's generous page margins on a narrow phone.
    const box = svg.getBBox()
    if (box.width > 0 && box.height > 0) {
      svg.setAttribute('viewBox', [box.x - 6, box.y - 6, box.width + 12, box.height + 12].join(' '))
      if (box.width > 420) svg.style.minWidth = Math.round(box.width * .82) + 'px'
    }
    // Short labels in sequence diagrams have room to grow between lifelines.
    for (const label of svg.querySelectorAll<SVGTextElement>('.message text, .actor text')) {
      const width = label.getComputedTextLength()
      if (width > 0 && width < 62) label.style.fontSize = '14px'
    }
  }
  return content.offsetHeight
}
new ResizeObserver(() => window.webkit?.messageHandlers?.studyHeight?.postMessage(content.offsetHeight)).observe(content)
