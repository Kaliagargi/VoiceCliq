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
import * as ssm from "aws-cdk-lib/aws-ssm";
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
  /** SSM parameter name the worker reads to find the backend (avoids a cross-stack cycle). */
  backendUrlParameterName: string;
  frontendOrigin: string;
  backendImage: string;
  aiImage: string;
  frontendImage: string;
  instanceType: string;
  /** Random value sent by CloudFront and required by nginx (scripts/aws/deploy generates it). */
  originVerify?: string;
  /** ID of the com.amazonaws.global.cloudfront.origin-facing managed prefix list in this region. */
  cloudFrontPrefixListId?: string;
  /** Temporary standalone HTTPS hosting using a stable public IPv4 address. */
  directHttps?: boolean;
}

/**
 * Profile A (hackathon/student): one small EC2 instance runs the frontend, backend and AI
 * service with Docker Compose behind nginx, fronted by CloudFront for HTTPS on
 * *.cloudfront.net (one origin, so no CORS between them). No load balancer, no NAT gateway.
 * The AI service's internal routes are never reachable from the internet: nginx forwards
 * /api/* (minus /api/internal/*) to Express, /lessons* to the AI service, the rest to Next.js.
 */
export class AppHostStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: AppHostStackProps) {
    super(scope, id, props);
    const env = props.environmentName;
    const directAddress = props.directHttps
      ? new ec2.CfnEIP(this, "PublicAddress", { domain: "vpc" })
      : undefined;
    const frontendOrigin = directAddress ? `https://${directAddress.ref}` : props.frontendOrigin;

