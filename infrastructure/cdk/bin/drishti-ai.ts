#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { AuthStack } from "../lib/auth-stack";
import { DatabaseStack } from "../lib/database-stack";
import { NetworkStack } from "../lib/network-stack";
import { ProcessingStack } from "../lib/processing-stack";
import { StorageStack } from "../lib/storage-stack";

const app = new cdk.App();

const environmentName = (app.node.tryGetContext("env") as string | undefined) ?? process.env.APP_ENV ?? "development";
const frontendOrigin =
  (app.node.tryGetContext("frontendOrigin") as string | undefined) ??
  process.env.FRONTEND_ORIGIN ??
  "http://localhost:3000";

// ECR repository + tag for the workers/video-worker image (see docs/AWS_SETUP.md)
const workerRepositoryName =
  (app.node.tryGetContext("workerRepositoryName") as string | undefined) ??
  process.env.WORKER_REPOSITORY_NAME ??
  "drishtiai/video-worker";
const workerImageTag =
  (app.node.tryGetContext("workerImageTag") as string | undefined) ??
  process.env.WORKER_IMAGE_TAG ??
  "latest";

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION ?? "ap-south-1",
};

const commonTags = {
  Project: "DrishtiAI",
  Environment: environmentName,
  ManagedBy: "AWS-CDK",
};

const prefix = `DrishtiAI-${environmentName}`;

const network = new NetworkStack(app, `${prefix}-Network`, { env, environmentName });
const storage = new StorageStack(app, `${prefix}-Storage`, { env, environmentName, frontendOrigin });
const database = new DatabaseStack(app, `${prefix}-Database`, { env, environmentName });
const auth = new AuthStack(app, `${prefix}-Auth`, { env, environmentName });
const processing = new ProcessingStack(app, `${prefix}-Processing`, {
  env,
  environmentName,
  vpc: network.vpc,
  workerSecurityGroup: network.workerSecurityGroup,
  mediaBucket: storage.mediaBucket,
  table: database.table,
  workerRepositoryName,
  workerImageTag,
});

for (const stack of [network, storage, database, auth, processing]) {
  for (const [k, v] of Object.entries(commonTags)) {
    cdk.Tags.of(stack).add(k, v);
  }
}
