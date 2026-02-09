import * as path from 'path';
import * as fs from 'fs';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as neptune from 'aws-cdk-lib/aws-neptune';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as logs from 'aws-cdk-lib/aws-logs';

export class CharacterMapInfraStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    cdk.Tags.of(this).add('Project', 'CharacterGraph');

    const vpc = new ec2.Vpc(this, 'CharacterMapVpc', {
      maxAzs: 2,
      natGateways: 1,
      subnetConfiguration: [
        {
          name: 'Public',
          subnetType: ec2.SubnetType.PUBLIC
        },
        {
          name: 'Private',
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS
        }
      ]
    });

    const lambdaSg = new ec2.SecurityGroup(this, 'LambdaSecurityGroup', {
      vpc,
      description: 'Security group for Lambda functions that query Neptune',
      allowAllOutbound: false
    });

    const neptuneSg = new ec2.SecurityGroup(this, 'NeptuneSecurityGroup', {
      vpc,
      description: 'Security group for Neptune cluster',
      allowAllOutbound: true
    });

    neptuneSg.addIngressRule(lambdaSg, ec2.Port.tcp(8182), 'Allow Lambda to connect to Neptune (Gremlin)');
    lambdaSg.addEgressRule(neptuneSg, ec2.Port.tcp(8182), 'Allow outbound traffic from Lambda to Neptune');

    const neptuneSubnetGroup = new neptune.CfnDBSubnetGroup(this, 'NeptuneSubnetGroup', {
      dbSubnetGroupDescription: 'Private subnets for Neptune',
      subnetIds: vpc.privateSubnets.map((subnet) => subnet.subnetId),
      dbSubnetGroupName: `${this.stackName.toLowerCase()}-neptune-subnets`
    });

    const neptuneCluster = new neptune.CfnDBCluster(this, 'NeptuneCluster', {
      dbSubnetGroupName: neptuneSubnetGroup.ref,
      vpcSecurityGroupIds: [neptuneSg.securityGroupId],
      storageEncrypted: true,
      iamAuthEnabled: false,
      backupRetentionPeriod: 1,
      preferredBackupWindow: '07:00-08:00'
    });

    const neptuneInstance = new neptune.CfnDBInstance(this, 'NeptuneInstance', {
      dbClusterIdentifier: neptuneCluster.ref,
      dbInstanceClass: 'db.t4g.medium',
      autoMinorVersionUpgrade: true
    });
    neptuneInstance.addDependency(neptuneCluster);

    const apiLambda = new lambda.Function(this, 'GraphApiLambda', {
      runtime: lambda.Runtime.NODEJS_20_X,
      handler: 'index.handler',
      code: lambda.Code.fromAsset(path.join(__dirname, '../lambda')),
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      logRetention: logs.RetentionDays.ONE_WEEK,
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      securityGroups: [lambdaSg],
      environment: {
        NEPTUNE_ENDPOINT: neptuneCluster.attrEndpoint,
        NEPTUNE_PORT: '8182'
      }
    });

    const restApi = new apigw.RestApi(this, 'CharacterGraphApi', {
      restApiName: 'CharacterGraphApi',
      description: 'REST API for Character Relationship Map graph data',
      defaultCorsPreflightOptions: {
        allowOrigins: apigw.Cors.ALL_ORIGINS,
        allowMethods: apigw.Cors.ALL_METHODS,
        allowHeaders: ['Content-Type', 'Authorization']
      },
      deployOptions: {
        stageName: 'prod'
      }
    });

    const lambdaIntegration = new apigw.LambdaIntegration(apiLambda, {
      proxy: true
    });

    restApi.root.addResource('health').addMethod('GET', lambdaIntegration);
    restApi.root.addResource('graph').addMethod('GET', lambdaIntegration);

    const siteBucket = new s3.Bucket(this, 'FrontendSiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: false
    });

    const distribution = new cloudfront.Distribution(this, 'FrontendDistribution', {
      defaultBehavior: {
        origin: new origins.S3Origin(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED
      },
      defaultRootObject: 'index.html'
    });

    const frontendDistPath = path.resolve(__dirname, '../../frontend/dist');
    const fallbackSitePath = path.resolve(__dirname, '../site');
    const deploySourcePath = fs.existsSync(frontendDistPath) ? frontendDistPath : fallbackSitePath;

    new s3deploy.BucketDeployment(this, 'DeployFrontendAssets', {
      sources: [s3deploy.Source.asset(deploySourcePath)],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ['/*']
    });

    const neptuneClusterArn = cdk.Stack.of(this).formatArn({
      service: 'rds',
      resource: 'cluster',
      resourceName: neptuneCluster.ref
    });

    new ssm.StringParameter(this, 'ApiBaseUrlParameter', {
      parameterName: '/character-map/api-base-url',
      stringValue: restApi.url,
      description: 'CharacterMap API base URL'
    });

    new ssm.StringParameter(this, 'CloudFrontUrlParameter', {
      parameterName: '/character-map/cloudfront-url',
      stringValue: `https://${distribution.distributionDomainName}`,
      description: 'CharacterMap CloudFront URL'
    });

    new ssm.StringParameter(this, 'NeptuneEndpointParameter', {
      parameterName: '/character-map/neptune-endpoint',
      stringValue: neptuneCluster.attrEndpoint,
      description: 'CharacterMap Neptune endpoint'
    });

    new cdk.CfnOutput(this, 'ApiBaseUrl', {
      value: restApi.url,
      description: 'Base URL for API Gateway REST API'
    });

    new cdk.CfnOutput(this, 'CloudFrontUrl', {
      value: `https://${distribution.distributionDomainName}`,
      description: 'CloudFront URL for frontend'
    });

    new cdk.CfnOutput(this, 'NeptuneEndpoint', {
      value: neptuneCluster.attrEndpoint,
      description: 'Neptune cluster endpoint'
    });

    new cdk.CfnOutput(this, 'NeptunePort', {
      value: '8182',
      description: 'Neptune cluster Gremlin port'
    });

    new cdk.CfnOutput(this, 'NeptuneClusterArn', {
      value: neptuneClusterArn,
      description: 'Neptune cluster ARN'
    });
  }
}
