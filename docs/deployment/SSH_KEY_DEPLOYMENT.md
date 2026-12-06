# Shipzee SSH-key deployment runbook

Status: prepared only. Do not install or run these steps without explicit
production approval. This patch changes no GitHub or VPS state.

## Boundary and required access

The Actions key logs in only as `shipzee-deploy`. Its forced command accepts
only `shipzee-deploy <40-hex-SHA>`. The privileged wrapper requires that SHA to
equal current `origin/main` and has fixed Shipzee paths:

- `/opt/apps/shipzee`
- `/var/www/shipzee-admin` and `/var/www/shipzee-client`
- Compose project `shipzee`, container/image `shipzee-backend`
- `/var/lib/shipzee-deploy` and `/var/backups/shipzee-deploy`

The deployment user is not in the `docker` group and gets no general sudo. A
root-owned Compose file prevents a Git commit from adding host mounts,
privileged containers, or unrelated services.

One administrator needs the provider console or an independently authorized
sudo account. Do not use the disclosed root password. The one-time access is
only to create the account, install the root-owned Shipzee files, inspect the
three paths above, and validate SSH configuration. No other application,
database, container, or secret access is needed.

Before any change, run these read-only checks:

```bash
getent passwd shipzee-deploy || true
readlink -f /opt/apps/shipzee /var/www/shipzee-admin /var/www/shipzee-client
stat -c '%U:%G %a %n' /opt/apps/shipzee /var/www/shipzee-admin /var/www/shipzee-client
git -C /opt/apps/shipzee remote -v
docker compose --project-name shipzee -f /opt/apps/shipzee/server/docker-compose.yml config --services
docker ps --filter name='^/shipzee-backend$' --format '{{.Names}} {{.Image}} {{.Status}}'
sshd -T | grep -E '^(permitrootlogin|passwordauthentication|kbdinteractiveauthentication) '
```

Redact credentials embedded in the Git remote before sharing output. Stop if a
path resolves elsewhere, the service is not exactly `backend`, or the container
is not exactly `shipzee-backend`.

## Key generation and installation (only after approval)

Generate outside the repository on a trusted administrator workstation:

```bash
umask 077
ssh-keygen -t ed25519 -a 100 -C shipzee-github-actions -f ./shipzee_github_actions -N ''
ssh-keygen -lf ./shipzee_github_actions.pub
```

The private file becomes the GitHub secret. Only the `.pub` file goes to the
VPS. From this repository checkout, the approved administrator then runs:

```bash
sudo useradd --create-home --shell /bin/bash shipzee-deploy
sudo passwd --lock shipzee-deploy
sudo install -d -o shipzee-deploy -g shipzee-deploy -m 0700 /home/shipzee-deploy/.ssh
printf '%s\n' 'restrict,command="/usr/local/sbin/shipzee-ssh-gate" PASTE_PUBLIC_KEY_HERE' | \
  sudo tee /home/shipzee-deploy/.ssh/authorized_keys >/dev/null
sudo chown shipzee-deploy:shipzee-deploy /home/shipzee-deploy/.ssh/authorized_keys
sudo chmod 0600 /home/shipzee-deploy/.ssh/authorized_keys

sudo install -o root -g root -m 0755 ops/deploy/shipzee-ssh-gate /usr/local/sbin/shipzee-ssh-gate
sudo install -o root -g root -m 0755 ops/deploy/shipzee-deploy /usr/local/sbin/shipzee-deploy
sudo install -d -o root -g root -m 0755 /etc/shipzee
sudo install -o root -g root -m 0644 ops/deploy/docker-compose.yml /etc/shipzee/docker-compose.yml
sudo visudo -cf ops/deploy/shipzee-deploy.sudoers
sudo install -o root -g root -m 0440 ops/deploy/shipzee-deploy.sudoers /etc/sudoers.d/shipzee-deploy
sudo visudo -cf /etc/sudoers.d/shipzee-deploy
```

After reviewing existing ownership, change only the Shipzee checkout owner:

