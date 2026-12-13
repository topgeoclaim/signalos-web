import { createHash } from 'node:crypto'
import { Parser } from 'htmlparser2'
import { reader, requireSafe } from './network.js'

const digest = text => createHash('sha256').update(text).digest('hex')
// SHA-256 of the five lower-case public CLI User-agent tokens, in CLI order.
// This keeps the report vendor-neutral. See README for the reproducible mapping.
const agents = [
  '6165b860e1132185e587a90a850c4a78e5407733c183079fb9bfb6be0c27b942',
  '391731974341cfe5ab231ad7484b50a8586b2b7344a88d2a7a80d476d4c81dfd',
  '5590ae1acc985df97119f21a9cf454497ba6f59d2ef2585b2263d6916753d11b',
  '79dc3b06bcce5bd682b17bfe0ffc59ed4ad319d9c5e633198674266c9adaaf34',
  '369e8948756515bde25d8a08c9858c695442b3e6050747c20debbb50944a9097'
]
export function robotsInfo(text) {
  const maps = new Set(), rules = new Map()
  let group = new Set(), work = 0
  for (const line of text.split(/[\r\n]/)) {
    const clean = line.split('#',1)[0], colon = clean.indexOf(':')
    if (colon < 0) continue
    const key = clean.slice(0,colon).trim().toLowerCase(), value = clean.slice(colon+1).trim()
    if (key === 'sitemap' && /^https?:\/\//.test(value) && maps.size < 3) maps.add(value)
    if (key === 'user-agent') {
      requireSafe(rules.size < 4096 && group.size < 256)
      if (group.size && [...group].every(a => rules.get(a).defined)) group.clear()
      const agent = value === '*' ? '*' : digest(value.toLowerCase())
      group.add(agent)
      if (!rules.has(agent)) rules.set(agent,{})
    }
    if (key === 'allow' || key === 'disallow') {
      for (const agent of group) {
        requireSafe(++work <= 100000)
        const rule = rules.get(agent)
        rule.defined = true
        if (value === '/' || value === '/*') rule[key] = true
      }
    }
  }
  const allowed = agents.map(agent => {
    const rule = rules.get(agent)?.defined ? rules.get(agent) : rules.get('*')
    return !rule?.disallow || !!rule.allow
  })
  return {allowed,maps}
}

function collect(raw,types,links) {
  let doc
  try { doc = JSON.parse(raw) } catch { return }
  const stack = [doc]
  while (stack.length) {
    const node = stack.pop()
    if (!node || typeof node !== 'object') continue
    for (const [key,value] of Object.entries(node)) {
      if (key === '@type' || key === 'sameAs') {
        for (const item of Array.isArray(value) ? value : [value]) {
          if (typeof item === 'string') (key === '@type' ? types : links).add(item)
        }
      }
      if (value && typeof value === 'object') stack.push(value)
    }
  }
}

export function inspect(html) {
  const types = new Set(), links = new Set(), chunks = []
  let canonical='', description='', title='', text='', script='', inTitle=false
  let skip=0, ld=false, depth=0, tags=0
  const flush = () => {
    if (text.trim()) chunks.push(text.trim())
    text=''
  }
  const parser = new Parser({
    onopentag(tag,a) {
      requireSafe(++depth <= 256 && ++tags <= 50000)
      flush()
      if (tag === 'title') inTitle = true
      if (tag === 'link' && a.href && a.rel?.toLowerCase().split(/\s+/).includes('canonical')) canonical=a.href.trim()
      if (tag === 'meta' && a.name?.toLowerCase()==='description' && a.content) description=a.content.trim()
      if (tag === 'script' || tag === 'style' || tag === 'noscript') skip++
      if (tag === 'script' && a.type?.toLowerCase().includes('ld+json')) ld = true
    },
    ontext(value) {
      if (ld) script += value
      else if (inTitle) title += value
      else if (!skip) text += value
    },
    oncomment:flush,
    onclosetag(tag) {
      flush()
      depth--
      if (tag === 'title') inTitle=false
      if (tag === 'script' && ld) {
        collect(script,types,links)
        script=''
        ld=false
      }
      if (tag === 'script' || tag === 'style' || tag === 'noscript') skip--
    }
  })
  parser.end(html)
  flush()
  const normalized = chunks.join(' ').replace(/\s+/gu,' ').trim()
  return {
    title:title.trim().slice(0,500), canonical:canonical.slice(0,2048),
    description:description.slice(0,500), types:[...types].sort().slice(0,32).map(t=>t.slice(0,100)),
    links:links.size, words:normalized ? normalized.split(' ').length : 0,
    fingerprint:normalized ? digest(normalized).slice(0,16) : null
  }
}

export async function audit(input, get=reader()) {
  const page = await get(input)
  const origin = new URL(page.url).origin
  const info = inspect(page.ok ? page.body : '')
  const robots = await get(origin+'/robots.txt')
  const {allowed,maps} = robotsInfo(robots.ok ? robots.body : '')
  const llms = await get(origin+'/llms.txt')
  const length = [...llms.body.trim()].length
  maps.add(origin+'/sitemap.xml')
  maps.add(origin+'/sitemap_index.xml')
  let entries=0, sitemap=null
  for (const url of maps) {
    const reply = await get(url)
    if (!reply.ok) continue
    entries = reply.body.match(/<loc>/gi)?.length || 0
    if (entries) { sitemap=reply.url; break }
  }
  const checks = []
  function check(name,passed,max,detail) {
    checks.push({check:name,passed,points:passed ? max : 0,max_points:max,detail})
  }
  check('Zero-Auth HTTP 200',page.status===200,20,'HTTP '+page.status+' · '+page.url)
  check('Canonical Tag',!!info.canonical,10,info.canonical || 'Add a canonical link with a nonempty href.')
  check('AI Crawlers Allowed (robots.txt)',allowed.every(Boolean),20,robots.ok ?
    allowed.filter(Boolean).length+' of 5 crawler groups allowed at the root' : 'No readable robots.txt. Allowed by default.')
  const readable = llms.status===200 && length>30 && !llms.body.slice(0,200).toLowerCase().includes('<html')
  check('llms.txt Present',readable,15,readable ? length+' characters' : 'Serve a plain text file longer than 30 characters.')
  check('sitemap.xml Present',entries>0,15,entries ? entries+' location entries · '+sitemap : 'No sitemap with location entries found.')
  check('JSON-LD Structured Data',info.types.length>0,10,info.types.join(', ') || 'Add a JSON-LD block with an @type.')
  check('Entity sameAs Links',info.links>0,10,info.links ? info.links+' distinct sameAs values' : 'No sameAs values in JSON-LD.')
  return {target:input,final_url:page.url,origin,score:checks.reduce((n,c)=>n+c.points,0),max_score:100,
    checks,title:info.title,meta_description:info.description,canonical:info.canonical,
    readback_sha256_16:info.fingerprint,word_count:info.words,
    crawler_allowed:allowed,robots_status:robots.status,llms_status:llms.status,
    sitemap_url:sitemap,sitemap_entries:entries,jsonld_types:info.types,same_as_count:info.links}
}
