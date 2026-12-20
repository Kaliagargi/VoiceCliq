import * as cdk from "aws-cdk-lib";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as iam from "aws-cdk-lib/aws-iam";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as sfn from "aws-cdk-lib/aws-stepfunctions";
import { createHash } from "node:crypto";
import { Construct } from "constructs";

export interface AppHostStackProps extends cdk.StackProps {
  environmentName: string;
  vpc: ec2.Vpc;
  workerSecurityGroup: ec2.SecurityGroup;
  mediaBucket: s3.Bucket;
  table: dynamodb.Table;
  userPool: cognito.UserPool;
  userPoolClient: cognito.UserPoolClient;
  stateMachine: sfn.StateMachine;
  internalKeySecret: secretsmanager.Secret;
  aiKeySecret: secretsmanager.Secret;
  /** Fixed private IP so the worker (another stack) can reach the backend without a cycle. */
  privateIp: string;
  frontendOrigin: string;
  backendImage: string;
  aiImage: string;
  instanceType: string;
  /** Random value sent by CloudFront and required by nginx (scripts/aws/deploy generates it). */
  originVerify?: string;
  /** ID of the com.amazonaws.global.cloudfront.origin-facing managed prefix list in this region. */
  cloudFrontPrefixListId?: string;
}

/**
 * Profile A (hackathon/student): one small EC2 instance runs the backend and the AI service
 * with Docker Compose behind nginx, fronted by CloudFront for HTTPS on *.cloudfront.net.
 * No load balancer, no NAT gateway. The AI service is never reachable from the internet:
 * nginx only forwards /api/* (minus /api/internal/*) and /lessons*.
 */
export class AppHostStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: AppHostStackProps) {
    super(scope, id, props);
    const env = props.environmentName;

    // Shared header so the origin only answers requests that came through CloudFront.
    // Prefer the random value from the deploy script; the hash fallback only keeps synth working.
    const originVerify =
      props.originVerify ?? createHash("sha256").update(`${this.account}/${env}/drishtiai-origin`).digest("hex");

    const geminiSecret = new secretsmanager.Secret(this, "GeminiConfig", {
      secretName: `drishtiai/${env}/gemini`,
      description: "Set GEMINI_API_KEY and DRISHTIAI_INTENT_MODEL after deployment (see AWS_DEPLOYMENT_GUIDE.md)",
      secretObjectValue: {
        GEMINI_API_KEY: cdk.SecretValue.unsafePlainText("set-me"),
        DRISHTIAI_INTENT_MODEL: cdk.SecretValue.unsafePlainText("set-me"),
        YOUTUBE_API_KEY: cdk.SecretValue.unsafePlainText(""),
      },
    });

    const securityGroup = new ec2.SecurityGroup(this, "HostSecurityGroup", {
      vpc: props.vpc,
      description: "DrishtiAI app host: HTTP from CloudFront (header-checked), backend callbacks from workers",
      allowAllOutbound: true,
    });
    securityGroup.addIngressRule(
      props.cloudFrontPrefixListId ? ec2.Peer.prefixList(props.cloudFrontPrefixListId) : ec2.Peer.anyIpv4(),
      ec2.Port.tcp(80),
      "CloudFront origin-facing addresses; nginx also checks the origin header"
    );
    securityGroup.addIngressRule(props.workerSecurityGroup, ec2.Port.tcp(4000), "Worker callbacks to backend");

