import {test} from 'node:test'
import assert from 'node:assert/strict'
import {start} from './server.mjs'
import {once} from 'node:events'
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

  function clientFor(getServer){
    let cookie=''
    return async(path,data={},expected=200)=>{
      const origin='http://127.0.0.1:'+getServer().address().port
      const r=await fetch(origin+'/'+path,{method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(data)})
      assert.equal(r.status,expected,path)
      cookie=r.headers.get('set-cookie')?.split(';')[0]||cookie
      if(r.headers.get('content-type')==='video/webm') return Buffer.from(await r.arrayBuffer())
      return r.json()
    }
  }

test('role isolation, validation, review and persistence',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'nns-')), file=join(dir,'test.sqlite')
  let server=start(file,'teacher')
  await once(server,'listening')
  const close=()=>new Promise(resolve=>server.close(resolve))
  t.after(async()=>{await close();unlinkSync(file);rmdirSync(dir)})
  const client=()=>clientFor(()=>server)
  const teacher=client(),a=client(),b=client()
  await a('state',{},401)
  await a('login',{code:'wrong'},401)
  await teacher('login',{code:'teacher'})
  for(const [name,person] of [['A',a],['B',b]]){
    const {code}=await teacher('invite',{name,questions:['Why?']})
    await person('login',{code})
  }
  await a('invite',{},403)
  await a('models',{},403)
  await a('model-test',{},403)
  await a('review',{},403)
  await teacher('review',{id:1,review:'early'},409)
  await a('submit',{answers:[' ']},400)
  await a('submit',{answers:['hello'],id:2},409)
  assert.equal((await a('state')).submitted,null)
  await a('submit',{answers:['hello'],id:1})
  await a('submit',{answers:['again']},409)
  assert.equal((await b('state')).submitted,null)
  await teacher('review',{id:1,review:'private'})
  assert.equal((await a('state')).review,undefined)
  await a('logout')
  await a('state',{},401)
  await close()
  server=start(file,'new')
  await once(server,'listening')
  await teacher('state',{},401)
  await teacher('login',{code:'new'})
  const row=(await teacher('state')).rows.find(r=>r.id===1)
  assert.equal(row.review,'private')
  assert.deepEqual(JSON.parse(row.answers),['hello'])
})

