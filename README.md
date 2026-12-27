# NNS · AI-Assisted Recruitment Interview Platform

NNS is a local university admissions interview simulator that grew out of a Watson Generative AI Hackathon project. A student uploads a fictional resume, enters a programme of study and answers timed questions aloud. A reviewer can compare each model observation with the transcript and original recording before adding an independent assessment.

The default interview runs on one computer with Ollama, Qwen 3.5 4B and faster-whisper. It requires no paid API key. Use fictional applicants for demonstrations.

## What the demo shows

- **Personalised interviews.** Local PDF and DOCX extraction feeds three resume-based questions. Staff can request zero to two follow-ups grounded in prior answers.
- **Timed recording.** Each question has a server-managed deadline. Recording starts automatically. The student can finish early or wait for automatic submission. The completion screen shows a receipt only.
- **Evidence-based feedback.** Qwen evaluates relevance, specificity, structure and reflection per answer, then summarises the interview. The server resolves reference IDs to passages from that answer. Missing support is marked **Insufficient Evidence**.
- **Delivery measurements.** Speech activity and signal levels provide duration, pauses, continuity and volume variation. Word rate and filler counts also depend on the transcript. These measurements are separate from model ratings and staff decisions.
- **Staff review.** Department-scoped records, seekable playback, private notes and text exports support human review. Fixed-question interviews also support written answers, a single recording, reusable templates and batch invitations.

## Architecture

| Component | Responsibility |
| --- | --- |
| React, TypeScript and Vite in `src/` | Separate student and staff views, device checks and browser MediaRecorder |
| Node.js in `server.mjs` and `database.mjs` | Session and department checks, turn deadlines, chunked uploads, SQLite persistence and authenticated byte-range playback |
| `resume.mjs` and `resume.py` | Extract plain text from uploaded documents locally using pypdf and lxml |
| `assistant.mjs` and `models.mjs` | Local model selection, structured generation and evidence validation |
| `audio.mjs`, `audio_analysis.py` and `playback.py` | Decode WebM with PyAV, transcribe English on CPU, measure delivery and prepare seekable playback copies |

The browser uploads a completed clip before advancing. The server stores the original recording, transcript and measurements. With one follow-up and evaluation enabled, the normal path uses three Qwen requests for question generation, follow-up and background evaluation. Staff can refresh records to see the completed report.

## Setup on Windows

Tested with Node.js 22.20.0, npm, Python 3.14, Microsoft Edge and Ollama. Use a camera and microphone, or select audio-only recording. Run these PowerShell commands in the repository root. Keep the same Python environment available when starting Node.

### 1. Install dependencies

```powershell
npm ci
python -m pip install -r requirements-resume.txt
python -m venv .speech
.\.speech\Scripts\python.exe -m pip install -r requirements-speech.txt
```

The resume worker uses `python` on Windows. Speech and playback workers use the separate interpreter in `.speech`.

### 2. Prepare local models

Start Ollama and run the following commands once with internet access. The second command downloads the English speech weights into the ignored `.speech/small.en` directory.

```powershell
ollama pull qwen3.5:4b
.\.speech\Scripts\python.exe -c "from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-small.en', local_dir='.speech/small.en', allow_patterns=['config.json','model.bin','tokenizer.json','vocabulary.txt'])"
ollama list
```

The timed interview uses the local `qwen3.5:4b` tag at `http://127.0.0.1:11434`. English speech recognition uses CPU INT8 and loads offline. Optional Mandarin transcription for fixed interviews uses Windows PowerShell and a compatible System.Speech recognizer.

Leave `.env.models` absent for a local demo and keep external provider environment variables unset. The optional adapters in `models.example` apply to staff tools for fixed interviews. Confirming an external summary can send written answers and transcripts to that provider and may incur charges. Never commit credentials.

### 3. Start the application

```powershell
npm start
```

This builds the frontend and starts the loopback server at [127.0.0.1:8787](http://127.0.0.1:8787). Use the temporary admin key printed in that terminal. Keep it private. Restarting the server rotates the key and clears login sessions.

The default database is `pilot.sqlite`. Leave `DATABASE_URL` unset to use SQLite. An optional PostgreSQL connection uses a separate database. For an isolated preview, run `npm run build` followed by `node server.mjs --preview`. This uses port 8788 and `preview.sqlite`. Records are separate between modes.

## Try an interview

1. Sign in with the admin key. Under **Create interview**, enter a fictional application ID, select **AI practice** and generate a code. Defaults are 10 seconds of preparation, a 60-second maximum answer and one follow-up.
2. Open the same address in an InPrivate window. Sign in with the interview code, check devices, enter a programme and upload a searchable PDF or DOCX.
3. Confirm the rules and select **Start Interview**. Speak in English. Use **Finish Answer** to submit early. Wait for each upload to complete.
4. In the staff window, select **Refresh records**, open the submission and compare the evaluation with the clips and citations. Add a private review and export the report if needed.

## Verification

```powershell
npm test
python -m pip install -r requirements-test.txt
npm run test:browser
python playback_test.py
```

The Node suite builds the app and tests permissions, persistence, timing and evidence checks with SQLite and PGlite. Browser tests use installed Microsoft Edge with simulated devices. Run the following from a built checkout with both models ready and a local synthetic English WAV. Replace the example path with a file you control.

```powershell
$env:NNS_TEST_WAV = 'C:\fixtures\fictional-answer.wav'
python oral_test.py
python practice_test.py
```

The first exercises video, early submission, timeouts, reporting and playback. The second exercises audio-only interviews with evaluation and follow-ups disabled.

## Limitations and data handling

- Designed for local demonstration. Network deployment, production access controls, retention policies and institutional compliance require separate review.
- Uploads are limited to 5 MiB, 12 PDF pages and 15,000 extracted characters. Image-only scans require OCR outside the app. Recordings are limited to 24 MiB per clip.
- Local inference speed varies by hardware. Initial playback of older AV1 recordings may take longer while a compatible copy is prepared in memory. A disconnected device can lose the unsaved portion of a turn.
- Transcription may miss words or fillers. Grounded citations establish where a quote came from. Human reviewers must check interpretations and should never infer confidence or admission suitability from delivery statistics.
- SQLite files contain private application data and recordings. Uploaded resume text, staff notes and exports may identify people. Protect local files, exclude them from version control and back up the database before upgrades. Ignore rules do not encrypt data.