    const role = new iam.Role(this, "HostRole", {
      assumedBy: new iam.ServicePrincipal("ec2.amazonaws.com"),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName("AmazonSSMManagedInstanceCore")],
    });
    props.mediaBucket.grantReadWrite(role);
    props.mediaBucket.grantDelete(role);
    props.table.grantReadWriteData(role);
    props.stateMachine.grantStartExecution(role);
    props.internalKeySecret.grantRead(role);
    props.aiKeySecret.grantRead(role);
    geminiSecret.grantRead(role);
    role.addToPolicy(new iam.PolicyStatement({
      actions: ["transcribe:StartTranscriptionJob", "transcribe:GetTranscriptionJob"],
      resources: ["*"], // Transcribe does not support resource-level permissions for these actions
    }));
    role.addToPolicy(new iam.PolicyStatement({ actions: ["polly:SynthesizeSpeech"], resources: ["*"] }));
    for (const name of ["drishtiai/backend", "drishtiai/ai"]) {
      ecr.Repository.fromRepositoryName(this, `Repo${name.replace(/\W/g, "")}`, name).grantPull(role);
    }
    role.addToPolicy(new iam.PolicyStatement({ actions: ["ecr:GetAuthorizationToken"], resources: ["*"] }));

    const logGroup = new logs.LogGroup(this, "HostLogs", {
      logGroupName: `/drishtiai/${env}/app-host`,
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    logGroup.grantWrite(role);

    const registry = `${this.account}.dkr.ecr.${this.region}.amazonaws.com`;
    const userData = ec2.UserData.forLinux();
    userData.addCommands(...hostBootstrap({
      region: this.region,
      registry,
      backendImage: `${registry}/${props.backendImage}`,
      aiImage: `${registry}/${props.aiImage}`,
      originVerify,
      logGroup: logGroup.logGroupName,
      secrets: {
        internal: props.internalKeySecret.secretArn,
        ai: props.aiKeySecret.secretArn,
        gemini: geminiSecret.secretArn,
      },
      backendEnv: {
        NODE_ENV: "production",
        APP_ENV: env,
        PORT: "4000",
        FRONTEND_URL: props.frontendOrigin,
        AUTH_MODE: "cognito",
        USE_MOCK_AWS: "false",
        USE_MOCK_AI: "false",
        AWS_REGION: this.region,
        AWS_S3_BUCKET: props.mediaBucket.bucketName,
        DYNAMODB_TABLE_NAME: props.table.tableName,
        COGNITO_USER_POOL_ID: props.userPool.userPoolId,
        COGNITO_CLIENT_ID: props.userPoolClient.userPoolClientId,
        STEP_FUNCTIONS_STATE_MACHINE_ARN: props.stateMachine.stateMachineArn,
        AI_SERVICE_URL: "http://127.0.0.1:8000",
        MAX_VIDEO_DURATION_SECONDS: "900",
        TRUST_PROXY_HOPS: "2",
      },
      aiEnv: {
        DRISHTIAI_MODE: "live",
        STORAGE_MODE: "s3",
        AWS_REGION: this.region,
        AWS_S3_BUCKET: props.mediaBucket.bucketName,
        PROFILE_URL: "http://127.0.0.1:4000/api/users/me",
        WEB_ORIGIN: props.frontendOrigin,
        MAX_VIDEO_DURATION_SECONDS: "900",
        MAX_CONCURRENT_ANALYSES: "1",
      },
    }));

    const instance = new ec2.Instance(this, "Host", {
      vpc: props.vpc,
      vpcSubnets: { subnets: [props.vpc.publicSubnets[0]] },
      privateIpAddress: props.privateIp,
      instanceType: new ec2.InstanceType(props.instanceType),
      machineImage: ec2.MachineImage.latestAmazonLinux2023(),
      securityGroup,
      role,
      userData,
      userDataCausesReplacement: true,
      requireImdsv2: true,
      associatePublicIpAddress: true,
      blockDevices: [{ deviceName: "/dev/xvda", volume: ec2.BlockDeviceVolume.ebs(30, {
        volumeType: ec2.EbsDeviceVolumeType.GP3, encrypted: true }) }],
    });

    const distribution = new cloudfront.Distribution(this, "ApiDistribution", {
      comment: `DrishtiAI ${env} API`,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
      defaultBehavior: {
        origin: new origins.HttpOrigin(instance.instancePublicDnsName, {
          protocolPolicy: cloudfront.OriginProtocolPolicy.HTTP_ONLY,
          customHeaders: { "X-DrishtiAI-Origin": originVerify },
          readTimeout: cdk.Duration.seconds(60),
        }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      },
    });

    new cdk.CfnOutput(this, "ApiBaseUrl", { value: `https://${distribution.distributionDomainName}/api` });
    new cdk.CfnOutput(this, "LessonApiUrl", { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, "InstanceId", { value: instance.instanceId });
    new cdk.CfnOutput(this, "GeminiSecretName", { value: geminiSecret.secretName });
  }
}

interface BootstrapOptions {
  region: string;
  registry: string;
  backendImage: string;
  aiImage: string;
  originVerify: string;
  logGroup: string;
  secrets: { internal: string; ai: string; gemini: string };
  backendEnv: Record<string, string>;
  aiEnv: Record<string, string>;
}

/** Shell commands run once at first boot (cloud-init). Secrets are fetched at service start. */
function hostBootstrap(o: BootstrapOptions): string[] {
  const envFile = (values: Record<string, string>) =>
    Object.entries(values).map(([k, v]) => `${k}=${v}`).join("\n");
  const nginx = `
server {
  listen 80 default_server;
  client_max_body_size 21m;
  proxy_read_timeout 120s;
  if ($http_x_drishtiai_origin != "${o.originVerify}") { return 403; }
  location /api/internal/ { return 404; }
  location /api/ { proxy_pass http://127.0.0.1:4000; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
  location /lessons { proxy_pass http://127.0.0.1:8000; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
  location = /health { proxy_pass http://127.0.0.1:8000/health; }
  location / { return 404; }
}`;
  const compose = `
services:
  backend:
    image: \${BACKEND_IMAGE}
    network_mode: host
    env_file: [/opt/drishtiai/backend.env, /opt/drishtiai/secrets.env]
    restart: unless-stopped
    logging: { driver: awslogs, options: { awslogs-region: ${o.region}, awslogs-group: ${o.logGroup}, awslogs-stream: backend } }
  ai:
    image: \${AI_IMAGE}
    network_mode: host
    env_file: [/opt/drishtiai/ai.env, /opt/drishtiai/secrets.env]
    volumes: [/opt/drishtiai/data:/data]
    restart: unless-stopped
    logging: { driver: awslogs, options: { awslogs-region: ${o.region}, awslogs-group: ${o.logGroup}, awslogs-stream: ai } }
  proxy:
    image: public.ecr.aws/nginx/nginx:stable-alpine
    network_mode: host
    volumes: [/opt/drishtiai/nginx.conf:/etc/nginx/conf.d/default.conf:ro]
    restart: unless-stopped
    depends_on: [backend, ai]
`;
  const start = `#!/bin/bash
set -euo pipefail
cd /opt/drishtiai
secret() { aws secretsmanager get-secret-value --region ${o.region} --secret-id "$1" --query SecretString --output text; }
umask 077
GEMINI=$(secret ${o.secrets.gemini})
{
  echo "INTERNAL_API_KEY=$(secret ${o.secrets.internal})"
  echo "AI_SERVICE_API_KEY=$(secret ${o.secrets.ai})"
  for k in GEMINI_API_KEY DRISHTIAI_INTENT_MODEL YOUTUBE_API_KEY; do
    echo "$k=$(echo "$GEMINI" | jq -r --arg k "$k" '.[$k] // ""')"
  done
} > secrets.env
aws ecr get-login-password --region ${o.region} | docker login --username AWS --password-stdin ${o.registry}
export BACKEND_IMAGE=${o.backendImage} AI_IMAGE=${o.aiImage}
docker compose pull
docker compose up -d --remove-orphans
`;
  return [
    "set -euxo pipefail",
    "dnf install -y docker jq",
    "systemctl enable --now docker",
    "mkdir -p /usr/local/lib/docker/cli-plugins /opt/drishtiai/data && chown 10001 /opt/drishtiai/data",
    'curl -fsSL "https://github.com/docker/compose/releases/download/v2.40.3/docker-compose-linux-x86_64" -o /usr/local/lib/docker/cli-plugins/docker-compose',
    "chmod +x /usr/local/lib/docker/cli-plugins/docker-compose",
    `cat > /opt/drishtiai/nginx.conf <<'EOF'${nginx}\nEOF`,
    `cat > /opt/drishtiai/compose.yaml <<'EOF'${compose}EOF`,
    `cat > /opt/drishtiai/backend.env <<'EOF'\n${envFile(o.backendEnv)}\nEOF`,
    `cat > /opt/drishtiai/ai.env <<'EOF'\n${envFile(o.aiEnv)}\nEOF`,
    `cat > /opt/drishtiai/start.sh <<'EOF'\n${start}EOF`,
    "chmod 700 /opt/drishtiai/start.sh",
    `cat > /etc/systemd/system/drishtiai.service <<'EOF'
[Unit]
Description=DrishtiAI backend + AI service
After=docker.service network-online.target
Requires=docker.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/opt/drishtiai/start.sh
ExecStop=/usr/bin/docker compose -f /opt/drishtiai/compose.yaml down
[Install]
WantedBy=multi-user.target
EOF`,
    "systemctl daemon-reload",
    "systemctl enable --now drishtiai.service || true",
  ];
}