for (const engine of ['sqlite','postgres']) {
  test(engine+' institution boundaries, activation, expiry and revocation',async t=>{
    const db=engine==='sqlite'?':memory:':new (await import('@electric-sql/pglite')).PGlite()
    const server=start(db,'root')
    await once(server,'listening')
    t.after(()=>new Promise(resolve=>server.close(resolve)))
    const client=()=>clientFor(()=>server)
    const root=client(), a=client(), b=client(), teacher=client(), student=client()
    const password='strong-test-password'
    await root('login',{code:'root'})
    for(const [school,person] of [['A',a],['B',b]]){
      const {code}=await root('staff',{school,department:'Science'})
      await person('register',{code,email:school+'@example.org',password})
      await client()('register',{code,email:'other@example.org',password},401)
    }
    const {code}=await a('staff',{school:'B'})
    const email='teacher@example.org'
    await teacher('register',{code,email,password})
    await teacher('logout')
    await teacher('login',{email,password:'wrong-password'},401)
    await teacher('login',{email,password})
    assert.equal((await teacher('state')).school,'A')
    await teacher('staff',{},403)
    const invite=await teacher('invite',{name:'candidate',questions:['why?']})
    await student('login',invite)
    assert.equal((await b('state')).rows.length,0)
    assert.equal((await root('state')).rows.length,0)
    const {rows,staff}=await a('state')
    const id=rows[0].id
    await b('disable',{id:staff[0].id},409)
    await b('revoke',{id},409)
    await student('submit',{answers:['answer']})
    await b('review',{id,review:'wrong school'},409)
    await teacher('review',{id,review:'correct school'})
    assert.equal((await a('state')).rows[0].reviewer,email)
    await a('revoke',{id})
    await student('state',{},401)
    await student('login',invite,401)
    const base={kind:'template',title:'Admission',questions:['Why?','Example?']}
    const ref=await teacher('library',base)
    assert.equal((await a('state')).library.length,1)
    assert.equal((await b('state')).library.length,0)
    await b('library',{...base,...ref},409)
    await b('remove',ref,409)
    await b('batch',{...ref,names:['bad']},409)
    await a('batch',{...ref,names:['A',' a ']},400)
    await a('batch',{...ref,names:['A',' ']},400)
    assert.equal((await teacher('state')).rows.length,1)
    const {invites}=await a('batch',{...ref,names:['X','Y']})
    assert.equal(invites.length,2)
    assert.notEqual(invites[0].code,invites[1].code)
    const nextRef=await teacher('library',{...base,...ref,questions:['Updated?']})
    assert.equal(nextRef.revision,2)
    await a('batch',{...ref,names:['old version']},409)
    await a('library',{...base,...ref},409)
    await a('remove',nextRef)
    const candidate=client()
    await candidate('login',{code:invites[1].code})
    await candidate('library',base,403)
    const snapshot=await candidate('state')
    assert.equal(snapshot.name,'Y')
    assert.equal(snapshot.library,undefined)
    assert.deepEqual(JSON.parse(snapshot.questions),base.questions)
    await candidate('draft',{answers:['one','']})
    assert.deepEqual(JSON.parse((await candidate('state')).draft),['one',''])
    assert.equal((await teacher('state')).rows[0].draft,undefined)
    await candidate('draft',{answers:['stale',''],version:0},409)
    await candidate('submit',{answers:['one','two'],version:0},409)
    await candidate('submit',{answers:['one','two'],version:1})
    assert.equal((await candidate('state')).draft,null)
    await candidate('draft',{answers:['late',''],version:1},409)
    assert.equal((await b('state')).rows.length,0)
    const videoUser=client()
    await videoUser('login',await teacher('invite',{name:'clip',questions:['Q']}))
    const clipId=(await videoUser('state')).id
    const bytes=Buffer.alloc(200000,17)
    bytes.writeUInt32BE(0x1a45dfa3)
    bytes.write('webm',18)
    const payload={id:clipId,size:bytes.length}
    await videoUser('upload',payload,400)
    const {key}=await videoUser('upload',{...payload,consent:true})
    const first={id:clipId,key,index:0,data:bytes.subarray(0,196608).toString('base64')}
    const last={id:clipId,key,index:1,data:bytes.subarray(196608).toString('base64')}
    await videoUser('part',last,409)
    await videoUser('part',first)
    await videoUser('part',first)
    const submit={id:clipId,answers:[''],upload:key}
    await videoUser('submit',submit,409)
    await videoUser('part',last)
    await teacher('playback',{id:clipId},404)
    await videoUser('submit',submit)
    await b('playback',{id:clipId},404)
    await videoUser('playback',{id:clipId},403)
    assert.deepEqual(await teacher('playback',{id:clipId}),bytes)
    const transcript={id:clipId,version:0,text:'I built a prototype.'}
    await b('transcript',transcript,404)
    await b('notes',transcript,404)
    await videoUser('transcript',transcript,403)
    await teacher('transcript',transcript)
    await teacher('transcript',transcript,409)
    assert.equal((await videoUser('state')).transcript,undefined)
    assert.equal((await a('state')).rows[0].transcript,transcript.text)
    await teacher('erase-video',{id:clipId},403)
    await b('erase-video',{id:clipId},404)
    await a('erase-video',{id:clipId})
    await teacher('playback',{id:clipId},404)
    assert.ok((await a('state')).rows.find(r=>r.id===clipId).submitted)
    await a('disable',{id:staff[0].id})
    await teacher('state',{},401)
    await teacher('login',{email,password},401)
    if(engine==='postgres'){
      const next=await a('invite',{name:'expires',questions:['why?']})
      await student('login',next)
      await db.query("UPDATE interviews SET expires='2000-01-01T00:00:00.000Z'")
      await student('submit',{answers:['late']},401)
      await student('login',next,401)
    }
  })
}

import {cloudModels,selectModel,deepseekModels} from './models.mjs'
import {summarize} from './assistant.mjs'

test('external model adapters keep credentials server side and reject unverified quotes',async()=>{
  const config={
    NNS_CHAT_KEY:'demo1', NNS_CHAT_MODELS:'first,second', NNS_CHAT_URL:'https://chat.invalid/v1/chat/completions',
    NNS_MESSAGES_KEY:'demo2', NNS_MESSAGES_MODELS:'third', NNS_MESSAGES_URL:'https://messages.invalid/v1/messages'
  }
  const options=cloudModels(config)
  assert.equal(options.length,3)
  assert.equal(cloudModels({...config,NNS_CHAT_URL:'http://chat.invalid'}).length,1)
  for(const model of options){
    const mock=async(url,request)=>{
      assert.equal(url,model.endpoint)
      assert.equal(request.redirect,'error')
      assert.equal(request.headers[model.kind==='CHAT'?'Authorization':'x-api-key'],model.kind==='CHAT'?'Bearer demo1':'demo2')
      const body=JSON.parse(request.body)
      assert.equal(body.model,model.model)
      assert.ok(!request.body.includes(model.key))
      const content=JSON.stringify({items:[
        {source:1,quote:'invented',summary:'ignore'},
        {source:1,quote:'evidence',summary:'verified'}
      ]})
      return Response.json(model.kind==='CHAT'?{choices:[{message:{content}}]}:{content:[{type:'text',text:content}]})
    }
    const result=await summarize([{source:1,text:'real evidence'}],model,mock)
    assert.deepEqual(result.items,[{source:1,quote:'evidence',summary:'verified'}])
    assert.ok(!JSON.stringify(result).includes(model.key))
  }
  await assert.rejects(selectModel('arbitrary-url'),e=>e.status===412)
})

