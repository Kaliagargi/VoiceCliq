import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as ssm from "aws-cdk-lib/aws-ssm";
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
  /** SSM parameter (written by the AppHost stack) holding the backend's private internal URL. */
  backendUrlParameterName: string;
}

/**
 * Asynchronous processing: one Step Functions execution per uploaded video runs one Fargate
 * task of the video worker (no idle worker). The worker extracts media, drives transcription
 * through the backend and asks the backend to run AI analysis and Polly. The SQS queue + DLQ
 * stay available for an always-on worker (production profile) and are not used by default.
 * Also owns the generated service-to-service keys.
 */
export class ProcessingStack extends cdk.Stack {
  public readonly processingQueue: sqs.Queue;
  public readonly deadLetterQueue: sqs.Queue;
  public readonly stateMachine: sfn.StateMachine;
  public readonly internalKeySecret: secretsmanager.Secret;
  public readonly aiKeySecret: secretsmanager.Secret;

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

    // Generated service-to-service keys (JSON: internalApiKey, aiServiceApiKey). Values never
    // appear in templates, code or logs. internalApiKey: worker -> backend; aiServiceApiKey:
    // backend -> AI service.
    const internalKey = new secretsmanager.Secret(this, "InternalApiKey", {
      secretName: `drishtiai/${props.environmentName}/internal-api-key`,
      generateSecretString: { passwordLength: 48, excludePunctuation: true },
    });
    const aiKey = new secretsmanager.Secret(this, "AiServiceApiKey", {
      secretName: `drishtiai/${props.environmentName}/ai-service-api-key`,
      generateSecretString: { passwordLength: 48, excludePunctuation: true },
    });
    this.internalKeySecret = internalKey;
    this.aiKeySecret = aiKey;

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

    // Least privilege: read originals, write derived media. Transcribe, Polly and AI calls are
    // made by the backend, so the worker has no access to them.
    props.mediaBucket.grantRead(taskDefinition.taskRole, "uploads/*");
    props.mediaBucket.grantReadWrite(taskDefinition.taskRole, "processed/*");
    this.processingQueue.grantConsumeMessages(taskDefinition.taskRole);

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
        NODE_ENV: "production",
      },
      secrets: {
        // Read when each task starts, so a replaced host is picked up without redeploying this stack.
        BACKEND_CALLBACK_URL: ecs.Secret.fromSsmParameter(
          ssm.StringParameter.fromStringParameterName(this, "BackendUrlParameter", props.backendUrlParameterName)
        ),
        INTERNAL_API_KEY: ecs.Secret.fromSecretsManager(internalKey),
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

    // The worker task runs the whole job (extraction -> transcription -> analysis -> speech) and
    // exits non-zero on failure, after recording the failure on the job through the backend.
    const definition = runVideoWorkerTask.next(new sfn.Succeed(this, "JobCompleted"));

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
    new cdk.CfnOutput(this, "InternalApiKeySecretArn", { value: internalKey.secretArn });
    new cdk.CfnOutput(this, "AiServiceApiKeySecretArn", { value: aiKey.secretArn });
    new cdk.CfnOutput(this, "EcsClusterName", { value: cluster.clusterName });
    new cdk.CfnOutput(this, "VideoWorkerImage", {
      value: `${workerRepository.repositoryUri}:${props.workerImageTag}`,
    });
  }
}
