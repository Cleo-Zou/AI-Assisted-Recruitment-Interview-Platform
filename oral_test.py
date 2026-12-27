"""Local Edge acceptance test. Set NNS_TEST_WAV to a synthetic English WAV."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from reportlab.pdfgen.canvas import Canvas
from docx import Document
from tempfile import TemporaryDirectory
import json, os, subprocess

resume='I built a leak detection project using Python and pandas. I used SQL to validate 500 water meter records.'
extended=os.environ.get('NNS_EXTENDED')=='1'
audio_only=os.environ.get('NNS_AUDIO_ONLY')=='1'
sample=Path(os.environ['NNS_TEST_WAV']).resolve(strict=True)
with TemporaryDirectory() as tmp:
    pdf=Path(tmp)/'demo.pdf'
    docx=Path(tmp)/'demo.docx'
    scanned=Path(tmp)/'image.pdf'
    for target in [pdf,scanned]:
        canvas=Canvas(str(target))
        if target==pdf:
            canvas.setFont('Helvetica',9)
            canvas.drawString(20,720,resume)
        else:
            canvas.rect(20,20,100,100,fill=True)
        canvas.save()
    doc=Document()
    doc.add_paragraph(resume)
    doc.save(docx)
    server=subprocess.Popen(['node','--input-type=module','-e',"""
      import {start} from './server.mjs'
      const s=start(process.argv[1],'oral-demo')
      s.on('listening',()=>console.log(s.address().port))
    """,str(Path(tmp)/'test.sqlite')],cwd=Path(__file__).parent,stdout=subprocess.PIPE,text=True)
    try:
        url='http://127.0.0.1:'+server.stdout.readline().strip()
        with sync_playwright() as p:
            browser=p.chromium.launch(channel='msedge',headless=True,args=[
                '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
                '--use-file-for-fake-audio-capture='+str(sample)])
            def login(code):
                page=browser.new_page(viewport={'width':1366,'height':768})
                page.set_default_timeout(10000)
                page.goto(url)
                page.locator('[name=code]').fill(code)
                page.locator('form button').click()
                page.locator('.pagehead,main.interview').wait_for()
                return page
            def state(page):
                return page.evaluate("""async()=> (await fetch('/state',{method:'POST',
                    headers:{'Content-Type':'application/json'},body:'{}'})).json()""")
            t=login('oral-demo')
            t.get_by_text('Create Interview',exact=True).click()
            t.get_by_label('Interview format').select_option('ai')
            for key,value in [('prep',10),('duration',60),('follow',1)]:
                expect(t.locator('[name='+key+']')).to_have_value(str(value))
            t.locator('[name=prep]').fill('1')
            t.locator('[name=duration]').fill('7')
            if extended:
                t.locator('[name=follow]').fill('2')
            if audio_only:
                t.locator('[name=video]').uncheck()
                t.locator('[name=evaluate]').uncheck()
                t.locator('[name=follow]').fill('0')
            t.locator('[name=name]').fill('FAKE-02')
            t.get_by_text('Generate interview code').click()
            expect(t.locator('#invite')).not_to_be_empty()
            a=login(t.locator('#invite').inner_text().splitlines()[-1])
            file=a.locator('input[type=file]')
            status=a.locator('form [role=status]')
            for size,msg in [(0,'empty'),(5*1024*1024+1,'too large'),(12,'Cannot read')]:
                file.set_input_files({'name':'bad.pdf','mimeType':'application/pdf','buffer':bytes(size)})
                expect(status).to_contain_text(msg)
            file.set_input_files(scanned)
            expect(status).to_contain_text('No selectable text')
            file.set_input_files(pdf)
            expect(status).to_contain_text('Parsed successfully')
            expect(a.locator('textarea')).to_have_count(0)
            expect(a.locator('body')).not_to_contain_text(resume)
            expect(status).to_contain_text('bytes')
            a.locator('.dropzone').evaluate("""(el,bytes)=>{
              const dt=new DataTransfer()
              dt.items.add(new File([new Uint8Array(bytes)],'drop.docx'))
              el.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}))
            }""",list(docx.read_bytes()))
            expect(status).to_contain_text('Parsed successfully')
            expect(a.locator('textarea')).to_have_count(0)
            expect(a.locator('body')).not_to_contain_text(resume)
            expect(status).to_contain_text('drop.docx')
            print('PASS file validation, PDF and DOCX drag-and-drop')
            a.locator('[name=major]').fill('Data Science' if audio_only else 'Business')
            a.get_by_text('Enable microphone' if audio_only else 'Enable camera and microphone').click()
            expect(a.locator('meter')).to_be_visible()
            a.locator('input[type=checkbox]').check()
            errors=[]
            a.on('pageerror',lambda e:errors.append(str(e)))
            a.on('response',lambda r:print('Error',r.url,r.status) if r.status>=400 else None)
            a.get_by_text('Start Interview').click()
            total=3 if audio_only else 5 if extended else 4
            early={1,total-1}
            submitted=[]
            a.on('request',lambda req:submitted.append(req.url) if req.url.endswith('/practice-answer') else None)
            for i in range(total):
                expect(a.locator('.question small')).to_contain_text(f'Question {i+1} of {total}',timeout=145000)
                expect(a.locator('.question h2')).to_have_count(1)
                print(i+1,a.locator('.question h2').inner_text())
                expect(a.locator('textarea,button')).to_have_count(0)
                expect(a.locator('[role=timer]')).to_contain_text('Prepare')
                expect(a.locator('[role=timer]')).to_contain_text('Recording')
                assert a.locator('.oral video').evaluate('v=>v.srcObject.getAudioTracks()[0].readyState==="live"')
                if not audio_only:
                    assert a.locator('.oral video').evaluate('v=>v.videoWidth>0')
                if extended and i==0:
                    a.wait_for_timeout(1300)
                    a.locator('.oral video').evaluate('v=>v.srcObject.getAudioTracks()[0].dispatchEvent(new Event("ended"))')
                    a.get_by_text('Reconnect devices').click()
                    expect(a.locator('[role=timer]')).to_contain_text('Recording')
                    print('PASS device reconnection')
                assert set(state(a))=={'id','submitted','questions','practice','draft_version'}
                with a.expect_response('**/practice-answer',timeout=115000) as saved:
                    if i in early:
                        a.wait_for_timeout(3650)
                        a.get_by_text('Finish Answer').evaluate('b=>{b.click();b.click()}')
                    expect(a.locator('[role=timer]')).to_have_count(0,timeout=10000)
                assert saved.value.ok,saved.value.status
            expect(a.locator('h1')).to_have_text('Interview Completed')
            assert len(submitted)==total and not errors,errors
            assert state(a)['practice']=='{}'
            expect(a.locator('button,textarea,video,blockquote')).to_have_count(0)
            print('PASS automatic completion and student privacy')
            for _ in range(580):
                row=state(t)['rows'][0]
                practice=json.loads(row['practice'])
                if practice['evaluation']!='pending':break
                t.wait_for_timeout(1000)
            print('Evaluation',practice['evaluation'])
            answers=json.loads(row['answers'])
            metrics=json.loads(row['delivery'])
            print(answers[0],metrics[0])
            assert all(answers) and len(answers)==len(metrics)==total
            for i,m in enumerate(metrics):
                if extended and not i:continue
                assert (3<m['duration']<5 if i in early else 6.2<m['duration']<7.5),m
            if extended:assert 2<metrics[0]['duration']<6
            assert len(practice['clips'])==total and practice['resume']==resume
            if audio_only:
                assert practice['evaluation']=='disabled' and 'report' not in practice
            else:
                assert len(practice['report'])==total and practice['overall']['consistency']
                for i,q in enumerate(practice['report']):
                    assert q['turn']==i+1 and len(q['dimensions'])==4 and q['assessment']
                    for d in q['dimensions']:
                        assert d['reason'] and d['observation'] and d['advice']
                        assert (d['quote'] in answers[i] if d['quote'] else d['level']=='Insufficient Evidence')
                print('PASS per-answer reports and citations')
            t.reload()
            t.locator('tbody button').first.click()
            for title in ['A. Answer Quality','B. Verbal Delivery','C. Evidence & Review']:
                expect(t.get_by_text(title,exact=True)).to_be_visible()
            for n in range(1,total+1):
                t.get_by_text('Play answer '+str(n),exact=True).click()
                player=t.locator('.dossier video,.dossier audio').nth(n-1)
                player.evaluate('v=>{v.muted=true;return v.play()}')
                t.wait_for_timeout(450)
                assert player.evaluate('v=>v.currentTime>0 && v.webkitAudioDecodedByteCount>0')
                if not audio_only:assert player.evaluate('v=>v.videoWidth>0')
                player.evaluate('v=>v.pause()')
                assert player.evaluate('v=>v.paused && Number.isFinite(v.duration)')
                player.evaluate('v=>{v.currentTime=v.duration*0.6}')
                t.wait_for_function('(v)=>!v.seeking && v.currentTime>v.duration*0.5',arg=player.element_handle())
                player.evaluate('v=>{v.currentTime=0;return v.play()}')
                t.wait_for_timeout(350)
                assert player.evaluate('v=>v.currentTime>0 && v.currentTime<1.5')
                player.evaluate('v=>v.pause()')
            t.locator('[name=review]').fill('STAFF-ONLY')
            t.get_by_text('Complete review').click()
            expect(t.locator('.dossier .badge')).to_contain_text('Reviewed')
            assert 'STAFF-ONLY' not in json.dumps(state(a))
            print('PASS all clips, metrics, teacher review and isolation')
            browser.close()
    finally:
        server.terminate()
        server.wait()