    // Shared header so the origin only answers requests that came through CloudFront.
    // Context-free CI synth stays closed to public ingress.
    const originVerify = props.originVerify ?? "disabled";
    if (!directAddress && props.cloudFrontPrefixListId && (!/^pl-[a-f0-9]+$/.test(props.cloudFrontPrefixListId)
        || !/^[a-f0-9]{64}$/i.test(originVerify))) {
      throw new Error("Supply the CloudFront managed prefix list and a random 32-byte origin token.");
    }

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
      description: directAddress
        ? "DrishtiAI direct HTTPS app host and backend callbacks from workers"
        : "DrishtiAI app host: HTTP from CloudFront (header-checked), backend callbacks from workers",
      allowAllOutbound: true,
    });
    if (directAddress) {
      securityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), "ACME validation and HTTPS redirect");
      securityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), "Public HTTPS");
    } else if (props.cloudFrontPrefixListId) {
      securityGroup.addIngressRule(ec2.Peer.prefixList(props.cloudFrontPrefixListId), ec2.Port.tcp(80),
        "CloudFront origin-facing addresses; nginx also checks the origin header");
    }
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
    for (const name of ["drishtiai/backend", "drishtiai/ai", "drishtiai/frontend"]) {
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
    // Everything that changes between deployments (image tags, URLs, limits) lives in this
    // parameter and is read when the service starts. The user data below is static, so routine
    // deployments restart the containers (see scripts/aws/deploy.*) instead of replacing the
    // instance and its /opt/drishtiai/data volume.
    const hostConfig = new ssm.StringParameter(this, "HostConfig", {
      parameterName: `/drishtiai/${env}/host-config`,
      description: "DrishtiAI app host runtime configuration (non-secret)",
      stringValue: cdk.Stack.of(this).toJsonString({
        images: {
          backend: `${registry}/${props.backendImage}`,
          ai: `${registry}/${props.aiImage}`,
          frontend: `${registry}/${props.frontendImage}`,
        },
        backendEnv: {
          NODE_ENV: "production",
          APP_ENV: env,
          PORT: "4000",
          FRONTEND_URL: frontendOrigin,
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
          TRUST_PROXY_HOPS: directAddress ? "1" : "2",
        },
        aiEnv: {
          DRISHTIAI_MODE: "live",
          STORAGE_MODE: "s3",
          AWS_REGION: this.region,
          AWS_S3_BUCKET: props.mediaBucket.bucketName,
          PROFILE_URL: "http://127.0.0.1:4000/api/users/me",
          WEB_ORIGIN: frontendOrigin,
          MAX_VIDEO_DURATION_SECONDS: "900",
          MAX_CONCURRENT_ANALYSES: "1",
        },
      }),
    });
    hostConfig.grantRead(role);

    const userData = ec2.UserData.forLinux();
    userData.addCommands(...hostBootstrap({
      region: this.region,
      registry,
      configParameter: hostConfig.parameterName,
      originVerify,
      directAddress: directAddress?.ref,
      logGroup: logGroup.logGroupName,
      secrets: {
        internal: props.internalKeySecret.secretArn,
        ai: props.aiKeySecret.secretArn,
        gemini: geminiSecret.secretArn,
      },
    }));

    const instance = new ec2.Instance(this, "Host", {
      vpc: props.vpc,
      vpcSubnets: { subnets: [props.vpc.publicSubnets[0]] },
      instanceType: new ec2.InstanceType(props.instanceType),
      machineImage: ec2.MachineImage.latestAmazonLinux2023(),
      securityGroup,
      role,
      userData,
      userDataCausesReplacement: true, // only static bootstrap changes replace the host
      requireImdsv2: true,
      associatePublicIpAddress: true,
      blockDevices: [{ deviceName: "/dev/xvda", volume: ec2.BlockDeviceVolume.ebs(30, {
        volumeType: ec2.EbsDeviceVolumeType.GP3, encrypted: true }) }],
    });

    instance.node.addDependency(hostConfig, logGroup);

    new ssm.StringParameter(this, "BackendUrlParameter", {
      parameterName: props.backendUrlParameterName,
      description: "Backend internal API URL for video-worker callbacks (private VPC address)",
      stringValue: `http://${instance.instancePrivateIp}:4000/api/internal`,
    });

    let appUrl: string;
    if (directAddress) {
      new ec2.CfnEIPAssociation(this, "PublicAddressAssociation", {
        allocationId: directAddress.attrAllocationId,
        instanceId: instance.instanceId,
      });
      appUrl = frontendOrigin;
    } else {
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
      appUrl = `https://${distribution.distributionDomainName}`;
    }

    new cdk.CfnOutput(this, "AppUrl", { value: appUrl });
    new cdk.CfnOutput(this, "ApiBaseUrl", { value: `${appUrl}/api` });
    new cdk.CfnOutput(this, "InstanceId", { value: instance.instanceId });
    new cdk.CfnOutput(this, "HostConfigParameter", { value: hostConfig.parameterName });
    new cdk.CfnOutput(this, "GeminiSecretName", { value: geminiSecret.secretName });
  }
}

interface BootstrapOptions {
  region: string;
  registry: string;
  configParameter: string;
  originVerify: string;
  directAddress?: string;
  logGroup: string;
  secrets: { internal: string; ai: string; gemini: string };
}

