import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import api from './api/check.js'
import settings from './vercel.json' with {type:'json'}

const files = new Map([['/','index.html'],['/style.css','style.css'],['/app.js','app.js']])
const port = Number(process.env.PORT || 48793)
const root = 'http://127.0.0.1:'+port
const server = createServer(async (req,res)=>{
  try {
    if (!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host)) {
      res.writeHead(403).end()
      return
    }
    for (const {key,value} of settings.headers[0].headers) res.setHeader(key,value)
    if (req.url === '/api/check') {
      const init = {method:req.method,headers:req.headers}
      if (req.method==='POST') Object.assign(init,{body:req,duplex:'half'})
      const result=await api.fetch(new Request(root+req.url,init))
      res.writeHead(result.status,Object.fromEntries(result.headers))
      res.end(Buffer.from(await result.arrayBuffer()))
      return
    }
    const name = files.get(req.url)
    if (!name || req.method!=='GET') return res.writeHead(404).end()
    const mime = {html:'text/html',css:'text/css',js:'text/javascript'}[name.split('.')[1]]
    res.setHeader('Content-Type',mime+'; charset=utf-8')
    res.end(await readFile(new URL('./public/'+name,import.meta.url)))
  } catch { res.writeHead(400).end() }
})
server.requestTimeout=5000
server.headersTimeout=5000
server.listen(port,'127.0.0.1',()=>console.log('Local checker at '+root))
