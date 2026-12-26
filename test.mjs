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