/** Obtain a trusted IP certificate before starting the HTTPS proxy, then renew it via webroot. */
function directCertificateBootstrap(address: string): string[] {
  return [
    "dnf --setopt=retries=10 install -y python3.12 python3.12-pip",
    "python3.12 -m venv /opt/drishtiai/certbot",
    "/opt/drishtiai/certbot/bin/pip install 'certbot>=5.4,<6'",
    "mkdir -p /opt/drishtiai/acme",
    `cat > /opt/drishtiai/prepare-certificate.sh <<'EOF'
#!/bin/bash
set -euo pipefail
ADDRESS=${address}
METADATA=http://169.254.169.254/latest
for i in $(seq 1 120); do
  token=$(curl -fsS --max-time 5 -X PUT "$METADATA/api/token" -H 'X-aws-ec2-metadata-token-ttl-seconds: 60') || true
  current=$(curl -fsS --max-time 5 "$METADATA/meta-data/public-ipv4" -H "X-aws-ec2-metadata-token: $token") || true
  if [ "$current" = "$ADDRESS" ]; then break; fi
  sleep 5
done
test "$current" = "$ADDRESS"
python3.12 -m http.server 80 --bind 0.0.0.0 --directory /opt/drishtiai/acme >/var/log/drishtiai-acme.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
/opt/drishtiai/certbot/bin/certbot certonly --non-interactive --agree-tos --register-unsafely-without-email --preferred-profile shortlived --webroot --webroot-path /opt/drishtiai/acme --ip-address "$ADDRESS" --cert-name "$ADDRESS" --keep-until-expiring
EOF`,
    "chmod 700 /opt/drishtiai/prepare-certificate.sh",
    "/opt/drishtiai/prepare-certificate.sh",
    `cat > /etc/systemd/system/drishtiai-cert-renew.service <<'EOF'
[Unit]
Description=Renew DrishtiAI HTTPS certificate
After=drishtiai.service
[Service]
Type=oneshot
WorkingDirectory=/opt/drishtiai
ExecStart=/opt/drishtiai/certbot/bin/certbot renew --quiet --deploy-hook '/usr/bin/docker compose exec -T proxy nginx -s reload'
EOF`,
    `cat > /etc/systemd/system/drishtiai-cert-renew.timer <<'EOF'
[Unit]
Description=Check DrishtiAI HTTPS certificate twice daily
[Timer]
OnCalendar=*-*-* 00,12:00:00
RandomizedDelaySec=30m
Persistent=true
[Install]
WantedBy=timers.target
EOF`,
    "systemctl daemon-reload && systemctl enable --now drishtiai-cert-renew.timer",
  ];
}

