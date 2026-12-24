import VideoGuide from './VideoGuide';
import chapters from './demandCapacityChapters.json';
import { guides } from './paths';

export default function DemandCapacityGuide() {
  return (
    <VideoGuide guide={guides.demandCapacity} chapters={chapters} length="5 min 57 sec"
      title={<>National Demand <span>&amp;</span> Capacity</>}
      summary="Why do the phones still feel busy when calls are down? Follow one practice’s figures from the dashboard to a team discussion."
      note="This example uses October 2026 figures published by NHS England. The AI report is illustrative. Check your own figures and review suggestions with your clinical lead."
      narrator="Google Gemini 3.8 Flash TTS" />
  );
}
