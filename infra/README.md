# Character Map AWS Infrastructure (CDK v2)

This folder contains a complete AWS CDK v2 TypeScript project that deploys the MVP foundation for the Character Relationship Map app:

- VPC with public and private subnets across 2 AZs
- Amazon Neptune cluster (private-only) with one instance
- Lambda (inside VPC) + API Gateway REST API
- S3 private bucket + CloudFront distribution for frontend hosting
- CDK outputs + SSM parameters for key connection values

## What gets created

- **Networking**
  - VPC (`maxAzs=2`) with public subnets and private subnets (with NAT egress)
  - `LambdaSecurityGroup` and `NeptuneSecurityGroup`
  - Security rule allowing Lambda -> Neptune on port `8182`

- **Graph database**
  - Neptune DB subnet group in private subnets
  - Neptune DB cluster and one Neptune instance (`db.t4g.medium`)
  - No public access (private subnets + security groups)

- **Backend API**
  - Node.js 20 Lambda in private subnets
  - API Gateway REST API with:
    - `GET /health` -> `{ "ok": true }`
    - `GET /graph` -> `{ "nodes": [], "edges": [] }` (stubbed)
  - CORS enabled for browser calls

- **Frontend hosting**
  - Private S3 bucket for site assets
  - CloudFront distribution with S3 origin (OAI via CDK origin integration)
  - Default root object: `index.html`
  - Deployment source path resolution:
    - Uses `../frontend/dist` if it exists
    - Falls back to `infra/site` placeholder page otherwise

## Prerequisites

- AWS account with permissions to deploy VPC, Neptune, Lambda, API Gateway, S3, CloudFront, IAM, SSM
- AWS CLI configured (`aws configure`)
- Node.js 20+ and npm
- CDK bootstrap permissions

## Install

From repository root:

```bash
cd infra
npm install
```

## Bootstrap (first time per account/region)

```bash
npx cdk bootstrap
```

## Deploy

```bash
npm run deploy
```

If you want non-interactive deployment:

```bash
npx cdk deploy --require-approval never
```

## Outputs you will get

CloudFormation/CDK outputs include:

- `ApiBaseUrl` (API Gateway base URL)
- `CloudFrontUrl` (frontend URL)
- `NeptuneEndpoint`
- `NeptunePort`
- `NeptuneClusterArn`

You can also query outputs after deploy:

```bash
aws cloudformation describe-stacks \
  --stack-name CharacterMapInfraStack \
  --query "Stacks[0].Outputs"
```

## SSM parameters created

- `/character-map/api-base-url`
- `/character-map/cloudfront-url`
- `/character-map/neptune-endpoint`

## Frontend asset deployment behavior

This stack automatically deploys static assets with `BucketDeployment`:

- Build your frontend to `frontend/dist`
- Re-run `npm run deploy` from `infra`
- CloudFront cache invalidation is performed for `/*`

## Useful commands

```bash
npm run synth   # cdk synth: generate CloudFormation from the CDK app
npm run diff    # cdk diff: show changes vs deployed stack
npm run deploy  # cdk deploy: deploy/update the stack
npm run destroy # cdk destroy: tear down the stack
```

## Tear down

```bash
npm run destroy
```

Neptune and CloudFront can take a while to delete.
