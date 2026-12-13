import { audit } from '../lib/audit.js'
import { Rejected } from '../lib/network.js'

const json = (data,status=200) => Response.json(data,{
  status, headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
})
const fail = (message,status) => json({error:message},status)

async function input(req) {
  const stream = req.body?.getReader()
  if (!stream) throw new Error()
  let expired = false
  const timeout = setTimeout(()=>{
    expired = true
    stream.cancel().catch(()=>{})
  },3000)
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const {value,done} = await stream.read()
      if (expired) throw new Error()
      if (done) break
      size += value.length
      if (size > 4096) throw new Error()
      chunks.push(value)
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (typeof body?.url !== 'string' || Object.keys(body).length !== 1) throw new Error()
    return body.url.trim()
  } finally {
    clearTimeout(timeout)
    stream.cancel().catch(()=>{})
  }
}

let busy=0, starts=[]
export default {
  async fetch(req) {
    if (req.method !== 'POST') return fail('Use POST.',405)
    if (!/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '') ||
        req.headers.has('content-encoding')) return fail('Send JSON only.',415)
    if (req.headers.get('sec-fetch-site') === 'cross-site') return fail('Use this site directly.',403)
    if (Number(req.headers.get('content-length'))>4096) return fail('Request too large.',413)
    const now=Date.now()
    starts=starts.filter(time=>now-time<60000)
    if (busy>=4 || starts.length>=30) return fail('Too many checks. Try again in a minute.',429)
    starts.push(now)
    busy++
    try {
      let url
      try { url=await input(req) }
      catch { return fail('Supply one public page URL.',400) }
      try { return json(await audit(url)) }
      catch (e) {
        if (e instanceof Rejected) return fail('Check stopped. Use a public HTTP or HTTPS URL. Private addresses, unsafe redirects and oversized responses are blocked.',422)
        if (e.name==='AbortError' || e.name==='TimeoutError') return fail('The check timed out. Try again later.',504)
        return fail('Could not read this site. Check the address and try again.',502)
      }
    } finally { busy-- }
  }
}
