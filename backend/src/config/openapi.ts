export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "DrishtiAI Backend API",
    version: "1.0.0",
    description:
      "REST API for DrishtiAI accessible educational video platform. Handles authentication (Cognito), S3 uploads (presigned & multipart), DynamoDB persistence, video processing orchestration, Amazon Transcribe, Amazon Polly TTS, and private service-to-service integration boundaries for the external FastAPI AI service.",
  },
  servers: [{ url: "/api", description: "Default API base path" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      internalKey: { type: "apiKey", in: "header", name: "X-Internal-API-Key" },
    },
  },
  paths: {
    "/health": { get: { tags: ["System"], summary: "Service liveness and mode check" } },
    "/auth/register": { post: { tags: ["Auth"], summary: "Register new account" } },
    "/auth/login": { post: { tags: ["Auth"], summary: "Authenticate and obtain tokens" } },
    "/auth/refresh": { post: { tags: ["Auth"], summary: "Refresh access and ID tokens" } },
    "/auth/logout": { post: { tags: ["Auth"], security: [{ bearerAuth: [] }], summary: "Sign out" } },
    "/auth/verify-email": { post: { tags: ["Auth"], summary: "Verify email confirmation code" } },
    "/auth/forgot-password": { post: { tags: ["Auth"], summary: "Request password reset code" } },
    "/auth/reset-password": { post: { tags: ["Auth"], summary: "Confirm password reset" } },
    "/videos/upload-url": {
      post: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Generate presigned S3 PUT URL" },
    },
    "/videos/multipart/initiate": {
      post: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Initiate multipart upload" },
    },
    "/videos/{videoId}/multipart/part-url": {
      post: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Sign multipart upload part URL" },
    },
    "/videos/{videoId}/multipart/complete": {
      post: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Complete multipart upload and queue job" },
    },
    "/videos/{videoId}/multipart/abort": {
      post: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Abort multipart upload" },
    },
    "/videos/{videoId}/complete-upload": {
      post: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Verify S3 upload and start processing job" },
    },
    "/videos": {
      get: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "List authenticated user's videos with analytics" },
      post: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Register video metadata" },
    },
    "/videos/{videoId}": {
      get: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Get video details and signed playback URL" },
      delete: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Delete video and all S3/DynamoDB assets" },
    },
    "/videos/{videoId}/status": {
      get: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Get video processing status" },
    },
    "/videos/{videoId}/descriptions": {
      get: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Get validated audio descriptions with signed Polly URLs" },
    },
    "/videos/{videoId}/transcript": {
      get: { tags: ["Videos"], security: [{ bearerAuth: [] }], summary: "Get normalized timestamped transcript" },
    },
    "/jobs/{jobId}": { get: { tags: ["Jobs"], security: [{ bearerAuth: [] }], summary: "Get job details" } },
    "/jobs/{jobId}/status": { get: { tags: ["Jobs"], security: [{ bearerAuth: [] }], summary: "Get job stage & progress" } },
    "/jobs/{jobId}/retry": { post: { tags: ["Jobs"], security: [{ bearerAuth: [] }], summary: "Retry failed processing job" } },
    "/tutor/ask": {
      post: {
        tags: ["Tutor Integration"],
        security: [{ bearerAuth: [] }],
        summary: "Forward question with video context to external FastAPI AI service and persist reply",
      },
    },
    "/tutor/conversations": {
      get: { tags: ["Tutor Integration"], security: [{ bearerAuth: [] }], summary: "List user's tutor conversations" },
    },
    "/tutor/conversations/{conversationId}": {
      get: { tags: ["Tutor Integration"], security: [{ bearerAuth: [] }], summary: "Get conversation history" },
      delete: { tags: ["Tutor Integration"], security: [{ bearerAuth: [] }], summary: "Delete conversation" },
    },
    "/users/me": {
      get: { tags: ["Users"], security: [{ bearerAuth: [] }], summary: "Get authenticated user profile" },
      patch: { tags: ["Users"], security: [{ bearerAuth: [] }], summary: "Update user profile" },
    },
    "/users/me/preferences": {
      get: { tags: ["Users"], security: [{ bearerAuth: [] }], summary: "Get accessibility and audio description preferences" },
      patch: { tags: ["Users"], security: [{ bearerAuth: [] }], summary: "Update preferences" },
    },
  },
};

export const swaggerHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DrishtiAI API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({ url: '/api/docs.json', dom_id: '#swagger-ui' });
  </script>
</body>
</html>`;
