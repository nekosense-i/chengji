#!/usr/bin/env bash
# Run as admin from the existing chengji Git checkout. --check is read-only.
# --apply creates an online SQLite backup, then publishes the changed style/script bundles + HTML.
set -euo pipefail
trap 'printf "Deployment stopped at line %s: %s\n" "$LINENO" "$BASH_COMMAND" >&2' ERR
mode=${1:---check}
live=/var/www/nekosensei/chengji
database=/var/lib/nekosensei-sync/sync.sqlite
if [[ "$mode" == --rollback ]]; then
  backup=${2:?Specify the backup directory printed during deployment}
  [[ "$backup" == /var/backups/nekosensei-sync/gakuten-frontend-* && -f "$backup/frontend.tar.gz" ]]
  stage=$(mktemp -d)
  trap 'rm -rf "$stage"' EXIT
  sudo tar -xzf "$backup/frontend.tar.gz" -C "$stage" Gakuten-2.0.html
  sudo install -m 644 "$stage/Gakuten-2.0.html" "$live/.Gakuten-2.0.rollback.html"
  sudo mv -f "$live/.Gakuten-2.0.rollback.html" "$live/Gakuten-2.0.html"
  echo 'Frontend rolled back. Production database was not restored or modified.'
  exit
fi
[[ "$mode" == --check || "$mode" == --apply ]]
commit=${2:?Specify the exact tested Git commit}
[[ "$commit" =~ ^[0-9a-f]{40}$ ]]
[[ -f "$live/Gakuten-2.0.html" ]]
sudo test -f "$database"
systemctl is-active --quiet nekosync-prod.service
# Verify the deployed comparison-compatible backend.
printf '%s\n' '1a17c1b2a80d9fc0577ff0eb1e64daefd5ed533f083c35155f90716e7f178299  /opt/nekosensei-sync-prod/src/gakuten-service.js' | sha256sum --check --status
printf '%s\n' 'de8298062157477dc420fe397af91a9199b4ef82d6599ed6164850f9d23e670b  /opt/nekosensei-sync-prod/src/gakuten-merge.js' | sha256sum --check --status
printf '%s\n' 'ab83fd6559f9818e8aa0bfbcadbdbef5d8a1c41c0bf98080aed0be8afd215723  /opt/nekosensei-sync-prod/src/server.js' '39c8375c1300ade3c98c84f59b412f19c5d6fd10bb118e6cb4996242a3390919  /opt/nekosensei-sync-prod/src/gakuten-comparison.js' | sha256sum --check --status
git cat-file -e "$commit^{commit}"
remote=$(git remote get-url origin)
[[ "$remote" == https://github.com/nekosense-i/chengji* || "$remote" == git@github.com:nekosense-i/chengji* ]]
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
git archive "$commit" Gakuten-2.0.html assets src/release/Gakuten-2.0.base.html | tar -x -C "$stage"
python3 - "$stage" "$live" <<'PY'
from pathlib import Path
import sys,re,hashlib
stage,live=map(Path,sys.argv[1:])
base=(stage/'src/release/Gakuten-2.0.base.html').read_bytes()
assert hashlib.sha256(base).hexdigest()=='dfce98ed8469d129b2db4860fd51cd1019878ba96ebb8b08e660ff1b557bc106', 'Unknown release baseline'
live_html=(live/'Gakuten-2.0.html').read_bytes()
# Production entry verified against the deployed Gakuten-2.0 commit de5508e.
assert hashlib.sha256(live_html).hexdigest()=='ea0346fa94b0c976070d55af45e6c480d34b08563fed68a8cd0da0231afef277', 'Production HTML changed; stop and inspect before deploying'
html=(stage/'Gakuten-2.0.html').read_text()
old=live_html.decode()
expected=base.decode()
app_pattern=r'((?:src|href)=")((?:assets/app/)[^"]+)(")'
base_refs=re.findall(app_pattern,expected)
new_refs=re.findall(app_pattern,html)
old_refs=re.findall(app_pattern,old)
assert len(base_refs)==len(new_refs)==len(old_refs), 'App asset reference count changed'
changed=[]
for (_,prior,_),(_,current,_) in zip(old_refs,new_refs):
 assert (live/prior).read_bytes()==(stage/prior).read_bytes(), 'Production asset changed: '+prior
 content=(stage/current).read_bytes()
 assert hashlib.sha256(content).hexdigest()[:16]==current.rsplit('.',2)[-2], 'Invalid app asset hash: '+current
 if prior!=current and current not in changed:
  changed.append(current)
expected_refs=iter(current for _,current,_ in new_refs)
expected=re.sub(app_pattern,lambda match: match.group(1)+next(expected_refs)+match.group(3),expected)
assert expected==html, 'Unexpected HTML modification'
for asset in re.findall(r'(?:src|href)="(assets/[^"?#]+)',html):
 assert (stage/asset).is_file(), 'Missing release asset: '+asset
 if asset not in changed:
  assert (live/asset).is_file(), 'Missing existing production asset: '+asset
(stage/'changed-assets.txt').write_text('\n'.join(changed)+'\n')
print('Verified production baseline, release hashes, and existing runtime assets.')
PY
curl -fsS --max-time 10 http://127.0.0.1:8789/health | python3 -c 'import json,sys; x=json.load(sys.stdin); assert x["status"]=="ok" and x["database"]=="ok"; print("Database health: ok")'
echo "Tested frontend commit: $commit"
if [[ "$mode" == --check ]]; then
  echo 'Check passed. No production files or database were changed.'
  exit
fi
sudo -n true || sudo -v
backup=/var/backups/nekosensei-sync/gakuten-frontend-$(TZ=Asia/Shanghai date +%Y%m%d_%H%M%S)
sudo install -d -m 700 "$backup"
sudo python3 - "$database" "$backup" "$commit" <<'PY'
import sqlite3,sys,json,hashlib,os
from pathlib import Path
source,folder,commit=sys.argv[1:]; folder=Path(folder)
dest=folder/'sync.sqlite'
with sqlite3.connect('file:'+source+'?mode=ro',uri=True) as src:
 with sqlite3.connect(dest) as out:
  src.backup(out)
  assert out.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
  row=out.execute('SELECT r.revision,s.snapshot_json FROM gakuten_rooms r JOIN gakuten_snapshots s ON s.group_id=r.group_id AND s.revision=r.revision WHERE r.group_id=?',('gakuten_prod_stable_v1',)).fetchone()
  assert row, 'Production Gakuten snapshot missing'
  snapshot=json.loads(row[1])
  metadata={'frontendCommit':commit,'revision':row[0],'counts':{k:len(snapshot['data'][k]) for k in ['students','exams','scores','examTemplates']},'integrity':'ok','databaseSha256':hashlib.sha256(dest.read_bytes()).hexdigest()}
(folder/'metadata.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
os.chmod(dest,0o600); os.chmod(folder/'metadata.json',0o600)
print(json.dumps(metadata,ensure_ascii=False))
PY
sudo tar -czf "$backup/frontend.tar.gz" -C "$live" Gakuten-2.0.html assets
sudo chmod 600 "$backup/frontend.tar.gz"
sudo install -m 700 "$0" "$backup/deploy.sh"
printf '%s\n' "$commit" | sudo tee "$backup/frontend-commit.txt" >/dev/null
while IFS= read -r asset; do
  sudo install -m 644 "$stage/$asset" "$live/$asset"
done < "$stage/changed-assets.txt"
sudo install -m 644 "$stage/Gakuten-2.0.html" "$live/.Gakuten-2.0.next.html"
sudo mv -f "$live/.Gakuten-2.0.next.html" "$live/Gakuten-2.0.html"
if ! curl -fsS --max-time 15 https://chengji.nekosensei.cn/Gakuten-2.0.html | cmp -s - "$stage/Gakuten-2.0.html"; then
  echo 'Public HTML verification failed; restoring the previous frontend.' >&2
  bash "$0" --rollback "$backup"
  exit 1
fi
echo "Published frontend $commit. Backup: $backup"
echo "Code-only rollback: sudo bash $backup/deploy.sh --rollback $backup"
echo 'No backend restart, schema change, or production grade write was performed.'
