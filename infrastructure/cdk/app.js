const path = require("node:path");
const fs = require("node:fs");
const cdk = require("aws-cdk-lib");
const { Asset } = require("aws-cdk-lib/aws-s3-assets");
const yaml = require("yaml");

const app = new cdk.App();
const stack = new cdk.Stack(app, "WarmSeatPlatform", {stackName: process.env.STACK_NAME || "warmseat-dev"});
const root = path.resolve(__dirname, "../..");
const code = new Asset(stack, "LambdaSource", {
  path: path.join(root, "backend/src"), exclude: ["**/__pycache__/**", "**/*.pyc"]
});
const definition = new Asset(stack, "WorkflowDefinition", {
  path: path.join(root, "backend/statemachine/optimization.asl.json")
});

// Preserve the SAM template's intrinsic tags, parameters and output contract.
const template = yaml.parseDocument(fs.readFileSync(path.join(root, "infrastructure/template.yaml"), "utf8"));
if (template.errors.length) throw template.errors[0];
// Native OR-Tools dependencies run in a Linux Lambda image.
const { DockerImageAsset, Platform } = require("aws-cdk-lib/aws-ecr-assets");
const worker = new DockerImageAsset(stack, "SolverImage", {
  directory: path.join(root, "backend"), platform: Platform.LINUX_AMD64,
  exclude: [".local", "tests", "statemachine", "**/__pycache__", "**/*.pyc"],
});
template.deleteIn(["Globals", "Function", "CodeUri"]);
template.deleteIn(["Globals", "Function", "Runtime"]);
for (const name of ["ApiLambda", "RsvpLambda", "RsvpNotifierLambda"]) {
  template.setIn(["Resources", name, "Properties", "CodeUri"], {Bucket: code.s3BucketName, Key: code.s3ObjectKey});
  template.setIn(["Resources", name, "Properties", "Runtime"], "python3.12");
}
const workerPath = ["Resources", "WorkflowLambda", "Properties"];
template.deleteIn([...workerPath, "Handler"]);
template.setIn([...workerPath, "PackageType"], "Image");
template.setIn([...workerPath, "ImageUri"], worker.imageUri);
template.setIn(["Resources", "OptimizationStateMachine", "Properties", "DefinitionUri"], {
  Bucket: definition.s3BucketName, Key: definition.s3ObjectKey
});
// SAM DefinitionUri expects Bucket and Key. CDK tokens are resolved by the parent
// stack when CDK includes the template.
const source = template.toString();
const dir = require("node:os").tmpdir();
const generated = fs.mkdtempSync(path.join(dir, "warmseat-synth-"));
try {
  const filename = path.join(generated, "backend.yaml");
  fs.writeFileSync(filename, source);
  new cdk.cloudformation_include.CfnInclude(stack, "Backend", {templateFile: filename});
  app.synth();
} finally {
  fs.rmSync(generated, {recursive: true, force: true});
}