```bash
sudo chown -R shipzee-deploy:shipzee-deploy /opt/apps/shipzee
sudo install -d -o root -g root -m 0750 /var/lib/shipzee-deploy /var/backups/shipzee-deploy
```

If the repository is private, add a separate read-only GitHub deploy key for
this repository to the deployment user's SSH configuration. Never copy root's
key or another project's credential.

## Host pin and GitHub environment

Get the host fingerprint from the authenticated provider console:

```bash
sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256
```

Independently compare it with a client observation; `ssh-keyscan` alone does
not authenticate a host. Configure the GitHub `shipzee-production` environment:

- secret `SHIPZEE_DEPLOY_SSH_KEY`: complete private key
- secret `SHIPZEE_DEPLOY_HOST_FINGERPRINT`: verified `SHA256:...`
- variable `SHIPZEE_DEPLOY_HOST`: VPS host/address
- variable `SHIPZEE_DEPLOY_PORT`: normally `22`
- required reviewers and deployment-branch rule `main` only

Delete old `SERVER_PASSWORD` only after successful key validation. Keep the
workflow manual-only until a separately approved release.

## Non-deploying validation

```bash
sudo -l -U shipzee-deploy
sudo visudo -cf /etc/sudoers.d/shipzee-deploy
sudo /usr/local/sbin/shipzee-deploy not-a-sha  # must refuse
sudo -u shipzee-deploy env SSH_ORIGINAL_COMMAND='uname -a' /usr/local/sbin/shipzee-ssh-gate  # must refuse
docker compose --project-name shipzee -f /etc/shipzee/docker-compose.yml config --services
git -C /opt/apps/shipzee status --short
```

From the trusted workstation, arbitrary commands must return `Denied` and exit
126; this connects but cannot deploy:

```bash
ssh -i ./shipzee_github_actions -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
  shipzee-deploy@YOUR_HOST uname -a
```

Do not dispatch the workflow as a connectivity test: a valid dispatch is a real
deployment.

## Invalidate the disclosed root password

Using the provider console or an independently authenticated sudo session,
first prove console/sudo recovery works. Then rotate root to a unique random
password stored in the approved password manager:

```bash
sudo passwd root
```

This immediately invalidates the disclosed password without changing another
project. Do not test or reuse the old value. Disabling root password SSH is a
VPS-wide policy that could affect other projects, so it is intentionally not
part of this Shipzee-only change. If separately approved after an access audit,
validate with `sudo sshd -t`, keep the console open, reload (not restart) SSH,
and prove a second key/sudo session before closing the first.

## Approved release checks and rollback

Before an approved dispatch, record:

```bash
git -C /opt/apps/shipzee rev-parse HEAD
docker inspect --format '{{.Image}} {{.State.Status}}' shipzee-backend
curl --fail --show-error --max-time 10 http://127.0.0.1:3001/api/health
```

The wrapper backs up static roots and the prior commit. If validation fails,
stop dispatches and restore only Shipzee from the provider console:

```bash
backup="$(sudo cat /var/lib/shipzee-deploy/latest-backup)"
previous_sha="$(sudo cat "$backup/previous-sha")"
sudo -u shipzee-deploy git -C /opt/apps/shipzee reset --hard "$previous_sha"
sudo docker compose --project-name shipzee -f /etc/shipzee/docker-compose.yml up -d --build
restore_dir="$(mktemp -d)"
sudo tar -C "$restore_dir" -xzf "$backup/shipzee-admin.tgz"
sudo tar -C "$restore_dir" -xzf "$backup/shipzee-client.tgz"
sudo rsync -a --delete "$restore_dir/shipzee-admin/" /var/www/shipzee-admin/
sudo rsync -a --delete "$restore_dir/shipzee-client/" /var/www/shipzee-client/
sudo rm -rf -- "$restore_dir"
sudo docker inspect --format '{{.State.Running}}' shipzee-backend
curl --fail --show-error --max-time 10 http://127.0.0.1:3001/api/health
```

Database rollback needs its separately approved backup procedure; the
deployment key intentionally has no database access.
