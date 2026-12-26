import {useEffect,useRef,useState} from 'react'

async function request(path:string, body:object, signal:AbortSignal){
  const response=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal})
  if(!response.ok) throw new Error(String(response.status))
  return response
}

export function Playback({id}:{id:number}){
  const [url,setUrl]=useState('')
  const [label,setLabel]=useState('加载面试录像')
  const current=useRef<AbortController>()
  useEffect(()=>()=>{current.current?.abort(); if(url) URL.revokeObjectURL(url)},[url])
  async function load(){
    const ctl=new AbortController()
    current.current=ctl
    setLabel('加载中…')
    try{
      const blob=await (await request('playback',{id},ctl.signal)).blob()
      if(!ctl.signal.aborted) setUrl(URL.createObjectURL(blob))
    }catch{setLabel('加载失败，点击重试')}
  }
  return url?<video controls playsInline src={url} aria-label="面试回放"/>:
    <button disabled={label==='加载中…'} onClick={load}>{label}</button>
}

type Props={id:number,busy:boolean,change:(value:string)=>void}
const limit=180
const chunk=196608

export function Recorder({id,busy,change}:Props){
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
  useEffect(()=>release,[])

  function reset(note=''){
    release()
    if(upload.current.key) void request('discard',{id,key:upload.current.key},new AbortController().signal).catch(()=>{})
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
      if(!MediaRecorder.isTypeSupported('video/webm')) throw Error()
      const live=await navigator.mediaDevices.getUserMedia({
        audio:true,video:{width:{ideal:640},height:{ideal:360},frameRate:{ideal:20}}
      })
      if(ctl.signal.aborted){live.getTracks().forEach(t=>t.stop());return}
      stream.current=live
      live.getTracks().forEach(t=>t.onended=()=>reset('设备已断开，请重新检测。'))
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
      setPhase('ready')
    }catch{if(!ctl.signal.aborted) reset('无法使用设备，请检查权限和 WebM 支持，或继续文字作答。')}
  }

  function begin(){
    try{
      const r=new MediaRecorder(stream.current!,{mimeType:'video/webm',videoBitsPerSecond:700000,audioBitsPerSecond:64000})
      rec.current=r
      const parts:Blob[]=[]
      r.ondataavailable=e=>{if(e.data.size) parts.push(e.data)}
      r.onerror=()=>reset('录制失败，请重新检测设备。')
      r.onstop=()=>{
        closeDevices()
        const file=new Blob(parts,{type:'video/webm'})
        if(file.size<32 || file.size>24*1024*1024) return reset('录像为空或超过 24 MiB，请重新录制。')
        recording.current=file
        objectUrl.current=URL.createObjectURL(file)
        setUrl(objectUrl.current)
        setPhase('preview')
      }
      r.start(1000)
      setSeconds(limit)
      setPhase('recording')
      const end=Date.now()+limit*1000
      timer.current=window.setInterval(()=>{
        const remaining=Math.max(0,Math.ceil((end-Date.now())/1000))
        setSeconds(remaining)
        if(!remaining && r.state==='recording') r.stop()
      },250)
    }catch{reset('无法录制，请检查设备。')}
  }

  async function send(){
    const file=recording.current!
    const u=upload.current
    const signal=controller.current!.signal
    setPhase('sending')
    async function post(path:string,body:object){
      const result=await (await request(path,{id,...body},signal)).json()
      signal.throwIfAborted()
      return result
    }
    try{
      if(!u.key) u.key=(await post('upload',{size:file.size,consent:true})).key
      while(u.index*chunk<file.size){
        const start=u.index*chunk
        setMessage('正在上传 '+Math.floor(start/file.size*100)+'%')
        const bytes=new Uint8Array(await file.slice(start,start+chunk).arrayBuffer())
        let binary=''
        for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
        u.index=(await post('part',{key:u.key,index:u.index,data:btoa(binary)})).next
      }
      setPhase('uploaded')
      setMessage('上传完成，请在 15 分钟内提交面试。')
      change(u.key)
      timer.current=window.setTimeout(()=>{
        upload.current={key:'',index:0}
        change('pending')
        setMessage('临时上传已过期，请重新上传。')
        setPhase('preview')
      },900000)
    }catch(e){
      if(signal.aborted) return
      if(e instanceof Error && e.message==='409') upload.current={key:'',index:0}
      setMessage('上传中断，请检查网络和登录状态后重试。')
      setPhase('preview')
    }
  }

  const live=['ready','checking','recording'].includes(phase)
  return <fieldset className="media" disabled={busy}>
    <legend>音视频作答（可选）</legend>
    {phase==='idle' && <>
      <p>可用一段录像按顺序回答全部问题，最多 3 分钟、24 MiB。检测只在本机预览。上传并提交后，本院系教师可回放，录像保存在本地数据库，当前不会自动删除。也可只填写文字。</p>
      <button type="button" onClick={devices}>检测摄像头和麦克风</button>
    </>}
    <video hidden={!live} ref={preview} muted autoPlay playsInline aria-label="设备预览"/>
    {live && <label>麦克风音量 <meter min={0} max={128} value={level}/></label>}
    {phase==='ready' && <button type="button" onClick={begin}>开始录制</button>}
    {phase==='recording' && <>
      <strong>录制中 · 剩余 {seconds} 秒 </strong>
      <button type="button" onClick={()=>{if(rec.current?.state==='recording') rec.current.stop()}}>结束录制</button>
    </>}
    {url && <video src={url} controls playsInline aria-label="本机回看"/>}
    {message && <p aria-live="polite">{message}</p>}
    {phase==='preview' && <button type="button" onClick={send}>同意并上传录像</button>}
    {phase!=='idle' && <button type="button" className="danger" onClick={()=>reset()}>关闭并舍弃录像</button>}
  </fieldset>
}
