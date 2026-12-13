import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audit, inspect, robotsInfo } from '../lib/audit.js'

const site='https://example.org'
const full='<link rel="alternate canonical" href="/"><meta name="description" content="Hello"><script type="application/ld+json">{"@graph":[{"@type":["Article"],"sameAs":["x","x"]}]}</script>'
function fixture({page=full,status=200,robots='',llms='x'.repeat(31),map='<LOC>one</LOC>'}={}) {
  return async url=>{
    const body=new Map([[site,page],[site+'/robots.txt',robots],[site+'/llms.txt',llms],[site+'/sitemap.xml',map]]).get(url)
    const code=url===site?status:body==null?404:200
    return {url,status:code,ok:code===200,body:body || ''}
  }
}
test('full result, exact weights and no points for description or fingerprint',async()=>{
  const out=await audit(site,fixture())
  assert.deepEqual(out.checks.map(x=>x.points),[20,10,20,15,15,10,10])
  assert.equal(out.score,100)
  assert.equal(out.same_as_count,1)
  assert.equal(out.meta_description,'Hello')
  assert.equal(out.readback_sha256_16,null)
})
test('all seven fail',async()=>{
  const out=await audit(site,fixture({status:404,robots:'User-agent: *\nDisallow: /',map:'',llms:''}))
  assert.equal(out.score,0)
  assert.equal(out.checks.filter(c=>!c.passed).length,7)
})
test('missing robots allowed, llms threshold and HTML rejection',async()=>{
  for(const llms of ['x'.repeat(30),'<html>'+ 'x'.repeat(50)]) {
    const out=await audit(site,fixture({robots:null,llms}))
    assert.equal(out.score,85)
    assert.equal(out.checks[3].passed,false)
  }
})
test('root allow wins, path-only disallow ignored',()=>{
  for(const rule of ['Disallow: /*\nAllow: /','Disallow: /foo']) {
    assert(robotsInfo('User-agent: *\n'+rule).allowed.every(Boolean))
  }
})
test('text normalization, malformed script and non-scoring metadata',()=>{
  const parsed=inspect('<title>Hi</title><style>skip</style><p>hello &amp; world</p><noscript>skip</noscript><script type="application/ld+json">{</script>')
  assert.equal(parsed.words,3)
  assert.equal(parsed.title,'Hi')
  assert.deepEqual(parsed.types,[])
  assert.equal(parsed.fingerprint,inspect('hello &amp; world').fingerprint)
})
test('each structured-data signal counts independently',async()=>{
  for (const field of ['"sameAs":"link"','"@type":"Article"']) {
    const out=await audit(site,fixture({page:'<script type="application/ld+json">{'+field+'}</script>'}))
    assert.equal(out.score,80)
  }
})
test('final origin, declared map then fallback index',async()=>{
  const calls=[]
  const out=await audit(site,async url=>{
    calls.push(url)
    const body=url.endsWith('/robots.txt')?'Sitemap: https://example.net/pages.xml':url.endsWith('_index.xml')?'<loc>a</loc>':''
    return {url:url===site?'https://example.net/new':url,ok:true,status:200,body}
  })
  assert.equal(out.sitemap_url,'https://example.net/sitemap_index.xml')
  assert.equal(out.origin,'https://example.net')
  assert.deepEqual(calls.slice(1).map(url=>new URL(url).pathname),['/robots.txt','/llms.txt','/pages.xml','/sitemap.xml','/sitemap_index.xml'])
})
