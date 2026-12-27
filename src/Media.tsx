import {Icon} from './Brand'
import {useEffect,useRef,useState} from 'react'

async function request(path:string, body:object, signal:AbortSignal){
  const response=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal})
  if(!response.ok) throw new Error(String(response.status))
  return response
}

export function Playback({id,turn,audioOnly}:{id:number,turn?:number,audioOnly?:boolean}){
  const [open,setOpen]=useState(false)
  const [failed,setFailed]=useState(false)
  const src='/playback/'+id+(turn?'/'+turn:'')
  const error=()=>{setOpen(false);setFailed(true)}
  if(!open) return <button className="play" onClick={()=>setOpen(true)}><Icon name="play" size={16}/>{failed?'Playback failed. Retry':turn?'Play answer '+turn:'Load recording'}</button>
  return audioOnly?<audio controls src={src} onError={error} aria-label="Answer audio"/>:
    <video controls playsInline src={src} onError={error} aria-label="Interview playback"/>
}

type Oral={version:number,setup:boolean,video:boolean,duration:number,ready:(value:boolean)=>void,
  show:(question:string)=>void,submit:(upload:string)=>Promise<boolean>}
type Props={id:number,busy:boolean,change?:(value:string)=>void,oral?:Oral}
const clock=(n:number)=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0')
const limit=180
const chunk=196608

