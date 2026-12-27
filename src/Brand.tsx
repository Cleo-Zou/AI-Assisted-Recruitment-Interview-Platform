const paths={
  Overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  Interviews:'M3 6h12v12H3zM15 10l6-3v10l-6-3',
  Candidates:'M14 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 4a4 4 0 0 1 0 7M17 15q5 0 5 6',
  Evaluations:'M9 5H5v16h14V5h-4M9 3h6v4H9zM8.5 14l2.5 2.5 5-5',
  Departments:'M2 9l10-6 10 6H2zm3 3v6m5-6v6m4-6v6m5-6v6M2 21h20',
  'AI Models':'M11 3q0 9-9 10 9 0 9 9 1-9 9-9-8-1-9-10M19 2v6m-3-3h6',
  Settings:'M3 7h4m5 0h9M3 17h10m5 0h3M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0m6 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
  plus:'M12 4v16M4 12h16',arrow:'M4 12h16m-6-6 6 6-6 6',exit:'M11 4H4v16h7m-1-8h11m-5-5 5 5-5 5',
  menu:'M3 6h18M3 12h18M3 18h18',close:'M5 5l14 14M19 5 5 19',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  check:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',play:'M6 4l13 8-13 8z',
  refresh:'M20 9a8.5 8.5 0 1 0 0 7M20 3v6h-6',mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10a7 7 0 0 0 14 0m-7 7v5',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',
}
export function Icon({name,size=18}:{name:keyof typeof paths,size?:number}){
  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>
}
export function Brand(){
  return <div className="brand"><svg aria-hidden="true" width="35" height="36" viewBox="0 0 36 36">
    <path fill="currentColor" d="M2 26L17 2v20Q10 20 2 26M20 10l13 15q-7 1-13-2z"/>
    <path d="M2 30q7-6 16-2t16 0" stroke="currentColor" strokeWidth="2.7" fill="none"/>
    <path d="M28 0l1.4 5L34 6.5 29.4 8 28 13 26.5 8 22 6.5 26.5 5z" fill="var(--accent)"/>
  </svg>NewNorthSea</div>
}