/** Shell commands run once at first boot (cloud-init). Secrets are fetched at service start. */
function hostBootstrap(o: BootstrapOptions): string[] {
  const forwardedProto = o.directAddress ? "proxy_set_header X-Forwarded-Proto https;" : "";
  const routes = `
  client_max_body_size 21m;
  proxy_read_timeout 120s;
  location ~* ^/api/internal(/|$) { return 404; }
  location /api/ { proxy_pass http://127.0.0.1:4000; proxy_set_header X-Forwarded-For ${o.directAddress ? "$remote_addr" : "$proxy_add_x_forwarded_for"}; ${forwardedProto} }
  location /lessons { proxy_buffering off; proxy_read_timeout 610s; proxy_pass http://127.0.0.1:8000; proxy_set_header X-Forwarded-For ${o.directAddress ? "$remote_addr" : "$proxy_add_x_forwarded_for"}; ${forwardedProto} }
  location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host; ${forwardedProto} }
`;
  const nginx = o.directAddress ? `
server {
  listen 80 default_server;
  location /.well-known/acme-challenge/ { root /var/www/acme; }
  location / { return 301 https://${o.directAddress}$request_uri; }
}
server {
  listen 443 ssl default_server;
  ssl_certificate /etc/letsencrypt/live/${o.directAddress}/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/${o.directAddress}/privkey.pem;
  ssl_protocols TLSv1.2 TLSv1.3;
  ${routes}
}` : `
server {
  listen 80 default_server;
  if ($http_x_drishtiai_origin != "${o.originVerify}") { return 403; }
  ${routes}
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
  frontend:
    image: \${FRONTEND_IMAGE}
    network_mode: host
    environment: { PORT: "3000" }
    restart: unless-stopped
    logging: { driver: awslogs, options: { awslogs-region: ${o.region}, awslogs-group: ${o.logGroup}, awslogs-stream: frontend } }
  proxy:
    image: public.ecr.aws/nginx/nginx:stable-alpine
    network_mode: host
    volumes: [/opt/drishtiai/nginx.conf:/etc/nginx/conf.d/default.conf:ro${o.directAddress ? ", /etc/letsencrypt:/etc/letsencrypt:ro, /opt/drishtiai/acme:/var/www/acme:ro" : ""}]
    restart: unless-stopped
    depends_on: [backend, ai, frontend]
`;
  const start = `#!/bin/bash
set -euo pipefail
cd /opt/drishtiai
secret() { aws secretsmanager get-secret-value --region ${o.region} --secret-id "$1" --query SecretString --output text; }
umask 077
CFG=$(aws ssm get-parameter --region ${o.region} --name ${o.configParameter} --query Parameter.Value --output text)
echo "$CFG" | jq -r '.backendEnv | to_entries[] | "\\(.key)=\\(.value)"' > backend.env
echo "$CFG" | jq -r '.aiEnv | to_entries[] | "\\(.key)=\\(.value)"' > ai.env
GEMINI=$(secret ${o.secrets.gemini})
{
  internal=$(secret ${o.secrets.internal})
  ai=$(secret ${o.secrets.ai})
  echo "INTERNAL_API_KEY=$internal"
  echo "AI_SERVICE_API_KEY=$ai"
  for k in GEMINI_API_KEY DRISHTIAI_INTENT_MODEL YOUTUBE_API_KEY; do
    echo "$k=$(echo "$GEMINI" | jq -r --arg k "$k" '.[$k] // ""')"
  done
} > secrets.env
aws ecr get-login-password --region ${o.region} | docker login --username AWS --password-stdin ${o.registry}
export BACKEND_IMAGE=$(echo "$CFG" | jq -r .images.backend)
export AI_IMAGE=$(echo "$CFG" | jq -r .images.ai)
export FRONTEND_IMAGE=$(echo "$CFG" | jq -r .images.frontend)
printf 'BACKEND_IMAGE=%s\\nAI_IMAGE=%s\\nFRONTEND_IMAGE=%s\\n' "$BACKEND_IMAGE" "$AI_IMAGE" "$FRONTEND_IMAGE" > .env
docker compose pull
docker compose up -d --remove-orphans
curl -fsS --retry 15 --retry-delay 3 --retry-connrefused http://127.0.0.1:4000/api/health >/dev/null
curl -fsS --retry 15 --retry-delay 3 --retry-connrefused http://127.0.0.1:8000/health >/dev/null
if ! curl -fsS http://127.0.0.1:8000/ready >/dev/null; then
  echo "AI not ready. Check Gemini configuration and restart drishtiai." >&2
fi
`;
  return [
    "set -euo pipefail",
    // 2 GiB swap: frontend + backend + AI service share a 2 GiB t3.small
    "fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab",
    "dnf --setopt=retries=10 install -y docker jq",
    "systemctl enable --now docker",
    "mkdir -p /usr/local/lib/docker/cli-plugins /opt/drishtiai/data && chown 10001 /opt/drishtiai/data",
    'curl -fsSL --retry 5 --retry-all-errors "https://github.com/docker/compose/releases/download/v2.40.3/docker-compose-linux-x86_64" -o /usr/local/lib/docker/cli-plugins/docker-compose',
    "chmod +x /usr/local/lib/docker/cli-plugins/docker-compose",
    ...(o.directAddress ? directCertificateBootstrap(o.directAddress) : []),
    `cat > /opt/drishtiai/nginx.conf <<'EOF'${nginx}\nEOF`,
    `cat > /opt/drishtiai/compose.yaml <<'EOF'${compose}EOF`,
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
ExecReload=/opt/drishtiai/start.sh
WorkingDirectory=/opt/drishtiai
ExecStop=/usr/bin/docker compose stop
Restart=on-failure
RestartSec=30s
TimeoutStartSec=15min
[Install]
WantedBy=multi-user.target
EOF`,
    "systemctl daemon-reload",
    "systemctl enable --now drishtiai.service",
  ];
}
