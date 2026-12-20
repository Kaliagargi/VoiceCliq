# Deploy the live lesson service

> **Updated on the integration branch.** `ai/server.py` now serves both the lesson routes below and the internal uploaded-video routes (`/analyze`, `/tutor/ask`, `/ready`, see [AI_PIPELINE.md](AI_PIPELINE.md)), so the backend's `AI_SERVICE_URL` **does** point at this service. On AWS it runs on the Profile A host from [AWS_DEPLOYMENT_GUIDE.md](AWS_DEPLOYMENT_GUIDE.md); the "Staging rollout" notes below describe a manual single-host setup and still apply to its settings.

The ai directory includes the pipeline (with its full history) plus server.py and API tests.

## Credentials and storage

Set GEMINI_API_KEY, YOUTUBE_API_KEY and DRISHTIAI_INTENT_MODEL on the server. For local use, the repository root env or .env file is supported. Process variables take precedence. Set DRISHTIAI_MODE=live (default). DRISHTIAI_PDF_MODEL and DRISHTIAI_VIDEO_MODEL default to the configured intent model. Choose models with the respective input capabilities. Use DRISHTIAI_MODE=prepared only for the offline fixtures. Restart the service after configuration changes.

Set REVIEW_ROOT to a private persistent directory for per-lesson graphs, review decisions, crops and model caches. Back it up together with LESSON_DB. Set request timeouts long enough for video analysis. Run one worker and limit submission rates and provider spend. Live requests can incur charges. Review data and original PDFs are stored on this host. They are not uploaded to S3.

## Local verification

1. Start the existing backend and frontend as described in the root README. The default addresses are http://localhost:4000/api and http://localhost:3000. Use a real educator or admin account to approve submissions. A learner login cannot approve a lesson.
2. From the repository root in PowerShell run

```powershell
Set-Location ai
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements-live.txt
.\.venv\Scripts\python -m unittest discover -s tests -v
.\.venv\Scripts\python -m uvicorn server:app --host 127.0.0.1 --port 8000
```

3. Open Dashboard → Upload → Upload PDF, paste a YouTube link or review lessons. Submit ai/examples/curves.pdf as a learner. In a separate teacher session open /dashboard/lessons, refresh, compare the proposed claims with the original, accept or reject each one, then approve. Refresh as the submitting learner, select a curve, ask “Where is the minimum?” and check the citation. Try practice and grade the answer to the generated prompt. Other learners cannot see the submission.
4. Clear the file input and submit https://youtu.be/OU3XJsNX6HI. Review and approve. Pause before and after a reviewed timestamp and check that the cue appears only after reaching it. Seek back and pause again. Try Listen and Speak locally. Speech input requires on-device browser support and an English pack. Only submitted text goes to FastAPI. Test microphone permissions and playback on target devices.
5. Test the separate video-file path in staging with a small MP4 and a file over 25 MiB. Confirm successful S3 PUTs, final object sizes, completion, job status and playback. Automated backend tests simulate S3.

## Staging rollout

* Use a single persistent host with Python 3.11+ and a dedicated service account. Copy ai including contracts and examples, excluding .venv and local databases. Create the virtual environment and install requirements as above. Run one Uvicorn worker under a process supervisor from ai. On Linux use .venv/bin/python.
* Set PROFILE_URL to the trusted Express endpoint ending in /api/users/me, WEB_ORIGIN to the exact HTTPS frontend origin without trailing slash, and LESSON_DB to an absolute file path on a private writable persistent volume. Protect and back up this file. It contains original PDFs and extracted material. All educators and admins can review all submissions. Use a single trusted cohort.
* Reverse proxy the service through HTTPS. Forward Authorization and multipart bodies, allow OPTIONS, set a 21 MiB request limit and rate limits, disable caching and restrict access to trusted users. Use trusted PDFs only. Keep mock authentication disabled. Verify that an unauthenticated GET /lessons returns 401.
* Deploy the updated Express profile handler. Set NEXT_PUBLIC_LESSON_API to the public HTTPS service origin before building the frontend with npm run build. Keep NEXT_PUBLIC_API_URL pointing to Express. Allow the lesson origin, YouTube iframe API and blob PDF previews in your browser security configuration.
* Run the checks above before switching traffic. Roll back by restoring the previous frontend and backend builds and stopping the lesson service. Preserve the database.

## Release limits

The dashboard handles public YouTube links and PDFs. Gemini receives relevant source material and questions. Browser voice input requires local speech recognition. Raw audio is not sent to FastAPI. The Python Whisper streaming and cross-source pairing interfaces have no dashboard routes. The playback cutoff uses client-provided time. Uploaded MP4/MOV/WebM files now go through the same pipeline via `/analyze` (see AI_PIPELINE.md). On the Profile A host, CloudFront's 60-second origin timeout limits how long a single `POST /lessons` may run.
