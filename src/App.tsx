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

export default function App() {
  const [practiceMode,setPracticeMode]=useState(false)
  const [model,setModel]=useState<Model>()
  const [session, setSession] = useState<Session | null>(null)
  const [upload,setUpload]=useState('')
  const [draftNote,setDraftNote]=useState('')
  const [batch,setBatch]=useState<Batch|null>(null)
  const [filter,setFilter]=useState('')
  const [search,setSearch]=useState('')
  const visible=session?.teacher?session.rows.filter(r=>{
    const matches=(r.name+' '+(r.source||'')).toLowerCase().includes(search.trim().toLowerCase())
    const expired=r.expires && Date.parse(r.expires)<=Date.now()
    const state=r.revoked?'Revoked':expired?'Expired':'Accessible'
    return matches && (!filter || filter===status(r) || filter===state)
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
    return <details key={r.id}>
      <summary>#{r.id} {r.name} · {status(r)}{r.revoked?' · Revoked':r.expires && Date.parse(r.expires)<=Date.now()?' · Expired':''}</summary>
      {r.source==='AI practice' && !r.submitted && !r.revoked && <button disabled={busy} onClick={()=>void run('restore-turn',{id:r.id})}>Reopen expired question after device failure</button>}
      {r.source && <p>Template · {r.source}</p>}
      {r.expires && <p>Access expires {new Date(r.expires).toLocaleString('en-GB')}</p>}
      {!r.revoked && <button className="danger" disabled={busy} onClick={()=>{
        if(confirm('Revoking access will prevent further answers and status checks. Continue?')) void run('revoke',{id:r.id})
      }}>Revoke code</button>}
      {!r.practice && questions(r).map((q,i) => <div key={i}><h3>{q}</h3><p>{answers[i] || (r.recorded?'See recording':'No answer yet')}</p>
</div>)}
      {clips.length>0 && session?.teacher && session.role!=='teacher' &&
        <button className="danger" disabled={busy} onClick={()=>{
          if(confirm('Delete all answer recordings? Confirmed answers and feedback will remain.')) void run('erase-video',{id:r.id,practice:true})
        }}>Delete answer recordings</button>}
      {!!r.recorded && <>
        <Playback id={r.id}/>
        {session?.teacher && session.role!=='teacher' &&
          <button className="danger" disabled={busy} onClick={()=>{
            if(confirm('Delete the recording, transcript and summary? Written responses and reviews will remain.')) void run('erase-video',{id:r.id})
          }}>Delete recording</button>}
      </>}
      {r.submitted && <p>Submitted {new Date(r.submitted).toLocaleString('en-GB')}</p>}
      {r.practice && ['pending','failed'].includes(JSON.parse(r.practice).evaluation) && <button disabled={busy}
        onClick={()=>void run('practice-evaluate',{id:r.id})}>Check or retry AI evaluation</button>}
      {r.practice && <PracticeReport row={r}/>}
      {r.submitted && !r.practice && <Review model={model} key={r.note_version} row={r} busy={busy} run={run}/>}
      {r.review ? <><b>Internal review · {r.reviewer}</b><p>{r.review}</p>{r.followup && <p>Follow-up · {r.followup}</p>}</> : r.submitted &&
        <form onSubmit={submit('review', r.id)}>
          <label>Internal review (staff only)<textarea required name="review" maxLength={3000}/></label>
          <label>Follow-up (optional)<input name="followup" maxLength={1000}/></label>
          <button disabled={busy}>Complete review</button>
        </form>}
      {r.submitted && <button className="export" disabled={busy} onClick={()=>download(r)}>Export report (TXT)</button>}
    </details>
  }

  if(session && !session.teacher && session.practice) return <main className="interview">
    {error && <p role="alert" id="notice">{error}</p>}
    <section><Practice row={session} busy={busy} run={run}/></section>
  </main>
  return <>
    <header><strong>NNS / Admissions Interviews</strong>
      {session && <button disabled={busy} onClick={() => run('logout')}>Sign out</button>}
    </header>
    <main>
      <p id="notice" role="alert">{error}</p>
      {!session ? busy ? 'Loading…' : <LoginPage register={submit('register')} submit={submit('login')} /> :
        session.teacher ? <>
          <h1>Interview management</h1>
          <p>{session.school} / {session.department} · {session.role==='root'?'Platform admin':session.role==='admin'?'Department admin':'Interviewer'}</p>
          <div className="stats">{['Not submitted','Awaiting review','Reviewed'].map(label=>
            <button key={label} aria-pressed={filter===label} onClick={()=>{setSearch('');setFilter(filter===label?'':label)}}>
              {label} <b>{session.rows.filter(r=>status(r)===label).length}</b>
            </button>)}</div>
          <Models select={setModel} busy={busy}/>
          {session.role!=='teacher' && <section>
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
          <Library entries={session.library} run={run} busy={busy} batch={batch} clear={()=>setBatch(null)}/>
          <section>
            <h2>Create interview</h2>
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
          <h2>Interview records · {visible.length} / {session.rows.length}</h2>
          <label>Find a student<input type="search" placeholder="Application ID or template name" value={search} onChange={e=>setSearch(e.target.value)}/></label>
          <label>Filter records<select value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">All statuses</option>
            {['Not submitted','Awaiting review','Reviewed','Accessible','Revoked','Expired'].map(f=><option key={f}>{f}</option>)}
          </select></label>
          <button disabled={busy} onClick={() => run('state')}>Refresh records</button>
          {visible.map(record)}
          {!visible.length && <p>No matching interviews.</p>}
        </> : <section>
          <h1 className={session.practice?'practice-name':undefined}>{session.name} · {status(session)}</h1>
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
}
