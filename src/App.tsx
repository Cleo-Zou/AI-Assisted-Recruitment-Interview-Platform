import {Brand,Icon} from './Brand'
import Practice,{PracticeReport,reportLines} from './Practice'
import {Models,type Model} from './Models'
import Review,{type ReviewData} from './Review'
import {Recorder,Playback} from './Media'
import Library, {type Entry, type Batch} from './Library'
import { useEffect, useState, type FormEvent } from 'react'
import LoginPage from './pages/LoginPage'

type Interview = {
  practice:string|null
  delivery?:string|null
  expires: string | null
  name: string
  questions: string
  submitted: string | null
  reviewed: string | null
}
type RecordRow = Interview & ReviewData & { followup:string|null, source:string|null, revoked: string | null, reviewer: string | null, review: string | null, answers: string | null}
type Staff = {id:number, email:string|null, disabled:string|null, school:string, department:string, deadline:string}
type Session = {teacher: true, library:Entry[], rows: RecordRow[], role:string, school:string, department:string, staff:Staff[]} | (Interview & {teacher?: false, id:number, draft:string|null, draft_version:number})
const status = (r: Interview) => r.reviewed ? 'Reviewed' : r.submitted ? 'Awaiting review' : 'Not submitted'
const questions = (r: Interview): string[] => JSON.parse(r.questions)

async function api<T>(path: string, data: object = {}): Promise<T> {
  const response = await fetch('/' + path, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
  })
  if (!response.ok) throw response.status
  return response.json()
}

const pages=['Overview','Interviews','Candidates','Evaluations','Departments','AI Models','Settings'] as const
type Page=typeof pages[number] | 'Create Interview'
const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()
const programme=(r:RecordRow)=>r.practice?JSON.parse(r.practice).major:''
const stages=['Not submitted','Awaiting review','Reviewed']

