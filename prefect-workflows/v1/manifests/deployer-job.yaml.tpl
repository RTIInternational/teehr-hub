# Registers the v1 flows' deployments (prefect-local.yaml / prefect-remote.yaml) from
# the v1 gridded image, apart from the legacy flows' deployer: it has everything the v1
# image has, and the gridded flows import teehr-icechunk, which their parameter forms need.
apiVersion: batch/v1
kind: Job
metadata:
  name: deploy-prefect-v1-workflows
spec:
  ttlSecondsAfterFinished: 60
  template:
    spec:
      containers:
      - name: deploy-prefect-v1-workflows
        image: ${actions.build.teehr-prefect-v1-icechunk-image.outputs.deploymentImageId}
        command:
        - prefect
        - --no-prompt
        - deploy
        - --all
        - --prefect-file
        - ${environment.name == "local" ? "/teehr-v1/prefect-local.yaml" : "/teehr-v1/prefect-remote.yaml"}
        env:
        - name: PREFECT_API_URL
          value: http://prefect-server:4200/api
        # Passed on to the flows' jobs (the deployments' job variables).
        - name: PREFECT_TEEHR_V1_IMAGE
          value: ${actions.build.teehr-prefect-v1-image.outputs.deploymentImageId}
        - name: PREFECT_TEEHR_V1_GRIDDED_IMAGE
          value: ${actions.build.teehr-prefect-v1-icechunk-image.outputs.deploymentImageId}
        - name: TEEHR_NAMESPACE
          value: ${environment.namespace}
        ${if environment.name == "local"}
        # Local S3's keys, for the gridded flows' Icechunk repos (tables use vended credentials).
        - name: AWS_ACCESS_KEY_ID
          valueFrom:
            secretKeyRef:
              name: local-s3-secrets
              key: accesskey
        - name: AWS_SECRET_ACCESS_KEY
          valueFrom:
            secretKeyRef:
              name: local-s3-secrets
              key: secretkey
        - name: REMOTE_CATALOG_S3_ENDPOINT
          value: ${var.polaris.catalogS3Endpoint}
        - name: REMOTE_CATALOG_S3_PATH_STYLE_ACCESS
          value: "${var.polaris.catalogS3PathStyleAccess}"
        ${endif}
        - name: AWS_REGION
          value: ${var.aws.region}
        - name: REMOTE_CATALOG_REST_URI
          value: ${var.polaris.catalogUri}
        - name: REMOTE_WAREHOUSE_IDENTIFIER
          value: ${var.polaris.defaultRealm}
        - name: POLARIS_OAUTH2_SERVER_URI
          value: ${var.polaris.oauthServerUri}
        # The v1 flows' service account (ADR-0020 in teehr-cloud-core). Its secret is the
        # Prefect Secret block teehr-platform-automation-secret (load-secrets).
        - name: POLARIS_CLIENT_ID
          value: teehr-platform-automation
        - name: POLARIS_DEFAULT_REALM
          value: ${var.polaris.defaultRealm}
        # The gridded flows' Icechunk repos.
        - name: ICECHUNK_BUCKET
          value: ${var.icechunk.bucket}
        - name: ICECHUNK_PREFIX
          value: ${var.icechunk.prefix}
        resources:
          requests:
            cpu: 250m
            memory: 256Mi
          limits:
            cpu: 1000m
            memory: 1Gi
      restartPolicy: Never