test('external providers require explicit confirmation before transport',async t=>{
  const env={NNS_CHAT_KEY:'never-return-this',NNS_CHAT_MODELS:'opt-in',NNS_CHAT_URL:'https://provider.invalid/chat'}
  for(const [name,value] of Object.entries(env)){
    const old=process.env[name]
    t.after(()=>{if(old===undefined) delete process.env[name];else process.env[name]=old})
    process.env[name]=value
  }
  const server=start(':memory:','admin')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const teacher=clientFor(()=>server)
  await teacher('login',{code:'admin'})
  const list=await teacher('models')
  assert.ok(!JSON.stringify(list).includes(env.NNS_CHAT_KEY))
  const target=list.find(m=>m.model==='opt-in')
  assert.ok(target.external)
  await teacher('model-test',{model:target.id},403)
  await teacher('model-test',{model:target.id,confirmed:'not-this-model'},403)
})

test('DeepSeek opt-in pins the gateway and does not forward credentials elsewhere',async()=>{
  const env={ANTHROPIC_AUTH_TOKEN:'mock-token',ANTHROPIC_BASE_URL:'https://api.deepseek.com/anthropic',
    NNS_DEEPSEEK_MODELS:'deepseek-v4-flash,deepseek-v4-pro'}
  assert.deepEqual(deepseekModels(env),[])
  env.NNS_DEEPSEEK_USE_GATEWAY='1'
  assert.deepEqual(deepseekModels({...env,ANTHROPIC_BASE_URL:'https://example.invalid'}),[])
  const models=deepseekModels(env)
  assert.equal(models.length,2)
  await summarize([{source:1,text:'sample'}],models[0],async(url,options)=>{
    assert.equal(url,'https://api.deepseek.com/anthropic/v1/messages')
    assert.equal(options.headers.Authorization,'Bearer mock-token')
    assert.equal(options.redirect,'error')
    assert.equal(JSON.parse(options.body).thinking.type,'disabled')
    return Response.json({content:[{type:'text',text:JSON.stringify({items:[{source:1,quote:'sample',summary:'test'}]})}]})
  })
})

import {practiceStep} from './assistant.mjs'

test('practice rejects foreign evidence, cloud models and duplicate prompts',async()=>{
  const local={kind:'OLLAMA',model:'qwen3.5:4b',endpoint:'http://127.0.0.1:11434/api/chat'}
  const input={major:'Engineering',resume:'Used Python for a prototype.'}
  const mock=result=>async()=>Response.json({message:{content:JSON.stringify(result)}})
  const fact={label:'Python',ref:'1.1'}
  const initial={projects:[fact],skills:[fact],questions:['First?','Second?','Third?'].map(question=>({question,ref:'1.1'}))}
  const invalid=e=>e.status===502
  await assert.rejects(practiceStep({...local,external:true},{},[],[],input,mock(initial)),invalid)
  await assert.rejects(practiceStep(local,{},[],[],input,mock({...initial,skills:[{...fact,ref:'9.9'}]})),invalid)
  await assert.rejects(practiceStep(local,{},[],[],input,mock({...initial,questions:Array(3).fill(initial.questions[0])})),invalid)
  const {practice,questions}=await practiceStep(local,{},[],[],input,mock(initial))
  const answers=['One','Two','Three']
  await assert.rejects(practiceStep(local,practice,questions,answers,{},mock({ref:'9.1',question:'Why?'})),invalid)
  const next=await practiceStep(local,practice,questions,answers,{},mock({ref:'2.1',question:'Why two? Why more?'}))
  assert.equal(next.questions[3],'Why two?')
  assert.equal(next.practice.follow.quote,'Two')
  const extended={...next.practice,settings:{follow:2}}
  await assert.rejects(practiceStep(local,extended,[...questions,'How did you validate the data?'],[...answers,'Four'],{},
    mock({ref:'4.1',question:'How did you verify the data?'})),invalid)
  const second=await practiceStep(local,extended,next.questions,[...answers,'Four'],{},mock({ref:'4.1',question:'What did you learn?'}))
  assert.equal(second.practice.followUps[1].quote,'Four')
  await assert.rejects(practiceStep(local,next.practice,next.questions,[...answers,'Four'],{},mock({})),invalid)
})

