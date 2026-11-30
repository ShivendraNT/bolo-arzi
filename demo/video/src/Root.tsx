import { Composition } from 'remotion';
import data from '../public/data.json';
import { Demo } from './Demo';

export const Root = () => (
  <Composition id="BoloArzi" component={Demo} width={1920} height={1080} fps={data.fps} durationInFrames={data.total} />
);
