import {useState, type FormEventHandler} from 'react'

type Submit = FormEventHandler<HTMLFormElement>
export default function LoginPage({submit, register}: {submit: Submit, register: Submit}) {
  const [mode,setMode]=useState(0)
  return <section>
    <h1>Interview portal</h1>
    <nav>{['Interview code','Staff sign in','Activate account'].map((label,i)=>
      <button key={label} aria-pressed={mode===i} onClick={()=>setMode(i)}>{label}</button>)}</nav>
    <form key={mode} onSubmit={mode===2?register:submit}>
      {mode!==1 && <label>{mode===2?'Staff invitation code':'Interview code or admin key'}
        <input name="code" type="password" autoComplete="off" required /></label>}
      {mode!==0 && <>
        <label>Work email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password (12–128 characters)<input name="password" type="password"
          autoComplete={mode===2?'new-password':'current-password'} minLength={12} maxLength={128} required /></label>
      </>}
      <button>{mode===2?'Activate and sign in':'Sign in'}</button>
    </form>
  </section>
}
