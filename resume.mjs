import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'

let running=false
export async function extractResume({kind,data}){
  if(!['pdf','docx'].includes(kind)||typeof data!=='string') throw {status:400}
  const bytes=Buffer.from(data,'base64')
  if(bytes.length>5*1024*1024) throw {status:413}
  if(running) throw {status:429}
  running=true
  try{
    return await new Promise((resolve,reject)=>{
      const child=spawn(process.platform==='win32'?'python':'python3',
        ['-P','-B',fileURLToPath(new URL('resume.py',import.meta.url)),kind],
        {windowsHide:true,timeout:12000,stdio:['pipe','pipe','ignore']})
      let output=''
      child.stdout.on('data',part=>output+=part)
      child.on('error',reject)
      child.stdin.on('error',()=>{})
      child.on('close',code=>{
        if(code!==0) return reject(Error())
        try{resolve(JSON.parse(output))}catch{reject(Error())}
      })
      child.stdin.end(bytes)
    })
  }catch{
    return {error:'Local parsing failed or timed out. Try a different document.'}
  }finally{running=false}
}
