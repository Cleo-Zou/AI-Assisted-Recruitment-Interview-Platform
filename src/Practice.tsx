import {Icon} from './Brand'
import {useEffect,useState} from 'react'
import Resume from './Resume'
import {Recorder,Playback} from './Media'

type Evidence={turn:number,quote:string}
type Fact={label:string,quote:string}
type Feedback=Evidence & {key:string,criterion:string,level:string,reason:string,advice:string}
type Assessment={turn:number,understanding:string,dimensions:(Omit<Feedback,'criterion'> & {observation:string})[],
  strengths:string,gaps:string,structure:string,assessment:string}
type Overall={strengths:string,gaps:string,consistency:string,advice:string}
type Delivery={turn:number,duration:number,speech:number,pace?:number,pauses?:number,pauseSeconds?:number,continuity?:number,fillers?:number,volume?:number,source:string}
type Result={
  major:string,projects:Fact[],skills:Fact[],anchors:string[],resume?:string,
  follow?:Evidence,followUps?:(Evidence & {fallback?:boolean})[],report?:(Feedback|Assessment)[],overall?:Overall,model?:string,
  settings?:{video:boolean,prep:number,duration:number,follow:number},evaluation?:string,clips?:{turn:number}[]
}
type RecordData={id:number,practice:string|null,questions:string,answers?:string|null,delivery?:string|null}
const parse=(row:RecordData):Result=>JSON.parse(row.practice!)
function measures(m:Delivery){
  return [
    ['Response Duration',m.duration+' s'],
    ['Speaking Pace',m.pace==null?'Unavailable':m.pace+' words/min'],
    ['Pauses',m.pauses==null?'Unavailable':m.pauses+' · '+m.pauseSeconds+' s'],
    ['Filler Words',String(m.fillers??'Unavailable')],
    ['Speech Continuity',m.continuity==null?'Unavailable':m.continuity+'%'],
    ['Volume Consistency',m.volume==null?'Unavailable':m.volume+' dB SD']
  ]
}
const explanation='Local measurements. Pace includes internal pauses. Pauses are speech gaps of at least 0.4 s. Continuity is the share of the first-to-last speech interval outside those gaps. Volume is the standard deviation of 100 ms speech levels. Pace and filler counts depend on transcription, which may omit um or uh.'
const status=(r:Result)=>r.evaluation==='disabled'?'AI evaluation disabled.':r.evaluation==='pending'?'Evaluation in progress. Refresh records to check.':r.evaluation==='insufficient'?'Incomplete transcript. Review the recordings manually.':'Evaluation unavailable. Review the evidence manually.'
function source(r:Result,i:number){
  if(i<3) return 'Resume · '+r.anchors[i]
  const f=r.followUps?.[i-3]||r.follow
  if(!f || !f.quote) return 'Fallback question · No verified model citation'
  return 'Follow-up to answer '+f.turn+' · '+f.quote
}
function quality(r:Result,questions:string[]){
  const sections=(r.report||[]).map(d=>{
    if(!('dimensions' in d)) return {title:d.key+' · '+d.level,lines:[d.criterion,'Answer '+d.turn+' · '+d.quote,d.reason,d.advice]}
    return {title:'Question '+d.turn+' · '+questions[d.turn-1],lines:[
      'Question Understanding · '+d.understanding,
      ...d.dimensions.flatMap(x=>[x.key,'Rating · '+x.level,'Observation · '+x.observation,
        'Evidence · '+(x.quote||'Insufficient Evidence'),'Reasoning · '+x.reason,'Improvement · '+x.advice]),
      'Answer Strengths · '+d.strengths,'Areas for Improvement · '+d.gaps,
      'Suggested Answer Structure · '+d.structure,'Overall Question Assessment · '+d.assessment]}
  })
  const o=r.overall
  if(o) sections.push({title:'Overall Interview Assessment',lines:['Strengths · '+o.strengths,
    'Main gaps · '+o.gaps,'Consistency · '+o.consistency,'Recommendations · '+o.advice]})
  return sections
}
export function reportLines(row:RecordData){
  const r=parse(row), answers=JSON.parse(row.answers||'[]')
  const delivery:Delivery[]=JSON.parse(row.delivery||'[]')
  return ['',r.major,'A. Answer Quality',r.model||status(r),
    ...quality(r,JSON.parse(row.questions)).flatMap(s=>[s.title,...s.lines]),
    'B. Verbal Delivery',delivery.length?explanation:'No measurements available.',
    ...delivery.flatMap(m=>['Question '+m.turn,...measures(m).map(pair=>pair.join(' · '))]),
    'C. Evidence & Review',r.resume||'Resume excerpts only',
    ...JSON.parse(row.questions).flatMap((q:string,i:number)=>['Question '+(i+1)+' · '+q,source(r,i),
      answers[i]||'No transcript',r.clips?.some(c=>c.turn===i+1)?'Recording available in staff portal':'No recording'])]
}
export function PracticeReport({row}:{row:RecordData}){
  const r=parse(row)
  const answers:string[]=JSON.parse(row.answers||'[]')
  const delivery:Delivery[]=JSON.parse(row.delivery||'[]')
  return <article className="practice report">
    <h2>{r.major}</h2>
    {r.settings && <p>{r.settings.prep}s preparation · {r.settings.duration}s maximum per answer · {r.settings.video?'Video and audio':'Audio only'}</p>}
    <nav className="jump">{[['quality','Answer quality'],['delivery','Verbal delivery'],['evidence','Resume & recordings'],['review','Teacher review']].map(([id,name])=>
      <a key={id} href={'#'+id}>{name}</a>)}</nav>
    <h2 id="quality">A. Answer Quality</h2>
    <p>{r.report?r.model+' · AI assessment of transcripts only. Verify against the recordings.':status(r)}</p>
    {quality(r,JSON.parse(row.questions)).map(({title,lines},i)=><details className="analysis" open={i===0||title==='Overall Interview Assessment'} key={i}>
      <summary>{title}</summary><div>
      {lines.map((line,j)=>{
        const split=line.indexOf(' · ')
        if(line.startsWith('Evidence · ')) return <blockquote key={j}>{line}</blockquote>
        return split<0?<h4 key={j}>{line}</h4>:<p key={j}><b>{line.slice(0,split)}</b> · {line.slice(split+3)}</p>
      })}
    </div></details>)}
    <h2 id="delivery">B. Verbal Delivery</h2>
    <p>{delivery.length?explanation:'No measurements available for this interview.'}</p>
    {delivery.map(m=><article key={m.turn}><b>Answer {m.turn} · {m.source}</b>

      <div className="rules">{measures(m).map(([key,value])=><div key={key}><small>{key}</small><br/><b>{value}</b></div>)}</div>
    </article>)}
    <h2 id="evidence">C. Evidence &amp; Review</h2>
    <details className="analysis"><summary>Applicant resume</summary><div>
    {r.resume && <p>{r.resume}</p>}
    {[...r.projects,...r.skills].map((f,i)=><p key={i}><b>{f.label}</b> · {f.quote}</p>)}
    </div></details>
    {JSON.parse(row.questions).map((q:string,i:number)=><article key={i}>
      <div className="eyebrow">Answer {i+1}</div><h3>{q}</h3><p>{source(r,i)}</p>
      {r.clips?.some(c=>c.turn===i+1) && <Playback id={row.id} turn={i+1} audioOnly={r.settings?.video===false}/>}
      <p><b>{r.settings?'Automatic transcript':'Recorded response'}</b>{' · '}{answers[i]||'No transcript available'}</p>
    </article>)}
    <h3>Teacher review</h3>
  </article>
}

