#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { CharacterMapInfraStack } from '../lib/character-map-infra-stack';

const app = new cdk.App();

new CharacterMapInfraStack(app, 'CharacterMapInfraStack', {
  description: 'Infrastructure for Character Relationship Map web application',
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION
  }
});
