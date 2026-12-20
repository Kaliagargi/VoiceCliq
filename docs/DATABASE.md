# DrishtiAI — DynamoDB Single-Table Design

Table name: `DrishtiAI-{environment}` | Billing: `PAY_PER_REQUEST` | Encryption: AWS-managed KMS | PITR: Enabled in production

## Keys & Indexes
- Primary Key: `PK` (String), `SK` (String)
- Global Secondary Index `GSI1`: `GSI1PK` (String), `GSI1SK` (String), projection `ALL`

## Entity Key Layout (Zero Table Scans)

| Entity | PK | SK | GSI1PK | GSI1SK |
|--------|----|----|--------|--------|
| User | `USER#{userId}` | `PROFILE` | `EMAIL#{email}` | `USER#{userId}` |
| Video | `USER#{userId}` | `VIDEO#{videoId}` | `VIDEO#{videoId}` | `USER#{userId}` |
| Processing Job | `JOB#{jobId}` | `METADATA` | `VIDEO#{videoId}` | `JOB#{createdAt}#{jobId}` |
| Audio Description | `VIDEO#{videoId}` | `DESC#{paddedMs}#{descriptionId}` | `USER#{userId}` | `DESC#{videoId}#{descriptionId}` |
| Tutor Conversation | `USER#{userId}` | `CONV#{conversationId}` | `VIDEO#{videoId}` | `CONV#{updatedAt}#{conversationId}` |

## Storage Rules
- **Large payloads stay in S3**: Raw videos, thumbnails, extracted keyframes, normalized transcripts (`transcript.json`), processing manifests (`manifest.json`), and Polly MP3 files are stored in S3 — DynamoDB stores only their private `objectKey` references.
- **Timestamp sorting**: `DESC#{paddedMs}#{descriptionId}` zero-pads timestamps in milliseconds (12 digits) so DynamoDB returns descriptions in chronological playback order without sorting overhead.
- **Conditional writes**: New users, videos, and jobs use `attribute_not_exists(PK)` to prevent accidental overwrites.

## Fields added by the integration
- Video: `analysisProvider` `{name, model, review}` — which AI produced the descriptions (`review` is `automatic`, `human` or `fixture`).
- Audio description: `confidence` may be `null` (provider gave none); `playbackPolicy` (`pause_video` | `verified_silence`); `reviewState`.
- Transcript JSON in S3: `provider` (`amazon-transcribe`, `mock`, `none`).
- Job: `transcribeJobName` is unique per attempt and cleared on retry after `TRANSCRIPTION_FAILED`.
