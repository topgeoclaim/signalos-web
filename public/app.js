const $=id=>document.getElementById(id)
const names=['Signed-out access','Canonical link','Crawler access','llms.txt','Sitemap','JSON-LD types','Entity links']
const weights=[20,10,20,15,15,10,10]
function element(tag,text) {
  const el=document.createElement(tag)
  el.textContent=text
  return el
}
function display(result) {
  $('report').hidden=!result
  $('score').textContent=result?.score ?? '–'
  $('arc').setAttribute('stroke-dasharray',(result?.score || 0)+' 100')
  $('summary').textContent=result ? result.checks.filter(c=>c.passed).length+' of 7 passed' : 'Ready for a URL'
  $('checks').replaceChildren(...names.map((name,i)=>{
    const row=element('li',''), c=result?.checks[i]
    const state=c ? (c.passed?'Pass':'Fail') : '0'+(i+1)
    const marker=element('span',state)
    marker.className=c ? state.toLowerCase() : 'index'
    const label=element('div',name)
    if(c) label.append(element('small',c.detail))
    row.append(marker,label,element('b',c ? c.points+' / '+c.max_points : weights[i]))
    return row
  }))
  $('raw').textContent=result ? JSON.stringify(result,null,2) : ''
  $('details').replaceChildren()
  if (!result) return
  for (const [key,value] of [['Final URL',result.final_url],['Title',result.title],
    ['Description',result.meta_description],['Words',result.word_count],['Text fingerprint',result.readback_sha256_16]]) {
    $('details').append(element('dt',key),element('dd',value==='' || value==null ? 'Unavailable' : value))
  }
}
display()
$('form').addEventListener('submit',async event=>{
  event.preventDefault()
  if ($('run').disabled) return
  display()
  $('run').disabled=$('url').readOnly=true
  $('run').textContent='Checking…'
  $('status').textContent='Reading the page and its public files…'
  $('summary').textContent='Checking…'
  try {
    const response=await fetch('/api/check',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({url:$('url').value.trim()}),credentials:'omit',signal:AbortSignal.timeout(22000)})
    const report=await response.json()
    if (!response.ok) {
      $('status').textContent=report.error
      $('summary').textContent='No score'
      return
    }
    display(report)
    $('status').textContent='Check complete. '+report.score+' out of 100. '+$('summary').textContent+'.'
  } catch {
    $('status').textContent='The checker did not respond. Try again.'
    $('summary').textContent='No score'
  } finally {
    $('run').disabled=$('url').readOnly=false
    $('run').textContent='Check page →'
  }
})
$('copy').onclick=async()=>{
  const button=$('copy')
  try { await navigator.clipboard.writeText($('raw').textContent); button.textContent='Copied' }
  catch {
    $('raw').parentElement.open=true
    const selection=getSelection()
    selection.selectAllChildren($('raw'))
    button.textContent='Select & copy below'
  }
  setTimeout(()=>button.textContent='Copy JSON',2500)
}
$('save').onclick=()=>{
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([$('raw').textContent+'\n'],{type:'application/json'}))
  link.download='signalos.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