export default function App() {
  const [page,setPage]=useState<Page>('Overview')
  const [selected,setSelected]=useState<number>()
  const [menu,setMenu]=useState(false)
  function go(next:Page,id?:number,stage=''){
    setMenu(false)
    setPage(next)
    setSelected(id)
    setSearch('')
    setFilter(stage)
    setError('')
    window.scrollTo(0,0)
  }

  const [practiceMode,setPracticeMode]=useState(false)
  const [model,setModel]=useState<Model>()
  const [session, setSession] = useState<Session | null>(null)
  useEffect(()=>{if(!session) {setPage('Overview');setSelected(undefined);setMenu(false)}},[session])
  const [upload,setUpload]=useState('')
  const [draftNote,setDraftNote]=useState('')
  const [batch,setBatch]=useState<Batch|null>(null)
  const [filter,setFilter]=useState('')
  const [search,setSearch]=useState('')
  const visible=session?.teacher?session.rows.filter(r=>{
    const matches=(r.name+' '+(r.source||'')+' '+(programme(r)||'')).toLowerCase().includes(search.trim().toLowerCase())
    const expired=r.expires && Date.parse(r.expires)<=Date.now()
    const state=r.revoked?'Revoked':expired?'Expired':'Accessible'
    return (page!=='Evaluations'||!!r.submitted) && matches && (!filter || filter===status(r) || filter===state)
  }):[]
  const [invite, setInvite] = useState('')
  const [activation,setActivation]=useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)

  async function run(action: string, data: object = {}) {
    setBusy(true)
    setDraftNote('')
    setError('')
    try {
      if(action==='practice-answer'){
        const saved=await api<{generate:boolean,version:number}>(action,data)
        if(saved.generate){
          const current=await api<Session>('state')
          setSession(current)
          if(!current.teacher && current.draft_version===saved.version && current.id===Reflect.get(data,'id'))
            await api('practice-generate',{id:current.id,version:saved.version})
        }
      } else if (action === 'draft') {
        const {draft_version}=await api<{draft_version:number}>('draft',data)
        setSession(old=>old && !old.teacher ? {...old,draft_version} : old)
        setDraftNote('Draft saved · '+new Date().toLocaleTimeString('en-GB'))
        return true
      } else if (action === 'batch') {
        setBatch(await api<Batch>('batch',data))
      } else if (action === 'staff') {
        setActivation((await api<{code:string}>('staff',data)).code)
      } else if (action === 'invite') {
        const result = await api<{code: string}>('invite', data)
        setInvite(result.code)
      } else if (action !== 'state') {
        await api(action, data)
      }
      if (action === 'logout') {
        setPracticeMode(false)
        setModel(undefined)
        setSession(null)
        setUpload('')
        setDraftNote('')
        setBatch(null)
        setSearch('')
        setFilter('')
        setActivation('')
        setInvite('')
      } else {
        setSession(await api<Session>('state'))
      }
      return true
    } catch (e) {
      if (e === 401) {
        setPracticeMode(false)
        setModel(undefined)
        setSession(null)
        setUpload('')
        setDraftNote('')
        setBatch(null)
        setSearch('')
        setFilter('')
        setActivation('')
        setInvite('')
        if (action !== 'state') setError('Invalid or expired credentials. Access may have been revoked.')
      } else {
        if(action==='practice-answer' && e===503){setError('Recording could not be processed. Retry saving or contact staff.');return false}
        if(action==='restore-turn'){setError('Only an expired, unsaved question can be reopened.');return false}
        if(action.startsWith('practice-')){
          setError(e===422?'Include a project and the skills you used.':e===409?'Progress changed. Refresh to continue.':e===400?'Enter a nonempty answer.':
            e===429?'Local model busy. Try again shortly.':e===502?'Model output failed validation. Try again.':
            'Check that Ollama and qwen3.5:4b are available, then retry.')
          return false
        }
        setError(e===412?'Model configuration changed. Refresh the model list.':e===502?'Request rejected. Check model settings.':e===503?'Model unavailable or evidence not verified. Manual review is still available.':e===422?'Provide answers or a saved transcript, up to 6,000 characters total.':e === 409 && (action==='draft'||action==='submit') ?
          'Another window changed the draft. Copy your edits before refreshing.' : e === 429 ? 'Too many attempts. Try again in one minute.' : e === 409 ? 'Email already registered or record changed. Check and retry.' : e === 400 ?
          'Check your input and question length.' : 'Request failed. Refresh to check the latest status.')
      }
      return false
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void run('state')
  }, [])

  function submit(action: string, id?: number) {
    return async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (busy) return
      if(action==='submit' && upload==='pending') return
      const form = event.currentTarget
      const data = new FormData(form)
      const fields = Object.fromEntries(data)
      const payload = action === 'invite' ?
        {practice:practiceMode,settings:practiceMode?{prep:Number(fields.prep),duration:Number(fields.duration),
          follow:Number(fields.follow),video:data.has('video'),evaluate:data.has('evaluate')}:undefined,name: fields.name, hours:Number(fields.hours), questions: String(fields.questions).split('\n').filter(q => q.trim())} :
        action === 'submit' && session && !session.teacher ? {id:session.id,version:session.draft_version,upload,answers: data.getAll('answer')} : {...fields, id}
      if (await run(action, payload)) form.reset()
    }
  }

  function download(r:RecordRow){
    if(!r.submitted || !session?.teacher) return
    const answers:string[]=JSON.parse(r.answers||'[]')
    const lines=[
      'NNS · Interview report (internal)',session.school+' / '+session.department,
      'Application ID  '+r.name,'Interview #'+r.id,'Submitted  '+new Date(r.submitted).toLocaleString('en-GB'),
      'Status  '+status(r)
    ]
    if(!r.practice) questions(r).forEach((q,i)=>lines.push('',(i+1)+'. '+q,answers[i]||'See recording'))
    if(r.practice) lines.push(...reportLines(r))
    if(r.transcript) lines.push('','Saved transcript',r.transcript)
    if(r.notes){
      const notes=JSON.parse(r.notes)
      lines.push('','AI summary (verify against source)',notes.model+' · '+notes.created)
      for(const item of notes.items) lines.push(item.source?'Question '+item.source+' ':'Recording',item.summary,'Source  '+item.quote)
    }
    if(r.review) lines.push('','Staff review',r.reviewer+' · '+r.reviewed,r.review,'Follow-up  '+(r.followup||'None'))
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/plain;charset=utf-8'}))
    a.download='NNS-review-'+r.id+'.txt'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }

  function record(r: RecordRow) {
    const answers: string[] = r.answers ? JSON.parse(r.answers) : []
    const clips:{turn:number}[]=r.practice?JSON.parse(r.practice).clips||[]:[]
    return <section className="panel dossier" key={r.id}>
      <div className="rowhead"><div className="identity"><span className="avatar">{initials(r.name)}</span>
        <div><h2>{r.name}</h2><small>Interview #{r.id} · {programme(r)||r.source||'Fixed questions'}</small></div>
      </div><span className={'badge s'+stages.indexOf(status(r))}>{status(r)}</span></div>
      {r.revoked?<p>Access revoked</p>:r.expires && Date.parse(r.expires)<=Date.now() && <p>Access expired</p>}
      <div className="recordMeta">
      {r.source==='AI practice' && !r.submitted && !r.revoked && <button disabled={busy} onClick={()=>void run('restore-turn',{id:r.id})}>Reopen expired question after device failure</button>}
      {r.source && !r.practice && <p>Template · {r.source}</p>}
      {r.expires && <p>Access expires {new Date(r.expires).toLocaleString('en-GB')}</p>}
      {r.submitted && <small>Submitted {new Date(r.submitted).toLocaleString('en-GB')}</small>}
      </div>
      {!r.practice && questions(r).map((q,i) => <div key={i}><h3>{q}</h3><p>{answers[i] || (r.recorded?'See recording':'No answer yet')}</p>
</div>)}
      {!!r.recorded && <Playback id={r.id}/>}
      {r.practice && ['pending','failed'].includes(JSON.parse(r.practice).evaluation) && <button disabled={busy}
        onClick={()=>void run('practice-evaluate',{id:r.id})}>Check or retry AI evaluation</button>}
      {r.practice && <PracticeReport row={r}/>}
      {r.submitted && !r.practice && <Review model={model} key={r.note_version} row={r} busy={busy} run={run}/>}
      <div id="review" className="reviewBox">
      {r.review ? <><b>Internal review · {r.reviewer}</b><p>{r.review}</p>{r.followup && <p>Follow-up · {r.followup}</p>}</> : r.submitted &&
        <form onSubmit={submit('review', r.id)}>
          <label>Internal review (staff only)<textarea required name="review" maxLength={3000}/></label>
          <label>Follow-up (optional)<input name="followup" maxLength={1000}/></label>
          <button disabled={busy}>Complete review</button>
        </form>}
      {r.submitted && <button className="export" disabled={busy} onClick={()=>download(r)}>Export report (TXT)</button>}
      </div>
      <div className="recordingActions">
      {!r.revoked && <button className="danger" disabled={busy} onClick={()=>{
        if(confirm('Revoking access will prevent further answers and status checks. Continue?')) void run('revoke',{id:r.id})
      }}>Revoke code</button>}
      {clips.length>0 && session?.teacher && session.role!=='teacher' &&
        <button className="danger" disabled={busy} onClick={()=>{
          if(confirm('Delete all answer recordings? Confirmed answers and feedback will remain.')) void run('erase-video',{id:r.id,practice:true})
        }}>Delete answer recordings</button>}
      {!!r.recorded && session?.teacher && session.role!=='teacher' &&
          <button className="danger" disabled={busy} onClick={()=>{
            if(confirm('Delete the recording, transcript and summary? Written responses and reviews will remain.')) void run('erase-video',{id:r.id})
          }}>Delete recording</button>}
      </div>
    </section>
  }

  if(!session) return busy?<div className="loading"><Brand/>Loading…</div>:<LoginPage error={error} register={submit('register')} submit={submit('login')}/>
  const notice=<p id="notice" role="alert">{error}</p>
  const logout=<button className="link" disabled={busy} onClick={()=>run('logout')}><Icon name="exit"/>Sign out</button>
  if(!session.teacher) return <>
    <header className="studentBar"><Brand/>{session.practice?<span className="meta">Admissions interview</span>:logout}</header>
    <main className="interview">{notice}
      {session.practice?<Practice row={session} busy={busy} run={run}/>:<section className="panel">          <h1>{session.name} · {status(session)}</h1>
          {session.expires && <p>Access expires {new Date(session.expires).toLocaleString('en-GB')}</p>}
          {session.submitted ? <p>Answers saved. No need to resubmit.</p> :
            <form key={session.id} onSubmit={submit('submit')} onInput={()=>setDraftNote('Unsaved changes')}>
              <p>Sessions last one hour. Save a draft before leaving. Use the same code to resume. Submitted answers are final.</p>
              <Recorder id={session.id} busy={busy} change={setUpload}/>
              {questions(session).map((q,i) => <label key={i}>{i+1}. {q}
                <textarea name="answer" rows={4} maxLength={3000} required={!upload} readOnly={busy}
                  defaultValue={session.draft ? JSON.parse(session.draft)[i] : ''}/></label>)}
              <p role="status">{draftNote || (session.draft?'Saved draft restored':'')}</p>
              <button type="button" disabled={busy} onClick={e=>{
                const answers=new FormData(e.currentTarget.form!).getAll('answer')
                void run('draft',{answers,id:session.id,version:session.draft_version})
              }}>Save draft</button>
              <button disabled={busy || upload==='pending'}>Submit interview</button>
            </form>}
</section>}
    </main>
  </>
  const role=session.role==='root'?'Platform admin':session.role==='admin'?'Department admin':'Interviewer'
  const workspace=<div className="identity"><span className="avatar">{initials(session.school)}</span>
    <div><strong>{role}</strong><small>{session.school} / {session.department}</small></div></div>
  const current=session.rows.find(r=>r.id===selected)
  const overview=page==='Overview'
  const listing=['Interviews','Candidates','Evaluations'].includes(page)
  const rows=overview?session.rows.slice(0,6):visible
  const active=page==='Create Interview'?'Interviews':page
  const createButton=<button onClick={()=>go('Create Interview')}><Icon name="plus"/>Create Interview</button>
  return <div className="dashboard" onKeyDown={e=>{if(e.key==='Escape')setMenu(false)}}>
    {menu && <button className="scrim" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
    <aside className={menu?'expanded':''}>
      <Brand/>
      <nav aria-label="Dashboard">
        {pages.map((name,i)=><div key={name}>
          {i===0 && <div className="eyebrow">Workspace</div>}
          {i===4 && <div className="eyebrow">Administration</div>}
          <button aria-current={active===name?'page':undefined} onClick={()=>go(name)}><Icon name={name}/>{name}</button>
        </div>)}
      </nav>
      <footer>{logout}</footer>
    </aside>
    <div className="workspace">
      <header className="top"><button className="link hamburger" aria-label="Open navigation" aria-expanded={menu} onClick={()=>setMenu(true)}><Icon name="menu"/></button>
        <span className="crumb"><Icon name="Departments"/>Admissions <span>/</span> <b>{active}</b></span>
        <Brand/>{workspace}
      </header>
      <main className="canvas">
        {notice}
        {(current||page==='Create Interview') && <button className="link back" onClick={()=>{if(current){setSelected(undefined);window.scrollTo(0,0)}else go('Interviews')}}>← Back to {active}</button>}
        <div className="rowhead pagehead">
          <h1>{current?page==='Candidates'?'Candidate profile':'Interview details':page}</h1>
          {!current && (overview||page==='Interviews') && createButton}
          {current && <button className="secondary" disabled={busy} onClick={()=>run('state')}><Icon name="refresh"/>Refresh records</button>}
        </div>
        {overview && <div className="stats">
          {['Total Interviews','Not Submitted','Awaiting Review','Reviewed'].map((label,i)=>{
            const count=i?session.rows.filter(r=>status(r)===stages[i-1]).length:session.rows.length
            return <button key={label} onClick={()=>go('Interviews',undefined,stages[i-1])}>
              <span className="statIcon"><Icon name={(['Interviews','clock','Evaluations','check'] as const)[i]} size={19}/></span>
              <span>{label}</span><b>{count}</b></button>
          })}
        </div>}
        <div className="model sheetWidth" hidden={page!=='AI Models'}>
          <Models select={setModel} busy={busy}/>
          <p>Summary model selection applies to fixed interviews. Timed interviews use local Qwen 3.5 4B.</p>
        </div>
        <div hidden={page!=='Departments'}>
          {session.role==='teacher' && <section className="sheet"><h2>Your department</h2>{workspace}<p>Contact your department administrator to manage staff access.</p></section>}
          {session.role!=='teacher' && <section className="sheet">
            <h2>{session.role==='root'?'Create department workspace':'Invite staff'}</h2>
            <form onSubmit={submit('staff')}>
              {session.role==='root' && <>
                <label>University<input name="school" required maxLength={100}/></label>
                <label>Department<input name="department" required maxLength={100}/></label>
              </>}
              <button disabled={busy}>Generate staff invitation</button>
            </form>
            {activation && <p id="activation">One use only. Expires in 24 hours. Save it now.{'\n'}{activation}</p>}
            {session.staff.map(m=><p key={m.id}>#{m.id} {m.school} / {m.department} · {m.email || (Date.parse(m.deadline)<=Date.now()?'Expired':'Pending activation')}
              {m.disabled?'Disabled':<button className="danger" disabled={busy} onClick={()=>{
                if(confirm(session.role==='root'?'Disable all staff accounts in this department?':'Disable this staff account?')) void run('disable',{id:m.id})
              }}>Disable</button>}
            </p>)}
          </section>}
        </div>
        <div hidden={page!=='Create Interview'}>
          <section className="sheet">
            <form onSubmit={submit('invite')}>
              <label>Application ID<input name="name" required maxLength={80}/></label>
              <label>Interview format<select value={practiceMode?'ai':'fixed'} onChange={e=>setPracticeMode(e.target.value==='ai')}>
                <option value="fixed">Fixed questions · Text or video</option>
                <option value="ai">AI practice · Timed interview</option>
              </select></label>
              {practiceMode && <fieldset className="settings">
                <legend>Interview settings</legend>
                <div className="rules">
                  <label>Preparation Time (s)<input name="prep" type="number" min={0} max={120} defaultValue={10} required/></label>
                  <label>Maximum Answer Duration (s)<input name="duration" type="number" min={5} max={180} defaultValue={60} required/></label>
                  <label>Follow-up Questions<input name="follow" type="number" min={0} max={2} defaultValue={1} required/></label>
                </div>
                <label><input type="checkbox" name="video" defaultChecked/> Video Recording</label>
                <label><input type="checkbox" name="evaluate" defaultChecked/> AI Evaluation</label>
                <p>Audio is always recorded. Turning off AI evaluation disables the rubric. Qwen still generates questions.</p>
              </fieldset>}
              {!practiceMode && <label>Questions (one per line, up to 10, 500 characters each)
                <textarea name="questions" rows={4} maxLength={5010} required/>
              </label>}
              <label>Valid for (hours)<input name="hours" type="number" min={1} max={720} defaultValue={168} required/></label>
              <button disabled={busy}>Generate interview code</button>
            </form>
            <p id="invite">{invite && 'Save this code and share it privately. It disappears after refresh.\n' + invite}</p>
          </section>
        </div>
        <div className="library" hidden={page!=='Interviews'||!!current}>
          <Library entries={session.library} run={run} busy={busy} batch={batch} clear={()=>setBatch(null)}/>
        </div>
        {page==='Settings' && <section className="sheet shortcuts">
          <h2>Account &amp; workspace</h2>{workspace}
          {(['Departments','AI Models','Create Interview'] as const).map((name,i)=><button key={name} className="link" onClick={()=>go(name)}>
            <Icon name={name==='Create Interview'?'Interviews':name}/>{['Department access','Summary model preferences','Configure a new interview'][i]}<Icon name="arrow"/></button>)}
          {logout}
        </section>}
        {current && record(current)}
        {listing && !current && <div className="filters">
          <label>Find a student<input type="search" placeholder="ID, programme or template" value={search} onChange={e=>setSearch(e.target.value)}/></label>
          <label>Filter records<select value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">All statuses</option>
            {[...(page==='Evaluations'?stages.slice(1):stages),'Accessible','Revoked','Expired'].map(f=><option key={f}>{f}</option>)}
          </select></label>
          <button disabled={busy} onClick={() => run('state')}><Icon name="refresh"/>Refresh records</button>
        </div>}
        {(overview||listing) && !current && <section className="records">
          <div className="rowhead"><h2>{overview?'Recent Interviews':page==='Candidates'?'Candidate profiles':page==='Evaluations'?'Submitted interviews':'Interview records'}</h2>
            {overview?<div><button className="link" disabled={busy} aria-label="Refresh records" onClick={()=>run('state')}><Icon name="refresh" size={16}/></button><button className="link" onClick={()=>go('Interviews')}>View all<Icon name="arrow" size={16}/></button></div>:<small>{rows.length} records</small>}
          </div>
          <table><thead><tr><th>Candidate</th><th>Programme</th><th>Status</th><th>Submitted</th><th aria-label="Actions"/></tr></thead>
            <tbody>{rows.map(r=><tr key={r.id}>
              <td><div className="identity"><span className="avatar">{initials(r.name)}</span><div><strong>{r.name}</strong>
                <small>#{r.id}{r.revoked?' · Revoked':r.expires&&Date.parse(r.expires)<=Date.now()?' · Expired':''}</small></div></div></td>
              <td>{programme(r)||'—'}</td>
              <td><span className={'badge s'+stages.indexOf(status(r))}>{status(r)}</span></td>
              <td>{r.submitted?<>{new Date(r.submitted).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}<small>{new Date(r.submitted).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}</small></>:'—'}</td>
              <td><button className="link" aria-label={'View '+r.name+' interview '+r.id} onClick={()=>{if(overview)setPage('Interviews');setSelected(r.id);window.scrollTo(0,0)}}>View<Icon name="arrow" size={15}/></button></td>
            </tr>)}</tbody>
          </table>
          {!rows.length && <div className="empty"><Icon name={page==='Candidates'?'Candidates':'Interviews'} size={28}/>
            <h3>{overview?'No interviews yet':'No matching records'}</h3>
            <p>{overview?'Create an interview to invite your first candidate.':page==='Evaluations'?'Submitted interviews appear here for review.':'Try a different search or filter.'}</p></div>}
        </section>}
      </main>
    </div>
  </div>
}