type Props={
  row:RecordData & {id:number,draft_version:number,submitted:string|null}
  busy:boolean
  run:(action:string,data:object)=>Promise<boolean>
}
export default function Practice({row,busy,run}:Props){
  const [ready,setReady]=useState(false)
  const [question,show]=useState('')
  useEffect(()=>{show('');window.scrollTo(0,0)},[row.draft_version])
  if(row.submitted) return <div className="completed">
    <div className="seal"><Icon name="check" size={40}/></div><h1>Interview Completed</h1>
    <p>Thank you for attending the interview.</p>
    <p>Your interview responses have been successfully submitted. The results will be reviewed by the relevant department. Please wait for further notification.</p>
  </div>
  const {settings:cfg,count,started,hasQuestion}=JSON.parse(row.practice!)
  const ref={id:row.id,version:row.draft_version}
  const generate=(major?:string,resumeKey?:string)=>run('practice-generate',{...ref,major,resumeKey})
  if(started&&!hasQuestion) return <div className="completed">
    {busy?'Preparing the next question…':<button onClick={()=>generate()}>Reconnect to interview</button>}
  </div>
  return <div className={started?'practice live':'practice prep'}>
    {!started?<div className="brief"><div className="eyebrow">Interview preparation</div><h1>Before you start</h1>
      <div className="rules"><strong>{3+cfg.follow} questions</strong><strong>{cfg.prep}s preparation</strong><strong>{cfg.duration}s maximum per answer</strong></div>
      <p>Three initial questions and {cfg.follow} follow-up {cfg.follow===1?'question':'questions'}. Each recording starts automatically after preparation and ends when you select Finish Answer or time runs out. Stay on this page. You cannot skip, pause or change an answer.</p>
      <p>Your department receives your resume, {cfg.video?'video and audio':'audio only'}, transcripts and delivery measurements{cfg.evaluate?' with AI-assisted review':''}. Speak in English. Check your devices below.</p>
    </div>:question && <div className="question">
      <div className="progress">{Array.from({length:3+cfg.follow},(_,i)=><span key={i} className={i===count?'now':i<count?'past':''}/>)}</div>
      <small>Question {count+1} of {3+cfg.follow}{count>=3?' · Follow-up':''}</small><h2>{question}</h2>
    </div>}
    <div className={started?'stage':'panel equipment'}>
    {!started && <h2><Icon name={cfg.video?'Interviews':'mic'}/>Device check</h2>}
    <Recorder key={count} id={row.id} busy={busy} oral={{setup:!started,video:cfg.video,duration:cfg.duration,
      version:ref.version,ready:setReady,show,submit:upload=>run('practice-answer',{...ref,upload})}}/>
    </div>
    {!started && <Resume id={row.id} version={ref.version} ready={ready} disabled={busy} generate={generate}/>}
    {!started && busy && <p role="status">Preparing your interview…</p>}
  </div>
}
