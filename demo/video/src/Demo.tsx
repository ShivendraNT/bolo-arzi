// The Bolo Arzi demo: a narrated hook, the real app's sample call (cut in its pauses) with English
// subtitles for every line and callouts at key moments, then a narrated outro and end card.
import { AbsoluteFill, Audio, Easing, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import data from '../public/data.json';

const C = { paper: '#fbf7ef', paper2: '#f3ecdf', ink: '#1d2a24', ink2: '#4b5a52', green: '#0f5132', green2: '#17734a', saffron: '#e8890c' };
const SANS = 'Inter, "Helvetica Neue", Arial, sans-serif';
const HI = '"Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif';

/** Fades and lifts a block in at `at` frames. */
function useEnter(at: number) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - at, fps, config: { damping: 200 } });
  return { opacity: s, transform: `translateY(${(1 - s) * 24}px)` };
}

function Hook() {
  const frame = useCurrentFrame();
  const out = interpolate(frame, [data.hook - 12, data.hook], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ background: C.paper, color: C.ink, fontFamily: SANS, opacity: out, padding: '0 200px', justifyContent: 'center' }}>
      <div style={{ ...useEnter(4), position: 'absolute', top: 90, left: 200, fontSize: 34, fontWeight: 700, color: C.green }}>
        <span style={{ fontFamily: HI }}>बोलो अर्ज़ी</span> · Bolo Arzi
      </div>
      <p style={{ ...useEnter(10), fontSize: 64, lineHeight: 1.2, fontWeight: 700, margin: 0, maxWidth: 1400 }}>
        Millions of people in India can't write the complaint letter their bank asks for.
      </p>
      <p style={{ ...useEnter(150), fontSize: 46, lineHeight: 1.3, margin: '48px 0 0', color: C.ink2, maxWidth: 1400 }}>
        With Bolo Arzi they just <b style={{ color: C.green }}>say their problem</b>, in their own language,
        <br />
        and <b style={{ color: C.green }}>hear their letter</b> before they sign.
      </p>
      <Sequence from={12}>
        <Audio src={staticFile('hook.mp3')} />
      </Sequence>
    </AbsoluteFill>
  );
}

function Subtitle({ who, text }: { who: string; text: string }) {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [0, 5], [0, 1], { extrapolateRight: 'clamp' });
  const caller = who === 'user';
  return (
    // over the letter column, so the phone's own Hindi transcript stays visible
    <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', padding: '0 50px 40px 740px' }}>
      <div
        style={{
          opacity: o,
          maxWidth: 1130,
          background: 'rgba(17, 24, 21, 0.84)',
          color: 'white',
          borderRadius: 18,
          padding: '16px 30px 20px',
          fontFamily: SANS,
          textAlign: 'center',
          boxShadow: '0 8px 30px rgba(0,0,0,0.25)',
        }}
      >
        <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: 0.3, color: caller ? '#9cc3ff' : '#8fdcb0', marginBottom: 6 }}>
          {caller ? 'Sunita · simulated voice' : 'Bolo Arzi'}
        </div>
        <div style={{ fontSize: 36, lineHeight: 1.3 }}>{text}</div>
      </div>
    </AbsoluteFill>
  );
}

function Callout({ title, sub }: { title: string; sub: string }) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const inn = spring({ frame, fps, config: { damping: 18, stiffness: 140 } });
  const out = interpolate(frame, [durationInFrames - 10, durationInFrames], [1, 0], { extrapolateLeft: 'clamp' });
  return (
    <AbsoluteFill style={{ alignItems: 'flex-end', padding: '150px 56px 0 0' }}>
      <div
        style={{
          opacity: Math.min(inn, out),
          transform: `translateX(${(1 - inn) * 60}px)`,
          background: 'white',
          borderLeft: `10px solid ${C.saffron}`,
          borderRadius: 16,
          padding: '18px 28px',
          fontFamily: SANS,
          boxShadow: '0 12px 40px rgba(15, 81, 50, 0.25)',
          maxWidth: 560,
        }}
      >
        <div style={{ fontSize: 36, fontWeight: 800, color: C.green }}>{title}</div>
        <div style={{ fontSize: 26, color: C.ink2, marginTop: 4 }}>{sub}</div>
      </div>
    </AbsoluteFill>
  );
}

