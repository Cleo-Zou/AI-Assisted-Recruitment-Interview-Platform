import {useEffect,useState} from 'react'

export type Model={id:string,model:string,host:string,external:boolean}
export function authorize(m:Model,test=false){
  if(!m.external) return {model:m.id}
  const content=test?'a fictional test sentence without student data':'all written answers and saved transcripts, which may contain personal information'
  if(!confirm('Send to '+m.host+'  via '+m.model+'  the following content: '+content+'. Charges may apply. Confirm that you have permission.')) return null
  return {model:m.id,confirmed:m.id}
}

export function Models({select,busy}:{select:(model?:Model)=>void,busy:boolean}){
  const [list,setList]=useState<Model[]>([])
  const [choice,setChoice]=useState('')
  const [message,setMessage]=useState('')
  const [loading,setLoading]=useState(false)
  const active=list.find(m=>m.id===choice)
  async function request(path:string,body:object={}){
    const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    if(!res.ok) throw res.status
    return res.json()
  }
  async function refresh(signal?:AbortSignal){
    setLoading(true)
    setMessage('')
    try{
      const options:Model[]=await request('models')
      if(signal?.aborted) return
      const local=options.find(m=>m.id==='local:qwen3.5:4b')||options.find(m=>!m.external)
      setList(options)
      setChoice(local?.id||'')
      select(local)
    }catch{if(!signal?.aborted) setMessage('Unable to load models. Check your session.')}
    finally{if(!signal?.aborted) setLoading(false)}
  }
  useEffect(()=>{
    const ctl=new AbortController()
    void refresh(ctl.signal)
    return ()=>ctl.abort()
  },[])
  async function test(){
    if(!active) return
    const body=authorize(active,true)
    if(!body) return
    setLoading(true)
    setMessage('Testing with a fictional sample…')
    try{
      await request('model-test',body)
      setMessage('Connected. Source quote verified.')
    }catch(e){
      setMessage(e===502?'Request rejected. Check the endpoint, key, model and quota.':e===429?'The model is busy.':'Test failed. Check connectivity and JSON output.')
    }finally{setLoading(false)}
  }
  return <section>
    <h2>Summary model</h2>
    <label>Select model<select value={choice} disabled={busy||loading} onChange={e=>{
      setChoice(e.target.value)
      select(list.find(m=>m.id===e.target.value))
      setMessage('')
    }}>
      <option value="">Manual review only</option>
      {list.map(m=><option key={m.id} value={m.id}>{m.external?'External':'Local'} · {m.host} / {m.model}</option>)}
    </select></label>
    <button disabled={!active||loading||busy} onClick={test}>Test connection</button>{' '}
    <button disabled={loading||busy} onClick={()=>refresh()}>Refresh models</button>
    <p aria-live="polite">{message}</p>
    {!list.some(m=>m.external) && <small>No external models configured. Add approved settings to .env.models and refresh.</small>}
  </section>
}
