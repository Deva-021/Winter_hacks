# Troubleshooting

| Symptom | Check | Action |
| --- | --- | --- |
| Dashboard has no wedding | GET /api/v1/weddings through the frontend | Create a wedding and load demo data |
| Local dashboard reports a network error | http://127.0.0.1:8088/health | Start scripts/local_server.py and build the frontend in local mode |
| AWS CLI finds no identity | aws configure list-profiles | Set AWS_PROFILE to the intended profile and verify STS |
| STS works but CloudFormation returns OptInRequired | Amplify ListApps and Lambda ListFunctions in the target region | Complete the account activation steps shown by AWS, then retry the same checks |
| Sign-in succeeds but API returns 401 | Hosted UI callback, app client, token expiration and API base | Sign in again with the deployed user pool and rebuild Amplify if its public environment changed |
| Job fails before a draft exists | Job failureReason, Step Functions execution history and worker CloudWatch log group | Check snapshot permissions, constraints and available venue capacity |
| Bedrock briefing returns Planner counts | BRIEFING_MODEL_ID, regional access and briefing_fallback log | Enable a supported regional model or keep using direct counts |
| Hosting release revision mismatches | Connected Amplify branch head and release workflow SHA | Release the same revision from the connected branch |
