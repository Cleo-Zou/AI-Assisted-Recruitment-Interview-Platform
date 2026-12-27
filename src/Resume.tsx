import {Icon} from './Brand'
import {useRef,useState} from 'react'

export default function Resume({id,version,disabled,ready,generate}:{id:number,version:number,ready:boolean,disabled:boolean,generate:(major:string,resumeKey:string)=>void}){
  const [key,setKey]=useState('')
  const [notice,setNotice]=useState('')
  const [reading,setReading]=useState(false)
  const [drag,setDrag]=useState(false)
  const [filename,setFilename]=useState('')
  const picker=useRef<HTMLInputElement>(null)
  async function read(file?:File){
    if(!file||reading||disabled) return
    setKey('')
    setFilename(file.name+' · '+file.size.toLocaleString('en-US')+' bytes')
    const kind=file.name.split('.').pop()?.toLowerCase()
    if(!kind||!['pdf','docx'].includes(kind)) return setNotice('Choose a PDF or DOCX file.')
    if(!file.size) return setNotice('This file is empty.')
    if(file.size>5*1024*1024) return setNotice('File too large. The limit is 5 MiB.')
    setReading(true)
    setNotice('Extracting text on this computer…')
    try{
      const bytes=new Uint8Array(await file.arrayBuffer())
      let binary=''
      for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
      const res=await fetch('/resume',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,version,kind,data:btoa(binary)})})
      if(!res.ok) throw Error()
      const data=await res.json()
      if(data.error) return setNotice(data.error)
      setKey(data.key)
      setNotice(data.truncated?'Parsed · First 15,000 characters retained.':'Parsed successfully.')
    }catch{setNotice('Could not extract text. Retry with a searchable PDF or DOCX.')}
    finally{setReading(false)}
  }
  return <form className="panel application" onSubmit={e=>{
    e.preventDefault()
    if(key&&ready&&!disabled&&!reading) generate(String(new FormData(e.currentTarget).get('major')).trim(),key)
  }}>
    <h2>Application details</h2>
    <label>Programme of study<input name="major" required maxLength={100} list="programmes" placeholder="Type any programme" disabled={disabled}/></label>
    <datalist id="programmes">{['Computer Science','Business','Engineering','Medicine','Data Science','Artificial Intelligence'].map(p=><option key={p} value={p}/>)}</datalist>
    <input type="file" hidden ref={picker} accept=".pdf,.docx" aria-label="Resume file"
      onChange={e=>{void read(e.target.files?.[0]);e.target.value=''}}/>
    <button className={'dropzone'+(drag?' over':'')} type="button" disabled={disabled||reading}
      onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)}
      onDrop={e=>{e.preventDefault();setDrag(false);void read(e.dataTransfer.files[0])}}
      onClick={()=>picker.current?.click()}><Icon name="upload" size={23}/>Drop a resume here or browse files<small>PDF or DOCX · 5 MiB maximum · Local text extraction</small></button>
    <p role="status">{filename && <strong>{filename} · </strong>}{notice}</p>
    <label><input type="checkbox" required disabled={disabled}/> I understand the rules, consent to recording and am ready to begin.</label>
    <button className="start" disabled={disabled||reading||!ready||!key}>Start Interview<Icon name="arrow"/></button>
  </form>
}
