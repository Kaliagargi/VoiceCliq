import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as sfn from "aws-cdk-lib/aws-stepfunctions";
import * as tasks from "aws-cdk-lib/aws-stepfunctions-tasks";
import { Construct } from "constructs";

export interface ProcessingStackProps extends cdk.StackProps {
  environmentName: string;
  vpc: ec2.Vpc;
  workerSecurityGroup: ec2.SecurityGroup;
  mediaBucket: s3.Bucket;
  table: dynamodb.Table;
  /** Name of the ECR repository holding the video-worker image (created outside CDK). */
  workerRepositoryName: string;
  /** Image tag to run. Use an immutable tag (e.g. git SHA) for real deployments. */
  workerImageTag: string;
}

/**
 * Provisions asynchronous media processing infrastructure ONLY:
 * SQS + DLQ, ECS Fargate video-worker, Step Functions orchestration,
 * Secrets Manager placeholder for the teammate's external AI service,
 * and CloudWatch Logs. Intentionally excludes Amazon Bedrock / AI compute.
 */
export class ProcessingStack extends cdk.Stack {
  public readonly processingQueue: sqs.Queue;
  public readonly deadLetterQueue: sqs.Queue;
  public readonly stateMachine: sfn.StateMachine;

  constructor(scope: Construct, id: string, props: ProcessingStackProps) {
    super(scope, id, props);

    const isProd = props.environmentName === "production";

    this.deadLetterQueue = new sqs.Queue(this, "ProcessingDLQ", {
      queueName: `drishtiai-processing-dlq-${props.environmentName}`,
      retentionPeriod: cdk.Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
    });

    this.processingQueue = new sqs.Queue(this, "ProcessingQueue", {
      queueName: `drishtiai-processing-${props.environmentName}`,
      visibilityTimeout: cdk.Duration.minutes(15),
      retentionPeriod: cdk.Duration.days(4),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      deadLetterQueue: {
        queue: this.deadLetterQueue,
        maxReceiveCount: 3,
      },
    });

    // External service credentials reference (populated out-of-band; never hardcoded)
    const externalAiSecret = new secretsmanager.Secret(this, "ExternalAiServiceSecret", {
      secretName: `drishtiai/${props.environmentName}/external-ai-service`,
      description: "Connection URL and internal API key for teammate-owned private FastAPI AI service",
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ aiServiceUrl: "https://internal-ai.drishtiai.local" }),
        generateStringKey: "aiServiceApiKey",
      },
    });

    const cluster = new ecs.Cluster(this, "WorkerCluster", {
      clusterName: `drishtiai-workers-${props.environmentName}`,
      vpc: props.vpc,
      containerInsightsV2: isProd ? ecs.ContainerInsights.ENHANCED : ecs.ContainerInsights.DISABLED,
    });

    const workerLogGroup = new logs.LogGroup(this, "VideoWorkerLogGroup", {
      logGroupName: `/drishtiai/${props.environmentName}/video-worker`,
      retention: isProd ? logs.RetentionDays.ONE_MONTH : logs.RetentionDays.ONE_WEEK,
      removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    });

    const taskDefinition = new ecs.FargateTaskDefinition(this, "VideoWorkerTaskDef", {
      family: `drishtiai-video-worker-${props.environmentName}`,
      cpu: 1024,
      memoryLimitMiB: 2048,
    });

    // Least-privilege IAM for the FFmpeg worker (S3 uploads/processed + SQS consume; NO Bedrock)
    props.mediaBucket.grantRead(taskDefinition.taskRole, "uploads/*");
    props.mediaBucket.grantReadWrite(taskDefinition.taskRole, "processed/*");
    this.processingQueue.grantConsumeMessages(taskDefinition.taskRole);
    taskDefinition.taskRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ["transcribe:StartTranscriptionJob", "transcribe:GetTranscriptionJob"],
        resources: ["*"],
      })
    );
    taskDefinition.taskRole.addToPrincipalPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ["polly:SynthesizeSpeech"],
        resources: ["*"],
      })
    );

    // Real worker image (Node + FFmpeg + compiled worker code) from the private ECR repository.
    // fromEcrRepository also grants the task execution role permission to pull it.
    const workerRepository = ecr.Repository.fromRepositoryName(
      this,
      "VideoWorkerRepository",
      props.workerRepositoryName
    );

    const container = taskDefinition.addContainer("VideoWorkerContainer", {
      image: ecs.ContainerImage.fromEcrRepository(workerRepository, props.workerImageTag),
      logging: ecs.LogDrivers.awsLogs({ streamPrefix: "worker", logGroup: workerLogGroup }),
      environment: {
        APP_ENV: props.environmentName,
        AWS_REGION: this.region,
        AWS_S3_BUCKET: props.mediaBucket.bucketName,
        SQS_PROCESSING_QUEUE_URL: this.processingQueue.queueUrl,
        WORKER_MODE: "job",
      },
      secrets: {
        EXTERNAL_AI_CONFIG: ecs.Secret.fromSecretsManager(externalAiSecret),
      },
    });

    // Step Functions workflow orchestrating async video extraction -> downstream boundary
    const failureState = new sfn.Fail(this, "JobFailed", {
      cause: "Video processing workflow failed after retries",
      error: "VIDEO_PIPELINE_FAILED",
    });

    const runVideoWorkerTask = new tasks.EcsRunTask(this, "RunFFmpegVideoWorker", {
      cluster,
      taskDefinition,
      integrationPattern: sfn.IntegrationPattern.RUN_JOB,
      launchTarget: new tasks.EcsFargateLaunchTarget({
        platformVersion: ecs.FargatePlatformVersion.LATEST,
      }),
      securityGroups: [props.workerSecurityGroup],
      subnets: { subnetType: isProd ? ec2.SubnetType.PRIVATE_WITH_EGRESS : ec2.SubnetType.PUBLIC },
      assignPublicIp: !isProd,
      containerOverrides: [
        {
          containerDefinition: container,
          environment: [
            { name: "JOB_PAYLOAD", value: sfn.JsonPath.jsonToString(sfn.JsonPath.entirePayload) },
          ],
        },
      ],
      resultPath: "$.workerResult",
    });

    runVideoWorkerTask.addRetry({
      errors: ["States.TaskFailed", "States.Timeout"],
      interval: cdk.Duration.seconds(15),
      maxAttempts: 2,
      backoffRate: 2,
    });
    runVideoWorkerTask.addCatch(failureState, { resultPath: "$.error" });

    // Placeholder Pass state marking the external AI integration boundary & Polly synthesis callback
    const awaitExternalAiAndPolly = new sfn.Pass(this, "ExternalAiAndPollyBoundary", {
      comment:
        "Express backend / private FastAPI AI contract boundary followed by Amazon Polly TTS synthesis. AI compute is owned by teammate.",
      resultPath: "$.integrationBoundary",
      result: sfn.Result.fromObject({
        contractVersion: "1.0",
        status: "delegated_to_backend_integration_boundary",
      }),
    });

    const succeededState = new sfn.Succeed(this, "JobCompleted");

    const definition = runVideoWorkerTask
      .next(awaitExternalAiAndPolly)
      .next(succeededState);

    const sfnLogGroup = new logs.LogGroup(this, "StateMachineLogGroup", {
      logGroupName: `/drishtiai/${props.environmentName}/step-functions`,
      retention: isProd ? logs.RetentionDays.ONE_MONTH : logs.RetentionDays.ONE_WEEK,
      removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    });

    this.stateMachine = new sfn.StateMachine(this, "VideoPipelineStateMachine", {
      stateMachineName: `drishtiai-pipeline-${props.environmentName}`,
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      timeout: cdk.Duration.hours(1),
      logs: { destination: sfnLogGroup, level: sfn.LogLevel.ERROR },
    });

    new cdk.CfnOutput(this, "ProcessingQueueUrl", { value: this.processingQueue.queueUrl });
    new cdk.CfnOutput(this, "ProcessingDlqUrl", { value: this.deadLetterQueue.queueUrl });
    new cdk.CfnOutput(this, "StateMachineArn", { value: this.stateMachine.stateMachineArn });
    new cdk.CfnOutput(this, "ExternalAiSecretArn", { value: externalAiSecret.secretArn });
    new cdk.CfnOutput(this, "EcsClusterName", { value: cluster.clusterName });
    new cdk.CfnOutput(this, "VideoWorkerImage", {
      value: `${workerRepository.repositoryUri}:${props.workerImageTag}`,
    });
  }
}
