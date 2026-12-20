import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { TranscribeClient } from "@aws-sdk/client-transcribe";
import { PollyClient } from "@aws-sdk/client-polly";
import { SQSClient } from "@aws-sdk/client-sqs";
import { SFNClient } from "@aws-sdk/client-sfn";
import { CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { getConfig } from "./env";

let s3Client: S3Client | null = null;
let dynamoClient: DynamoDBDocumentClient | null = null;
let transcribeClient: TranscribeClient | null = null;
let pollyClient: PollyClient | null = null;
let sqsClient: SQSClient | null = null;
let sfnClient: SFNClient | null = null;
let cognitoClient: CognitoIdentityProviderClient | null = null;

function baseClientConfig() {
  const config = getConfig();
  return {
    region: config.awsRegion,
    maxAttempts: 3,
  };
}

export function getS3Client(): S3Client {
  if (!s3Client) {
    // WHEN_REQUIRED: stops the SDK adding checksum params to presigned URLs, which browsers can't satisfy.
    s3Client = new S3Client({
      ...baseClientConfig(),
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  return s3Client;
}

export function getDynamoClient(): DynamoDBDocumentClient {
  if (!dynamoClient) {
    const endpoint = process.env.DYNAMODB_ENDPOINT;
    const raw = new DynamoDBClient({
      ...baseClientConfig(),
      ...(endpoint ? { endpoint } : {}),
    });
    dynamoClient = DynamoDBDocumentClient.from(raw, {
      marshallOptions: { removeUndefinedValues: true, convertEmptyValues: false },
    });
  }
  return dynamoClient;
}

export function getTranscribeClient(): TranscribeClient {
  if (!transcribeClient) {
    transcribeClient = new TranscribeClient(baseClientConfig());
  }
  return transcribeClient;
}

export function getPollyClient(): PollyClient {
  if (!pollyClient) {
    pollyClient = new PollyClient(baseClientConfig());
  }
  return pollyClient;
}

export function getSQSClient(): SQSClient {
  if (!sqsClient) {
    sqsClient = new SQSClient(baseClientConfig());
  }
  return sqsClient;
}

export function getSFNClient(): SFNClient {
  if (!sfnClient) {
    sfnClient = new SFNClient(baseClientConfig());
  }
  return sfnClient;
}

export function getCognitoClient(): CognitoIdentityProviderClient {
  if (!cognitoClient) {
    cognitoClient = new CognitoIdentityProviderClient(baseClientConfig());
  }
  return cognitoClient;
}
