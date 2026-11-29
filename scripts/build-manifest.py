# Measures each pre-recorded clip and writes public/audio/manifest.json.
import json, os, subprocess, sys
root = os.path.join(os.path.dirname(__file__), '..', 'public', 'audio')
man, tot = {}, {'bot': 0.0, 'user': 0.0}
for f in sorted(os.listdir(root)):
    if not f.endswith('.mp3'):
        continue
    d = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', os.path.join(root, f)]).decode().strip())
    man[f[:-4]] = {'file': 'audio/' + f, 'ms': int(d * 1000)}
    tot[f.split('-')[0]] += d
json.dump(man, open(os.path.join(root, 'manifest.json'), 'w'), indent=0)
lines = json.load(open(os.path.join(root, '..', '..', 'demo', 'lines.json')))
missing = [l['text'] for l in lines if f"{l['who']}-{l['key']}" not in man]
print(len(man), 'clips', {k: round(v, 1) for k, v in tot.items()}, 'missing:', missing)
sys.exit(1 if missing else 0)
