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
      题库与批量邀请 · {entries.length-templates.length} 题 / {templates.length} 套模板 {open?'−':'+'}
    </button>
    {open && <fieldset disabled={busy}>
      <nav>
        <button aria-pressed={kind==='question'} onClick={()=>edit('question')}>新建题目</button>
        <button aria-pressed={kind==='template'} onClick={()=>edit('template')}>新建模板</button>
      </nav>
      <form onSubmit={async event=>{
        event.preventDefault()
        if(await run('library',{kind,title,questions:lines(text),id:editing?.id,revision:editing?.revision})) edit(kind)
      }}>
        <label>{kind==='question'?'题目标签':'模板名称'}
          <input required maxLength={80} value={title} onChange={e=>setTitle(e.target.value)}/>
        </label>
        <label>{kind==='question'?'题目内容':'模板内容（每行一题，最多 10 题，可从下方题库添加）'}
          <textarea required rows={kind==='question'?2:5} value={text} maxLength={kind==='question'?500:5010}
            onChange={e=>setText(e.target.value)}/>
        </label>
        <button>{editing?'保存修改':kind==='question'?'保存题目':'保存模板'}</button>
        {editing && <button type="button" onClick={()=>edit(kind)}>取消编辑</button>}
      </form>
      <h3>院系题库和模板</h3>
      <input aria-label="搜索题库" placeholder="搜索标签、模板或题目内容" value={search} onChange={e=>setSearch(e.target.value)}/>
      {list.map(e=><article key={e.id}>
        <strong>{e.kind==='question'?'题目':'模板'} · {e.title} · v{e.revision}</strong>
        <p>{items(e).join('\n')}</p>
        {kind==='template' && e.kind==='question' && <button type="button"
          onClick={()=>setText([...lines(text),...items(e)].join('\n'))}>加入模板</button>}
        <button onClick={()=>edit(e.kind,e)}>编辑</button>
        <button className="danger" onClick={async()=>{
          if(confirm('确认删除？已生成的面试保留原题。') && await run('remove',e) && editing?.id===e.id) edit(kind)
        }}>删除</button>
      </article>)}
      {!list.length && <p>没有匹配的题目或模板。</p>}
      <h3>批量邀请</h3>
      <form onSubmit={async event=>{
        event.preventDefault()
        if(!selected || batch || duplicate) return
        const hours=Number(new FormData(event.currentTarget).get('hours'))
        if(await run('batch',{names:ids,id:selected.id,revision:selected.revision,hours})) setNames('')
      }}>
        <label>面试模板<select required value={selected?choice:''} onChange={e=>setChoice(e.target.value)}>
          <option value="">请选择已保存的模板</option>
          {templates.map(e=><option key={e.id} value={version(e)}>{e.title} · v{e.revision} (#{e.id})</option>)}
        </select></label>
        {selected && <ol>{items(selected).map((q,i)=><li key={i}>{q}</li>)}</ol>}
        <label>申请编号列表（每行一个，最多 100 人）
          <textarea required rows={4} value={names} onChange={e=>setNames(e.target.value)}/>
        </label>
        {duplicate && <p role="alert">本批次有重复编号，请删除重复行。</p>}
        <label>批次有效时长（小时）<input required name="hours" type="number" min={1} max={720} defaultValue={168}/></label>
        <button disabled={!!batch || duplicate || !selected || !ids.length || ids.length>100}>批量生成 · {ids.length} 人</button>
      </form>
    </fieldset>}
    {batch && <article>
      <h3>已生成 {batch.invites.length} 个面试码</h3>
      <p>截止于 {new Date(batch.expires).toLocaleString()}。刷新后无法找回明码。请分别交给对应申请人，切勿转发整份清单。</p>
      {batch.invites.map(i=><p key={i.name}>{i.name}　<code>{i.code}</code></p>)}
      <button onClick={()=>exportList(batch)}>下载清单 JSON</button>
      <button className="danger" onClick={()=>{if(confirm('已保存全部面试码？清除后无法找回。')) clear()}}>清除明码</button>
    </article>}
  </section>
}