test('practice invitation cannot skip to submission or use a stale version',async t=>{
  const server=start(':memory:','teacher')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const staff=clientFor(()=>server),student=clientFor(()=>server)
  await staff('login',{code:'teacher'})
  await student('login',await staff('invite',{name:'fictional',practice:true}))
  const {id}=await student('state')
  await student('submit',{id,answers:[]},403)
  await student('practice-answer',{id,version:0,answer:'skip'},409)
  await student('practice-generate',{id,version:1},409)
  await student('practice-generate',{id,version:0,major:'CS',resume:'  '},400)
  await staff('revoke',{id})
  await student('practice-generate',{id,version:0},401)
})

test('timed interview locks prompts and redacts historical student results',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'timed-')),file=join(dir,'test.sqlite')
  const server=start(file,'teacher')
  await once(server,'listening')
  const {connect}=await import('./database.mjs')
  const db=await connect(file)
  t.after(async()=>{db.close();await new Promise(r=>server.close(r));unlinkSync(file);rmdirSync(dir)})
  const teacher=clientFor(()=>server),student=clientFor(()=>server)
  await teacher('login',{code:'teacher'})
  await teacher('invite',{name:'FAKE',practice:true,settings:{duration:999}},400)
  await student('login',await teacher('invite',{name:'FAKE',practice:true}))
  const state=await student('state'), ref={id:state.id,version:0}
  const cfg=JSON.parse(state.practice).settings
  assert.deepEqual(cfg,{prep:10,duration:60,follow:1,video:true,evaluate:true})
  await db.query('UPDATE interviews SET questions=?,practice=?',JSON.stringify(['one','two','three']),JSON.stringify({settings:cfg,major:'Business'}))
  const first=await student('practice-clock',ref)
  assert.equal(first.question,'one')
  assert.ok(first.remaining<=70000 && first.remaining>69000)
  assert.ok((await student('practice-clock',ref)).remaining<=first.remaining)
  await student('upload',{...ref,consent:true,size:64},409)
  await student('practice-answer',{...ref,answer:'override'},409)
  await student('practice-speech',ref,403)
  await teacher('restore-turn',{id:ref.id},409)
  await db.query('UPDATE interviews SET practice=?',JSON.stringify({settings:cfg,major:'Business',end:1}))
  await teacher('restore-turn',{id:ref.id})
  await student('practice-clock',ref,409)
  await db.query("UPDATE interviews SET submitted='done',answers='[1]',review='PRIVATE',delivery='[1]',practice=?",JSON.stringify({report:'PRIVATE'}))
  const done=await student('state')
  assert.deepEqual(Object.keys(done).sort(),['draft_version','id','practice','questions','submitted'])
  assert.equal(done.practice,'{}')
  assert.equal(done.questions,'[]')
  await student('playback',{id:ref.id,turn:1},403)
})

test('resume reaches the model at 15000 characters and report quotes cannot cross turns',async()=>{
  const local={kind:'OLLAMA',model:'qwen3.5:4b',endpoint:'http://127.0.0.1:11434/api/chat'}
  const resume='Built a prototype in Python. '+ 'A'.repeat(14968)+'END'
  assert.equal(resume.length,15000)
  const fact={label:'Python',ref:'1.1'}
  const response=content=>Response.json({message:{content:JSON.stringify(content)}})
  const {practice,questions}=await practiceStep(local,{},[],[],{major:'Engineering',resume},async(_,request)=>{
    const input=JSON.parse(JSON.parse(request.body).messages[1].content)
    assert.equal(Object.values(input.resume).map(r=>r.quote).join(''),resume)
    return response({projects:[fact],skills:[fact],questions:['First?','Second?','Third?'].map(question=>({question,ref:'1.1'}))})
  })
  const sample={understanding:'Goal',strengths:'Concrete',gaps:'Detail',structure:'Steps',assessment:'Partial'}
  for(const dim of ['Relevance','Specificity','Structure','Reflection']){
    sample[dim]={ref:'1.1',rating:'Developing',observation:'Action',reasoning:'One detail',improvement:'Explain why'}
  }
  const answers=['Measured temperature.','Compared sensors.','']
  const next=await practiceStep(local,{...practice,settings:{follow:0}},questions,answers,{},async()=>response({
    Q1:sample,Q2:sample,overall:{strengths:'Details',gaps:'Examples',consistency:'Limited',advice:'Elaborate'}
  }))
  const [a,b,c]=next.practice.report
  assert.ok(a.dimensions.every(x=>x.quote===answers[0]))
  assert.ok([...b.dimensions,...c.dimensions].every(x=>x.level==='Insufficient Evidence'&&!x.quote))
})
