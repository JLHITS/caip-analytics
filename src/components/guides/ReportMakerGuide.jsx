import VideoGuide from './VideoGuide';
import chapters from './reportMakerChapters.json';
import { guides } from './paths';

export default function ReportMakerGuide() {
  return (
    <VideoGuide guide={guides.reportMaker} chapters={chapters} length="1 min 4 sec"
      title={<>SystmOne <span>Report Maker</span></>}
      summary="Describe a group in plain English, check the diagram and download a draft report."
      note="The tool is currently available to approved CAIP administrators. Use anonymous criteria only. Test the draft in SystmOne and have a clinician check the results before use."
      narrator="OpenAI Sound" />
  );
}