export function Recorder({id,busy,change=()=>{},oral}:Props){
  const video=oral?.video??true
  const mimeType=video?'video/webm;codecs=vp8,opus':'audio/webm;codecs=opus'
  const sending=useRef(false)
  const [phase,setPhase]=useState('idle')
  const [message,setMessage]=useState('')
  const [seconds,setSeconds]=useState(limit)
  const [url,setUrl]=useState('')
  const [level,setLevel]=useState(0)
  const preview=useRef<HTMLVideoElement>(null)
  const stream=useRef<MediaStream>()
  const rec=useRef<MediaRecorder>()
  const audio=useRef<AudioContext>()
  const meter=useRef(0)
  const timer=useRef<number>()
  const recording=useRef<Blob>()
  const upload=useRef({key:'',index:0})
  const controller=useRef<AbortController>()
  const objectUrl=useRef('')

  function closeDevices(){
    clearInterval(timer.current)
    cancelAnimationFrame(meter.current)
    if(audio.current) void audio.current.close()
    audio.current=undefined
    if(rec.current){
      rec.current.onstop=null
      rec.current.ondataavailable=null
      rec.current.onerror=null
      if(rec.current.state!=='inactive') rec.current.stop()
      rec.current=undefined
    }
    stream.current?.getTracks().forEach(t=>t.stop())
    stream.current=undefined
    if(preview.current) preview.current.srcObject=null
  }

  function release(){
    controller.current?.abort()
    closeDevices()
    if(objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    recording.current=undefined
  }
  useEffect(()=>{
    if(oral && !oral.setup) void devices()
    return release
  },[])

  function reset(note=''){
    release()
    oral?.ready(false)
    oral?.show('')
    if(upload.current.key) void request('discard',{id,version:oral?.version,key:upload.current.key},new AbortController().signal).catch(()=>{})
    upload.current={key:'',index:0}
    setUrl('')
    setMessage(note)
    setPhase('idle')
    change('')
  }

  async function devices(){
    const ctl=new AbortController()
    controller.current=ctl
    setMessage('')
    setPhase('checking')
    change('pending')
    try{
      if(!MediaRecorder.isTypeSupported(mimeType)) throw Error()
      const live=await navigator.mediaDevices.getUserMedia({
        audio:true,video:video && {width:{ideal:640},height:{ideal:360},frameRate:{ideal:20}}
      })
      if(ctl.signal.aborted){live.getTracks().forEach(t=>t.stop());return}
      stream.current=live
      live.getTracks().forEach(t=>t.onended=()=>reset('Device disconnected. Check your camera and microphone.'))
      preview.current!.srcObject=live
      const context=new AudioContext()
      audio.current=context
      const analyser=context.createAnalyser()
      analyser.fftSize=256
      context.createMediaStreamSource(live).connect(analyser)
      const samples=new Uint8Array(256)
      function read(){
        analyser.getByteTimeDomainData(samples)
        setLevel(Math.max(...samples.map(v=>Math.abs(v-128))))
        meter.current=requestAnimationFrame(read)
      }
      read()
      setSeconds(0)
      setPhase('ready')
      oral?.ready(true)
    }catch{if(!ctl.signal.aborted) reset('Camera or microphone unavailable. Check permissions and WebM support.')}
  }

  useEffect(()=>{
    if(!oral || oral.setup || phase!=='ready') return
    const signal=controller.current!.signal
    let disposed=false
    async function startClock(){
      try{
        const {remaining,question}=await (await request('practice-clock',{id,version:oral!.version},signal)).json()
        if(disposed || signal.aborted) return
        if(remaining<=0) return reset('Time expired. Ask staff to reopen this question, then refresh.')
        oral!.show(question)
        const end=performance.now()+remaining
        const tick=()=>{
          const left=end-performance.now()-oral!.duration*1000
          if(left>0) setSeconds(Math.ceil(left/1000))
          else{
            clearInterval(timer.current)
            if(end<=performance.now()) reset('Time expired. Contact staff.')
            else begin(end)
          }
        }
        timer.current=window.setInterval(tick,80)
        tick()
      }catch{if(!disposed&&!signal.aborted) reset('Could not start this question. Refresh to reconnect.')}
    }
    void startClock()
    return ()=>{disposed=true}
  },[phase,oral?.setup,oral?.version])

  useEffect(()=>{
    if(!oral || !['recording','finishing','sending','preview'].includes(phase)) return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[phase,!!oral])

  function finish(){
    const active=rec.current
    if(active?.state!=='recording') return
    clearInterval(timer.current)
    setPhase('finishing')
    active.stop() // ondataavailable delivers the final chunk before onstop.
  }

  function begin(deadline?:number){
    try{
      const r=new MediaRecorder(stream.current!,{mimeType,videoBitsPerSecond:700000,audioBitsPerSecond:64000})
      rec.current=r
      const parts:Blob[]=[]
      r.ondataavailable=e=>{if(e.data.size) parts.push(e.data)}
      r.onerror=()=>reset('Recording failed. Check devices again.')
      r.onstop=()=>{
        closeDevices()
        const file=new Blob(parts,{type:mimeType})
        if(file.size<32 || file.size>24*1024*1024) return reset('Clip empty or larger than 24 MiB. Record again.')
        recording.current=file
        if(oral){void send();return}
        objectUrl.current=URL.createObjectURL(file)
        setUrl(objectUrl.current)
        setPhase('preview')
      }
      r.start(500)
      setSeconds(oral?.duration??limit)
      setPhase('recording')
      const end=deadline??performance.now()+limit*1000
      timer.current=window.setInterval(()=>{
        const remaining=Math.max(0,Math.ceil((end-performance.now())/1000))
        setSeconds(remaining)
        if(!remaining) finish()
      },80)
    }catch{reset('Unable to record. Check your devices.')}
  }

  async function send(){
    if(sending.current || !recording.current) return
    sending.current=true
    try{await uploadRecording()}finally{sending.current=false}
  }

  async function uploadRecording(){
    const file=recording.current!
    const u=upload.current
    const signal=controller.current!.signal
    setPhase('sending')
    async function post(path:string,body:object){
      const result=await (await request(path,{id,version:oral?.version,...body},signal)).json()
      signal.throwIfAborted()
      return result
    }
    try{
      if(!u.key) u.key=(await post('upload',{size:file.size,consent:true})).key
      while(u.index*chunk<file.size){
        const start=u.index*chunk
        setMessage('Uploading '+Math.floor(start/file.size*100)+'%')
        const bytes=new Uint8Array(await file.slice(start,start+chunk).arrayBuffer())
        let binary=''
        for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
        u.index=(await post('part',{key:u.key,index:u.index,data:btoa(binary)})).next
      }
      if(oral){
        setMessage('Saving your answer…')
        const saved=await oral.submit(u.key)
        if(!saved && !signal.aborted){
          setMessage('Could not confirm this answer. Retry or refresh to check your progress.')
          setPhase('preview')
        }
        return
      }
      setPhase('uploaded')
      setMessage('Upload complete. Submit within 15 minutes.')
      change(u.key)
      timer.current=window.setTimeout(()=>{
        upload.current={key:'',index:0}
        change('pending')
        setMessage('Temporary upload expired. Upload again.')
        setPhase('preview')
      },900000)
    }catch(e){
      if(signal.aborted) return
      if(e instanceof Error && e.message==='409') upload.current={key:'',index:0}
      setMessage('Upload interrupted. Check your connection and sign-in, then retry.')
      setPhase('preview')
    }
  }

  const live=['ready','checking','recording'].includes(phase)
  if(oral) return <fieldset disabled={busy} className="oral">
    {oral.setup && (phase==='idle'||phase==='checking') && <div className="device"><Icon name={video?'Interviews':'mic'} size={36}/><span>{video?'Camera and microphone':'Microphone'} access required</span></div>}
    {phase==='idle' && <button type="button" onClick={devices}>{oral.setup?(video?'Enable camera and microphone':'Enable microphone'):'Reconnect devices'}</button>}
    {phase==='checking' && <p>Checking your devices…</p>}
    {live && phase!=='checking' && !oral.setup && <div className={'time '+phase} role="timer">
      <span>{phase==='recording'?'● Recording':'Prepare'}</span><b>{clock(seconds)}</b>
    </div>}
    <video hidden={!live||!video} ref={preview} muted autoPlay playsInline aria-label="Camera preview"/>
    {live && phase!=='checking' && <div className="mic">
      <span><Icon name="mic" size={15}/>Mic on <meter min={0} max={128} value={level}/></span>
      {video && <span>Camera ready</span>}
    </div>}
    {phase==='recording' && <button type="button" className="stop" onClick={finish}>Finish Answer</button>}
    {message && <p role="status">{message}</p>}
    {phase==='preview' && <button type="button" onClick={send}>Retry saving</button>}
  </fieldset>
  return <fieldset className="media" disabled={busy}>
    <legend>Video answer (optional)</legend>
    {phase==='idle' && <>
      <p>Record all answers in one clip, up to 3 minutes or 24 MiB. Your department can play the submitted recording. Videos stay in the local database until deleted. You can also answer in writing.</p>
      <button type="button" onClick={devices}>Check camera and microphone</button>
    </>}
    <video hidden={!live} ref={preview} muted autoPlay playsInline aria-label="Camera preview"/>
    {live && <label>Microphone level <meter min={0} max={128} value={level}/></label>}
    {phase==='ready' && <button type="button" onClick={()=>begin()}>Start recording</button>}
    {phase==='recording' && <>
      <strong>Recording · {seconds} seconds left </strong>
      <button type="button" onClick={()=>{if(rec.current?.state==='recording') rec.current.stop()}}>Stop recording</button>
    </>}
    {url && <video src={url} controls playsInline aria-label="Review recording"/>}
    {message && <p aria-live="polite">{message}</p>}
    {phase==='preview' && <button type="button" onClick={send}>Consent and upload</button>}
    {phase!=='idle' && <button type="button" className="danger" onClick={()=>reset()}>Close and discard</button>}
  </fieldset>
}
