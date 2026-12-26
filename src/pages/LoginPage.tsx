import {useState, type FormEventHandler} from 'react'

type Submit = FormEventHandler<HTMLFormElement>
export default function LoginPage({submit, register}: {submit: Submit, register: Submit}) {
  const [mode,setMode]=useState(0)
  return <section>
    <h1>进入面试平台</h1>
    <nav>{['面试码登录','教职员登录','激活账号'].map((label,i)=>
      <button key={label} aria-pressed={mode===i} onClick={()=>setMode(i)}>{label}</button>)}</nav>
    <form key={mode} onSubmit={mode===2?register:submit}>
      {mode!==1 && <label>{mode===2?'教职员邀请码':'面试码或本地管理码'}
        <input name="code" type="password" autoComplete="off" required /></label>}
      {mode!==0 && <>
        <label>工作邮箱<input name="email" type="email" autoComplete="username" required /></label>
        <label>密码（12 至 128 个字符）<input name="password" type="password"
          autoComplete={mode===2?'new-password':'current-password'} minLength={12} maxLength={128} required /></label>
      </>}
      <button>{mode===2?'激活并登录':'登录'}</button>
    </form>
  </section>
}
