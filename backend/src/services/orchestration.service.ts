import { SendMessageCommand } from "@aws-sdk/client-sqs";
import { StartExecutionCommand } from "@aws-sdk/client-sfn";
import { getSFNClient, getSQSClient } from "../config/aws";
import { getConfig } from "../config/env";
import { memoryStore } from "../repositories/memory.store";
import { logger } from "../utils/logger";

export interface ProcessingDispatchPayload {
  jobId: string;
  videoId: string;
  userId: string;
  originalObjectKey: string;
  language: string;
  topic?: string;
  idempotencyKey: string;
  attempt: number;
}

export async function dispatchProcessingJob(
  payload: ProcessingDispatchPayload
): Promise<{ queued: boolean; executionArn?: string }> {
  const config = getConfig();

  if (config.useMockAws) {
    memoryStore.queuedMessages.push({
      id: payload.jobId,
      body: payload,
      createdAt: new Date().toISOString(),
    });
    logger.info("Mock processing job dispatched", {
      jobId: payload.jobId,
      videoId: payload.videoId,
    });
    return {
      queued: true,
      executionArn: `arn:aws:states:${config.awsRegion}:000000000000:execution:drishtiai-mock:${payload.idempotencyKey}`,
    };
  }

  let executionArn: string | undefined;

  if (config.sqsProcessingQueueUrl) {
    await getSQSClient().send(
      new SendMessageCommand({
        QueueUrl: config.sqsProcessingQueueUrl,
        MessageBody: JSON.stringify(payload),
        MessageAttributes: {
          JobId: { DataType: "String", StringValue: payload.jobId },
          VideoId: { DataType: "String", StringValue: payload.videoId },
          IdempotencyKey: { DataType: "String", StringValue: payload.idempotencyKey },
        },
      })
    );
  }

  if (config.stepFunctionsArn) {
    const execution = await getSFNClient().send(
      new StartExecutionCommand({
        stateMachineArn: config.stepFunctionsArn,
        name: payload.idempotencyKey.replace(/[^a-zA-Z0-9-_]/g, "-").slice(0, 80),
        input: JSON.stringify(payload),
      })
    );
    executionArn = execution.executionArn;
  }

  return { queued: true, executionArn };
}
