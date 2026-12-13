import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { checkedURL, publicIP, pinnedOptions, reader, Rejected, readResponse, LIMIT } from '../lib/network.js'
import { audit } from '../lib/audit.js'
import api from '../api/check.js'

const sample='https://example.org/'
const ip='93.184.216.34'
const resolve=async()=>[ip]
const blocked=[
  'http://localhost','https://foo.localhost','http://localhost.','https://printer.local',
  'http://metadata.service.internal','http://metadata/','https://secret.corp',
  'http://127.1','http://127.0.0.1:80','http://127.0.0.2','http://0','http://0.0.0.0',
  'http://2130706433','http://0177.0.0.1','http://0x7F.0x00.0.1','https://0x7f000001/',
  'http://%31%32%37.0.0.1/','http://１２７。０。０。１','http://0251.0376.0251.0376',
  'http://169.254.169.254/latest','http://169.254.170.2','http://0xa9fea9fe',
  'http://100.100.100.200','http://168.63.129.16','http://10.0.0.1','http://172.31.255.255',
  'http://172.16.0.1','http://192.168.1.1','http://192.0.2.1','http://198.19.2.3',
  'http://224.0.0.1','http://255.255.255.255','https://[::1]','http://[::]',
  'http://[fe80::1]','http://[fc00::2]','http://[fd00:ec2::254]','http://[ff02::1]',
  'http://[::ffff:127.0.0.1]','http://[::ffff:a9fe:a9fe]','http://[::10.1.2.3]',
  'http://[64:ff9b::a9fe:a9fe]','http://[2002:7f00:1::]','http://[2001:db8::1]',
  'https://[fe80::1%25eth0]','https://[2001::1]','file:///etc/hosts','ftp://example.org',
  'data:text/plain,hello','javascript:void(0)','//example.org','https://','http:///example.org',
  'https://name@example.org','https://example.org@127.0.0.1/','https://example.org\\@127.0.0.1/',
  'https://example.org:8443/','https://example.org/\n','https://example.org/'+ 'a'.repeat(2048)
]
for (const [i,value] of blocked.entries()) {
  test('deny before DNS '+(i+1)+' '+value.slice(0,50).trim(), async()=>{
    let contacted=0
    const get=reader({resolve:async()=>{contacted++;return [ip]},send:async()=>{contacted++}})
    await assert.rejects(get(value),Rejected)
    assert.equal(contacted,0)
  })
}
test('public v4 and v6 and normal relative URLs',()=>{
  for (const address of [ip,'2606:4700:4700::1111']) assert.equal(publicIP(address),true)
  assert.equal(checkedURL('../path?q=1#skip',new URL(sample)).href,sample+'path?q=1')
  assert.equal(checkedURL('https://[2606:4700:4700::1111]/').protocol,'https:')
})
test('connection uses a verified literal, original Host and TLS identity, no pooled sockets',async()=>{
  let count=0
  const get=reader({resolve:async()=> (++count===1?[ip]:['10.0.0.1']),send:async(url,address,signal)=>{
    const o=pinnedOptions(url,address,signal)
    assert.equal(o.hostname,ip)
    assert.equal(o.headers.Host,'example.org')
    assert.equal(o.servername,'example.org')
    assert.equal(o.rejectUnauthorized,true)
    assert.equal(o.agent,false)
    assert.equal(o.path,'/abc?a=1&a=2')
    assert(!o.headers.Authorization && !o.headers.Cookie)
    return {status:200,body:''}
  }})
  await get(sample+'abc?a=1&a=2')
  assert.equal(count,1)
  await assert.rejects(get(sample),Rejected)
})
test('fail closed on empty, malformed and mixed DNS',async()=>{
  for (const ips of [[],[ip,'::1'],[ip,'10.1.1.1'],[ip,'fe80::1'],[ip,'n/a'],['::ffff:8.8.8.8']]) {
    const get=reader({resolve:async()=>ips,send:()=>assert.fail()})
    await assert.rejects(get(sample),Rejected)
  }
})
test('same host DNS change on a relative redirect stops the second connection',async()=>{
  let calls=0,lookups=0
  const get=reader({resolve:async()=>++lookups===1?[ip]:['169.254.169.254'],
    send:async()=>{calls++;return {status:302,location:'/again'}}})
  await assert.rejects(get(sample),Rejected)
  assert.equal(calls,1)
  assert.equal(lookups,2)
})
for (const status of [301,302,303,307,308]) {
  test('redirect '+status+' rejects private, downgraded and malformed targets',async()=>{
    for (const location of ['//127.0.0.1','https://[::1]','https://0x7f000001','http://example.org','file:///tmp','//name@other.org','https://bad.org',undefined]) {
      let calls=0
      const get=reader({resolve:async host=>host==='bad.org'?['192.168.1.2']:[ip],
        send:async()=>{calls++;return {status,location}}})
      await assert.rejects(get(sample),Rejected)
      assert.equal(calls,1)
    }
  })
}
test('redirect limit and total request budget',async()=>{
  let calls=0
  const loop=reader({resolve,send:async()=>{calls++;return {status:302,location:'/loop'}}})
  await assert.rejects(loop(sample),Rejected)
  assert.equal(calls,4)
  const get=reader({resolve,send:async()=>({status:200,body:''})})
  for (let i=0;i<12;i++) await get(sample)
  await assert.rejects(get(sample),Rejected)
})
test('discovered sitemap cannot fetch metadata',async()=>{
  const paths=[]
  const get=reader({resolve,send:async u=>{
    paths.push(u.pathname)
    return {status:200,body:u.pathname==='/robots.txt'?'Sitemap: http://169.254.169.254/':''}
  }})
  await assert.rejects(audit(sample,get),Rejected)
  assert.deepEqual(paths,['/','/robots.txt','/llms.txt'])
})
test('deadline includes name resolution',async()=>{
  const get=reader({timeout:5,resolve:async()=>{
    await new Promise(r=>setTimeout(r,25)); return [ip]
  },send:()=>assert.fail()})
  await assert.rejects(get(sample),{name:'TimeoutError'})
})
test('deadline interrupts a stalled transfer',async()=>{
  const get=reader({timeout:5,resolve,send:(_,__,signal)=>new Promise((ok,fail)=>{
    const timer=setTimeout(ok,300)
    signal.addEventListener('abort',()=>{clearTimeout(timer);fail(signal.reason)})
  })})
  await assert.rejects(get(sample),{name:'TimeoutError'})
})
test('body cap on declared and streamed bytes, reject compression',async()=>{
  for (const headers of [{'content-length':LIMIT+1},{},{'content-encoding':'gzip'}]) {
    const stream=Object.assign(Readable.from([Buffer.alloc(LIMIT),Buffer.alloc(1)]),{headers,statusCode:200})
    await assert.rejects(readResponse(stream),Rejected)
    assert(stream.destroyed)
  }
  const stream=Object.assign(Readable.from([Buffer.from('ok')]),{headers:{},statusCode:200})
  assert.equal((await readResponse(stream)).body,'ok')
})
test('API errors do not echo user input or network details',async()=>{
  const endpoint=sample+'api/check'
  const post=(body,extra={})=>api.fetch(new Request(endpoint,{method:'POST',body,headers:{'Content-Type':'application/json',...extra}}))
  assert.equal((await api.fetch(new Request(endpoint))).status,405)
  assert.equal((await post('{}',{'content-type':'text/plain'})).status,415)
  assert.equal((await post('{}',{'sec-fetch-site':'cross-site'})).status,403)
  assert.equal((await post('{')).status,400)
  assert.equal((await post(' '.repeat(4097))).status,400)
  assert.equal((await post(' ',{'content-length':'4097'})).status,413)
  assert.equal((await post('{"url":"https://example.org","headers":{}}')).status,400)
  const result=await post('{"url":"http://localhost/private-value"}')
  assert.equal(result.status,422)
  assert.equal(result.headers.get('cache-control'),'no-store')
  assert(!(await result.text()).includes('private-value'))
})

test('safe HTTP to HTTPS redirect preserves path and query with a fresh lookup',async()=>{
  const calls=[]
  const get=reader({resolve,send:async u=>{
    calls.push(u.href)
    return calls.length===1 ? {status:301,location:'https://example.org/end?a=1&a=2'} : {status:200,body:'ok'}
  }})
  const result=await get('http://example.org/start')
  assert.equal(result.url,'https://example.org/end?a=1&a=2')
  assert.equal(result.ok,true)
  assert.equal(calls.length,2)
})
test('an unsafe redirect from an auxiliary file stops the audit',async()=>{
  for (const file of ['/robots.txt','/llms.txt','/sitemap.xml','/sitemap_index.xml']) {
    const get=reader({resolve,send:async u=>u.pathname===file?
      {status:307,location:'https://[fd00::1]/'}:{status:200,body:''}})
    await assert.rejects(audit(sample,get),Rejected)
  }
})
test('API per-process start limit uses no outbound requests',async()=>{
  const request=()=>api.fetch(new Request(sample+'api/check',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}))
  const statuses=[]
  for(let i=0;i<31;i++) statuses.push((await request()).status)
  assert(statuses.includes(400))
  assert.equal(statuses.at(-1),429)
})
