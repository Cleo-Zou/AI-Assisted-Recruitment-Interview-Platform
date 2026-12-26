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
export function start(file,secret,port=0){
  const ready=connect(file)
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
      const path=req.url==='/'?'/index.html':req.url
      if(req.method==='GET' && assets.has(path)){
        res.setHeader('Content-Type',({'/index.html':'text/html','/index.css':'text/css','/app.js':'text/javascript'})[path]+'; charset=utf-8')
        return res.end(assets.get(path))
      }
      check(req.method==='POST' && req.headers.origin===origin && req.headers['content-type']==='application/json',403)
      let raw=''
      req.setEncoding('utf8')
      for await(const chunk of req){raw+=chunk;check(raw.length<=(path==='/part'?270000:100000),413)}
      const b=JSON.parse(raw)
      check(b && typeof b==='object')
      const key=req.headers.cookie?.match(/(?:^|; )nns=([a-f0-9]+)/)?.[1]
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
        res.setHeader('Set-Cookie','nns='+k+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600')
        return send(true)
      }
      if(path==='/logout'){sessions.delete(key);return send(true)}
      const session=sessions.get(key)
      check(session,401)
      if(session.student){
        const row=await one(`SELECT id,name,questions,submitted,reviewed,expires,draft,draft_version FROM interviews
          WHERE id=? AND revoked IS NULL AND (expires IS NULL OR expires>?)`,session.student,now())
        check(row,401)
        if(path==='/state') return send(row)
        if(['/upload','/part','/discard'].includes(path)){
          check(b.id===row.id && !row.submitted,409)
          if(path==='/upload'){
            check(b.consent===true && Number.isInteger(b.size) && b.size>=32 && b.size<=24*1024*1024)
            session.upload={key:token(),size:b.size,bytes:0,parts:[],consent:now(),until:Date.now()+900000}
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
      if(path==='/playback'){
        check(Number.isSafeInteger(b.id))
        const video=await one('SELECT recording FROM interviews WHERE id=? AND tenant=? AND submitted IS NOT NULL',b.id,tenant)
        check(video?.recording,404)
        res.writeHead(200,{'Content-Type':'video/webm'})
        return res.end(Buffer.from(video.recording))
      }
      const admin=role==='root'||role==='admin'
      if(path==='/erase-video'){
        check(admin,403)
        check(Number.isSafeInteger(b.id))
        check(await one(`UPDATE interviews SET recording=NULL WHERE tenant=? AND id=?
          AND recording IS NOT NULL RETURNING id`,tenant,b.id),404)
        return send(true)
      }
      if(path==='/state'){
        const rows=await query(`SELECT id,name,questions,answers,submitted,review,reviewed,reviewer,expires,revoked,source,recording IS NOT NULL AS recorded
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
        if(batch){
          check(Number.isSafeInteger(b.id)&&Number.isSafeInteger(b.revision))
          const template=await one(`SELECT title,questions FROM library
            WHERE tenant=? AND kind='template' AND id=? AND revision=?`,tenant,b.id,b.revision)
          check(template,409)
          questions=template.questions
          source=template.title+' ? v'+b.revision
        }else questions=serializeQuestions(b.questions)
        const expires=later(hours)
        // A single statement gives both database engines all-or-nothing batch writes.
        const values=invites.map(()=>'(?,?,?,?,?,?)').join(',')
        await query('INSERT INTO interviews(name,code,questions,tenant,expires,source) VALUES '+values,
          ...invites.flatMap(i=>[i.name,hash(i.code),questions,tenant,expires,source]))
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
        check(await one(`UPDATE interviews SET review=?,reviewed=?,reviewer=? WHERE id=? AND tenant=?
          AND submitted IS NOT NULL AND reviewed IS NULL RETURNING id`,field(b.review),now(),user.email||'pilot',b.id,tenant),409)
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
  start(process.env.DATABASE_URL||new URL('pilot.sqlite',import.meta.url),secret,8787)
    .on('listening',()=>console.log('http://127.0.0.1:8787   Admin key:',secret))
}
