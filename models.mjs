import {readFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {createHash} from 'node:crypto'

const local='http://127.0.0.1:11434'
export function cloudModels(env){
  const result=[]
  for(const kind of ['CHAT','MESSAGES']){
    const prefix='NNS_'+kind+'_'
    const key=env[prefix+'KEY']
    if(!key || !env[prefix+'URL']) continue
    let url
    try{url=new URL(env[prefix+'URL'])}catch{continue}
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash) continue
    for(const model of new Set((env[prefix+'MODELS']||'').split(',').map(m=>m.trim()).filter(Boolean))){
      const id=createHash('sha256').update(JSON.stringify([kind,url.href,model])).digest('hex')
      result.push({id,model,kind,endpoint:url.href,host:url.host,key,external:true})
    }
  }
  return result
}

const gateway='https://api.deepseek.com/anthropic'
export function deepseekModels(env){
  const requested=env.NNS_DEEPSEEK_MODELS
  if(!requested) return []
  const configured=env.ANTHROPIC_BASE_URL?.replace(/\/$/,'')===gateway
  const key=env.NNS_DEEPSEEK_KEY || (env.NNS_DEEPSEEK_USE_GATEWAY==='1' && configured && env.ANTHROPIC_AUTH_TOKEN)
  if(!key) return []
  return cloudModels({
    NNS_MESSAGES_MODELS:requested,NNS_MESSAGES_KEY:key,NNS_MESSAGES_URL:gateway+'/v1/messages'
  }).map(m=>({...m,kind:'DEEPSEEK'}))
}

export async function available(){
  let models=[]
  try{
    const response=await fetch(local+'/api/tags',{redirect:'error',signal:AbortSignal.timeout(2000)})
    const tags=await response.json()
    models=tags.models.filter(m=>m.name && !m.remote_model && !m.remote_host && !m.name.endsWith(':cloud')).map(m=>({
      id:'local:'+m.name,kind:'OLLAMA',model:m.name,host:'Ollama',endpoint:local+'/api/chat',external:false
    }))
  }catch{/* Keep external choices available when Ollama is stopped. */}
  let file={}
  try{file=parseEnv(readFileSync(new URL('.env.models',import.meta.url),'utf8'))}catch(e){
    if(e.code!=='ENOENT') throw e
  }
  const env={...file,...process.env}
  const choices=[...models,...cloudModels(env),...deepseekModels(env)]
  return [...new Map(choices.map(m=>[m.id,m])).values()]
}

export async function selectModel(id,confirmed){
  const model=(await available()).find(m=>m.id===(id??'local:qwen3.5:4b'))
  if(!model) throw {status:412}
  if(model.external && confirmed!==model.id) throw {status:403}
  return model
}

export async function generate(target,schema,messages,transport=fetch,limits={}){
  const {kind,key,model,endpoint}=target
  const headers={'Content-Type':'application/json'}
  let body
  if(kind==='OLLAMA'){
    body={model,stream:false,format:schema,messages,options:{temperature:0,num_ctx:limits.context??8192,num_predict:limits.output??1300}}
    if(/^qwen3/i.test(model)) body.think=false
  }else if(kind==='CHAT'){
    headers.Authorization='Bearer '+key
    body={model,messages,stream:false}
  }else if(kind==='MESSAGES'||kind==='DEEPSEEK'){
    if(kind==='DEEPSEEK') headers.Authorization='Bearer '+key
    else headers['x-api-key']=key
    headers['anthropic-version']='2023-06-01'
    body={model,system:messages[0].content,messages:messages.slice(1),max_tokens:1500}
    if(kind==='DEEPSEEK') body.thinking={type:'disabled'}
  }else throw Error('Unknown model')
  const response=await transport(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(limits.timeout??120000),
    headers,body:JSON.stringify(body)})
  if(!response.ok) throw {status:502}
  const result=await response.json()
  const text=kind==='OLLAMA'?result.message.content:kind==='CHAT'?result.choices[0].message.content:
    result.content.find(block=>block.type==='text').text
  return JSON.parse(text.trim().replace(/^\x60{3}(json)?\s*/i,'').replace(/\x60{3}$/,''))
}
