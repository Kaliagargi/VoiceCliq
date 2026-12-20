# DrishtiAI live lesson service

The Python implementation comes from the pipeline branch at fc73caa. The web integration lives in server.py and live_bridge.py. Follow [the deployment guide](../docs/LESSON_DEPLOYMENT.md) for installation and [the Python reference](../API_REFERENCE.md) for underlying library methods.

Use one Uvicorn worker. Run commands from this directory. The server reads environment variables first, then the repository root .env and env files. Never commit either file. Keep credentials out of frontend configuration.

The HTTP API uses the Express bearer token. GET /health reports the selected mode. POST /lessons accepts one multipart file or url field. GET /lessons lists accessible submissions. GET /lessons/{id}?ms=0 returns a time-filtered learner manifest or a teacher preview. GET /lessons/{id}/pdf returns the original worksheet. POST /lessons/{id}/approve takes reviewed and rejected arrays of candidate keys. It rebuilds the graph after decisions. If new proposals appear, review them before publication.

POST /lessons/{id}/tutor accepts item, epoch, optional cursor_x and playback ms. Include question to ask, omit question and answer to request practice, or send answer with practice_id and version from the prompt to grade. Practice state and follow-up context are held in memory. Request a new exercise after expiry, eviction or restart.

Run python -m unittest discover -s tests for provider-independent tests. The tests_live suite has separate opt-ins for paid inference and pre-reviewed data. Keep those disabled in ordinary CI.
