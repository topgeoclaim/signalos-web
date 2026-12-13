import { Resolver } from 'node:dns/promises'
import { isIP, BlockList } from 'node:net'
import http from 'node:http'
import https from 'node:https'

export class Rejected extends Error {}
export function requireSafe(value) {
  if (!value) throw new Rejected('Unsafe or unsupported destination')
}

const deny = new BlockList()
for (const cidr of [
  '0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8',
  '169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24',
  '192.31.196.0/24','192.52.193.0/24','192.88.99.0/24','192.168.0.0/16',
  '192.175.48.0/24','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24',
  '224.0.0.0/4','240.0.0.0/4','168.63.129.16/32',
  '2001::/23','2001:db8::/32','2002::/16','3fff::/20','2620:4f:8000::/48'
]) {
  const [ip,bits] = cidr.split('/')
  deny.addSubnet(ip, Number(bits), isIP(ip) === 4 ? 'ipv4' : 'ipv6')
}
const global6 = new BlockList()
global6.addSubnet('2000::', 3, 'ipv6')
export function publicIP(ip) {
  if (typeof ip !== 'string' || ip.includes('%')) return false
  if (isIP(ip) === 4) return !deny.check(ip,'ipv4')
  // Excludes mapped, translation, link-local, unique local and multicast ranges.
  return isIP(ip) === 6 && global6.check(ip,'ipv6') && !deny.check(ip,'ipv6')
}

function hostname(url) { return url.hostname.replace(/^\[|\]$/g, '') }

export function checkedURL(value, base) {
  requireSafe(typeof value === 'string' && value.length > 0 && value.length <= 2048)
  requireSafe(!/[\x00-\x20\x7f\\]/.test(value))
  if (!base || /^[a-z][a-z0-9.+-]*:/i.test(value)) requireSafe(/^https?:\/\/[^/]/i.test(value))
  const raw = value.match(/^(?:https?:)?\/\/([^/?#]*)/i)?.[1]
  if (raw !== undefined) requireSafe(raw && !/[%@]/.test(raw))
  let url
  try { url = new URL(value, base) } catch { throw new Rejected() }
  requireSafe(['http:', 'https:'].includes(url.protocol) && !url.port &&
    !url.username && !url.password && url.href.length <= 2048)
  if (base?.protocol === 'https:') requireSafe(url.protocol === 'https:')
  const host = hostname(url)
  if (isIP(host)) {
    requireSafe(publicIP(host))
    // Reject legacy numeric, shortened, Unicode and octal IPv4 spellings.
    if (raw && isIP(host) === 4) requireSafe(raw.split(':')[0] === host)
  } else {
    requireSafe(host.length <= 253 && host.includes('.') &&
      host.split('.').every(x => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x)))
    requireSafe(!/(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|arpa|onion|invalid|test|example|localhost6|metadata|svc|cluster|corp)$/.test(host))
  }
  url.hash = ''
  return url
}

async function addresses(host, signal) {
  const resolver = new Resolver({timeout: 1800, tries: 1})
  const cancel = () => resolver.cancel()
  signal.addEventListener('abort',cancel,{once:true})
  try {
    const answers = await Promise.all(['A','AAAA'].map(async type => {
      try { return await resolver.resolve(host + '.', type) }
      catch (e) { if (e.code === 'ENODATA') return []; throw e }
    }))
    return answers.flat()
  } finally {
    signal.removeEventListener('abort',cancel)
    cancel()
  }
}

export function pinnedOptions(url, ip, signal) {
  requireSafe(publicIP(ip))
  const host = hostname(url)
  return {
    hostname: ip, family: isIP(ip), port: url.protocol === 'https:' ? 443 : 80,
    method:'GET', path:url.pathname + url.search, signal, agent:false,
    servername: isIP(host) ? '' : host, rejectUnauthorized:true,
    maxHeaderSize: 16384,
    headers: {Host:url.host, 'User-Agent':'SignalOS-Readback/1.0 (+https://github.com/topgeoclaim/signalos-playbook)',
      Accept:'text/html,application/xhtml+xml,application/xml,text/plain;q=0.9,*/*;q=0.8',
      'Accept-Encoding':'identity', Connection:'close'}
  }
}
const redirects = new Set([301,302,303,307,308])
export const LIMIT = 1_500_000
export async function readResponse(res) {
  const status = res.statusCode
  try {
    if (redirects.has(status)) return {status,location:res.headers.location}
    if (status < 200 || status >= 300) return {status,body:''}
    requireSafe(!res.headers['content-encoding'] || res.headers['content-encoding'] === 'identity')
    requireSafe(Number(res.headers['content-length'] || 0) <= LIMIT)
    let size = 0
    const chunks = []
    for await (const chunk of res) {
      size += chunk.length
      requireSafe(size <= LIMIT && chunks.length < 8192)
      chunks.push(chunk)
    }
    const charset = res.headers['content-type']?.match(/charset=["']?([\w-]+)/i)?.[1]
    return {status,body:new TextDecoder(charset || 'utf-8').decode(Buffer.concat(chunks))}
  } finally { res.destroy() }
}
function connect(url,ip,signal) {
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve,reject) => {
    const req = client.get(pinnedOptions(url,ip,signal), res => resolve(readResponse(res)))
    req.on('error',reject)
    req.on('upgrade', (_,socket) => { socket.destroy(); reject(new Rejected()) })
  })
}

// Both collaborators are private server functions. Input never selects a transport.
export function reader({resolve=addresses, send=connect, timeout=14000}={}) {
  const signal = AbortSignal.timeout(timeout)
  let remaining = 12
  return async function get(input) {
    let url = checkedURL(input)
    for (let hop=0; hop<=3; hop++) {
      signal.throwIfAborted()
      requireSafe(remaining-- > 0)
      const host = hostname(url)
      const ips = isIP(host) ? [host] : await resolve(host,signal)
      requireSafe(ips.length && ips.every(publicIP))
      signal.throwIfAborted()
      const response = await send(url,ips[0],signal)
      signal.throwIfAborted()
      if (!redirects.has(response.status)) return {...response,url:url.href,ok:response.status>=200 && response.status<300}
      url = checkedURL(response.location,url)
    }
    throw new Rejected()
  }
}
