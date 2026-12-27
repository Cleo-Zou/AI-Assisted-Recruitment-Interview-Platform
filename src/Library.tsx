import { useState } from 'react'

export type Entry = {
  id: number
  revision: number
  kind: 'question' | 'template'
  title: string
  questions: string
}
export type Batch = { invites: {name:string, code:string}[], expires:string }
type Props = {
  entries: Entry[]
  busy: boolean
  batch: Batch | null
  clear: () => void
  run: (action:string, data:object) => Promise<boolean>
}

const lines = (text:string) => text.split('\n').map(v=>v.trim()).filter(Boolean)
const items = (e:Entry):string[] => JSON.parse(e.questions)
const version = (e:Entry) => e.id+'-'+e.revision

function exportList(batch:Batch) {
  const file = new Blob([JSON.stringify(batch,null,2)], {type:'application/json'})
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'NNS-invites-'+Date.now()+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href), 1000)
}

export default function Library({entries,busy,batch,clear,run}:Props) {
  const [open,setOpen]=useState(false)
  const [kind,setKind]=useState<Entry['kind']>('question')
  const [editing,setEditing]=useState<Entry>()
  const [title,setTitle]=useState('')
  const [text,setText]=useState('')
  const [search,setSearch]=useState('')
  const [choice,setChoice]=useState('')
  const [names,setNames]=useState('')
  const templates=entries.filter(e=>e.kind==='template')
  const selected=templates.find(e=>version(e)===choice)
  const ids=lines(names)
  const duplicate=new Set(ids.map(n=>n.toLowerCase())).size!==ids.length
  const list=entries.filter(e=>(e.title+' '+items(e).join(' ')).toLowerCase().includes(search.trim().toLowerCase()))
  function edit(next:Entry['kind'],entry?:Entry) {
    setKind(next)
    setEditing(entry)
    setTitle(entry?.title || '')
    setText(entry?items(entry).join('\n'):'')
  }
  return <section>
    <button className="toggle" aria-expanded={open} onClick={()=>setOpen(!open)}>
      Question bank & invitations · {entries.length-templates.length} questions / {templates.length} templates {open?'−':'+'}
    </button>
    {open && <fieldset disabled={busy}>
      <nav>
        <button aria-pressed={kind==='question'} onClick={()=>edit('question')}>New question</button>
        <button aria-pressed={kind==='template'} onClick={()=>edit('template')}>New template</button>
      </nav>
      <form onSubmit={async event=>{
        event.preventDefault()
        if(await run('library',{kind,title,questions:lines(text),id:editing?.id,revision:editing?.revision})) edit(kind)
      }}>
        <label>{kind==='question'?'Question label':'Template name'}
          <input required maxLength={80} value={title} onChange={e=>setTitle(e.target.value)}/>
        </label>
        <label>{kind==='question'?'Question text':'Template questions (one per line, up to 10)'}
          <textarea required rows={kind==='question'?2:5} value={text} maxLength={kind==='question'?500:5010}
            onChange={e=>setText(e.target.value)}/>
        </label>
        <button>{editing?'Save changes':kind==='question'?'Save question':'Save template'}</button>
        {editing && <button type="button" onClick={()=>edit(kind)}>Cancel edit</button>}
      </form>
      <h3>Department library</h3>
      <input aria-label="Search library" placeholder="Search labels, templates or questions" value={search} onChange={e=>setSearch(e.target.value)}/>
      {list.map(e=><article key={e.id}>
        <strong>{e.kind==='question'?'Question':'Template'} · {e.title} · v{e.revision}</strong>
        <p>{items(e).join('\n')}</p>
        {kind==='template' && e.kind==='question' && <button type="button"
          onClick={()=>setText([...lines(text),...items(e)].join('\n'))}>Add to template</button>}
        <button onClick={()=>edit(e.kind,e)}>Edit</button>
        <button className="danger" onClick={async()=>{
          if(confirm('Delete this entry? Existing interviews keep their original questions.') && await run('remove',e) && editing?.id===e.id) edit(kind)
        }}>Delete</button>
      </article>)}
      {!list.length && <p>No matching entries.</p>}
      <h3>Batch invitations</h3>
      <form onSubmit={async event=>{
        event.preventDefault()
        if(!selected || batch || duplicate) return
        const hours=Number(new FormData(event.currentTarget).get('hours'))
        if(await run('batch',{names:ids,id:selected.id,revision:selected.revision,hours})) setNames('')
      }}>
        <label>Interview template<select required value={selected?choice:''} onChange={e=>setChoice(e.target.value)}>
          <option value="">Select a saved template</option>
          {templates.map(e=><option key={e.id} value={version(e)}>{e.title} · v{e.revision} (#{e.id})</option>)}
        </select></label>
        {selected && <ol>{items(selected).map((q,i)=><li key={i}>{q}</li>)}</ol>}
        <label>Application IDs (one per line, up to 100)
          <textarea required rows={4} value={names} onChange={e=>setNames(e.target.value)}/>
        </label>
        {duplicate && <p role="alert">Remove duplicate IDs before continuing.</p>}
        <label>Batch validity (hours)<input required name="hours" type="number" min={1} max={720} defaultValue={168}/></label>
        <button disabled={!!batch || duplicate || !selected || !ids.length || ids.length>100}>Generate batch · {ids.length} applicants</button>
      </form>
    </fieldset>}
    {batch && <article>
      <h3>Generated {batch.invites.length} codes</h3>
      <p>Expires {new Date(batch.expires).toLocaleString('en-GB')}. Codes disappear on refresh. Send each applicant only their own code.</p>
      {batch.invites.map(i=><p key={i.name}>{i.name} <code>{i.code}</code></p>)}
      <button onClick={()=>exportList(batch)}>Download list (JSON)</button>
      <button className="danger" onClick={()=>{if(confirm('Have you saved all codes? Clearing them is permanent.')) clear()}}>Clear codes</button>
    </article>}
  </section>
}
