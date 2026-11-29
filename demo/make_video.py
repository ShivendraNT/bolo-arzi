"""Lays the Hindi clips onto the recorded screen video, speeds it up slightly, exports MP4.
Usage: python3 demo/make_video.py demo/out [speed]"""
import json, os, subprocess, sys
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), 'out')
SPEED = float(sys.argv[2]) if len(sys.argv) > 2 else 1.08
PUBLIC = os.path.join(os.path.dirname(__file__), '..', 'public')
tl = json.load(open(os.path.join(OUT, 'timeline.json')))
video = tl['video']
vdur = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video]).decode())
wall = (tl['t_end'] - tl['t0']) / 1000
# Recording starts a little after t0; align the end of the video with t_end.
shift = wall - vdur
inputs, filters = [], []
for i, e in enumerate(tl['log']):
    if not e.get('file'):
        continue
    off = max(0, int(e['wall'] - tl['t0'] - shift * 1000))
    inputs += ['-i', os.path.join(PUBLIC, e['file'])]
    n = len(inputs) // 2
    vol = '1.0' if e['kind'] == 'bot' else '0.95'
    filters.append(f'[{n}:a]adelay={off}|{off},volume={vol}[a{n}]')
mix = ''.join(f'[a{k}]' for k in range(1, len(inputs) // 2 + 1))
fc = ';'.join(filters) + f';{mix}amix=inputs={len(inputs)//2}:normalize=0,atempo={SPEED},loudnorm=I=-16:TP=-1.5,apad=whole_dur={vdur/SPEED:.2f}[aout];[0:v]setpts=PTS/{SPEED},fps=30[vout]'
dst = os.path.join(OUT, 'bolo-arzi-demo.mp4')
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-i', video, *inputs, '-filter_complex', fc, '-map', '[vout]', '-map', '[aout]',
       '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-t', f'{vdur/SPEED:.2f}', dst]
subprocess.check_call(cmd)
d = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst]).decode())
print(f'video {vdur:.1f}s wall {wall:.1f}s shift {shift:.2f}s -> {dst} {d:.1f}s ({os.path.getsize(dst)/1e6:.1f} MB)')

# Append a 4-second end card (silent) if one was rendered.
card = os.path.join(OUT, 'endcard.png')
if os.path.exists(card):
    tmp = os.path.join(OUT, 'endcard.mp4')
    subprocess.check_call(['ffmpeg', '-y', '-loglevel', 'error', '-loop', '1', '-t', '4', '-i', card, '-f', 'lavfi', '-t', '4', '-i', 'anullsrc=r=48000:cl=mono',
                           '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '1', tmp])
    main = dst.replace('.mp4', '-main.mp4')
    os.replace(dst, main)
    subprocess.check_call(['ffmpeg', '-y', '-loglevel', 'error', '-i', main, '-i', tmp, '-filter_complex', '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]',
                           '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', dst])
    d = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst]).decode())
    print(f'with end card: {d:.1f}s')
