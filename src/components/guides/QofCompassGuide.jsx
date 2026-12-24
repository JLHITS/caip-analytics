import VideoGuide from './VideoGuide';
import chapters from './qofCompassChapters.json';
import { guides } from './paths';

export default function QofCompassGuide() {
  return (
    <VideoGuide guide={guides.qofCompass} chapters={chapters} captionsOn length="6 min 32 sec"
      title={<>QOF <span>Compass</span></>}
      summary="Which patients should you see first, and what are they worth? Follow one practice from last year’s results to a short list for the team."
      note="Example Surgery is made up, and its figures are illustrative. QOF Compass is a planning guide, not a payment statement. Check your own figures and agree priorities with your clinical lead."
      narrator="Google Gemini 3.1 Flash TTS" />
  );
}