function Outro() {
  const frame = useCurrentFrame();
  const fade = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });
  const pill = (t: string) => (
    <span style={{ background: 'rgba(255,255,255,0.12)', borderRadius: 999, padding: '10px 26px', marginRight: 16, display: 'inline-block', marginBottom: 16 }}>{t}</span>
  );
  return (
    <AbsoluteFill style={{ background: C.green, color: 'white', fontFamily: SANS, opacity: fade, padding: '0 200px', justifyContent: 'center' }}>
      <div style={{ ...useEnter(6), fontSize: 40, fontWeight: 700, marginBottom: 40 }}>
        <span style={{ fontFamily: HI }}>बोलो अर्ज़ी</span> · Bolo Arzi
      </div>
      <div style={{ ...useEnter(20), fontSize: 36 }}>
        {pill('Runs in the browser')}
        {pill('Starts with no keys')}
        {pill('Open source')}
      </div>
      {/* timed to the narrator: "It even supports normal phone calls." */}
      <div style={{ ...useEnter(134), fontSize: 36 }}>
        <span style={{ background: C.saffron, color: 'white', fontWeight: 700, borderRadius: 999, padding: '10px 26px', display: 'inline-block', marginBottom: 16 }}>
          📞 Supports normal phone calls too
        </span>
      </div>
      <div style={{ ...useEnter(195), fontSize: 36 }}>
        {pill('12 languages')}
        {pill('Never asks for an OTP')}
        {pill('Every letter read back before you sign')}
      </div>
      <div style={{ ...useEnter(365), marginTop: 60, fontSize: 64, fontWeight: 800, color: '#ffe2b8' }}>github.com/ShivendraNT/bolo-arzi</div>
      <Sequence from={9}>
        <Audio src={staticFile('outro.mp3')} />
      </Sequence>
    </AbsoluteFill>
  );
}

export const Demo = () => {
  const frame = useCurrentFrame();
  const callIn = interpolate(frame, [data.hook - 6, data.hook + 8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.ease) });
  return (
    <AbsoluteFill style={{ background: C.paper }}>
      <Sequence durationInFrames={data.hook}>
        <Hook />
      </Sequence>

      {/* the real recording, cut in the pauses between lines */}
      <AbsoluteFill style={{ opacity: callIn }}>
        {data.cuts.map((c) => (
          <Sequence key={c.from} from={c.from} durationInFrames={c.frames}>
            <OffthreadVideo src={staticFile('call.webm')} trimBefore={c.trimBefore} muted />
          </Sequence>
        ))}
      </AbsoluteFill>

      {data.spoken.map((l) => (
        <Sequence key={`a${l.from}`} from={l.from} durationInFrames={l.frames + 20}>
          <Audio src={staticFile(l.file)} />
        </Sequence>
      ))}
      {data.spoken.map((l, i) => {
        const next = data.spoken[i + 1]?.from ?? data.outroFrom;
        return (
          <Sequence key={`s${l.from}`} from={l.from} durationInFrames={Math.max(15, Math.min(l.frames + 18, next - l.from))}>
            <Subtitle who={l.who} text={l.en} />
          </Sequence>
        );
      })}
      {data.callouts.map((c) => (
        <Sequence key={`c${c.from}`} from={c.from} durationInFrames={c.frames}>
          <Callout title={c.title} sub={c.sub} />
        </Sequence>
      ))}

      <Sequence from={data.outroFrom}>
        <Outro />
      </Sequence>
    </AbsoluteFill>
  );
};
