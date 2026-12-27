import {authorize,type Model} from './Models'
import {useState} from 'react'

export type ReviewData = {
  id:number
  recorded:boolean|number
  note_version:number
  transcript:string|null
  notes:string|null
}
type Notes={created:string, provider?:string, model:string, items:{source:number,quote:string,summary:string}[]}

async function post(path:string, data:object){
  const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(!res.ok) throw res.status
  return res
}

// Decode only the audio track. Send mono 16 kHz PCM to the local recognizer.
async function audio(id:number){
  const blob=await (await post('playback',{id})).arrayBuffer()
  return decodeAudio(blob)
}

export async function decodeAudio(blob:ArrayBuffer){
  const input=await new OfflineAudioContext(1,1,16000).decodeAudioData(blob)
  if(input.duration>185) throw Error('duration')
  const ctx=new OfflineAudioContext(1,input.length,16000)
  const src=ctx.createBufferSource()
  src.buffer=input
  src.connect(ctx.destination)
  src.start()
  const mono=(await ctx.startRendering()).getChannelData(0)
  const pcm=Int16Array.from(mono,v=>Math.max(-1,Math.min(1,v))*32767)
  const bytes=new Uint8Array(pcm.buffer)
  let binary=''
  for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(binary)
}

export default function Review({row,busy,run,model}:{model?:Model,row:ReviewData,busy:boolean,run:(action:string,data:object)=>Promise<boolean>}){
  const [text,setText]=useState(row.transcript||'')
  const [lang,setLang]=useState('en-US')
  const [message,setMessage]=useState('')
  const [working,setWorking]=useState(false)
  const dirty=text!==(row.transcript||'')
  const notes:Notes|null=row.notes?JSON.parse(row.notes):null
  const ref={id:row.id,version:row.note_version}
  async function transcribe(){
    if(text && !confirm('Replace the draft transcript? Saved text will remain until you save again.')) return
    setWorking(true)
    setMessage('Transcribing locally…')
    try{
      const pcm=await audio(row.id)
      const data=await (await post('speech',{...ref,pcm,lang})).json()
      if(data.text) setText(data.text)
      setMessage(data.text?'Check against the recording before saving.':'No speech detected. Enter a transcript manually.')
    }catch(error){
      setMessage(error instanceof Error?'Audio decoding failed · '+error.name:'Transcription failed ('+String(error)+'). Check your session and speech components.')
    }
    finally{setWorking(false)}
  }
  return <fieldset className="media" disabled={busy||working}>
    <legend>Review assistant</legend>
    {!!row.recorded && <>
      <label>Recording language<select value={lang} onChange={e=>setLang(e.target.value)}>
        <option value="zh-CN">Mandarin · Windows Speech</option><option value="en-US">English · Whisper small.en</option>
      </select></label>
      <button onClick={transcribe}>Transcribe locally</button>
      <label>Transcript (editable)<textarea value={text} rows={4} maxLength={12000} onChange={e=>setText(e.target.value)}/></label>
      <button disabled={!dirty} onClick={()=>run('transcript',{...ref,text})}>Save transcript</button>
      {dirty && <p>Saving clears the old summary. Save changes before leaving.</p>}
    </>}
    <p>Only written answers and saved transcripts are included, up to 6,000 characters. Check quotes before writing your own review.</p>
    <button disabled={dirty||!model} onClick={async()=>{
      if(!model) return
      const target=authorize(model)
      if(!target) return
      setMessage(model.model+'  is preparing a summary…')
      await run('notes',{...ref,...target})
      setMessage('')
    }}>{!model?'Select a model first':notes?'Regenerate summary':model.external?'Generate external summary':'Generate local summary'}</button>
    <p aria-live="polite">{message}</p>
    {notes && !dirty && <>
      <p>{notes.provider||'Ollama'} · {notes.model} · {new Date(notes.created).toLocaleString('en-GB')} · Only verified quotes are shown</p>
      {notes.items.map(i=><article key={i.source}>
        <strong>{i.source?'Question '+i.source+' ':'Transcript'}</strong>
        <p>{i.summary}</p><blockquote>{i.quote}</blockquote>
      </article>)}
    </>}
  </fieldset>
}
