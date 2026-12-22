# Cutover: JupyterHub into its own namespace (use1)

Moves JupyterHub, its user servers and their Spark executors from `teehr-hub` to
`teehr-hub-jupyter`, then turns on NetworkPolicy enforcement
(RTIInternational/teehr-cloud-core#348, RTIInternational/teehr-cloud-platform#48).

Why: notebook pods ran as the `jupyter` service account in `teehr-hub`, which can
create pods there, and so can mount any of the platform's secrets or run as any of its
service accounts. Notebooks could also reach every internal service.

What users see: JupyterHub is down for the cutover (about 30 minutes), they sign in
again afterwards, and named servers are not carried over. Home directories and `/data`
are kept.

## Before

1. Merge and apply teehr-cloud-platform#48 (the Jupyter role trusts the new namespace;
   enforcement stays off).
2. Merge teehr-cloud-core#348, and pin this repo's submodule to it.
3. Tell JupyterHub users the date and the downtime window. Their files are kept.

## Cutover

All commands are against use1:

```
export KCTX=arn:aws:eks:us-east-1:935462133478:cluster/teehr-hub-use1
```

1. **Stop every user server:** JupyterHub admin page → *Stop All*. Then check none are
   left:

   ```
   kubectl --context $KCTX -n teehr-hub get pods -l component=singleuser-server
   ```

2. **Remove the old JupyterHub release** from `teehr-hub`. Garden doesn't remove a
   release when its namespace changes. Users' home volumes aren't part of the release
   and stay.

   ```
   helm --kube-context $KCTX -n teehr-hub uninstall teehr-jupyterhub
   ```

3. **Deploy** this repo's `main` (Garden Deploy Remote). It makes `teehr-hub-jupyter`
   with its secrets, `/data`, service account and policies, the new release, and the
   hub's route.

4. **Move the home volumes**, dry run first:

   ```
   python3 teehr-cloud-core/scripts/move-jupyter-homes.py --context $KCTX --from teehr-hub --to teehr-hub-jupyter
   ```

   ```
   python3 teehr-cloud-core/scripts/move-jupyter-homes.py --context $KCTX --from teehr-hub --to teehr-hub-jupyter --apply
   ```

   Every home should end `✓ bound in teehr-hub-jupyter`. Run it again if it stops
   partway: it skips homes already moved, and a volume is never deleted (Retain while
   it moves).

5. **Check**, as a user and as an admin:
   - `https://hub.teehr.rtiamanzi.org` signs in through Keycloak;
   - a server starts, in the new namespace, with the user's home and `/data`:

     ```
     kubectl --context $KCTX -n teehr-hub-jupyter get pods -l component=singleuser-server
     ```

   - in a notebook: legacy teehr reads the warehouse, and a Spark session starts its
     executors (in `teehr-hub-jupyter`);
   - HEFS data (the Jupyter role) is readable.

6. **Turn on enforcement:** in teehr-cloud-platform, set `enable_network_policy = true`
   in `teehr-hub-use1.tfvars` and apply. Then re-check step 5, and that a notebook
   can't reach the platform's database:

   ```
   python3 -c "import socket; socket.create_connection(('app-pg.teehr-hub.svc.cluster.local', 5432), 3)"
   ```

   It should time out.

7. **Remove what the old namespace kept:**

   ```
   kubectl --context $KCTX -n teehr-hub delete rolebinding jupyter-spark-role-binding
   ```

   ```
   kubectl --context $KCTX -n teehr-hub delete serviceaccount jupyter
   ```

   ```
   kubectl --context $KCTX -n teehr-hub delete configmap jupyterhub-profile-list
   ```

   Then drop `system:serviceaccount:teehr-hub:jupyter` from the Jupyter role's trust
   (teehr-cloud-platform).

## If it goes wrong

- **Before step 4,** reverting is redeploying the previous `main`. The old release comes
  back in `teehr-hub`, where the homes still are.
- **After step 4,** the homes are in `teehr-hub-jupyter`. Fix forward, or move them back
  with the same script (`--from teehr-hub-jupyter --to teehr-hub`) before redeploying the
  previous `main`.
- **Enforcement (step 6)** is undone by setting `enable_network_policy = false` and
  applying.
