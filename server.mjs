import {analyseClip,playbackCopy} from './audio.mjs'
import {extractResume} from './resume.mjs'
import {available,selectModel} from './models.mjs'
import {summarize,recognize,practiceStep} from './assistant.mjs'
import {createServer} from 'node:http'
import {connect} from './database.mjs'
import {promisify} from 'node:util'
import {scrypt,timingSafeEqual} from 'node:crypto'
const derive=promisify(scrypt)
import {randomBytes,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const token=()=>randomBytes(24).toString('hex')
const hash=s=>createHash('sha256').update(s).digest('hex')
function check(ok,status=400){if(!ok) throw {status}}
function field(s,max=3000){
  check(typeof s==='string' && s.trim() && s.length<=max)
  return s.trim()
}
const columns=['clip1','clip2','clip3','clip4','clip5']
function settings(input={}){
  const {prep=10,duration=60,follow=1,video=true,evaluate=true}=input
  for(const [n,min,max] of [[prep,0,120],[duration,5,180],[follow,0,2]])
    check(Number.isInteger(n)&&n>=min&&n<=max)
  check(typeof video==='boolean'&&typeof evaluate==='boolean')
  return {prep,duration,follow,video,evaluate}
}
export function start(file,secret,port=0){
  const ready=connect(file)
  let processing=false
  const copies=new Map()
  async function serveMedia(req,res,bytes,type){
    const digest=createHash('sha256').update(bytes).digest('hex')
    if(!copies.has(digest)){
      if(copies.size>=2) copies.delete(copies.keys().next().value)
      copies.set(digest,playbackCopy(bytes).catch(()=>{copies.delete(digest);return bytes}))
    }
    const media=await copies.get(digest)
    const size=media.length
    const range=req.headers.range
    let start=0,end=size-1
    res.setHeader('Accept-Ranges','bytes')
    if(range){
      const match=/^bytes=(\d*)-(\d*)$/.exec(range)
      if(match){
        start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]))
        if(match[1] && match[2]) end=Math.min(end,Number(match[2]))
      }
      if(!match || start>end){
        res.writeHead(416,{'Content-Range':'bytes */'+size})
        return res.end()
      }
      res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
    }
    res.writeHead(range?206:200,{'Content-Type':type,'Content-Length':end-start+1})
    res.end(req.method==='HEAD'?undefined:media.subarray(start,end+1))
  }
  const evaluating=new Set()
  async function evaluate(one,id,practice,questions,answers){
    if(evaluating.has(id)) return
    evaluating.add(id)
    const before=JSON.stringify(practice)
    try{
      let data
      try{
        const target=await selectModel('local:qwen3.5:4b')
        data=(await practiceStep(target,practice,questions,answers,{})).practice
        data.evaluation='complete'
      }catch{data={...practice,evaluation:'failed'}}
      await one('UPDATE interviews SET practice=? WHERE id=? AND practice=? RETURNING id',JSON.stringify(data),id,before)
    }catch{console.error('Evaluation could not be saved')}
    finally{evaluating.delete(id)}
  }
  const attempts=new Map()
  const sessions=new Map()
  const sweep=()=>{
    for(const [key,v] of sessions){
      if(v.until<=Date.now()) sessions.delete(key)
      else if(v.upload?.until<=Date.now()) delete v.upload
    }
  }
  const timer=setInterval(sweep,60000)
  timer.unref()
  const assets=new Map(['index.html','app.js','index.css'].map(f=>[
    '/'+f,readFileSync(new URL('dist/'+f,import.meta.url))]))
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    res.setHeader('X-Content-Type-Options','nosniff')
    const send=(data,status=200)=>{
      res.writeHead(status,{'Content-Type':'application/json'})
      res.end(JSON.stringify(data))
    }
    try{
      const origin='http://127.0.0.1:'+server.address().port
      check(req.headers.host===origin.slice(7),403)
      let path=req.url==='/'?'/index.html':req.url
      if(req.method==='GET' && assets.has(path)){
        res.setHeader('Content-Type',({'/index.html':'text/html','/index.css':'text/css','/app.js':'text/javascript'})[path]+'; charset=utf-8')
        return res.end(assets.get(path))
      }
      const media=['GET','HEAD'].includes(req.method) && /^\/playback\/(\d+)(?:\/(\d+))?$/.exec(path)
      if(media){
        check(!req.headers.origin || req.headers.origin===origin,403)
        check(!req.headers['sec-fetch-site'] || ['same-origin','none'].includes(req.headers['sec-fetch-site']),403)
        path='/playback'
      }else check(req.method==='POST' && req.headers.origin===origin && req.headers['content-type']==='application/json',403)
      let raw=''
      req.setEncoding('utf8')
      for await(const chunk of req){raw+=chunk;check(raw.length<=(path==='/part'?270000:['/speech','/resume'].includes(path)?8000000:100000),413)}
      const b=media?{id:Number(media[1]),turn:media[2]?Number(media[2]):undefined}:JSON.parse(raw)
      check(b && typeof b==='object')
      const cookieName='nns_'+server.address().port+'='
      const key=req.headers.cookie?.split('; ').find(c=>c.startsWith(cookieName))?.slice(cookieName.length)
      sweep()
      const {one,query}=await ready
      const now=()=>new Date().toISOString()
      const later=hours=>new Date(Date.now()+hours*3600000).toISOString()
      if(path==='/login' || path==='/register'){
        const ip=req.socket.remoteAddress
        const recent=(attempts.get(ip)||[]).filter(t=>Date.now()-t<60000)
        check(recent.length<30,429)
        attempts.set(ip,[...recent,Date.now()])
        let identity
        if(b.email!==undefined || path==='/register'){
          const email=field(b.email,160).toLowerCase()
          check(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
          check(typeof b.password==='string' && b.password.length>=12 && b.password.length<=128)
          if(path==='/register'){
            const salt=token()
            const digest=(await derive(b.password,salt,64)).toString('hex')
            const staff=await one(`UPDATE staff SET email=?,salt=?,digest=?,activation=NULL
              WHERE activation=? AND deadline>? AND disabled IS NULL RETURNING id`,
              email,salt,digest,hash(field(b.code,128)),now())
            check(staff,401)
            identity={staff:staff.id}
          }else{
            const staff=await one('SELECT id,salt,digest FROM staff WHERE email=? AND disabled IS NULL',email)
            const digest=await derive(b.password,staff?.salt||token(),64)
            check(staff && timingSafeEqual(digest,Buffer.from(staff.digest,'hex')),401)
            identity={staff:staff.id}
          }
        }else{
          const code=field(b.code,128)
          if(code===secret) identity={root:true}
          else{
            const row=await one(`SELECT id FROM interviews WHERE code=? AND revoked IS NULL
              AND (expires IS NULL OR expires>?)`,hash(code),now())
            check(row,401)
            identity={student:row.id}
          }
        }
        sessions.delete(key)
        const k=token()
        sessions.set(k,{...identity,until:Date.now()+3600000})
        res.setHeader('Set-Cookie',cookieName+k+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600')
        return send(true)
      }
      if(path==='/logout'){sessions.delete(key);return send(true)}
      const session=sessions.get(key)
      check(session,401)
      if(session.student){
        const row=await one(`SELECT id,name,questions,submitted,reviewed,expires,draft,draft_version,practice,answers,delivery FROM interviews
          WHERE id=? AND revoked IS NULL AND (expires IS NULL OR expires>?)`,session.student,now())
        check(row,401)
        if(['/upload','/part','/discard'].includes(path)){
          check(b.id===row.id && !row.submitted,409)
          if(row.practice) check(b.version===row.draft_version && JSON.parse(row.draft||'[]').length<JSON.parse(row.questions).length,409)
          if(path==='/upload'){
            if(row.practice){
              const {end,settings:cfg}=JSON.parse(row.practice)
              check(end && Date.now()>=end-1000*(cfg?.duration??60) && Date.now()<=end+30000 && !session.upload?.saving,409)
            }
            check(b.consent===true && Number.isInteger(b.size) && b.size>=32 && b.size<=24*1024*1024)
            session.upload={version:row.draft_version,key:token(),size:b.size,bytes:0,parts:[],consent:now(),until:Date.now()+900000}
            return send({key:session.upload.key})
          }
          const u=session.upload
          check(u && u.key===b.key,409)
          if(path==='/discard'){
            delete session.upload
            return send(true)
          }
          check(Number.isInteger(b.index)&&b.index>=0&&b.index<=u.parts.length,409)
          check(typeof b.data==='string'&&b.data.length<=262144)
          const part=Buffer.from(b.data,'base64')
          check(part.toString('base64')===b.data)
          if(b.index===u.parts.length){
            check(part.length>0 && part.length===Math.min(196608,u.size-u.bytes))
            if(!b.index) check(part.readUInt32BE(0)===0x1a45dfa3 && part.subarray(0,128).includes('webm'))
            let used=0
            for(const active of sessions.values()) used+=active.upload?.bytes||0
            check(used+part.length<=128*1024*1024,503)
            u.parts.push(part)
            u.bytes+=part.length
          }else check(u.parts[b.index].equals(part),409)
          u.until=Date.now()+900000
          return send({next:u.parts.length})
        }
        if(row.practice){
          const practice=JSON.parse(row.practice)
          const questions=JSON.parse(row.questions)
          const answers=JSON.parse(row.answers||row.draft||'[]')
          const cfg=practice.settings||settings()
          const count=answers.length
          const total=3+cfg.follow
          if(path==='/state'){
            // Whitelist fields. Never send a transcript, score, review or future question.
            return send({id:row.id,submitted:row.submitted,draft_version:row.draft_version,
              questions:'[]',practice:JSON.stringify(row.submitted?{}:{
                settings:cfg,count,started:!!practice.major,hasQuestion:count<questions.length})})
          }
          check(['/practice-answer','/practice-generate','/resume','/practice-clock'].includes(path),403)
          check(!row.submitted && b.id===row.id && b.version===row.draft_version,409)
          if(path==='/resume'){
            check(!practice.major,409)
            delete session.resume
            const result=await extractResume(b)
            if(result.error) return send({error:result.error})
            session.resume={key:token(),text:result.text}
            return send({key:session.resume.key,truncated:result.truncated})
          }
          if(path==='/practice-clock'){
            check(count<questions.length && count<total,409)
            if(!practice.end){
              practice.end=Date.now()+1000*(cfg.prep+cfg.duration)
              check(await one('UPDATE interviews SET practice=? WHERE id=? AND practice=? AND draft_version=? AND revoked IS NULL RETURNING id',
                JSON.stringify(practice),row.id,row.practice,b.version),409)
            }
            return send({question:questions[count],remaining:Math.max(0,practice.end-Date.now())})
          }
          if(path==='/practice-answer'){
            check(count<questions.length && count<total && practice.end && Date.now()>=practice.end-cfg.duration*1000,409)
            const u=session.upload
            check(u && u.key===b.upload && u.version===b.version && u.bytes===u.size && !u.saving,409)
            u.saving=true
            try{
              const media=Buffer.concat(u.parts)
              let result
              try{result=await analyseClip(media,cfg)}
              catch{return send(false,503)}
              check(sessions.get(key)===session && session.until>Date.now(),401)
              const delivery=JSON.parse(row.delivery||'[]')
              delivery.push({turn:count+1,...result.metrics})
              answers.push(result.text)
              practice.clips=[...(practice.clips||[]),{turn:count+1,consent:u.consent}]
              delete practice.end
              const done=answers.length===total
              const encoded=JSON.stringify(answers)
              if(done) practice.evaluation=!cfg.evaluate?'disabled':'pending'
              check(await one(`UPDATE interviews SET draft=?,answers=?,submitted=?,practice=?,delivery=?,${columns[count]}=?,draft_version=draft_version+1
                WHERE id=? AND draft_version=? AND submitted IS NULL AND revoked IS NULL
                AND (expires IS NULL OR expires>?) RETURNING id`,done?null:encoded,done?encoded:null,done?now():null,
                JSON.stringify(practice),JSON.stringify(delivery),media,row.id,b.version,now()),409)
              delete session.upload
              if(done && practice.evaluation==='pending') void evaluate(one,row.id,practice,questions,answers)
              return send({generate:!done && answers.length===questions.length,version:b.version+1})
            }finally{u.saving=false}
          }
          // A pre-upgrade draft may already contain all answers and await evaluation.
          if(!practice.settings && count===total && count===questions.length){
            practice.evaluation='pending'
            check(await one(`UPDATE interviews SET answers=draft,draft=NULL,submitted=?,practice=?,draft_version=draft_version+1
              WHERE id=? AND draft_version=? AND revoked IS NULL AND submitted IS NULL RETURNING id`,
              now(),JSON.stringify(practice),row.id,b.version),409)
            void evaluate(one,row.id,practice,questions,answers)
            return send(true)
          }
          check(count===questions.length && (count===0||count>=3) && count<total,409)
          if(!practice.major) check(session.resume && b.resumeKey===session.resume.key)
          const input=practice.major?{}:{resume:session.resume.text,major:field(b.major,100)}
          check(!processing,429)
          processing=true
          try{
            let next
            try{
              const target=await selectModel('local:qwen3.5:4b')
              next=await practiceStep(target,{...practice,settings:cfg},questions,answers,input)
            }catch(e){
              if(!count) throw e
              // Keep the timed interview available if the local model or evidence fails.
              const source=answers.findIndex(x=>x.trim())
              const prompt=count>3?'What would you test next, and how would you measure the outcome?':source<0?'What would you change about your project and why?':
                'Thinking back to answer '+(source+1)+', what alternative did you consider and why?'
              const follow={fallback:true,turn:source+1,quote:''}
              next={questions:[...questions,questions.includes(prompt)?'What would you measure to check your result?':prompt],
                practice:{...practice,follow,followUps:[...(practice.followUps||[]),follow]}}
            }
            check(sessions.get(key)===session && session.until>Date.now(),401)
            check(await one(`UPDATE interviews SET practice=?,questions=?,draft_version=draft_version+1
              WHERE id=? AND draft_version=? AND submitted IS NULL AND revoked IS NULL
              AND (expires IS NULL OR expires>?) RETURNING id`,JSON.stringify({...next.practice,settings:cfg,resume:input.resume||practice.resume}),
              JSON.stringify(next.questions),row.id,b.version,now()),409)
            delete session.resume
            return send(true)
          }catch(e){
            if(e.status) throw e
            return send(false,503)
          }finally{processing=false}
        }
        delete row.delivery
        delete row.answers
        if(path==='/state') return send(row)
        check(path==='/submit'||path==='/draft',403)
        const version=b.version??0
        check(Number.isSafeInteger(version)&&version>=0)
        if(b.id!==undefined) check(b.id===row.id,409)
        check(Array.isArray(b.answers) && b.answers.length===JSON.parse(row.questions).length)
        if(path==='/draft'){
          check(b.answers.every(a=>typeof a==='string' && a.length<=3000))
          const result=await one(`UPDATE interviews SET draft=?,draft_version=draft_version+1
            WHERE id=? AND submitted IS NULL AND draft_version=? AND revoked IS NULL
            AND (expires IS NULL OR expires>?) RETURNING draft_version`,
            JSON.stringify(b.answers),session.student,version,now())
          check(result,409)
          return send(result)
        }
        const u=b.upload ? session.upload : null
        if(b.upload) check(b.id===row.id && u && u.key===b.upload && u.bytes===u.size,409)
        const answers=JSON.stringify(b.answers.map(a=>u && a==='' ? '' : field(a)))
        check(await one(`UPDATE interviews SET answers=?,submitted=?,draft=NULL,recording=?,consent_at=?
          WHERE id=? AND draft_version=? AND submitted IS NULL AND revoked IS NULL
          AND (expires IS NULL OR expires>?) RETURNING id`,answers,now(),u?Buffer.concat(u.parts):null,
          u?.consent??null,session.student,version,now()),409)
        delete session.upload
        return send(true)
      }
      const user=session.root?{role:'root',tenant:'pilot',school:'Pilot',department:'Demo'}:
        await one('SELECT role,tenant,school,department,email FROM staff WHERE id=? AND disabled IS NULL',session.staff)
      check(user,401)
      const {role,tenant,school,department}=user
      if(path==='/practice-evaluate' || path==='/restore-turn'){
        const r=await one('SELECT practice,questions,answers,submitted FROM interviews WHERE id=? AND tenant=? AND revoked IS NULL',b.id,tenant)
        check(r?.practice,404)
        const data=JSON.parse(r.practice)
        if(path==='/restore-turn'){
          check(!r.submitted && data.end && Date.now()>data.end,409)
          delete data.end
          check(await one('UPDATE interviews SET practice=?,draft_version=draft_version+1 WHERE id=? AND practice=? RETURNING id',JSON.stringify(data),b.id,r.practice),409)
        }else{
          check(r.submitted && data.settings?.evaluate!==false && ['pending','failed'].includes(data.evaluation),409)
          await evaluate(one,b.id,data,JSON.parse(r.questions),JSON.parse(r.answers))
        }
        return send(true)
      }
      if(path==='/playback'){
        check(Number.isSafeInteger(b.id))
        if(b.turn!==undefined) check(Number.isInteger(b.turn)&&b.turn>=1&&b.turn<=columns.length)
        const column=b.turn===undefined?'recording':columns[b.turn-1]
        const video=await one(`SELECT ${column} AS recording,practice FROM interviews WHERE id=? AND tenant=? AND submitted IS NOT NULL`,b.id,tenant)
        check(video?.recording,404)
        const type=video.practice&&JSON.parse(video.practice).settings?.video===false?'audio/webm':'video/webm'
        if(media) return await serveMedia(req,res,Buffer.from(video.recording),type)
        res.writeHead(200,{'Content-Type':type})
        return res.end(Buffer.from(video.recording))
      }
      const admin=role==='root'||role==='admin'
      if(path==='/models'){
        const options=await available()
        return send(options.map(({id,model,host,external})=>({id,model,host,external})))
      }
      if(path==='/model-test'){
        check(!processing,429)
        processing=true
        try{
          const target=await selectModel(b.model,b.confirmed)
          await summarize([{source:1,text:'I built a water quality sensor.'}],target)
          return send(true)
        }catch(e){
          return send(false,e.status||503)
        }finally{processing=false}
      }
      if(['/speech','/transcript','/notes'].includes(path)){
        check(Number.isSafeInteger(b.id)&&Number.isSafeInteger(b.version))
        const row=await one(`SELECT answers,transcript,note_version,practice,recording IS NOT NULL AS recorded
          FROM interviews WHERE tenant=? AND id=? AND submitted IS NOT NULL`,tenant,b.id)
        check(row,404)
        check(!row.practice,403)
        check(row.note_version===b.version,409)
        if(path==='/transcript'){
          check(row.recorded && typeof b.text==='string' && b.text.length<=12000)
          check(await one(`UPDATE interviews SET transcript=?,notes=NULL,note_version=note_version+1
            WHERE tenant=? AND id=? AND note_version=? AND recording IS NOT NULL RETURNING id`,
            b.text.trim()||null,tenant,b.id,b.version),409)
          return send(true)
        }
        check(!processing,429)
        processing=true
        try{
          if(path==='/speech'){
            check(row.recorded && ['zh-CN','en-US'].includes(b.lang) && typeof b.pcm==='string')
            const pcm=Buffer.from(b.pcm,'base64')
            check(pcm.length>0 && pcm.length<=5920000 && pcm.length%2===0)
            const text=b.lang==='en-US'?(await analyseClip(pcm,{duration:185,pcm:true})).text:await recognize(pcm,b.lang)
            return send({text:text.slice(0,12000)})
          }
          const sources=JSON.parse(row.answers).map((text,i)=>({source:i+1,text})).filter(s=>s.text)
          if(row.transcript) sources.push({source:0,text:row.transcript})
          check(sources.length>0 && sources.reduce((size,s)=>size+s.text.length,0)<=6000,422)
          const target=await selectModel(b.model,b.confirmed)
          const notes=await summarize(sources,target)
          check(sessions.get(key)===session && session.until>Date.now(),401)
          if(!session.root) check(await one('SELECT id FROM staff WHERE id=? AND disabled IS NULL',session.staff),401)
          check(await one(`UPDATE interviews SET notes=?,note_version=note_version+1
            WHERE tenant=? AND id=? AND note_version=? RETURNING id`,JSON.stringify(notes),tenant,b.id,b.version),409)
          return send(true)
        }catch(e){
          if(e.status) throw e
          return send(false,503)
        }finally{processing=false}
      }
      if(path==='/erase-video'){
        check(admin,403)
        check(Number.isSafeInteger(b.id))
        if(b.practice===true){
          const row=await one('SELECT practice FROM interviews WHERE id=? AND tenant=? AND submitted IS NOT NULL',b.id,tenant)
          const data=JSON.parse(row?.practice||'null')
          check(data?.clips?.length,404)
          delete data.clips
          check(await one(`UPDATE interviews SET clip1=NULL,clip2=NULL,clip3=NULL,clip4=NULL,clip5=NULL,delivery=NULL,practice=?
            WHERE id=? AND tenant=? AND practice=? RETURNING id`,JSON.stringify(data),b.id,tenant,row.practice),409)
          return send(true)
        }
        check(await one(`UPDATE interviews SET recording=NULL,transcript=NULL,notes=NULL,note_version=note_version+1 WHERE tenant=? AND id=?
          AND recording IS NOT NULL RETURNING id`,tenant,b.id),404)
        return send(true)
      }
      if(path==='/state'){
        const rows=await query(`SELECT id,name,questions,answers,submitted,review,reviewed,reviewer,followup,expires,revoked,source,CASE WHEN submitted IS NOT NULL THEN practice ELSE NULL END AS practice,delivery,transcript,notes,note_version,recording IS NOT NULL AS recorded
          FROM interviews WHERE tenant=? ORDER BY id DESC`,tenant)
        const staff=admin?await query(`SELECT id,email,school,department,role,deadline,disabled FROM staff WHERE `+
          (session.root?"role='admin'": "role='teacher' AND tenant=?")+' ORDER BY id DESC',...(session.root?[]:[tenant])):[]
        const library=await query('SELECT id,kind,title,questions,revision FROM library WHERE tenant=? ORDER BY id DESC',tenant)
        return send({teacher:true,school,department,role,rows,staff,library})
      }
      if(path==='/staff'){
        check(admin,403)
        const code=token()
        await query(`INSERT INTO staff(tenant,school,department,role,activation,deadline) VALUES(?,?,?,?,?,?)`,
          session.root?token():tenant,session.root?field(b.school,100):school,
          session.root?field(b.department,100):department,session.root?'admin':'teacher',hash(code),later(24))
        return send({code})
      }
      if(path==='/disable'){
        check(admin,403)
        check(Number.isSafeInteger(b.id))
        const target=await one('SELECT tenant FROM staff WHERE id=? AND role=?',b.id,session.root?'admin':'teacher')
        check(target && (session.root||target.tenant===tenant),409)
        check(await one('UPDATE staff SET disabled=? WHERE disabled IS NULL AND tenant=?'+
          (session.root?'':' AND id=?')+' RETURNING id',now(),target.tenant,...(session.root?[]:[b.id])),409)
        return send(true)
      }
      function serializeQuestions(items){
        check(Array.isArray(items) && items.length>0 && items.length<=10)
        return JSON.stringify(items.map(q=>field(q,500)))
      }
      if(path==='/library'){
        check(['question','template'].includes(b.kind))
        const questions=serializeQuestions(b.questions)
        check(b.kind==='template' || b.questions.length===1)
        const title=field(b.title,80)
        if(b.id===undefined){
          return send(await one(`INSERT INTO library(tenant,kind,title,questions)
            VALUES(?,?,?,?) RETURNING id,revision`,tenant,b.kind,title,questions))
        }
        check(Number.isSafeInteger(b.id) && Number.isSafeInteger(b.revision))
        const saved=await one(`UPDATE library SET title=?,questions=?,revision=revision+1
          WHERE tenant=? AND id=? AND revision=? AND kind=? RETURNING id,revision`,
          title,questions,tenant,b.id,b.revision,b.kind)
        check(saved,409)
        return send(saved)
      }
      if(path==='/remove'){
        check(Number.isSafeInteger(b.id) && Number.isSafeInteger(b.revision))
        check(await one('DELETE FROM library WHERE tenant=? AND id=? AND revision=? RETURNING id',
          tenant,b.id,b.revision),409)
        return send(true)
      }
      if(path==='/invite'||path==='/batch'){
        const hours=b.hours??168
        check(Number.isInteger(hours)&&hours>=1&&hours<=720)
        const batch=path==='/batch'
        const names=batch?b.names:[b.name]
        check(Array.isArray(names)&&names.length>0&&names.length<=100)
        const invites=names.map(value=>{
          const name=field(value,80)
          check(!/[\u0000-\u001f]/.test(name))
          return {name,code:token()}
        })
        check(new Set(invites.map(i=>i.name.toLowerCase())).size===invites.length)
        let questions,source=null
        const practice=!batch && b.practice===true
        if(practice){
          source='AI practice'
          questions='[]'
        }else if(batch){
          check(Number.isSafeInteger(b.id)&&Number.isSafeInteger(b.revision))
          const template=await one(`SELECT title,questions FROM library
            WHERE tenant=? AND kind='template' AND id=? AND revision=?`,tenant,b.id,b.revision)
          check(template,409)
          questions=template.questions
          source=template.title+' ? v'+b.revision
        }else questions=serializeQuestions(b.questions)
        const expires=later(hours)
        // A single statement gives both database engines all-or-nothing batch writes.
        const values=invites.map(()=>'(?,?,?,?,?,?,?)').join(',')
        await query('INSERT INTO interviews(name,code,questions,tenant,expires,source,practice) VALUES '+values,
          ...invites.flatMap(i=>[i.name,hash(i.code),questions,tenant,expires,source,practice?JSON.stringify({settings:settings(b.settings)}):null]))
        return send(batch?{invites,expires}:{code:invites[0].code})
      }
      if(path==='/revoke'){
        check(Number.isSafeInteger(b.id))
        check(await one('UPDATE interviews SET revoked=? WHERE id=? AND tenant=? AND revoked IS NULL RETURNING id',
          now(),b.id,tenant),409)
        return send(true)
      }
      if(path==='/review'){
        check(Number.isSafeInteger(b.id))
        check(await one(`UPDATE interviews SET review=?,reviewed=?,reviewer=?,followup=? WHERE id=? AND tenant=?
          AND submitted IS NOT NULL AND reviewed IS NULL RETURNING id`,field(b.review),now(),user.email||'pilot',b.followup?field(b.followup,1000):null,b.id,tenant),409)
        return send(true)
      }
      send(false,404)
    }catch(e){
      if(e.code==="23505" || e.errcode===2067) return send(false,409)
      if(!e.status && !(e instanceof SyntaxError)) console.error(e.code)
      send(false,e.status || (e instanceof SyntaxError?400:500))
    }
  })
  server.on('close',()=>{clearInterval(timer);sessions.clear()})
  server.on('close',()=>ready.then(db=>db.close(),()=>{}))
  ready.then(()=>server.listen(port,'127.0.0.1'),e=>server.emit('error',e))
  return server
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const secret=token()
  const preview=process.argv.includes('--preview')
  const port=preview?8788:8787
  const file=preview?new URL('preview.sqlite',import.meta.url):process.env.DATABASE_URL||new URL('pilot.sqlite',import.meta.url)
  start(file,secret,port)
    .on('listening',()=>console.log('http://127.0.0.1:'+port+'   Admin key:',secret))
}
