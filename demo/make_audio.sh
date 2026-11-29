#!/bin/zsh
# Pre-records the sample call with macOS's Hindi voice (Lekha).
# Bot = Lekha. Sunita = Lekha, pitched down so the two voices sound different.
set -e
cd "$(dirname "$0")"
mkdir -p out
while IFS=$'\t' read -r key who text; do
  [ -z "$key" ] && continue
  if [ "$who" = "bot" ]; then
    say -v Lekha -r 188 -o "out/$key.aiff" -- "$text"
    ffmpeg -loglevel error -y -i "out/$key.aiff" -ac 1 -ar 24000 -b:a 64k "out/bot-$key.mp3"
  else
    say -v Lekha -r 178 -o "out/$key.aiff" -- "$text"
    ffmpeg -loglevel error -y -i "out/$key.aiff" -af "aresample=22050,asetrate=22050*0.86,aresample=24000,atempo=1.08" -ac 1 -ar 24000 -b:a 64k "out/user-$key.mp3"
  fi
  rm -f "out/$key.aiff"
done < lines.tsv
ls out | wc -l
