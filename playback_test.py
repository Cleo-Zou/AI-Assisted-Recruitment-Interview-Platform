"""Exercise a pre-upgrade AV1 WebM in an isolated database, without touching user recordings."""
from pathlib import Path
from tempfile import TemporaryDirectory
import base64, sqlite3, subprocess
from playwright.sync_api import sync_playwright, expect

with TemporaryDirectory() as tmp, sync_playwright() as p:
    db=Path(tmp)/'legacy.sqlite'
    server=subprocess.Popen(['node','--input-type=module','-e',"""
        import {start} from './server.mjs'
        const s=start(process.argv[1],'demo')
        s.on('listening',()=>console.log(s.address().port))
    """,str(db)],stdout=subprocess.PIPE,text=True,cwd=Path(__file__).parent)
    try:
        root='http://127.0.0.1:'+server.stdout.readline().strip()
        browser=p.chromium.launch(channel='msedge',headless=True,args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
        page=browser.new_page()
        page.goto(root)
        raw=base64.b64decode(page.evaluate("""async()=>{
          const live=await navigator.mediaDevices.getUserMedia({audio:true,video:true})
          const r=new MediaRecorder(live,{mimeType:'video/webm;codecs=av1,opus'})
          const chunks=[]
          r.ondataavailable=e=>chunks.push(e.data)
          const done=new Promise(resolve=>r.onstop=resolve)
          r.start(1000)
          setTimeout(()=>r.stop(),4400)
          await done
          live.getTracks().forEach(t=>t.stop())
          return new Promise(resolve=>{
            const reader=new FileReader()
            reader.onload=()=>resolve(reader.result.split(',')[1])
            reader.readAsDataURL(new Blob(chunks))
          })
        }"""))
        print('legacy bytes',len(raw))
        con=sqlite3.connect(db)
        con.execute("INSERT INTO interviews(name,questions,answers,submitted,recording) VALUES ('FAKE-OLD','[]','[]','2025-01-01',?)",(raw,))
        con.commit()
        assert page.request.get(root+'/playback/1').status==401
        page.locator('input').fill('demo')
        page.locator('form button').click()
        page.locator('tbody button').first.click()
        url=root+'/playback/1'
        r=page.request.get(url,headers={'Range':'bytes=0-127'})
        assert r.status==206 and len(r.body())==128 and r.headers['content-type']=='video/webm'
        print('Range',r.headers['content-range'])
        assert page.request.get(url,headers={'Range':'bytes=999999999-'}).status==416
        assert page.request.get(url,headers={'Range':'bytes=-64'}).status==206
        page.get_by_text('Load recording').click()
        v=page.locator('.dossier video')
        v.evaluate('v=>{v.muted=true;return v.play()}')
        page.wait_for_timeout(500)
        print(v.evaluate('v=>[v.duration,v.videoWidth,v.currentTime]'))
        assert v.evaluate('v=>v.videoWidth>0 && v.webkitAudioDecodedByteCount>0 && Number.isFinite(v.duration)')
        v.evaluate('v=>{v.pause();v.currentTime=3}')
        page.wait_for_function('v=>v.paused&&!v.seeking&&v.currentTime>=2.9',arg=v.element_handle())
        v.evaluate('v=>{v.currentTime=0;return v.play()}')
        page.wait_for_timeout(400)
        assert v.evaluate('v=>v.currentTime>0 && v.currentTime<1')
        assert raw==con.execute('select recording from interviews').fetchone()[0]
        print('PASS AV1 historical playback, range, pause, seek, replay, original intact')
        con.close()
        browser.close()
    finally:
        server.terminate()
        server.wait()
