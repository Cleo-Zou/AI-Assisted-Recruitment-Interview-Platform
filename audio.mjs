import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const local=path=>fileURLToPath(new URL(path,import.meta.url))

let tail=Promise.resolve()
export function analyseClip(bytes,cfg){
  const result=tail.then(()=>run(bytes,cfg))
  tail=result.catch(()=>{})
  return result
}
function run(bytes,{duration,video,pcm}){
  return new Promise((resolve,reject)=>{
    const python=local(process.platform==='win32'?'.speech/Scripts/python.exe':'.speech/bin/python')
    const worker=spawn(python,['-I','-B',local(pcm==='playback'?'playback.py':'audio_analysis.py'),String(duration),pcm?'pcm':video?'video':'audio'],{
      windowsHide:true,timeout:120000,env:{...process.env,HF_HUB_OFFLINE:'1',PYTHONIOENCODING:'utf-8'}
    })
    const output=[]
    worker.stdout.on('data',part=>output.push(part))
    worker.stderr.resume()
    worker.stdin.on('error',reject)
    worker.on('error',reject)
    worker.on('close',code=>{
      if(code!==0) return reject(Error('Audio analysis failed'))
      if(pcm==='playback') return resolve(Buffer.concat(output))
      try{resolve(JSON.parse(Buffer.concat(output).toString()))}catch(e){reject(e)}
    })
    worker.stdin.end(bytes)
  })
}

export function playbackCopy(bytes){
  return run(bytes,{pcm:'playback'})
}
