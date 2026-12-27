import {useState, type FormEventHandler} from 'react'
import {Brand,Icon} from '../Brand'

function Coast(){
  return <svg className="coast" viewBox="0 0 720 380" aria-hidden="true" preserveAspectRatio="xMidYMax slice">
    <defs>
      <pattern id="hatch" width="5" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M1 0v6" stroke="#fff" opacity=".3"/></pattern>
      <g id="pine"><path d="M0 0l-5 14h2l-6 12h3l-7 14h26L6 26h3L3 14h2z"/></g>
      <g id="home"><path fill="#f9f7ef" d="M0 0l19-22L38 0h47v34H0z"/><path fill="#52657d" d="M38 0v34h47V0"/><path d="M-4 1l22-26h50L90 1H37L18-20 1 1zM9 8h5v9H9zm14 0h5v9h-5zm-8 15h7v11h-7zM53-34h7v14h-7z"/><path stroke="#e7e9e5" strokeWidth="4" d="M48 9v9m13-9v9m13-9v9"/></g>
    </defs>
    <circle cx="235" cy="147" r="74" fill="#e5d8bd"/>
    <path fill="#d9e0e3" d="M0 119l30 6 54 31 43 13 46 28 44 8 52 33H0zM720 106l-69 42-56 5-88 51-124 20-31 19h368z"/>
    <path fill="#b3c1cc" d="M0 154l45 8 67 35 24 1 63 25 68 8 28 14H0zM720 155l-114 35-165 46H720z"/>
    <path fill="#8b9fb0" d="M0 196l74 12 40 17 54 13 20 6H0z"/>
    <path fill="#d2dce2" d="M0 236h720v144H0z"/>
    {Array.from({length:91},(_,i)=><path key={i} stroke={i%4?'#fff':'#8399ab'} opacity=".75" strokeWidth={i%3?1:2} d={'M'+(i*173%720)+' '+(239+i*41%141)+'h'+(14+i*13%87)}/>)}
    {Array.from({length:18},(_,i)=><path key={i} stroke="#fffaf0" strokeWidth="2" d={'M'+(184+i*19%49)+' '+(239+i*5)+'h'+(74-i*3)}/>)}
    <g fill="#202c43">
      <path fill="#fffefa" d="M128 260l38-58v58zm42 0v-47l24 47z"/><path d="M123 264h76l-9 7h-55zM166 201v63h2v-70z"/>
      <path fill="#fff" d="M302 250l17-28v28zm20 0v-20l10 20z"/><path d="M299 252h35l-5 4h-25z"/>
      <g stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round"><path d="M84 76q10-3 17 6 3-11 17-15M132 102q8-2 14 4 3-8 13-9M329 83q10 0 15 7 5-10 16-10M361 56q7-1 12 5 4-8 10-8"/></g>
      <path d="M477 205L490 73h32l13 132z" fill="#fffdf7"/>
      <path d="M504 73h18l13 132h-32z" fill="#a4b2bf"/>
      <path fill="url(#hatch)" d="M505 73h17l13 132h-30z"/>
      <path d="M482 66h48v5l-9 8h-31l-8-8zM487 43l19-14 19 14zM505 18h2v14h-2zM491 44h30v20h-30zM497 93h5v12h-5zm-2 36h5v13h-5zm-2 40h6v13h-6z"/>
      <path fill="#f8e5ad" d="M494 46h6v15h-6zm9 0h7v15h-7zm10 0h5v15h-5z"/>
      <path fill="none" stroke="currentColor" strokeWidth="1.6" d="M481 66V54h50v12M486 54v12m40-12v12"/>
      <use href="#home" x="525" y="161"/><use href="#home" transform="translate(424 179) scale(.75)"/>
      {Array.from({length:17},(_,i)=><use key={i} href="#pine" transform={'translate('+(603+i*8)+' '+(148-i*2-i*49%31)+') scale('+(1+i%4*.32)+')'}/>)}
      <path fill="#52657d" d="M720 149l-98 26-50 12-52-3-59 13-55 2-25 16-19 1-36 21 394 6z"/>
      <path fill="url(#hatch)" d="M720 149l-98 26-50 12-52-3-59 13-55 2-25 16-19 1-36 21 394 6z"/>
      <path d="M720 167l-84 24-56 2-35 25-45-8-32 16-43-4-58 19 68 2 48-6 34 15 86-2 117 21z"/>
      <path fill="#52657d" d="M720 223l-81 21-42 41-82 10-21 28-58 10-63 47h347z"/>
      <path d="M720 242l-57 24-33 42-106 18-29 25-84 9-71 20h380zM0 321l62 18 27 21 56 20H0z"/>
      {Array.from({length:12},(_,i)=><use key={i} href="#pine" transform={'translate('+(624+i*11)+' '+(260-i*9-i*37%61)+') scale('+(1+i%4*.65)+')'}/>)}
    </g>
  </svg>
}
type Submit=FormEventHandler<HTMLFormElement>
export default function LoginPage({submit,register,error}:{submit:Submit,register:Submit,error:string}){
  const [mode,setMode]=useState(0)
  return <main className="login">
    <div className="scene">
      <Brand/>
      <div className="intro"><div className="eyebrow">University admissions</div>
        <h1>Interview portal</h1>
        <p>A dedicated space for admissions interviews<br/> and academic review.</p>
      </div>
      <Coast/>
    </div>
    <div className="entry"><section>
      <h2>{['Join your interview','Staff sign in','Activate your account'][mode]}</h2>
      <p>{['Enter the code provided by your university.','Use your university staff account.','Set a password using your staff invitation.'][mode]}</p>
      <nav aria-label="Access method">{['Interview code','Staff sign in','Activate account'].map((label,i)=>
        <button key={label} aria-pressed={mode===i} onClick={()=>setMode(i)}>{label}</button>)}</nav>
      <form key={mode} onSubmit={mode===2?register:submit}>
        {mode!==1 && <label>{mode===2?'Staff invitation code':'Interview code or admin key'}
          <input name="code" type="password" placeholder="Enter your code" autoComplete="off" required/></label>}
        {mode!==0 && <>
          <label>Work email<input name="email" type="email" autoComplete="username" placeholder="name@university.edu" required/></label>
          <label>Password (12–128 characters)<input name="password" type="password" required minLength={12} maxLength={128}
            autoComplete={mode===2?'new-password':'current-password'}/></label>
        </>}
        {error && <p role="alert" id="notice">{error}</p>}
        <button>{mode===2?'Activate and sign in':mode?'Sign in':'Continue'}<Icon name="arrow"/></button>
      </form>
      <div className="privacy"><Icon name="lock" size={15}/>Keep your sign-in details private.</div>
    </section></div>
  </main>
}
