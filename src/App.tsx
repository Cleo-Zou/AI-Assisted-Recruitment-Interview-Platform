import {Recorder,Playback} from './Media'
import Library, {type Entry, type Batch} from './Library'
import { useEffect, useState, type FormEvent } from 'react'
import LoginPage from './pages/LoginPage'

type Interview = {
  expires: string | null
  name: string
  questions: string
  submitted: string | null
  reviewed: string | null
}
type RecordRow = Interview & {id: number, recorded:boolean|number, source:string|null, revoked: string | null, reviewer: string | null, review: string | null, answers: string | null}
type Staff = {id:number, email:string|null, disabled:string|null, school:string, department:string, deadline:string}
type Session = {teacher: true, library:Entry[], rows: RecordRow[], role:string, school:string, department:string, staff:Staff[]} | (Interview & {teacher?: false, id:number, draft:string|null, draft_version:number})
const status = (r: Interview) => r.reviewed ? '已复核' : r.submitted ? '待复核' : '待作答'
const questions = (r: Interview): string[] => JSON.parse(r.questions)

async function api<T>(path: string, data: object = {}): Promise<T> {
  const response = await fetch('/' + path, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
  })
  if (!response.ok) throw response.status
  return response.json()
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [upload,setUpload]=useState('')
  const [draftNote,setDraftNote]=useState('')
  const [batch,setBatch]=useState<Batch|null>(null)
  const [filter,setFilter]=useState('')
  const [search,setSearch]=useState('')
  const visible=session?.teacher?session.rows.filter(r=>{
    const matches=(r.name+' '+(r.source||'')).toLowerCase().includes(search.trim().toLowerCase())
    const expired=r.expires && Date.parse(r.expires)<=Date.now()
    const state=r.revoked?'已撤销':expired?'已过期':'可访问'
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
      if (action === 'draft') {
        const {draft_version}=await api<{draft_version:number}>('draft',data)
        setSession(old=>old && !old.teacher ? {...old,draft_version} : old)
        setDraftNote('草稿已保存 · '+new Date().toLocaleTimeString())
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
        setSession(null)
        setUpload('')
        setDraftNote('')
        setBatch(null)
        setSearch('')
        setFilter('')
        setActivation('')
        setInvite('')
        if (action !== 'state') setError('凭证无效、已过期或权限已被撤销。')
      } else {
        setError(e === 409 && (action==='draft'||action==='submit') ?
          '其他窗口已修改草稿或提交答案。请先复制当前内容，再刷新核对。' : e === 429 ? '尝试过于频繁，请一分钟后再试。' : e === 409 ? '邮箱已注册或记录已更新，请核对后重试。' : e === 400 ?
          '请检查输入内容及题目长度。' : '请求失败，请刷新确认最新状态。')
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
        {name: fields.name, hours:Number(fields.hours), questions: String(fields.questions).split('\n').filter(q => q.trim())} :
        action === 'submit' && session && !session.teacher ? {id:session.id,version:session.draft_version,upload,answers: data.getAll('answer')} : {...fields, id}
      if (await run(action, payload)) form.reset()
    }
  }

  function record(r: RecordRow) {
    const answers: string[] = r.answers ? JSON.parse(r.answers) : []
    return <details key={r.id}>
      <summary>#{r.id}　{r.name} · {status(r)}{r.revoked?' · 已撤销':r.expires && Date.parse(r.expires)<=Date.now()?' · 已过期':''}</summary>
      {r.source && <p>面试模板 · {r.source}</p>}
      {r.expires && <p>访问截止 {new Date(r.expires).toLocaleString()}</p>}
      {!r.revoked && <button className="danger" disabled={busy} onClick={()=>{
        if(confirm('撤销后，学生将无法继续作答或查看状态。确认撤销？')) void run('revoke',{id:r.id})
      }}>撤销面试码</button>}
      {questions(r).map((q,i) => <div key={i}><h3>{q}</h3><p>{answers[i] || (r.recorded?'见录像':'尚未作答')}</p></div>)}
      {!!r.recorded && <>
        <Playback id={r.id}/>
        {session?.teacher && session.role!=='teacher' &&
          <button className="danger" disabled={busy} onClick={()=>{
            if(confirm('永久删除该面试的录像？文字和审核记录将保留。')) void run('erase-video',{id:r.id})
          }}>删除录像</button>}
      </>}
      {r.submitted && <p>提交时间 {new Date(r.submitted).toLocaleString()}</p>}
      {r.review ? <><b>内部复核意见 · {r.reviewer}</b><p>{r.review}</p></> : r.submitted &&
        <form onSubmit={submit('review', r.id)}>
          <label>内部复核意见（仅教师可见）<textarea required name="review" maxLength={3000}/></label>
          <button disabled={busy}>完成复核</button>
        </form>}
    </details>
  }

  return <>
    <header><strong>NNS　/　招生面试</strong>
      {session && <button disabled={busy} onClick={() => run('logout')}>退出</button>}
    </header>
    <main>
      <p id="notice" role="alert">{error}</p>
      {!session ? busy ? '加载中…' : <LoginPage register={submit('register')} submit={submit('login')} /> :
        session.teacher ? <>
          <h1>面试管理</h1>
          <p>{session.school} / {session.department} · {session.role==='root'?'平台管理员':session.role==='admin'?'院系管理员':'教师'}</p>
          {session.role!=='teacher' && <section>
            <h2>{session.role==='root'?'开通院系工作区':'邀请教师'}</h2>
            <form onSubmit={submit('staff')}>
              {session.role==='root' && <>
                <label>学校<input name="school" required maxLength={100}/></label>
                <label>院系<input name="department" required maxLength={100}/></label>
              </>}
              <button disabled={busy}>生成教职员邀请码</button>
            </form>
            {activation && <p id="activation">邀请码仅可使用一次，24 小时有效，请单独保存。{'\n'}{activation}</p>}
            {session.staff.map(m=><p key={m.id}>#{m.id} {m.school} / {m.department} · {m.email || (Date.parse(m.deadline)<=Date.now()?'已过期':'待激活')}　
              {m.disabled?'已停用':<button className="danger" disabled={busy} onClick={()=>{
                if(confirm(session.role==='root'?'将停用整个院系的教职员账号，确认继续？':'确认停用该教师？')) void run('disable',{id:m.id})
              }}>停用</button>}
            </p>)}
          </section>}
          <Library entries={session.library} run={run} busy={busy} batch={batch} clear={()=>setBatch(null)}/>
          <section>
            <h2>创建面试</h2>
            <form onSubmit={submit('invite')}>
              <label>申请编号<input name="name" required maxLength={80}/></label>
              <label>面试题（每行一题，最多 10 题，每题 500 字）
                <textarea name="questions" rows={4} maxLength={5010} required/>
              </label>
              <label>有效时长（小时）<input name="hours" type="number" min={1} max={720} defaultValue={168} required/></label>
              <button disabled={busy}>生成面试码</button>
            </form>
            <p id="invite">{invite && '请单独保存并交给申请人，刷新后不再显示。\n' + invite}</p>
          </section>
          <h2>学生面试记录 · {visible.length} / {session.rows.length}</h2>
          <label>查找学生<input type="search" placeholder="申请编号或模板名称" value={search} onChange={e=>setSearch(e.target.value)}/></label>
          <label>筛选记录<select value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">全部状态</option>
            {['待作答','待复核','已复核','可访问','已撤销','已过期'].map(f=><option key={f}>{f}</option>)}
          </select></label>
          <button disabled={busy} onClick={() => run('state')}>更新记录</button>
          {visible.map(record)}
          {!visible.length && <p>没有匹配的面试记录。</p>}
        </> : <section>
          <h1>{session.name} · {status(session)}</h1>
          {session.expires && <p>访问截止 {new Date(session.expires).toLocaleString()}</p>}
          {session.submitted ? <p>答案已保存，无需重复提交。</p> :
            <form key={session.id} onSubmit={submit('submit')} onInput={()=>setDraftNote('当前修改尚未保存')}>
              <p>登录有效期为 1 小时。离开前请保存草稿，之后使用同一面试码恢复。提交后不能修改。</p>
              <Recorder id={session.id} busy={busy} change={setUpload}/>
              {questions(session).map((q,i) => <label key={i}>{i+1}. {q}
                <textarea name="answer" rows={4} maxLength={3000} required={!upload} readOnly={busy}
                  defaultValue={session.draft ? JSON.parse(session.draft)[i] : ''}/></label>)}
              <p role="status">{draftNote || (session.draft?'已恢复上次保存的草稿':'')}</p>
              <button type="button" disabled={busy} onClick={e=>{
                const answers=new FormData(e.currentTarget.form!).getAll('answer')
                void run('draft',{answers,id:session.id,version:session.draft_version})
              }}>保存草稿</button>
              <button disabled={busy || upload==='pending'}>提交面试</button>
            </form>}
        </section>}
    </main>
  </>
}
